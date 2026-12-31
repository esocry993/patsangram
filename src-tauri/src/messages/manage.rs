use super::*;
use people::{picture, short};

// Settings of the account and of own channels. The interface may name only these methods,
// their answers hold no files and no messages.
const GET: &[&str] = &[
    "getUserPrivacySettingRules",
    "getBlockedMessageSenders",
    "getReadDatePrivacySettings",
    "getAccountTtl",
    "getMessageStatistics",
    "getChatStatistics",
    "getStatisticalGraph",
    "getPremiumFeatures",
    "getBusinessChatLinks",
    "getBusinessConnectedBot",
    "loadQuickReplyShortcutMessages",
    "getGreetingStickers",
    "getTimeZones",
    "getChatBoostStatus",
    "getChatBoostFeatures",
    "getDefaultChatEmojiStatuses",
    "getDisallowedChatEmojiStatuses",
    "getAvailableChatBoostSlots",
    "getChatBoostLink",
    "canPostStory",
    "getCloseFriends",
    "getSuitablePersonalChats",
    "getPhoneNumberInfo",
    "getChatFolder",
    "getRecommendedChatFolders",
    "searchHashtags",
    "getChatInviteLinks",
    "getChatJoinRequests",
    "searchEmojis",
    "getNewChatPrivacySettings",
    "getArchiveChatListSettings",
    "getSavedMessagesTags",
];
const SET: &[&str] = &[
    "setUserPrivacySettingRules",
    "setMessageSenderBlockList",
    "setReadDatePrivacySettings",
    "setAccountTtl",
    "setPersonalChat",
    "setBusinessLocation",
    "setBusinessOpeningHours",
    "setBusinessStartPage",
    "setBusinessGreetingMessageSettings",
    "setBusinessAwayMessageSettings",
    "createBusinessChatLink",
    "deleteBusinessChatLink",
    "editBusinessChatLink",
    "toggleHasSponsoredMessagesEnabled",
    "setBusinessConnectedBot",
    "deleteBusinessConnectedBot",
    "sendQuickReplyShortcutMessages",
    "deleteQuickReplyShortcutMessages",
    "setQuickReplyShortcutName",
    "editQuickReplyMessage",
    "addQuickReplyShortcutMessage",
    "deleteQuickReplyShortcut",
    "boostChat",
    "setChatTitle",
    "setChatDescription",
    "setSupergroupUsername",
    "toggleSupergroupSignMessages",
    "toggleChatHasProtectedContent",
    "setPollAnswer",
    "deleteStory",
    "toggleStoryIsPostedToChatPage",
    "createStoryAlbum",
    "deleteStoryAlbum",
    "addStoryAlbumStories",
    "removeStoryAlbumStories",
    // Telegram counts a view only when it is told about it.
    "openStory",
    "closeStory",
    // Telegram tells about new stories only after their list was asked for.
    "loadActiveStories",
    "setCloseFriends",
    "createChatFolder",
    "editChatFolder",
    "deleteChatFolder",
    "reorderChatFolders",
    "toggleChatFolderTags",
    "addChatToList",
    "readChatList",
    "readAllChatMentions",
    "readAllChatReactions",
    "addChatMember",
    "addChatMembers",
    "setChatMemberStatus",
    "setChatMemberTag",
    "banChatMember",
    // The button "Start" of a bot, with what the link has told it.
    "sendBotStartMessage",
    "setChatPermissions",
    "setChatSlowModeDelay",
    "createChatInviteLink",
    "revokeChatInviteLink",
    "replacePrimaryChatInviteLink",
    "processChatJoinRequest",
    "toggleSupergroupJoinByRequest",
    "toggleSupergroupIsAllHistoryAvailable",
    "setChatMessageAutoDeleteTime",
    "setChatAvailableReactions",
    "toggleGiftIsSaved",
    // How a channel or a group looks. A background goes through Command::Wall, it holds a file.
    "setChatAccentColor",
    "setChatProfileAccentColor",
    "setChatEmojiStatus",
    "setSupergroupStickerSet",
    "setSupergroupCustomEmojiStickerSet",
    // What the subscription gives, see perks.rs.
    "recognizeSpeech",
    "rateSpeechRecognition",
    "setAccentColor",
    "setProfileAccentColor",
    "setNewChatPrivacySettings",
    "setArchiveChatListSettings",
    "setSavedMessagesTagLabel",
    "activateStoryStealthMode",
];
fn named(list: &[&str], name: &str, mut args: Value) -> Option<Value> {
    if !list.contains(&name) || !args.is_object() {
        return None;
    }
    args["@type"] = json!(name);
    Some(args)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewPoll {
    question: String,
    options: Vec<String>,
    anonymous: bool,
    multiple: bool,
    // The number of the right answer makes it a quiz.
    right: Option<usize>,
}
impl NewPoll {
    pub(super) fn content(&self) -> Option<Value> {
        let text = |s: &str| json!({"@type":"formattedText","text":s.trim(),"entities":[]});
        let fits = |s: &String, limit| !s.trim().is_empty() && short(s, limit);
        if !fits(&self.question, 255)
            || !(1..=12).contains(&self.options.len())
            || !self.options.iter().all(|o| fits(o, 100))
            || self.right.is_some_and(|i| i >= self.options.len())
        {
            return None;
        }
        let kind = match self.right {
            Some(i) => {
                json!({"@type":"inputPollTypeQuiz","correct_option_ids":[i],"explanation":text("")})
            }
            None => json!({"@type":"inputPollTypeRegular","allow_adding_options":false}),
        };
        let options: Vec<_> = self
            .options
            .iter()
            .map(|o| json!({"@type":"inputPollOption","text":text(o)}))
            .collect();
        Some(
            json!({"@type":"inputMessagePoll","question":text(&self.question),"options":options,"description":text(""),
            "is_anonymous":self.anonymous,"allows_multiple_answers":self.multiple && self.right.is_none(),
            "allows_revoting":self.right.is_none(),"members_only":false,"country_codes":[],"shuffle_options":false,
            "hide_results_until_closes":false,"type":kind,"open_period":0,"close_date":0,"is_closed":false}),
        )
    }
}
// Who will see an own story.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Who {
    #[default]
    All,
    Contacts,
    Close,
    Chosen,
}
impl Who {
    fn rule(self, people: &[i64]) -> Value {
        match self {
            Who::All => json!({"@type":"storyPrivacySettingsEveryone","except_user_ids":people}),
            Who::Contacts => {
                json!({"@type":"storyPrivacySettingsContacts","except_user_ids":people})
            }
            Who::Close => json!({"@type":"storyPrivacySettingsCloseFriends"}),
            Who::Chosen => json!({"@type":"storyPrivacySettingsSelectedUsers","user_ids":people}),
        }
    }
}
// A poll in a message, as the interface draws it.
pub(super) fn poll(c: &Value) -> Option<Value> {
    if kind(c) != "messagePoll" {
        return None;
    }
    let p = &c["poll"];
    let quiz = kind(&p["type"]) == "pollTypeQuiz";
    let right: Vec<i64> = list(&p["type"]["correct_option_ids"])
        .iter()
        .map(num)
        .collect();
    let options: Vec<_> = list(&p["options"])
        .iter()
        .enumerate()
        .map(|(i, o)| {
            json!({"text":o["text"]["text"],"votes":o["voter_count"],"percent":o["vote_percentage"],
            "chosen":o["is_chosen"]==true,"busy":o["is_being_chosen"]==true,"right":right.contains(&(i as i64))})
        })
        .collect();
    Some(
        json!({"question":p["question"]["text"],"options":options,"total":num(&p["total_voter_count"]),
        "anonymous":p["is_anonymous"]==true,"multiple":p["allows_multiple_answers"]==true,"quiz":quiz,
        "again":p["allows_revoting"]==true,"closed":p["is_closed"]==true,"seen":p["can_see_results"]==true,
        "note":string(&p["type"]["explanation"]["text"])}),
    )
}

