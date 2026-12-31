use super::*;

// What stands behind a link, under the message that holds it.
#[derive(Clone, Serialize)]
pub(super) struct Link {
    url: String,
    site: String,
    title: String,
    text: String,
    // Text above the picture or a small picture beside it.
    large: bool,
    above: bool,
    video: bool,
    duration: i64,
    pub(super) photo: Option<Attachment>,
}
// The smallest size that is sharp enough for a message.
fn sharp(photo: &Value) -> Option<Attachment> {
    let mut sizes: Vec<&Value> = list(&photo["sizes"]).iter().collect();
    sizes.sort_by_key(|s| num(&s["width"]).max(num(&s["height"])));
    let enough = |s: &&&Value| num(&s["width"]).max(num(&s["height"])) >= 600;
    let size = sizes.iter().find(enough).or(sizes.last())?;
    let mut media = (*size).clone();
    media["minithumbnail"] = photo["minithumbnail"].clone();
    Attachment::of("photo", &size["photo"], &media, "photo.jpg")
}
impl Link {
    pub(super) fn parse(p: &Value) -> Option<Self> {
        if kind(p) != "linkPreview" {
            return None;
        }
        let t = &p["type"];
        let photo = ["photo", "cover", "thumbnail"]
            .iter()
            .map(|k| &t[*k])
            .chain([&t["media"][0]["photo"], &t["media"][0]["cover"]])
            .find_map(sharp);
        let video = matches!(
            kind(t),
            "linkPreviewTypeVideo"
                | "linkPreviewTypeEmbeddedVideoPlayer"
                | "linkPreviewTypeExternalVideo"
                | "linkPreviewTypeAnimation"
        );
        let link = Self {
            url: string(&p["url"]).into(),
            site: string(&p["site_name"]).into(),
            title: string(&p["title"]).into(),
            text: string(&p["description"]["text"])
                .chars()
                .take(600)
                .collect(),
            large: p["show_large_media"] == true,
            above: p["show_above_text"] == true,
            video,
            duration: num(&t["duration"]).max(num(&t["video"]["duration"])),
            photo,
        };
        let empty = link.title.is_empty() && link.text.is_empty() && link.photo.is_none();
        (!empty).then_some(link)
    }
}
impl shelf::Shelf {
    // The picture belongs to no message, so it is loaded by its key like a shared photo.
    pub(super) fn link(&mut self, content: &Value) -> Option<Link> {
        let mut link = Link::parse(&content["link_preview"])?;
        link.photo = link.photo.map(|a| self.put(a));
        Some(link)
    }
}

