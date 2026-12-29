use super::*;

// What is looked for in which chat, and where the next part begins.
pub(super) struct Hunt {
    chat: i64,
    query: String,
    offset: String,
}
impl Hunt {
    fn ask(self, bot: i64) -> Query {
        let Self {
            chat,
            query,
            offset,
        } = self;
        Query::Ask(
            json!({"@type":"getInlineQueryResults","bot_user_id":bot,"chat_id":chat,"user_location":null,
                "query":query.trim(),"offset":offset}),
            Step::Found,
        )
    }
}

impl Model {
    pub(super) fn gif_query(&mut self, request: Inspect) -> Option<Query> {
        Some(match request {
            Inspect::Gifs => Query::Ask(json!({"@type":"getSavedAnimations"}), Step::Gifs),
            Inspect::Hunt {
                chat,
                query,
                offset,
            } if chat != 0
                && chat == self.thread.chat
                && self.dialogs.items.contains_key(&chat)
                && people::short(&query, 128)
                && offset.len() <= 512 =>
            {
                let hunt = Hunt {
                    chat,
                    query,
                    offset,
                };
                if self.hunter > 0 {
                    hunt.ask(self.hunter)
                } else {
                    // Telegram itself names the bot that looks for GIFs.
                    Query::Ask(
                        json!({"@type":"getOption","name":"animation_search_bot_username"}),
                        Step::Hunter(hunt),
                    )
                }
            }
            _ => return None,
        })
    }
    pub(super) fn gif_result(&mut self, step: Step, v: &Value) -> Option<Query> {
        match (step, kind(v)) {
            (Step::Gifs, "animations") => {
                let items = self.gifs_of(list(&v["animations"]).iter());
                Some(Query::Ready(json!({"items":items,"next":""})))
            }
            (Step::Found, "inlineQueryResults") => {
                let items = self.gifs_of(
                    list(&v["results"])
                        .iter()
                        .filter(|r| kind(r) == "inlineQueryResultAnimation")
                        .map(|r| &r["animation"]),
                );
                Some(Query::Ready(json!({"items":items,"next":v["next_offset"]})))
            }
            (Step::Hunter(hunt), "optionValueString" | "optionValueEmpty") => {
                let name = Some(string(&v["value"])).filter(|n| !n.is_empty());
                Some(Query::Ask(
                    json!({"@type":"searchPublicChat","username":name.unwrap_or("gif")}),
                    Step::Hunter(hunt),
                ))
            }
            (Step::Hunter(hunt), "chat") => {
                self.hunter = num(&v["type"]["user_id"]);
                (self.hunter > 0).then(|| hunt.ask(self.hunter))
            }
            _ => None,
        }
    }
    // Every GIF with its small copy: a light video, or only a picture.
    fn gifs_of<'a>(&mut self, all: impl Iterator<Item = &'a Value>) -> Vec<Value> {
        all.filter(|a| matches!(string(&a["mime_type"]), "video/mp4" | ""))
            .take(200)
            .filter_map(|a| {
                let own = Attachment::parse(&json!({"@type":"messageAnimation","animation":a}))?;
                let t = &a["thumbnail"];
                let small = match kind(&t["format"]) {
                    "thumbnailFormatMpeg4" => Attachment::of("gif", &t["file"], t, "small.mp4"),
                    "thumbnailFormatJpeg" => Attachment::of("photo", &t["file"], t, "small.jpg"),
                    _ => None,
                };
                let small = small.map(|a| self.shelf.put(a));
                Some(json!({"file":self.shelf.animation(own),"small":small}))
            })
            .collect()
    }
    // Only what was shown to the user is sent.
    pub(super) fn gif_content(&self, key: &str) -> Option<Value> {
        let a = self.shelf.gif(key)?;
        Some(json!({"@type":"inputMessageAnimation","animation":a.as_animation()}))
    }
    // Puts a GIF among the own ones, or takes it away.
    pub(super) fn keep_gif(&self, key: &str, on: bool) -> Option<Value> {
        let a = self
            .thread
            .rows
            .values()
            .filter(|m| m.access == Access::Free && m.deleted == 0)
            .find_map(|m| m.attachment.as_ref().filter(|a| a.key == key && a.is_gif()))
            .or_else(|| self.shelf.gif(key))?;
        let name = if on {
            "addSavedAnimation"
        } else {
            "removeSavedAnimation"
        };
        Some(json!({"@type":name,"animation":{"@type":"inputFileId","id":a.file}}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model() -> Model {
        let mut m = Model::default();
        for id in [1, 2] {
            m.event(
                &json!({"@type":"updateUser","user":{"id":id,"first_name":"Анна","last_name":"","type":{"@type":"userTypeRegular"}}}),
                |_| {},
            );
            m.event(
                &json!({"@type":"updateNewChat","chat":{"id":id,"title":"Чат","type":{"@type":"chatTypePrivate","user_id":id},
                    "has_protected_content":false,
                    "positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}),
                |_| {},
            );
        }
        m.command((Command::Open { chat: 1 }, oneshot::channel().0), |_| {});
        m
    }
    fn run(m: &mut Model, cmd: Value) -> (Vec<Value>, oneshot::Receiver<Reply2>) {
        let (tx, rx) = oneshot::channel();
        let mut sent = vec![];
        m.command((serde_json::from_value(cmd).unwrap(), tx), |q| sent.push(q));
        (sent, rx)
    }
    type Reply2 = Result<(), &'static str>;
    fn ask(m: &mut Model, request: Value) -> (Vec<Value>, oneshot::Receiver<Option<Value>>) {
        let (answer, rx) = oneshot::channel();
        let request = serde_json::from_value(request).unwrap();
        let mut sent = vec![];
        m.command(
            (Command::Inspect { request, answer }, oneshot::channel().0),
            |q| sent.push(q),
        );
        (sent, rx)
    }
    fn reply(m: &mut Model, q: &Value, mut v: Value) -> Vec<Value> {
        v["@extra"] = q["@extra"].clone();
        let mut sent = vec![];
        m.event(&v, |q| sent.push(q));
        sent
    }
    fn animation(id: i64) -> Value {
        json!({"@type":"animation","duration":3,"width":320,"height":180,"mime_type":"video/mp4","file_name":"a.mp4",
            "animation":{"id":id,"size":1000},
            "thumbnail":{"format":{"@type":"thumbnailFormatMpeg4"},"width":160,"height":90,"file":{"id":id + 1000,"size":100}}})
    }

    #[test]
    fn gifs_are_found_shown_and_sent() {
        let mut m = model();
        let hunt =
            |text: &str, offset: &str| json!({"kind":"hunt","chat":1,"query":text,"offset":offset});
        let (sent, mut answer) = ask(&mut m, hunt(" кот ", ""));
        assert_eq!(sent[0]["name"], "animation_search_bot_username");
        let sent = reply(
            &mut m,
            &sent[0],
            json!({"@type":"optionValueString","value":"gif"}),
        );
        assert_eq!(
            [&sent[0]["@type"], &sent[0]["username"]],
            ["searchPublicChat", "gif"]
        );
        let sent = reply(
            &mut m,
            &sent[0],
            json!({"@type":"chat","id":77,"type":{"@type":"chatTypePrivate","user_id":77}}),
        );
        let q = &sent[0];
        assert_eq!(
            (&q["@type"], num(&q["bot_user_id"]), num(&q["chat_id"])),
            (&json!("getInlineQueryResults"), 77, 1)
        );
        assert_eq!(q["query"], "кот");
        let mut picture = animation(30);
        picture["mime_type"] = json!("image/gif");
        let result =
            |a: Value| json!({"@type":"inlineQueryResultAnimation","id":"x","animation":a});
        reply(
            &mut m,
            q,
            json!({"@type":"inlineQueryResults","inline_query_id":"5","next_offset":"50",
                "results":[result(animation(20)),{"@type":"inlineQueryResultPhoto"},result(picture)]}),
        );
        let found = answer.try_recv().unwrap().unwrap();
        assert_eq!(found["next"], "50");
        assert_eq!(found["items"].as_array().unwrap().len(), 1);
        let item = &found["items"][0];
        assert_eq!(item["small"]["kind"], "gif");
        let key = string(&item["file"]["key"]).to_owned();

        // The bot is known now, so the next part is asked for at once.
        let (sent, _) = ask(&mut m, hunt("кот", "50"));
        assert_eq!(
            [&sent[0]["@type"], &sent[0]["offset"]],
            ["getInlineQueryResults", "50"]
        );

        // Only what was shown goes out, and only to the open chat.
        let gif = |chat: i64, key: &str| json!({"kind":"gif","chat":chat,"key":key,"answer":null});
        assert!(run(&mut m, gif(1, "strange")).0.is_empty());
        assert!(run(&mut m, gif(2, &key)).0.is_empty());
        let (sent, _) = run(&mut m, gif(1, &key));
        let content = &sent[0]["input_message_content"];
        assert_eq!(content["@type"], "inputMessageAnimation");
        assert_eq!(content["animation"]["animation"]["id"], 20);
        assert_eq!(content["animation"]["width"], 320);

        let (sent, _) = run(&mut m, json!({"kind":"saveGif","key":key,"on":true}));
        assert_eq!(sent[0]["@type"], "addSavedAnimation");
        assert_eq!(sent[0]["animation"]["id"], 20);
        let (sent, _) = run(&mut m, json!({"kind":"saveGif","key":"strange","on":false}));
        assert!(sent.is_empty());
    }
    #[test]
    fn saved_gifs_and_refusals() {
        let mut m = model();
        let (sent, mut answer) = ask(&mut m, json!({"kind":"gifs"}));
        assert_eq!(sent[0]["@type"], "getSavedAnimations");
        reply(
            &mut m,
            &sent[0],
            json!({"@type":"animations","animations":[animation(20),animation(21)]}),
        );
        let page = answer.try_recv().unwrap().unwrap();
        assert_eq!(page["items"].as_array().unwrap().len(), 2);
        // The same GIF keeps its key, so it is loaded once.
        let (sent, mut again) = ask(&mut m, json!({"kind":"gifs"}));
        reply(
            &mut m,
            &sent[0],
            json!({"@type":"animations","animations":[animation(20)]}),
        );
        let next = again.try_recv().unwrap().unwrap();
        assert_eq!(
            page["items"][0]["file"]["key"],
            next["items"][0]["file"]["key"]
        );
        let (sent, mut answer) = ask(
            &mut m,
            json!({"kind":"hunt","chat":1,"query":"","offset":""}),
        );
        reply(&mut m, &sent[0], json!({"@type":"error","code":400}));
        assert!(!matches!(answer.try_recv(), Ok(Some(_))));
        // A chat that is not known, too many words.
        let (sent, _) = ask(
            &mut m,
            json!({"kind":"hunt","chat":9,"query":"","offset":""}),
        );
        assert!(sent.is_empty());
        let (sent, _) = ask(
            &mut m,
            json!({"kind":"hunt","chat":1,"query":"x".repeat(200),"offset":""}),
        );
        assert!(sent.is_empty());
    }
    #[test]
    fn what_is_heard_stays_when_another_chat_is_opened() {
        let mut m = model();
        let voice = |id: i64, more: Value| {
            let mut v = json!({"@type":"message","id":id,"chat_id":1,"can_be_saved":true,
                "content":{"@type":"messageVoiceNote","voice_note":{"duration":3,"voice":{"id":70 + id,"size":10}}}});
            for (k, x) in more.as_object().unwrap() {
                v[k] = x.clone();
            }
            json!({"@type":"updateNewMessage","message":v})
        };
        m.event(&voice(3, json!({})), |_| {});
        // One that may be heard only once is never kept.
        m.event(
            &voice(
                4,
                json!({"self_destruct_type":{"@type":"messageSelfDestructTypeImmediately"}}),
            ),
            |_| {},
        );
        let key = m.thread.rows[&3].attachment.clone().unwrap().key;
        let once = m.thread.rows[&4]
            .attachment
            .as_ref()
            .map(|a| a.key.clone())
            .unwrap_or_default();
        let (_, mut answer) = ask(&mut m, json!({"kind":"keep","keys":[key, once, "strange"]}));
        assert_eq!(answer.try_recv(), Ok(Some(json!(true))));
        assert_eq!(m.shelf.items.len(), 1);
        m.command((Command::Open { chat: 2 }, oneshot::channel().0), |_| {});
        let (sent, _) = ask(&mut m, json!({"kind":"fetch","key":key}));
        assert_eq!(
            [&sent[0]["@type"], &sent[0]["file_id"]],
            [&json!("downloadFile"), &json!(73)]
        );
        reply(
            &mut m,
            &sent[0],
            json!({"@type":"file","id":73,"local":{"is_downloading_completed":true,"path":"voice/x.ogg"}}),
        );
        assert!(m.snapshot(1).resource(&key).is_some());
    }

    #[test]
    fn gif_preview_cannot_be_sent_or_saved() {
        let mut m = model();
        let page = m.gifs_of([animation(20)].iter());
        let key = string(&page[0]["small"]["key"]);
        assert!(m.shelf.items.contains_key(key));
        assert!(m.gif_content(key).is_none());
        assert!(m.keep_gif(key, true).is_none());
    }

    #[test]
    fn kept_audio_expires_when_chat_becomes_protected() {
        for update in [
            json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":true}),
            json!({"@type":"updateChatMessageAutoDeleteTime","chat_id":1,"message_auto_delete_time":60}),
        ] {
            let mut m = model();
            m.event(&json!({"@type":"updateNewMessage","message":{
                "id":3,"chat_id":1,"can_be_saved":true,
                "content":{"@type":"messageVoiceNote","voice_note":{"duration":3,"voice":{"id":73,"size":10}}}
            }}), |_| {});
            let key = m.thread.rows[&3].attachment.clone().unwrap().key;
            ask(&mut m, json!({"kind":"keep","keys":[key]}));
            assert!(m.shelf.items.contains_key(&key));
            m.command((Command::Open { chat: 2 }, oneshot::channel().0), |_| {});
            let (fetch, _) = ask(&mut m, json!({"kind":"fetch","key":key}));
            m.event(&update, |_| {});
            reply(
                &mut m,
                &fetch[0],
                json!({"@type":"file","id":73,
                "local":{"is_downloading_completed":true,"path":"voice/x.ogg"}}),
            );
            assert!(m.snapshot(1).resource(&key).is_none());
            assert!(ask(&mut m, json!({"kind":"fetch","key":key})).0.is_empty());
        }
    }

    #[test]
    fn a_missing_archived_voice_is_never_downloaded_again() {
        let mut m = model();
        let content = json!({"@type":"messageVoiceNote","voice_note":{"voice":{"id":73}}});
        m.event(
            &json!({"@type":"updateNewMessage","message":{
                "id":3,"chat_id":1,"can_be_saved":true,"content":content
            }}),
            |_| {},
        );
        let row = m.thread.rows.get_mut(&3).unwrap();
        row.deleted = 1;
        row.attachment = Attachment::saved(&content, None);
        let voice = row.attachment.clone().unwrap();
        assert!(!voice.ready);
        ask(&mut m, json!({"kind":"keep","keys":[voice.key]}));
        assert!(ask(&mut m, json!({"kind":"fetch","key":voice.key}))
            .0
            .is_empty());
    }

    #[test]
    fn only_current_chat_starts_an_inline_search() {
        let mut m = model();
        let hunt = |chat| json!({"kind":"hunt","chat":chat,"query":"x","offset":""});
        let (sent, _) = ask(&mut m, hunt(1));
        m.command((Command::Open { chat: 2 }, oneshot::channel().0), |_| {});
        assert!(reply(&mut m, &sent[0], json!({"@type":"optionValueEmpty"})).is_empty());
        assert!(ask(&mut m, hunt(1)).0.is_empty());
    }

    #[test]
    fn only_full_picker_results_can_be_sent() {
        let mut m = model();
        let avatar = m
            .shelf
            .put(Attachment::of("gif", &json!({"id":10}), &Value::Null, "avatar.mp4").unwrap());
        assert!(m.gif_content(&avatar.key).is_none());
        assert!(m.keep_gif(&avatar.key, true).is_none());
    }

    #[test]
    fn shared_files_are_revoked_on_protection() {
        let mut m = model();
        let (sent, mut result) = ask(
            &mut m,
            json!({"kind":"shared","id":1,"filter":"gifs","from":0,"newer":0}),
        );
        reply(
            &mut m,
            &sent[0],
            json!({"@type":"foundChatMessages","messages":[{
                "chat_id":1,"id":1,"can_be_saved":true,
                "content":{"@type":"messageAnimation","animation":animation(23)}
            }]}),
        );
        let page = result.try_recv().unwrap().unwrap();
        let key = string(&page["items"][0]["file"]["key"]);
        assert!(m.shelf.items.contains_key(key));
        m.event(&json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":true}), |_| {});
        assert!(!m.shelf.items.contains_key(key));
    }

    #[test]
    fn archive_gif_does_not_reuse_a_file_number() {
        let mut m = model();
        let content = json!({"@type":"messageAnimation","animation":animation(20)});
        m.event(
            &json!({"@type":"updateNewMessage","message":{
                "id":4,"chat_id":1,"can_be_saved":true,"content":content
            }}),
            |_| {},
        );
        let row = m.thread.rows.get_mut(&4).unwrap();
        row.deleted = 1;
        row.attachment = Attachment::saved(&content, Some("Cargo.toml".into()));
        let gif = row.attachment.as_ref().unwrap();
        assert!(gif.ready);
        let key = gif.key.clone();
        assert!(m.keep_gif(&key, true).is_none());
    }
}