impl Model {
    pub(super) fn read(&self, name: &str, args: Value) -> Option<Query> {
        let step = match name {
            "getBusinessConnectedBot" => Step::ConnectedBot,
            "getGreetingStickers" => Step::Stickers,
            "getSavedMessagesTags" => Step::Message,
            "loadQuickReplyShortcutMessages" => Step::ReplyMessages(args["shortcut_id"].as_i64()?),
            "businessBot" => {
                let request = if let Some(id) = args["id"].as_i64() {
                    (json!({"@type":"getUser","user_id":id}), Step::BusinessUser)
                } else {
                    (
                        json!({"@type":"searchPublicChat","username":args["username"].as_str()?}),
                        Step::BusinessSearch,
                    )
                };
                return Some(Query::Ask(request.0, request.1));
            }
            _ => Step::Plain,
        };
        Some(Query::Ask(named(GET, name, args)?, step))
    }
    // Changes that Telegram answers only with success or a refusal.
    pub(super) fn manage(&mut self, cmd: Command) -> Option<Value> {
        let input = |path: String| json!({"@type":"inputFileLocal","path":path});
        Some(match cmd {
            Command::Set { name, args } => {
                let chat = &args["chat_id"];
                // 0 takes the channel away from the own profile.
                let none = name == "setPersonalChat" && num(chat) == 0;
                if chat.is_number() && !none && !self.dialogs.items.contains_key(&num(chat)) {
                    return None;
                }
                // The generic setter must enforce the same checks as Style and Wall.
                match name.as_str() {
                    "addQuickReplyShortcutMessage" | "editQuickReplyMessage"
                        if kind(&args["input_message_content"]) != "inputMessageText" =>
                    {
                        return None
                    }
                    "setBusinessStartPage" => {
                        let sticker = &args["start_page"]["sticker"];
                        if !sticker.is_null()
                            && (kind(sticker) != "inputFileId"
                                || !self.stickers.contains_key(&num(&sticker["id"])))
                        {
                            return None;
                        }
                    }
                    "sendQuickReplyShortcutMessages" => {
                        let d = self.dialogs.items.get(&chat.as_i64()?)?;
                        if chat.as_i64()? != self.thread.chat
                            || d.kind != "user"
                            || d.saved
                            || self.dialogs.status(d.peer).kind == "bot"
                        {
                            return None;
                        }
                    }
                    "setChatAccentColor" | "setChatProfileAccentColor" | "setChatEmojiStatus" => {
                        let id = chat.as_i64()?;
                        if !self.dialogs.can_style(id)
                            || name == "setChatAccentColor"
                                && self.dialogs.items.get(&id)?.kind != "channel"
                        {
                            return None;
                        }
                    }
                    "setSupergroupStickerSet" | "setSupergroupCustomEmojiStickerSet" => {
                        let group = args["supergroup_id"].as_i64()?;
                        if group <= 0
                            || !self.dialogs.items.iter().any(|(&id, d)| {
                                d.peer == group && d.kind == "group" && self.dialogs.can_style(id)
                            })
                        {
                            return None;
                        }
                    }
                    _ => {}
                }
                named(SET, &name, args)?
            }
            Command::SellGift { id, stars }
                if stars > 0 && self.own_gift(&id)?.price() == stars =>
            {
                json!({"@type":"sellGift","received_gift_id":id})
            }
            Command::DropGift { id } if self.own_gift(&id)?.drop => {
                json!({"@type":"deleteGift","received_gift_id":id})
            }
            Command::ChatPhoto { chat, image } if self.dialogs.rights(chat).info => {
                let photo = match image {
                    Some(image) => {
                        let path = self.hold(picture(&image)?)?;
                        json!({"@type":"inputChatPhotoStatic","photo":input(path)})
                    }
                    None => Value::Null,
                };
                json!({"@type":"setChatPhoto","chat_id":chat,"photo":photo})
            }
            Command::Story {
                chat,
                image,
                caption,
                hours,
                keep,
                who,
                people,
            } if self.dialogs.rights(chat).story
                // A story for nobody would be a mistake, and a stranger is one as well.
                && !(people.is_empty() && matches!(who, Who::Chosen))
                && people.len() <= 1000
                && people.iter().all(|id| self.dialogs.users.contains_key(id))
                && [6, 12, 24, 48].contains(&hours)
                && short(&caption, 2048) =>
            {
                let path = self.hold(picture(&image)?)?;
                json!({"@type":"postStory","chat_id":chat,"content":{"@type":"inputStoryContentPhoto","photo":input(path),"added_sticker_file_ids":[]},
                    "caption":{"@type":"formattedText","text":caption.trim(),"entities":[]},
                    "privacy_settings":who.rule(&people),
                    "album_ids":[],"active_period":hours * 3600,"is_posted_to_chat_page":keep,"protect_content":false})
            }
            _ => return None,
        })
    }
    // What the menu of a chat can offer.
    pub(super) fn tools(&self, chat: i64) -> Option<Query> {
        let d = self.dialogs.items.get(&chat)?;
        if chat < -1_000_000_000_000 {
            return Some(Query::Ask(
                json!({"@type":"getSupergroupFullInfo","supergroup_id":d.peer}),
                Step::Tools(chat),
            ));
        }
        // A small group keeps its description and its members apart as well.
        if chat < 0 && d.kind == "group" {
            return Some(Query::Ask(
                json!({"@type":"getBasicGroupFullInfo","basic_group_id":d.peer}),
                Step::Tools(chat),
            ));
        }
        Some(Query::Ready(self.toolbox(chat, &Value::Null)?))
    }
    fn toolbox(&self, chat: i64, full: &Value) -> Option<Value> {
        let d = self.dialogs.items.get(&chat)?;
        let r = self.dialogs.rights(chat);
        let big = chat < -1_000_000_000_000;
        // A direct chat of a channel leads back to the channel, which is of no use here.
        let given = |set: &Value| string(set).trim_start_matches('0').to_owned();
        let direct = if d.channel {
            num(&full["direct_messages_chat_id"])
        } else {
            0
        };
        Some(
            json!({"me":self.dialogs.me(),"info":r.info,"restrict":r.restrict,"invite":r.invite,"promote":r.promote,"permissions":d.permissions,"ttl":d.ttl,
            "slow":num(&full["slow_mode_delay"]),"old":full["is_all_history_available"] == true,"story":big && r.story,"stories":big && r.stories,"owner":r.owner,"boost":big && !r.direct,
            "group":big.then_some(d.peer),"poll":self.dialogs.writable(chat) && !r.direct && (d.kind != "user" || d.saved || self.dialogs.status(chat).kind == "bot"),
            "discussion":num(&full["linked_chat_id"]),"direct":direct,"export":!d.protected && d.ttl == 0,
            "stats":full["can_get_statistics"] == true,"protected":d.protected,"sign":r.sign,"clear":d.erase.0 || d.erase.1,"revoke":d.erase.1,
            "reactions":self.dialogs.reactions(d),
            // The sets that a group gives to its members.
            "stickers":given(&full["sticker_set_id"]),"symbols":given(&full["custom_emoji_sticker_set_id"]),
            "title":d.title,"avatar":d.avatar,"username":r.username,"about":string(&full["description"]),
            "link":string(&full["invite_link"]["invite_link"]),"admins":num(&full["administrator_count"]),
            "members":num(&full["member_count"]).max(list(&full["members"]).len() as i64)}),
        )
    }
    pub(super) fn managed(&mut self, step: Step, v: &Value) -> Option<Query> {
        if kind(v) == "error" {
            return None;
        }
        Some(Query::Ready(match step {
            Step::Plain => v.clone(),
            Step::Tools(chat) => self.toolbox(chat, v)?,
            Step::Forwards => self.forwards(v),
            Step::Posts => list(&v["messages"])
                .iter()
                .filter(|m| m.is_object())
                .map(|m| json!({"id":m["id"],"date":m["date"],"text":body(&m["content"]),"out":m["is_outgoing"],"mini":self.seen(m),"sender":self.dialogs.name(&m["sender_id"])}))
                .collect(),
            Step::Replies => self.replies.values().cloned().collect(),
            Step::Albums => list(&v["albums"])
                .iter()
                .map(|a| json!({"id":a["id"],"name":a["name"]}))
                .collect(),
            Step::Live {
                chat,
                mut rest,
                mut items,
                mut read,
            } => {
                if kind(v) == "chatActiveStories" {
                    read = num(&v["max_read_story_id"]);
                    let all = list(&v["stories"]).iter().rev();
                    rest = all
                        .filter(|s| s["is_live"] != true)
                        .map(|s| num(&s["story_id"]))
                        .take(40)
                        .collect();
                } else {
                    items.extend(self.story(v));
                }
                // One after another, the oldest first.
                if let Some(id) = rest.pop() {
                    return Some(Query::Ask(
                        json!({"@type":"getStory","story_poster_chat_id":chat,"story_id":id,"only_local":false}),
                        Step::Live {
                            chat,
                            rest,
                            items,
                            read,
                        },
                    ));
                }
                json!({"items":items,"read":read})
            }
            Step::Stories(from) => {
                let items: Vec<_> = list(&v["stories"])
                    .iter()
                    .filter_map(|s| self.story(s))
                    .collect();
                let last = list(&v["stories"]).last();
                // An album is counted from its beginning, the rest goes on after a story.
                let next = match from {
                    Some(at) => last.map_or(0, |_| at + list(&v["stories"]).len() as i64),
                    None => last.map_or(0, |s| num(&s["id"])),
                };
                json!({"items":items,"total":v["total_count"],"next":next})
            }
            _ => return None,
        }))
    }
    // An old story looks like a message with a photo or a video.
    fn story(&mut self, s: &Value) -> Option<Value> {
        let c = match kind(&s["content"]) {
            "storyContentPhoto" => json!({"@type":"messagePhoto","photo":s["content"]["photo"]}),
            "storyContentVideo" => json!({"@type":"messageVideo","video":film(&s["content"])}),
            _ => return None,
        };
        let mut file = Attachment::parse(&c)?;
        // Its author does not want it to be saved.
        file.locked = s["can_be_forwarded"] == false && s["can_be_deleted"] != true;
        let file = self.shelf.put(file);
        let thumb = people::small(&c).map(|a| self.shelf.put(a));
        Some(
            json!({"id":s["id"],"date":s["date"],"out":true,"sender":"","file":file,"thumb":thumb.map(|t| t.key),
            "text":string(&s["caption"]["text"]),"caption":string(&s["caption"]["text"]),"links":[],"views":num(&s["interaction_info"]["view_count"]),"kept":s["is_posted_to_chat_page"],
            "album":s["can_be_added_to_album"]==true,"albums":s["album_ids"],"toggle":s["can_toggle_is_posted_to_chat_page"]==true,"erase":s["can_be_deleted"]==true}),
        )
    }
    // Who shared a post where everybody can see it.
    fn forwards(&self, v: &Value) -> Value {
        let items: Vec<_> = list(&v["forwards"])
            .iter()
            .filter_map(|f| {
                let story = kind(f) == "publicForwardStory";
                let m = &f[if story { "story" } else { "message" }];
                let chat = num(&m[if story { "poster_chat_id" } else { "chat_id" }]);
                let who = self.names(&[chat]);
                let who = list(&who).first()?;
                Some(json!({"chat":chat,"id":if story {0} else {num(&m["id"])},"story":story,"title":who["title"],"avatar":who["avatar"],
                    "date":m["date"],"views":num(&m["interaction_info"]["view_count"])}))
            })
            .collect();
        json!({"items":items,"total":v["total_count"],"next":v["next_offset"]})
    }
    pub(super) fn names(&self, ids: &[i64]) -> Value {
        ids.iter()
            .filter_map(|&id| {
                if id > 0 {
                    return self.dialogs.person(id);
                }
                let d = self.dialogs.dialog(id)?;
                Some(json!({"id":id,"title":d.title,"avatar":d.avatar,"emoji":d.emoji,"premium":false,"username":self.dialogs.rights(id).username,"status":self.dialogs.status(id)}))
            })
            .collect()
    }
    // Ready answers of a business account arrive as updates.
    pub(super) fn reply_event(&mut self, v: &Value) {
        let message = |m: &Value| {
            let c = &m["content"];
            json!({"id":m["id"],"text":body(c),"plain":kind(c)=="messageText",
                "editable":m["can_be_edited"]==true && kind(c)=="messageText",
                "entities":c["text"]["entities"], "pending":m["sending_state"].is_object()})
        };
        match kind(v) {
            "updateQuickReplyShortcutMessages" => {
                self.reply_messages.insert(
                    num(&v["shortcut_id"]),
                    list(&v["messages"]).iter().map(message).collect(),
                );
            }
            "updateQuickReplyShortcut" => {
                let s = &v["shortcut"];
                self.replies.insert(
                    num(&s["id"]),
                    json!({"id":s["id"],"name":s["name"],"text":body(&s["first_message"]["content"]),"count":s["message_count"],"first":message(&s["first_message"])}),
                );
            }
            "updateQuickReplyShortcutDeleted" => {
                self.replies.remove(&num(&v["shortcut_id"]));
                self.reply_messages.remove(&num(&v["shortcut_id"]));
            }
            _ => {}
        }
    }
}