impl Model {
    pub(super) fn link_query(&self, request: Inspect) -> Option<Query> {
        let ask = |q: Value, step: Step| Some(Query::Ask(q, step));
        match request {
            Inspect::Follow { url } if !url.is_empty() && url.len() <= 4096 => ask(
                json!({"@type":"getInternalLinkType","link":url}),
                Step::Follow,
            ),
            Inspect::Preload { text } if text.encode_utf16().count() <= 4096 => ask(
                json!({"@type":"getLinkPreview","text":{"@type":"formattedText","text":text}}),
                Step::Preload,
            ),
            Inspect::Find { query } if !query.trim().is_empty() && query.len() <= 256 => ask(
                json!({"@type":"searchChatsOnServer","query":query,"limit":20}),
                Step::Find(query, vec![]),
            ),
            Inspect::Mention { chat, query }
                if self.dialogs.items.contains_key(&chat) && query.len() <= 128 =>
            {
                ask(
                    json!({"@type":"searchChatMembers","chat_id":chat,"query":query,"limit":30,
                        "filter":{"@type":"chatMembersFilterMention"}}),
                    Step::Mention,
                )
            }
            // The oldest message with something new for the user.
            Inspect::Unseen { chat, hearts } if self.dialogs.items.contains_key(&chat) => ask(
                json!({"@type":"searchChatMessages","chat_id":chat,"query":"","from_message_id":0,"offset":0,"limit":100,
                    "filter":{"@type":if hearts {"searchMessagesFilterUnreadReaction"} else {"searchMessagesFilterUnreadMention"}}}),
                Step::Unseen,
            ),
            _ => None,
        }
    }
    pub(super) fn link_result(&mut self, step: Step, v: &Value) -> Option<Query> {
        let ready = |v: Value| Some(Query::Ready(v));
        let ask = |q: Value, step: Step| Some(Query::Ask(q, step));
        match step {
            Step::Follow => match kind(v) {
                "internalLinkTypeBusinessChat" => ask(
                    json!({"@type":"getBusinessChatLinkInfo","link_name":v["link_name"]}),
                    Step::BusinessLink,
                ),
                "internalLinkTypePublicChat" => ask(
                    json!({"@type":"searchPublicChat","username":v["chat_username"]}),
                    Step::Behind(v["draft_text"].clone()),
                ),
                "internalLinkTypeBotStart" => ask(
                    json!({"@type":"searchPublicChat","username":v["bot_username"]}),
                    Step::Behind(Value::Null),
                ),
                "internalLinkTypeUserPhoneNumber" => ask(
                    json!({"@type":"searchUserByPhoneNumber","phone_number":v["phone_number"],"only_local":false}),
                    Step::Behind(v["draft_text"].clone()),
                ),
                "internalLinkTypeMessage" => ask(
                    json!({"@type":"getMessageLinkInfo","url":v["url"]}),
                    Step::Behind(Value::Null),
                ),
                "internalLinkTypeChatInvite" => ask(
                    json!({"@type":"checkChatInviteLink","invite_link":v["invite_link"]}),
                    Step::Invite(string(&v["invite_link"]).into()),
                ),
                "internalLinkTypeStickerSet" => ask(
                    json!({"@type":"searchStickerSet","name":v["sticker_set_name"],"ignore_cache":false}),
                    Step::Behind(Value::Null),
                ),
                "internalLinkTypeGroupCall" => {
                    ready(json!({"kind":"room","link":v["invite_link"]}))
                }
                // Telegram knows the link, but it leads to something that is not here.
                k if k.starts_with("internalLinkType") => ready(json!({"kind":"other"})),
                // Not a link of Telegram at all.
                _ => ready(json!({"kind":"web"})),
            },
            Step::BusinessLink => ready(
                if kind(v) == "businessChatLinkInfo" && num(&v["chat_id"]) > 0 {
                    json!({"kind":"business","chat":v["chat_id"],"draft":v["text"]["text"],"entities":v["text"]["entities"]})
                } else {
                    json!({"kind":"none"})
                },
            ),
            Step::Behind(draft) => ready(match kind(v) {
                "chat" => json!({"kind":"chat","chat":v["id"],"draft":draft}),
                "user" => json!({"kind":"user","user":v["id"],"draft":draft}),
                "messageLinkInfo" if num(&v["chat_id"]) != 0 => {
                    json!({"kind":"message","chat":v["chat_id"],"id":v["message"]["id"].as_i64().unwrap_or(0)})
                }
                "stickerSet" => json!({"kind":"pack","id":v["id"]}),
                _ => json!({"kind":"none"}),
            }),
            Step::Invite(link) if kind(v) == "chatInviteLinkInfo" => {
                let id = num(&v["chat_id"]);
                // Already in this chat.
                if id != 0 && num(&v["accessible_for"]) == 0 {
                    return ready(json!({"kind":"chat","chat":id}));
                }
                let photo = Attachment::of(
                    "photo",
                    &v["photo"]["small"],
                    &json!({"width":160,"height":160,"minithumbnail":v["photo"]["minithumbnail"]}),
                    "photo.jpg",
                );
                self.dirty = true;
                let photo = photo.map(|a| self.shelf.put(a));
                let people: Vec<i64> = list(&v["member_user_ids"]).iter().map(num).collect();
                ready(
                    json!({"kind":"invite","link":link,"title":v["title"],"text":v["description"],"members":v["member_count"],
                    "channel":kind(&v["type"]) == "inviteLinkChatTypeChannel","request":v["creates_join_request"],
                    "paid":!v["subscription_info"].is_null(),"photo":photo,"people":self.names(&people)}),
                )
            }
            Step::Invite(_) => ready(json!({"kind":"none"})),
            Step::Preload => {
                self.dirty = true;
                let link = self.shelf.link(&json!({"link_preview":v}));
                ready(serde_json::to_value(link).ok()?)
            }
            // First the own chats, then everybody who has such a public name.
            Step::Find(query, own) if own.is_empty() && !query.is_empty() => {
                let own = list(&v["chat_ids"]).to_vec();
                let own = if own.is_empty() {
                    vec![Value::Null]
                } else {
                    own
                };
                ask(
                    json!({"@type":"searchPublicChats","query":query}),
                    Step::Find(String::new(), own),
                )
            }
            Step::Find(_, own) => {
                let ids = own.iter().chain(list(&v["chat_ids"])).map(num);
                let mut seen = HashSet::new();
                let rows = ids.filter(|id| *id != 0 && seen.insert(*id)).filter_map(|id| {
                    let d = self.dialogs.dialog(id)?;
                    Some(json!({"id":id,"title":d.title,"avatar":d.avatar,"emoji":d.emoji,"premium":d.premium,"verified":d.verified,
                        "username":self.dialogs.handle(id),"status":self.dialogs.status(id),"kind":d.kind,"known":d.listed()}))
                });
                ready(rows.collect())
            }
            Step::Mention => {
                let ids: Vec<i64> = list(&v["members"])
                    .iter()
                    .map(|m| num(&m["member_id"]["user_id"]))
                    .filter(|id| *id != 0)
                    .collect();
                ready(self.names(&ids))
            }
            // No answer is not the same as no messages: then the number would be taken away.
            Step::Unseen if kind(v) != "foundChatMessages" => None,
            Step::Unseen => ready(json!(list(&v["messages"])
                .last()
                .map_or(0, |m| num(&m["id"])))),
            _ => None,
        }
    }
}