#[test]
fn business_bot_lookup_checks_the_user_type_and_handles_no_connection() {
    let mut m = Model::default();
    let Some(Query::Ask(query, step)) = m.read("businessBot", json!({"username":"example_bot"}))
    else {
        panic!()
    };
    assert_eq!(query["@type"], "searchPublicChat");
    let Some(Query::Ask(user, _)) = m.inspected(
        step,
        &json!({"@type":"chat","type":{"@type":"chatTypePrivate","user_id":77}}),
    ) else {
        panic!()
    };
    assert_eq!(user["user_id"], 77);
    for (kind, supported, allowed) in [
        ("userTypeRegular", true, false),
        ("userTypeBot", false, false),
        ("userTypeBot", true, true),
    ] {
        let Some(Query::Ready(found))=m.inspected(Step::BusinessUser,&json!({"@type":"user","id":77,"type":{"@type":kind,"can_connect_to_business":supported}})) else {panic!()};
        assert_eq!(found["allowed"], allowed);
    }
    let error = |code: i64| json!({"@type":"error","code":code});
    assert!(matches!(
        m.inspected(Step::ConnectedBot, &error(404)),
        Some(Query::Ready(_))
    ));
    assert!(m.inspected(Step::ConnectedBot, &error(500)).is_none());
}

#[test]
fn business_replies_are_sent_only_in_the_open_private_chat() {
    let mut m = Model::default();
    let send = || Command::Set {
        name: "sendQuickReplyShortcutMessages".into(),
        args: json!({"chat_id":5,"shortcut_id":1}),
    };
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":5,"title":"Тест","type":{"@type":"chatTypePrivate","user_id":5}}}));
    assert!(m.manage(send()).is_none());
    m.thread.chat = 5;
    assert!(m.manage(send()).is_some());
    m.dialogs.update(&json!({"@type":"updateUser","user":{"id":5,"first_name":"Тест","type":{"@type":"userTypeBot"}}}));
    assert!(m.manage(send()).is_none());
}

#[test]
fn business_replies_keep_text_and_media_separate() {
    let mut m = Model::default();
    let text = json!({"id":3,"can_be_edited":true,"content":{"@type":"messageText","text":{"text":"Тест","entities":[]}}});
    let media = json!({"id":4,"can_be_edited":true,"content":{"@type":"messagePhoto","photo":{"path":"private"}}});
    let shortcut = json!({"@type":"updateQuickReplyShortcut","shortcut":{"name":"test","id":5,"message_count":2,"first_message":text}});
    m.reply_event(&shortcut);
    m.reply_event(&json!({"@type":"updateQuickReplyShortcutMessages","shortcut_id":5,"messages":[text,media]}));
    m.reply_event(&shortcut);
    let Some(Query::Ready(rows)) = m.inspected(Step::ReplyMessages(5), &json!({"@type":"ok"}))
    else {
        panic!()
    };
    assert_eq!(m.replies[&5]["first"], rows[0]);
    assert_eq!(rows[0]["editable"], true);
    assert_eq!(rows[1]["editable"], false);
    assert!(!rows.to_string().contains("private"));
    m.reply_event(&json!({"@type":"updateQuickReplyShortcutDeleted","shortcut_id":5}));
    assert!(m.replies.is_empty() && m.reply_messages.is_empty());
}
#[test]
fn only_listed_methods_are_called() {
    let mut m = Model::default();
    assert!(m.read("getPremiumFeatures", json!({})).is_some());
    for name in ["deleteAccount", "setPersonalChat", "getMe"] {
        assert!(m.read(name, json!({})).is_none());
    }
    let mut set = |name: &str, args: Value| {
        m.manage(Command::Set {
            name: name.into(),
            args,
        })
    };
    assert!(set("deleteAccount", json!({})).is_none());
    assert!(set("logOut", json!({})).is_none());
    assert!(set(
        "setBusinessStartPage",
        json!({"start_page":{"sticker":{"@type":"inputFileLocal","path":"not-allowed"}}})
    )
    .is_none());
    assert!(set(
        "editQuickReplyMessage",
        json!({"input_message_content":{"@type":"inputMessagePhoto"}})
    )
    .is_none());
    assert!(set(
        "sendQuickReplyShortcutMessages",
        json!({"chat_id":123,"shortcut_id":1})
    )
    .is_none());
    // The name of the method cannot be replaced from inside, a chat has to be known.
    let q = set(
        "setPersonalChat",
        json!({"chat_id":0,"@type":"deleteAccount"}),
    );
    assert_eq!(q.unwrap()["@type"], "setPersonalChat");
    assert!(set("setPersonalChat", json!({"chat_id":-5})).is_none());
}
#[test]
fn tools_follow_the_rights_in_a_channel() {
    let mut m = Model::default();
    let chat = -1_000_000_000_044i64;
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":chat,"title":"Канал","can_be_deleted_for_all_users":true,"has_protected_content":false,
        "type":{"@type":"chatTypeSupergroup","supergroup_id":44,"is_channel":true},"positions":[{"list":{"@type":"chatListMain"},"order":"8"}]}}));
    let status = |s: Value| json!({"@type":"updateSupergroup","supergroup":{"id":44,"is_channel":true,"sign_messages":true,"status":s}});
    let full = json!({"@type":"supergroupFullInfo","linked_chat_id":-7,"direct_messages_chat_id":-9,"description":"О канале","administrator_count":2});
    m.dialogs.update(&status(
        json!({"@type":"chatMemberStatusCreator","is_member":true}),
    ));
    let own = m.toolbox(chat, &full).unwrap();
    for name in [
        "info", "story", "stories", "owner", "poll", "export", "clear", "sign",
    ] {
        assert_eq!(own[name], true, "{name}");
    }
    assert_eq!((num(&own["discussion"]), num(&own["direct"])), (-7, -9));
    m.dialogs
        .update(&status(json!({"@type":"chatMemberStatusMember"})));
    let seen = m.toolbox(chat, &full).unwrap();
    for name in ["info", "story", "stories", "owner", "poll"] {
        assert_eq!(seen[name], false, "{name}");
    }
    m.dialogs
        .update(&json!({"@type":"updateActiveEmojiReactions","emojis":["👍","🔥"]}));
    m.dialogs.update(&json!({"@type":"updateChatAvailableReactions","chat_id":chat,"available_reactions":{"@type":"chatAvailableReactionsSome","max_reaction_count":3,
        "reactions":[{"@type":"reactionTypeEmoji","emoji":"🔥"},{"@type":"reactionTypeCustomEmoji","custom_emoji_id":"5"}]}}));
    let full = json!({"sticker_set_id":"0","custom_emoji_sticker_set_id":"70"});
    let seen = m.toolbox(chat, &full).unwrap();
    assert_eq!(
        seen["reactions"],
        json!({"all":false,"emoji":["🔥"],"custom":["5"],"limit":3,"known":["👍","🔥"]})
    );
    assert_eq!(
        (&seen["stickers"], &seen["symbols"]),
        (&json!(""), &json!("70"))
    );
    // A subscriber cannot change anything even by asking directly.
    let photo = Command::ChatPhoto { chat, image: None };
    assert!(m.manage(photo).is_none());
}
#[test]
fn a_small_group_shows_what_is_written_about_it() {
    let mut m = Model::default();
    m.dialogs.update(
        &json!({"@type":"updateNewChat","chat":{"id":-7,"title":"Поход",
        "type":{"@type":"chatTypeBasicGroup","basic_group_id":7},"positions":[]}}),
    );
    let Some(Query::Ask(ask, step)) = m.tools(-7) else {
        panic!("the group was not asked")
    };
    assert_eq!(
        (string(&ask["@type"]), num(&ask["basic_group_id"])),
        ("getBasicGroupFullInfo", 7)
    );
    let full = json!({"@type":"basicGroupFullInfo","description":"В горы","members":[{},{}]});
    let Some(Query::Ready(seen)) = m.managed(step, &full) else {
        panic!("no answer")
    };
    assert_eq!(
        (string(&seen["about"]), num(&seen["members"])),
        ("В горы", 2)
    );
}
#[test]
fn only_an_administrator_changes_how_a_channel_looks() {
    let mut m = Model::default();
    let chat = -1_000_000_000_044i64;
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":chat,"title":"Канал",
        "type":{"@type":"chatTypeSupergroup","supergroup_id":44,"is_channel":true},"positions":[]}}));
    m.dialogs.update(
        &json!({"@type":"updateNewChat","chat":{"id":-7,"title":"Группа",
        "type":{"@type":"chatTypeBasicGroup","basic_group_id":7},"positions":[]}}),
    );
    m.dialogs.update(&json!({"@type":"updateBasicGroup","basic_group":{"id":7,"status":{"@type":"chatMemberStatusCreator","is_member":true}}}));
    m.dialogs.update(&json!({"@type":"updateEmojiChatThemes","chat_themes":[{"name":"🐥","dark_settings":{"background":{"type":{"@type":"backgroundTypeFill"}}}}]}));
    let status = |s: &str| json!({"@type":"updateSupergroup","supergroup":{"id":44,"is_channel":true,"status":{"@type":s,"is_member":true}}});
    let wall = |chat: i64, theme: Option<&str>| {
        let wall = json!({"kind":"wall","chat":chat,"image":null,"theme":theme,"blur":false,"dim":0,"both":false});
        serde_json::from_value::<Command>(wall).unwrap()
    };
    let style = |m: &mut Model, chat| m.people_query(Inspect::Style { chat }).is_some();
    m.dialogs.update(&status("chatMemberStatusMember"));
    assert!(m.request(wall(chat, Some("🐥"))).is_none() && !style(&mut m, chat));
    let change = |name: &str, args| Command::Set {
        name: name.into(),
        args,
    };
    let profile = || {
        change(
            "setChatProfileAccentColor",
            json!({"chat_id":chat,"profile_accent_color_id":-1}),
        )
    };
    assert!(m.manage(profile()).is_none());
    m.dialogs.update(&status("chatMemberStatusCreator"));
    assert!(m.manage(profile()).is_some());
    assert!(m
        .manage(change(
            "setSupergroupStickerSet",
            json!({"supergroup_id":44,"sticker_set_id":"7"})
        ))
        .is_none());
    assert!(style(&mut m, chat));
    let q = m.request(wall(chat, Some("🐥"))).unwrap();
    assert_eq!(q["type"]["theme_name"], "🐥");
    assert_eq!(
        (&q["only_for_self"], &q["background"]),
        (&json!(false), &Value::Null)
    );
    // Only a theme that Telegram has told about.
    assert!(m.request(wall(chat, Some("🏠"))).is_none());
    assert_eq!(
        m.request(wall(chat, None)).unwrap()["@type"],
        "deleteChatBackground"
    );
    // A small group has neither colours nor a background.
    assert!(m.request(wall(-7, None)).is_none() && !style(&mut m, -7));
    let group = -1_000_000_000_045i64;
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":group,"title":"Клуб",
        "type":{"@type":"chatTypeSupergroup","supergroup_id":45,"is_channel":false},"positions":[]}}));
    m.dialogs.update(
        &json!({"@type":"updateSupergroup","supergroup":{"id":45,"is_channel":false,
        "status":{"@type":"chatMemberStatusAdministrator","rights":{"can_change_info":true}}}}),
    );
    assert!(m
        .manage(change(
            "setChatAccentColor",
            json!({"chat_id":group,"accent_color_id":2})
        ))
        .is_none());
    assert!(m
        .manage(change(
            "setSupergroupStickerSet",
            json!({"supergroup_id":45,"sticker_set_id":"7"})
        ))
        .is_some());
    assert!(m
        .manage(change(
            "setSupergroupCustomEmojiStickerSet",
            json!({"supergroup_id":45,"custom_emoji_sticker_set_id":"8"})
        ))
        .is_some());
    // A file never goes through the list of methods.
    assert!(m
        .manage(Command::Set {
            name: "setChatBackground".into(),
            args: json!({"chat_id":chat}),
        })
        .is_none());
    let refused = json!({"@type":"error","code":400,"message":"BOOSTS_REQUIRED"});
    assert_eq!(people::reason(&refused), "boosts");
}
#[test]
fn own_stories_and_public_shares() {
    let mut m = Model::default();
    m.dialogs.own(7);
    assert!(m.dialogs.rights(7).story && !m.dialogs.rights(8).story && !m.dialogs.rights(7).info);
    assert_eq!(
        Who::Close.rule(&[5])["@type"],
        "storyPrivacySettingsCloseFriends"
    );
    assert_eq!(Who::Contacts.rule(&[5])["except_user_ids"], json!([5]));
    let chosen = Who::Chosen.rule(&[5]);
    assert_eq!(chosen["@type"], "storyPrivacySettingsSelectedUsers");
    assert_eq!(chosen["user_ids"], json!([5]));
    let post = |who: &str, people: Value| {
        serde_json::from_value::<Command>(json!({"kind":"story","chat":7,"who":who,"people":people,
            "image":"","caption":"","hours":24,"keep":false}))
        .unwrap()
    };
    // Nobody is chosen, or somebody unknown.
    assert!(m.manage(post("chosen", json!([]))).is_none());
    assert!(m.manage(post("all", json!([404]))).is_none());
    // The ring around the own picture: two stories, one of them was seen.
    let mut ring = |chat: i64, read: i64, ids: &[i64]| {
        let stories: Vec<_> = ids
            .iter()
            .map(|id| json!({"story_id":id,"is_live":false}))
            .collect();
        m.dialogs.update(&json!({"@type":"updateChatActiveStories","active_stories":{"chat_id":chat,"max_read_story_id":read,"stories":stories}}))
    };
    assert!(ring(7, 3, &[3, 4]) && !ring(7, 3, &[3, 4]) && !ring(8, 0, &[1]));
    assert_eq!(m.dialogs.live, [2, 1]);
    m.dialogs.update(&json!({"@type":"updateChatActiveStories","active_stories":{"chat_id":7,"max_read_story_id":4,"stories":[]}}));
    assert_eq!(m.dialogs.live, [0, 0]);
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":-1_000_000_000_050i64,"title":"Сосед","type":{"@type":"chatTypeSupergroup","supergroup_id":50,"is_channel":true},"positions":[]}}));
    let v = json!({"@type":"publicForwards","total_count":2,"next_offset":"more","forwards":[
        {"@type":"publicForwardMessage","message":{"id":31,"chat_id":-1_000_000_000_050i64,"date":5,"interaction_info":{"view_count":12}}},
        {"@type":"publicForwardStory","story":{"id":3,"poster_chat_id":-1_000_000_000_050i64,"date":6}}]});
    let shown = m.forwards(&v);
    assert_eq!(
        (&shown["total"], &shown["next"]),
        (&json!(2), &json!("more"))
    );
    assert_eq!(
        (
            &shown["items"][0]["title"],
            &shown["items"][0]["id"],
            &shown["items"][0]["views"]
        ),
        (&json!("Сосед"), &json!(31), &json!(12))
    );
    assert_eq!(shown["items"][1]["story"], true);
}
#[test]
fn polls_are_made_and_shown() {
    let new = |options: &[&str], right| NewPoll {
        question: "Куда идём?".into(),
        options: options.iter().map(|s| s.to_string()).collect(),
        anonymous: true,
        multiple: true,
        right,
    };
    let c = new(&["Горы", "Море"], None).content().unwrap();
    assert_eq!(c["options"][1]["text"]["text"], "Море");
    assert_eq!(c["allows_multiple_answers"], true);
    let quiz = new(&["Горы", "Море"], Some(1)).content().unwrap();
    assert_eq!(quiz["type"]["correct_option_ids"], json!([1]));
    assert_eq!(quiz["allows_multiple_answers"], false);
    assert!(new(&["Горы", " "], None).content().is_none());
    assert!(new(&["Горы"], Some(1)).content().is_none());
    let shown = poll(&json!({"@type":"messagePoll","poll":{"question":{"text":"Куда?"},"total_voter_count":3,"is_anonymous":true,
        "options":[{"text":{"text":"Горы"},"voter_count":2,"vote_percentage":67,"is_chosen":true},{"text":{"text":"Море"},"voter_count":1,"vote_percentage":33}],
        "type":{"@type":"pollTypeQuiz","correct_option_ids":[1]}}})).unwrap();
    assert_eq!(shown["options"][0]["chosen"], true);
    assert_eq!(shown["options"][1]["right"], true);
    assert!(poll(&json!({"@type":"messageText"})).is_none());
}
#[test]
fn the_page_is_understood() {
    let command = |v: Value| serde_json::from_value::<Command>(v).is_ok();
    assert!(command(json!({"kind":"set","name":"boostChat","args":{}})));
    assert!(command(json!({"kind":"chatPhoto","chat":1,"image":null})));
    assert!(command(
        json!({"kind":"story","chat":1,"image":"","caption":"","hours":24,"keep":false})
    ));
    assert!(command(
        json!({"kind":"poll","chat":1,"poll":{"question":"","options":[],"anonymous":true,"multiple":false,"right":null}})
    ));
    assert!(command(json!({"kind":"visit","chat":-5})));
    assert!(command(
        json!({"kind":"dialog","chat":1,"action":{"kind":"clear","revoke":true}})
    ));
    let inspect = |v: Value| serde_json::from_value::<super::Inspect>(v).is_ok();
    assert!(inspect(
        json!({"kind":"get","name":"getPremiumFeatures","args":{}})
    ));
    assert!(inspect(json!({"kind":"tools","chat":1})));
    assert!(inspect(json!({"kind":"names","ids":[1,-2]})));
    assert!(inspect(json!({"kind":"replies"})));
    assert!(inspect(json!({"kind":"cover","id":"9"})));
    assert!(inspect(json!({"kind":"posts","chat":1,"ids":[2]})));
    assert!(inspect(json!({"kind":"art","key":"0"})));
    assert!(inspect(
        json!({"kind":"forwards","chat":1,"id":2,"offset":""})
    ));
    assert!(command(
        json!({"kind":"story","chat":1,"who":"chosen","people":[1],"image":"","caption":"","hours":24,"keep":false})
    ));
    assert!(command(
        json!({"kind":"act","chat":1,"id":2,"action":{"kind":"react","emoji":"","custom":"5","remove":false}})
    ));
    assert!(inspect(json!({"kind":"stories","chat":1,"from":0})));
    assert!(inspect(
        json!({"kind":"stories","chat":1,"from":0,"page":true,"limit":1})
    ));
    assert!(inspect(json!({"kind":"albums","chat":1})));
    assert!(inspect(json!({"kind":"live","chat":1})));
    assert!(inspect(json!({"kind":"songs","id":1,"from":0})));
    assert!(inspect(json!({"kind":"commands","id":1})));
    assert!(inspect(
        json!({"kind":"press","chat":1,"id":2,"row":0,"column":0})
    ));
    assert!(command(json!({"kind":"press","chat":1,"row":0,"column":0})));
    assert!(command(json!({"kind":"unkey","chat":1})));
    assert!(command(json!({"kind":"song","key":"0","on":true})));
    assert!(inspect(json!({"kind":"peek","chat":1,"from":0,"ticket":1})));
    assert!(inspect(json!({"kind":"fetch","key":"0"})));
}

// Stories are encoded with HEVC. Windows shows no picture of it without a paid extension,
// so the version with H.264 is taken there, with the preview of the first one.
fn film(content: &Value) -> Value {
    let mut video = content["video"].clone();
    let plain = &content["alternative_video"];
    if cfg!(not(target_os = "ios")) && num(&plain["video"]["id"]) > 0 {
        for part in ["video", "width", "height"] {
            video[part] = plain[part].clone();
        }
    }
    video
}
#[cfg(test)]
#[test]
fn a_story_is_taken_in_a_format_that_windows_shows() {
    let mut content = json!({"video":{"duration":28.4,"width":1080,"height":1920,"minithumbnail":{"data":"AAAA"},"video":{"id":5}}});
    assert_eq!(film(&content), content["video"]);
    content["alternative_video"] =
        json!({"duration":28.4,"width":720,"height":1280,"video":{"id":6}});
    let taken = film(&content);
    assert_eq!(
        [&taken["video"]["id"], &taken["width"], &taken["duration"]],
        [&json!(6), &json!(720), &json!(28.4)]
    );
    assert_eq!(taken["minithumbnail"]["data"], "AAAA");
}