#[cfg(test)]
fn answer(m: &mut Model, request: Value, answers: &[Value]) -> (Vec<Value>, Option<Value>) {
    let (answer, mut result) = oneshot::channel();
    let mut sent = vec![];
    let request = serde_json::from_value(request).unwrap();
    m.command(
        (Command::Inspect { request, answer }, oneshot::channel().0),
        |q| sent.push(q),
    );
    for a in answers {
        let mut a = a.clone();
        a["@extra"] = sent.last().unwrap()["@extra"].clone();
        let mut more = vec![];
        m.event(&a, |q| more.push(q));
        sent.extend(more);
    }
    m.published();
    (sent, result.try_recv().ok().flatten())
}
#[test]
fn a_refusal_is_not_an_empty_list_of_what_is_unseen() {
    let mut m = Model::default();
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":1,"title":"Аня","type":{"@type":"chatTypePrivate","user_id":1}}}));
    let ask = json!({"kind":"unseen","chat":1,"hearts":true});
    let (sent, result) = answer(&mut m, ask.clone(), &[json!({"@type":"error","code":500})]);
    assert_eq!((sent.len(), result), (1, None));
    let none = json!({"@type":"foundChatMessages","messages":[]});
    assert_eq!(answer(&mut m, ask, &[none]).1, Some(json!(0)));
}
#[test]
fn business_link_resolves_the_chat_and_the_draft() {
    let mut m = Model::default();
    let link = json!({"kind":"follow","url":"https://t.me/m/example"});
    let kind = json!({"@type":"internalLinkTypeBusinessChat","link_name":"example"});
    let (sent, found) = answer(
        &mut m,
        link.clone(),
        &[
            kind.clone(),
            json!({"@type":"businessChatLinkInfo","chat_id":42,"text":{"text":"Заказ","entities":[]}}),
        ],
    );
    assert_eq!(sent[1]["@type"], "getBusinessChatLinkInfo");
    assert_eq!(sent[1]["link_name"], "example");
    assert_eq!(
        found.unwrap(),
        json!({"kind":"business","chat":42,"draft":"Заказ","entities":[]})
    );
    let (_, gone) = answer(&mut m, link, &[kind, json!({"@type":"error"})]);
    assert_eq!(gone.unwrap()["kind"], "none");
}
#[test]
fn links_open_inside_the_program() {
    let mut m = Model::default();
    let follow = json!({"kind":"follow","url":"https://t.me/somebody"});
    let (sent, found) = answer(
        &mut m,
        follow.clone(),
        &[
            json!({"@type":"internalLinkTypePublicChat","chat_username":"somebody","draft_text":""}),
            json!({"@type":"chat","id":-5}),
        ],
    );
    assert_eq!(sent[1]["username"], "somebody");
    assert_eq!(found.unwrap()["chat"], -5);
    let (_, found) = answer(&mut m, follow.clone(), &[json!({"@type":"error"})]);
    assert_eq!(found.unwrap()["kind"], "web");
    let (_, found) = answer(
        &mut m,
        follow,
        &[
            json!({"@type":"internalLinkTypeChatInvite","invite_link":"https://t.me/+x"}),
            json!({"@type":"chatInviteLinkInfo","chat_id":0,"title":"Клуб","member_count":12,"type":{"@type":"inviteLinkChatTypeChannel"},
                "photo":{"small":{"id":7},"minithumbnail":{"data":"AA"}},"creates_join_request":true}),
        ],
    );
    let found = found.unwrap();
    assert_eq!(
        (string(&found["title"]), &found["channel"]),
        ("Клуб", &json!(true))
    );
    // Its picture can be loaded, though it belongs to no chat.
    assert!(m.shelf.items.contains_key(string(&found["photo"]["key"])));
}
#[test]
fn a_link_shows_what_is_behind_it() {
    let size = |w: i64, id: i64| json!({"width":w,"height":w / 2,"photo":{"id":id}});
    let mut shelf = shelf::Shelf::default();
    let preview = json!({"@type":"linkPreview","url":"https://example.com/a","site_name":"Example","title":"Заголовок",
        "description":{"text":"Описание"},"show_large_media":true,
        "type":{"@type":"linkPreviewTypeArticle","photo":{"minithumbnail":{"data":"AA"},"sizes":[size(1280, 3), size(90, 1), size(800, 2)]}}});
    let link = shelf.link(&json!({ "link_preview": preview })).unwrap();
    let photo = link.photo.unwrap();
    assert_eq!(photo.file, 2);
    assert!(shelf.items.contains_key(&photo.key));
    assert!(shelf.link(&json!({"link_preview":null})).is_none());
    // An empty one is not shown.
    assert!(shelf
        .link(&json!({"link_preview":{"@type":"linkPreview","url":"https://example.com"}}))
        .is_none());
}
