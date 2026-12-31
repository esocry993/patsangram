use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io::Write;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum DialogAction {
    Pin {
        on: bool,
        #[serde(default)]
        folder: Option<i64>,
    },
    // To the archive or back to the main list.
    Archive {
        on: bool,
    },
    // Seconds, 0 turns the sound on.
    Mute {
        seconds: i64,
    },
    Read {
        on: bool,
    },
    Clear {
        revoke: bool,
    },
    Delete {
        revoke: bool,
    },
    Leave,
    Join,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Account {
    Name { first: String, last: String },
    Username { name: String },
    Bio { text: String },
    // A square JPEG prepared by the interface.
    Photo { image: String },
    // A square MP4 without sound, prepared by the interface too.
    Film { video: String },
    Unphoto { id: String },
    Status { emoji: Option<String> },
    // All zeros remove the birthday, the year may be unknown.
    Birthday { day: u8, month: u8, year: u16 },
}

// A short reason that the interface can explain.
pub fn reason(v: &Value) -> &'static str {
    let text = string(&v["message"]).to_uppercase();
    let has = |words: &[&str]| words.iter().any(|w| text.contains(w));
    if v["code"] == 429 || has(&["FLOOD", "TOO MANY REQUESTS"]) {
        "limit"
    } else if has(&["BOOSTS_REQUIRED", "BOOST LEVEL"]) {
        "boosts"
    } else if has(&["PREMIUM"]) {
        "premium"
    } else if has(&["PRIVACY", "NOT_ALLOWED"]) {
        "privacy"
    } else if has(&["OCCUPIED", "PURCHASE_AVAILABLE"]) {
        "occupied"
    } else if has(&["USERNAME_INVALID", "NOT_MODIFIED"]) {
        "name"
    } else if has(&["BALANCE_TOO_LOW", "STARS"]) {
        "stars"
    } else if has(&["USAGE_LIMITED", "SOLD"]) {
        "sold"
    } else {
        "rejected"
    }
}
pub(super) fn short(text: &str, limit: usize) -> bool {
    text.encode_utf16().count() <= limit && !text.contains('\0')
}
pub(super) fn picture(data: &str) -> Option<tempfile::NamedTempFile> {
    if data.len() > 14_000_000 {
        return None;
    }
    let bytes = STANDARD.decode(data).ok()?;
    if !bytes.starts_with(&[255, 216, 255]) {
        return None;
    }
    let mut f = tempfile::Builder::new().suffix(".jpg").tempfile().ok()?;
    f.write_all(&bytes).ok()?;
    let size = imagesize::size(f.path()).ok()?;
    (size.width > 0 && size.height > 0).then_some(f)
}

fn film(data: &str) -> Option<tempfile::NamedTempFile> {
    // Two megabytes, as Telegram allows.
    if data.len() > 2_800_000 {
        return None;
    }
    let bytes = STANDARD.decode(data).ok()?;
    if bytes.get(4..8)? != b"ftyp" {
        return None;
    }
    let mut f = tempfile::Builder::new().suffix(".mp4").tempfile().ok()?;
    f.write_all(&bytes).ok()?;
    Some(f)
}

// Photos and videos together, as they are looked through one after another.
const ALBUM: &str = "PhotoAndVideo";
impl Model {
    // Requests whose only answer is success or an error.
    pub(super) fn request(&mut self, cmd: Command) -> Option<Value> {
        let user = |id: i64| json!({"@type":"messageSenderUser","user_id":id});
        Some(match cmd {
            Command::Pack { id, on } if id.parse::<i64>().is_ok_and(|id| id != 0) => {
                json!({"@type":"changeStickerSet","set_id":id,"is_installed":on,"is_archived":false})
            }
            // Only what was shown to the user.
            Command::Favorite { file, on } if self.stickers.contains_key(&file) => {
                let name = if on {
                    "addFavoriteSticker"
                } else {
                    "removeFavoriteSticker"
                };
                json!({"@type":name,"sticker":{"@type":"inputFileId","id":file}})
            }
            Command::SaveGif { key, on } => self.keep_gif(&key, on)?,
            Command::Quick { emoji, custom } => {
                let kind = super::actions::reaction_type(&emoji, custom.as_deref())?;
                json!({"@type":"setDefaultReactionType","reaction_type":kind})
            }
            Command::Song { key, on } => {
                let mut rows = self.thread.rows.values();
                let a = rows
                    .find_map(|m| m.attachment.as_ref().filter(|a| a.key == key))
                    .or_else(|| self.shelf.items.get(&key))
                    .filter(|a| a.is_song())?;
                if on {
                    json!({"@type":"addProfileAudio","audio":a.as_audio()?})
                } else {
                    json!({"@type":"removeProfileAudio","file_id":a.file})
                }
            }
            Command::Dialog { chat, action } => {
                let d = self.dialogs.dialog(chat)?;
                match action {
                    DialogAction::Pin { on, folder } => {
                        let list = match folder {
                            Some(id) => json!({"@type":"chatListFolder","chat_folder_id":id}),
                            None if d.archived => json!({"@type":"chatListArchive"}),
                            None => json!({"@type":"chatListMain"}),
                        };
                        json!({"@type":"toggleChatIsPinned","chat_list":list,"chat_id":chat,"is_pinned":on})
                    }
                    DialogAction::Archive { on } if !d.saved => {
                        let list = if on {
                            "chatListArchive"
                        } else {
                            "chatListMain"
                        };
                        json!({"@type":"addChatToList","chat_id":chat,"chat_list":{"@type":list}})
                    }
                    DialogAction::Mute { seconds } if seconds >= 0 => {
                        let mut settings = d.notify;
                        if !settings.is_object() {
                            return None;
                        }
                        settings["use_default_mute_for"] = json!(false);
                        settings["mute_for"] = json!(seconds.min(i64::from(i32::MAX)));
                        json!({"@type":"setChatNotificationSettings","chat_id":chat,"notification_settings":settings})
                    }
                    DialogAction::Read { on: true } if d.unread > 0 && d.last > 0 => {
                        json!({"@type":"viewMessages","chat_id":chat,"message_ids":[d.last],
                            "source":{"@type":"messageSourceChatList"},"force_read":true})
                    }
                    DialogAction::Read { on } => {
                        json!({"@type":"toggleChatIsMarkedAsUnread","chat_id":chat,"is_marked_as_unread":!on})
                    }
                    DialogAction::Clear { revoke } => {
                        json!({"@type":"deleteChatHistory","chat_id":chat,"remove_from_chat_list":false,"revoke":revoke})
                    }
                    DialogAction::Delete { revoke } if !d.saved => {
                        json!({"@type":"deleteChatHistory","chat_id":chat,"remove_from_chat_list":true,"revoke":revoke})
                    }
                    DialogAction::Leave if d.kind != "user" => {
                        json!({"@type":"leaveChat","chat_id":chat})
                    }
                    DialogAction::Join if d.kind != "user" => {
                        json!({"@type":"joinChat","chat_id":chat})
                    }
                    _ => return None,
                }
            }
            Command::Contact {
                user,
                first,
                last,
                phone,
                share,
            } if self.dialogs.users.contains_key(&user)
                && !first.trim().is_empty()
                && short(&first, 64)
                && short(&last, 64)
                && short(&phone, 32) =>
            {
                json!({"@type":"addContact","user_id":user,"share_phone_number":share,
                    "contact":{"@type":"importedContact","phone_number":phone,"first_name":first.trim(),"last_name":last.trim()}})
            }
            Command::Uncontact { user } => json!({"@type":"removeContacts","user_ids":[user]}),
            Command::Block { user: id, on } if self.dialogs.users.contains_key(&id) => {
                json!({"@type":"setMessageSenderBlockList","sender_id":user(id),
                    "block_list":on.then(||json!({"@type":"blockListMain"}))})
            }
            Command::Gift {
                user: id,
                gift,
                stars,
                text,
                private,
            } if self.dialogs.users.contains_key(&id)
                && stars > 0
                && self.gifts.get(&gift) == Some(&stars)
                && short(&text, 255) =>
            {
                json!({"@type":"sendGift","gift_id":gift,"owner_id":user(id),"is_private":private,"pay_for_upgrade":false,
                    "text":{"@type":"formattedText","text":text.trim(),"entities":[]}})
            }
            Command::Resold {
                user: id,
                name,
                stars,
                text,
                private,
            } if self.dialogs.users.contains_key(&id)
                && stars > 0
                && self.market.get(&name) == Some(&stars)
                && short(&text, 255) =>
            {
                json!({"@type":"sendResoldGift","gift_name":name,"owner_id":user(id),"is_private":private,
                    "price":{"@type":"giftResalePriceStar","star_count":stars},
                    "text":{"@type":"formattedText","text":text.trim(),"entities":[]}})
            }
            Command::Wall {
                chat,
                image,
                theme,
                blur,
                dim,
                both,
            } => {
                let person = self.dialogs.items.get(&chat)?.kind == "user";
                // The one of a channel or of a big group is always for everybody.
                if !person && !self.dialogs.can_style(chat) {
                    return None;
                }
                match (image, theme) {
                    (Some(data), None) => {
                        let path = self.hold(picture(&data)?)?;
                        json!({"@type":"setChatBackground","chat_id":chat,
                            "background":{"@type":"inputBackgroundLocal","background":{"@type":"inputFileLocal","path":path}},
                            "type":{"@type":"backgroundTypeWallpaper","is_blurred":blur,"is_moving":false},
                            "dark_theme_dimming":dim.min(100),"only_for_self":person && !both})
                    }
                    (None, Some(name)) if !person && self.dialogs.theme(&name).is_some() => {
                        json!({"@type":"setChatBackground","chat_id":chat,"background":null,
                            "type":{"@type":"backgroundTypeChatTheme","theme_name":name},
                            "dark_theme_dimming":0,"only_for_self":false})
                    }
                    (None, None) => {
                        json!({"@type":"deleteChatBackground","chat_id":chat,"restore_previous":false})
                    }
                    _ => return None,
                }
            }
            Command::Account { edit } => match edit {
                Account::Name { first, last }
                    if !first.trim().is_empty() && short(&first, 64) && short(&last, 64) =>
                {
                    json!({"@type":"setName","first_name":first.trim(),"last_name":last.trim()})
                }
                Account::Username { name } if short(&name, 32) => {
                    json!({"@type":"setUsername","username":name.trim()})
                }
                Account::Bio { text } if short(&text, 140) => {
                    json!({"@type":"setBio","bio":text.trim()})
                }
                Account::Photo { image } => {
                    let path = self.hold(picture(&image)?)?;
                    json!({"@type":"setProfilePhoto","is_public":false,
                        "photo":{"@type":"inputChatPhotoStatic","photo":{"@type":"inputFileLocal","path":path}}})
                }
                Account::Film { video } => {
                    let path = self.hold(film(&video)?)?;
                    json!({"@type":"setProfilePhoto","is_public":false,
                        "photo":{"@type":"inputChatPhotoAnimation","animation":{"@type":"inputFileLocal","path":path},
                            "main_frame_timestamp":0}})
                }
                Account::Unphoto { id } => {
                    json!({"@type":"deleteProfilePhoto","profile_photo_id":id})
                }
                Account::Status { emoji } => {
                    json!({"@type":"setEmojiStatus","emoji_status":emoji.map(|id|json!({"@type":"emojiStatus",
                        "type":{"@type":"emojiStatusTypeCustomEmoji","custom_emoji_id":id},"expiration_date":0}))})
                }
                Account::Birthday {
                    day: 0,
                    month: 0,
                    year: 0,
                } => json!({"@type":"setBirthdate","birthdate":null}),
                Account::Birthday { day, month, year }
                    if (1..=31).contains(&day)
                        && (1..=12).contains(&month)
                        && (year == 0 || (1900..2100).contains(&year)) =>
                {
                    json!({"@type":"setBirthdate","birthdate":{"@type":"birthdate","day":day,"month":month,"year":year}})
                }
                _ => return None,
            },
            _ => return None,
        })
    }

    // The private chat with a user has the same identifier, but it may not exist yet.
    fn in_chat(&self, id: i64, query: Value, step: Step) -> Option<Query> {
        if self.dialogs.items.contains_key(&id) {
            Some(Query::Ask(query, step))
        } else if self.dialogs.users.contains_key(&id) {
            Some(Query::Ask(
                json!({"@type":"createPrivateChat","user_id":id,"force":false}),
                Step::Then(query, Box::new(step)),
            ))
        } else {
            None
        }
    }
    pub(super) fn people_query(&mut self, request: Inspect) -> Option<Query> {
        let ask = |q: Value, step: Step| Some(Query::Ask(q, step));
        match request {
            Inspect::Photos { id } if self.dialogs.users.contains_key(&id) => {
                ask(self.dialogs.full_info(id)?, Step::Portrait(id))
            }
            // A group has only its current photo.
            Inspect::Photos { id } => ask(self.dialogs.full_info(id)?, Step::Photos(vec![])),
            Inspect::Counts { id } => {
                let filters: Vec<_> = [
                    "Photo",
                    "Video",
                    "Document",
                    "Url",
                    "VoiceAndVideoNote",
                    "Audio",
                    "Animation",
                ]
                .iter()
                .map(|f| json!({"@type":format!("searchMessagesFilter{f}")}))
                .collect();
                self.in_chat(
                    id,
                    json!({"@type":"getChatMessageCounts","chat_id":id,"filters":filters,"return_local":false}),
                    Step::Counts,
                )
            }
            Inspect::Shared {
                id,
                filter,
                from,
                newer,
            } if from >= 0 && (0..=60).contains(&newer) => {
                let filter = match filter.as_str() {
                    "photos" => "Photo",
                    "videos" => "Video",
                    "files" => "Document",
                    "links" => "Url",
                    "voice" => "VoiceAndVideoNote",
                    "music" => "Audio",
                    "gifs" => "Animation",
                    "album" => ALBUM,
                    _ => return None,
                };
                self.in_chat(
                    id,
                    json!({"@type":"searchChatMessages","chat_id":id,"query":"","from_message_id":from,"offset":-newer,"limit":40 + newer,
                        "filter":{"@type":format!("searchMessagesFilter{filter}")}}),
                    Step::Shared(id),
                )
            }
            Inspect::Place { chat, id } => self.in_chat(
                chat,
                json!({"@type":"getChatMessagePosition","chat_id":chat,"message_id":id,
                    "filter":{"@type":format!("searchMessagesFilter{ALBUM}")}}),
                Step::Place,
            ),
            Inspect::Common { id } => ask(
                json!({"@type":"getGroupsInCommon","user_id":id,"offset_chat_id":0,"limit":100}),
                Step::Chats,
            ),
            Inspect::Contacts => ask(json!({"@type":"getContacts"}), Step::People),
            Inspect::Calls { offset } => ask(
                json!({"@type":"searchCallMessages","offset":offset,"limit":50,"only_missed":false}),
                Step::Calls,
            ),
            Inspect::Moods => ask(
                json!({"@type":"getEmojiCategories","type":{"@type":"emojiCategoryTypeDefault"}}),
                Step::Moods,
            ),
            Inspect::Packs { custom } => ask(
                json!({"@type":"getInstalledStickerSets","sticker_type":sticker_type(custom)}),
                Step::Packs,
            ),
            Inspect::Pack { id } => {
                ask(json!({"@type":"getStickerSet","set_id":id}), Step::Stickers)
            }
            Inspect::Cover { id } => ask(json!({"@type":"getStickerSet","set_id":id}), Step::Cover),
            Inspect::Set { id, key } => {
                let seen = key.and_then(|key| {
                    let rows = self.thread.rows.values();
                    rows.filter_map(|m| m.attachment.as_ref())
                        .find(|a| a.key == key)
                        .cloned()
                });
                let id = id.or(seen.as_ref().map(|a| a.pack.clone()))?;
                if id != "0" {
                    return ask(json!({"@type":"getStickerSet","set_id":id}), Step::Set);
                }
                // A sticker without a set is shown alone.
                let item = self.sticker(&seen?.as_sticker())?;
                Some(Query::Ready(
                    json!({"id":"","title":say("Стикер"),"stickers":[item],"installed":false,"custom":false}),
                ))
            }
            Inspect::Posts { chat, ids }
                if ids.len() <= 100 && self.dialogs.items.contains_key(&chat) =>
            {
                ask(
                    json!({"@type":"getMessages","chat_id":chat,"message_ids":ids}),
                    Step::Posts,
                )
            }
            Inspect::Forwards { chat, id, offset } if offset.len() <= 512 => ask(
                json!({"@type":"getMessagePublicForwards","chat_id":chat,"message_id":id,"offset":offset,"limit":50}),
                Step::Forwards,
            ),
            Inspect::Recent => ask(
                json!({"@type":"getRecentStickers","is_attached":false}),
                Step::Stickers,
            ),
            Inspect::Favorites => ask(json!({"@type":"getFavoriteStickers"}), Step::Stickers),
            Inspect::Known { ids } if !ids.is_empty() && ids.len() <= 200 => ask(
                json!({"@type":"getCustomEmojiStickers","custom_emoji_ids":ids}),
                Step::Stickers,
            ),
            Inspect::Gifts => ask(json!({"@type":"getAvailableGifts"}), Step::Gifts),
            Inspect::Received { id, offset } => {
                let owner = if id > 0 {
                    json!({"@type":"messageSenderUser","user_id":id})
                } else {
                    json!({"@type":"messageSenderChat","chat_id":id})
                };
                // Only the owner sees the hidden ones, and may hide and show them.
                let mine = id == self.dialogs.me()
                    || self
                        .dialogs
                        .items
                        .get(&id)
                        .is_some_and(|d| d.kind == "channel")
                        && self.dialogs.writable(id);
                ask(
                    json!({"@type":"getReceivedGifts","owner_id":owner,
                        "collection_id":0,"exclude_unsaved":!mine,"offset":offset,"limit":60}),
                    Step::Received(mine),
                )
            }
            Inspect::Worth { name } if !name.is_empty() && name.len() <= 128 => ask(
                json!({"@type":"getUpgradedGiftValueInfo","name":name}),
                Step::Worth,
            ),
            Inspect::Username { name } => ask(
                json!({"@type":"checkChatUsername","chat_id":self.dialogs.me(),"username":name}),
                Step::Username,
            ),
            Inspect::Keep { keys } if keys.len() <= 100 => {
                let chat = self.thread.chat;
                if self
                    .dialogs
                    .items
                    .get(&chat)
                    .is_some_and(|d| !d.protected && d.ttl == 0)
                {
                    for key in keys {
                        let own = self.thread.rows.values().find_map(|m| {
                            let a = m.attachment.as_ref()?;
                            // Archived files are local only. Never download by a past session's id.
                            let valid = if m.deleted != 0 {
                                a.ready
                            } else {
                                m.access == Access::Free
                            };
                            (valid
                                && !a.locked
                                && a.key == key
                                && matches!(a.kind, "voice" | "audio"))
                            .then_some(a)
                        });
                        if let Some(a) = own {
                            self.shelf.keep(chat, a.clone())
                        }
                    }
                }
                self.dirty = true;
                Some(Query::Ready(json!(true)))
            }
            Inspect::Fetch { key } => {
                let a = self.shelf.items.get(&key)?;
                if a.ready {
                    return Some(Query::Ready(json!(true)));
                }
                ask(
                    json!({"@type":"downloadFile","file_id":a.file,"priority":17,"synchronous":true}),
                    Step::Shelf(key),
                )
            }
            Inspect::Get { name, args } => self.read(&name, args),
            Inspect::Tools { chat } => self.tools(chat),
            // How a channel or a big group looks, for those who may change it.
            Inspect::Style { chat } if chat != 0 && chat == self.dialogs.me() => {
                Some(Query::Ready(self.dialogs.my_style()?))
            }
            Inspect::Style { chat } if self.dialogs.can_style(chat) => {
                ask(self.dialogs.full_info(chat)?, Step::Style(chat))
            }
            // The symbols that Telegram offers for replies and profiles.
            Inspect::Symbols => ask(
                json!({"@type":"getDefaultBackgroundCustomEmojiStickers"}),
                Step::Stickers,
            ),
            Inspect::Names { ids } if ids.len() <= 500 => Some(Query::Ready(self.names(&ids))),
            Inspect::Replies => ask(json!({"@type":"loadQuickReplyShortcuts"}), Step::Replies),
            Inspect::Stories {
                chat,
                from,
                page,
                album,
                limit,
            } if from >= 0 && (0..=60).contains(&limit) => {
                let limit = if limit == 0 { 60 } else { limit };
                if album != 0 {
                    return self.in_chat(
                        chat,
                        json!({"@type":"getStoryAlbumStories","chat_id":chat,"story_album_id":album,"offset":from,"limit":limit}),
                        Step::Stories(Some(from)),
                    );
                }
                if !page && !self.dialogs.rights(chat).stories {
                    return None;
                }
                let method = if page {
                    "getChatPostedToChatPageStories"
                } else {
                    "getChatArchivedStories"
                };
                self.in_chat(
                    chat,
                    json!({"@type":method,"chat_id":chat,"from_story_id":from,"limit":limit}),
                    Step::Stories(None),
                )
            }
            Inspect::Albums { chat } => self.in_chat(
                chat,
                json!({"@type":"getChatStoryAlbums","chat_id":chat}),
                Step::Albums,
            ),
            Inspect::Live { chat } => self.in_chat(
                chat,
                json!({"@type":"getChatActiveStories","chat_id":chat}),
                Step::Live {
                    chat,
                    rest: vec![],
                    items: vec![],
                    read: 0,
                },
            ),
            Inspect::Songs { id, from } if from >= 0 && self.dialogs.users.contains_key(&id) => {
                ask(
                    json!({"@type":"getUserProfileAudios","user_id":id,"offset":from,"limit":50}),
                    Step::Songs(from),
                )
            }
            Inspect::Line { call } => Some(Query::Ready(self.line(call)?)),
            _ => None,
        }
    }

    fn photos(&mut self, v: &Value) -> Vec<Value> {
        let one = std::slice::from_ref(&v["photo"]);
        let photos = if kind(v) == "chatPhotos" {
            list(&v["photos"])
        } else {
            one
        };
        photos
            .iter()
            .filter_map(|p| {
                let moving = &p["animation"];
                let a = if num(&moving["file"]["id"]) > 0 {
                    let side = &moving["length"];
                    let media = json!({"width":side,"height":side,"minithumbnail":p["minithumbnail"]});
                    Attachment::of("gif", &moving["file"], &media, "avatar.mp4")?
                } else {
                    let size = crate::downloads::largest(&p["sizes"])?;
                    let media = json!({"width":size["width"],"height":size["height"],"minithumbnail":p["minithumbnail"]});
                    Attachment::of("photo", &size["photo"], &media, "avatar.jpg")?
                };
                let small = list(&p["sizes"])
                    .iter()
                    .filter(|s| num(&s["width"]) >= 100)
                    .min_by_key(|s| num(&s["width"]))
                    .and_then(|s| Attachment::of("photo", &s["photo"], s, "thumb.jpg"))
                    .map(|a| self.shelf.put(a).key);
                let mut item = serde_json::to_value(self.shelf.put(a)).ok()?;
                item["thumb"] = json!(small);
                item["id"] = p["id"].clone();
                item["date"] = p["added_date"].clone();
                Some(item)
            })
            .collect()
    }
    pub(super) fn shared(&mut self, chat: i64, v: &Value) -> Value {
        // What is protected is shown only over its own open chat: that one hides the window
        // from screenshots.
        let open = self.thread.chat == chat;
        let items: Vec<_> = list(&v["messages"])
            .iter()
            .map(|m| {
                let c = &m["content"];
                let access = self.access(chat, m);
                let file = Attachment::shown(c, access)
                    .filter(|_| open || access == Access::Free)
                    .map(|a| self.shelf.shared(chat, a));
                if let Some(a) = file.as_ref().filter(|a| a.kind == "photo") {
                    self.shelf.photo(chat, num(&m["id"]), a.key.clone());
                }
                // A grid needs only small pictures.
                let thumb = file.as_ref().and_then(|_| small(c)).map(|mut a| {
                    a.locked |= access == Access::Seen;
                    self.shelf.shared(chat, a)
                });
                json!({"id":m["id"],"date":m["date"],"out":m["is_outgoing"],"sender":self.dialogs.name(&m["sender_id"]),
                    "locked":access != Access::Free,"file":file,"thumb":thumb.map(|t|t.key),"text":body(c),"caption":caption(c),"links":links(c)})
            })
            .collect();
        json!({"items":items,"total":v["total_count"],"next":v["next_from_message_id"]})
    }
    // What the interface needs to draw a sticker, and the right to load and send it.
    pub(super) fn sticker(&mut self, s: &Value) -> Option<Value> {
        let file = num(&s["sticker"]["id"]);
        if file <= 0 {
            return None;
        }
        if self.stickers.len() > 20_000 {
            self.stickers.clear();
        }
        let custom = &s["full_type"]["custom_emoji_id"];
        self.stickers.insert(
            file,
            json!({"sticker":{"id":file},"thumbnail":{"file":{"id":s["thumbnail"]["file"]["id"]}},
                "format":s["format"],"width":s["width"],"height":s["height"],"emoji":s["emoji"],
                "tint":s["full_type"]["needs_repainting"]==true}),
        );
        Some(json!({"file":file,"emoji":s["emoji"],"custom":custom}))
    }
    fn moods(&mut self, v: &Value) -> Vec<Value> {
        list(&v["categories"])
            .iter()
            .filter_map(|c| {
                // One of them only tells about Premium and has no emoji.
                let emojis = list(&c["source"]["emojis"]);
                let file = self.sticker(&c["icon"])?["file"].clone();
                (!emojis.is_empty()).then(|| json!({"name":c["name"],"file":file,"emojis":emojis}))
            })
            .collect()
    }
    fn packs(&mut self, v: &Value) -> Vec<Value> {
        list(&v["sets"])
            .iter()
            .filter_map(|set| {
                let cover = self.cover(set);
                Some(json!({"id":set["id"].as_str()?,"title":set["title"],"size":set["size"],"cover":cover,
                    "status":set["is_allowed_as_chat_emoji_status"] == true,"plain":set["needs_repainting"] == true}))
            })
            .collect()
    }
    fn cover(&mut self, set: &Value) -> Option<Value> {
        let t = &set["thumbnail"];
        let format = match kind(&t["format"]) {
            "thumbnailFormatTgs" => "stickerFormatTgs",
            "thumbnailFormatWebm" => "stickerFormatWebm",
            "thumbnailFormatWebp" | "thumbnailFormatPng" | "thumbnailFormatJpeg" => {
                "stickerFormatWebp"
            }
            _ => "",
        };
        let cover = if format.is_empty() {
            // A whole pack lists its stickers, a short description only the first ones.
            let first = |row: &str| list(&set[row]).first().cloned();
            first("covers").or_else(|| first("stickers"))?
        } else {
            json!({"sticker":t["file"],"format":{"@type":format},"width":t["width"],"height":t["height"],
                        "full_type":{"needs_repainting":set["needs_repainting"]}})
        };
        self.sticker(&cover).map(|s| s["file"].clone())
    }
    fn gifts(&mut self, v: &Value) -> Vec<Value> {
        list(&v["gifts"])
            .iter()
            .filter_map(|offer| {
                let g = &offer["gift"];
                let id = g["id"].as_str()?;
                let stars = num(&g["star_count"]);
                let limits = &g["overall_limits"];
                let resale = num(&offer["resale_count"]);
                let floor = num(&offer["min_resale_star_count"]);
                // Telegram sells it for the usual price: no auction, and some are left.
                let direct = g["auction_info"].is_null()
                    && (limits.is_null() || num(&limits["remaining_count"]) > 0);
                if direct {
                    self.gifts.insert(id.into(), stars);
                } else if !g["auction_info"].is_null() && resale == 0 {
                    return None;
                }
                Some(json!({"id":id,"stars":stars,"sticker":self.sticker(&g["sticker"])?,"premium":g["is_premium"],
                    "birthday":g["is_for_birthday"],"direct":direct,"resale":resale,"floor":floor,"title":offer["title"],"total":num(&limits["total_count"]),"left":num(&limits["remaining_count"])}))
            })
            .collect()
    }
    fn received(&mut self, v: &Value, mine: bool) -> Value {
        let gifts: Vec<_> = list(&v["gifts"])
            .iter()
            .filter_map(|r| {
                let g = &r["gift"]["gift"];
                let unique = kind(&r["gift"]) == "sentGiftUpgraded";
                let art = if unique { &g["model"]["sticker"] } else { &g["sticker"] };
                let own = stars::own(r, num(&r["date"]), &self.dialogs).filter(|_| mine);
                if let Some(o) = &own {
                    self.owned.insert(o.id.clone(), o.clone());
                }
                Some(json!({"own":own,"pinned":r["is_pinned"] == true,
                    "sticker":self.sticker(art)?,"date":r["date"],"from":stars::someone(&r["sender_id"],&self.dialogs),"private":r["is_private"],"refunded":r["was_refunded"],
                    "facts":stars::facts(g,unique,&self.dialogs),
                    "text":r["text"]["text"],"stars":g["star_count"],"title":if unique {json!(format!("{} #{}",string(&g["title"]),num(&g["number"])))}else{Value::Null},
                    "paint":unique.then(||Paint::unique(g))}))
            })
            .collect();
        json!({"items":gifts,"next":v["next_offset"],"total":v["total_count"]})
    }
    pub(super) fn people_result(&mut self, step: Step, v: &Value) -> Option<Query> {
        let ready = |v: Value| Some(Query::Ready(v));
        if let Step::Portrait(id) = step {
            let mut own = self.photos(&json!({"photo":v["personal_photo"]}));
            own.iter_mut().for_each(|p| p["personal"] = json!(true));
            return Some(Query::Ask(
                json!({"@type":"getUserProfilePhotos","user_id":id,"offset":0,"limit":100}),
                Step::Photos(own),
            ));
        }
        if kind(v) == "error" {
            return None;
        }
        match step {
            Step::Then(query, next) => Some(Query::Ask(query, *next)),
            Step::Photos(mut all) => {
                all.extend(self.photos(v));
                ready(all.into())
            }
            Step::Counts => ready(v["counts"].clone()),
            Step::Shared(chat) => ready(self.shared(chat, v)),
            Step::Place => ready(v["count"].clone()),
            Step::Songs(from) => {
                let all = list(&v["audios"]);
                let items: Vec<_> = all
                    .iter()
                    .filter_map(|a| Attachment::parse(&json!({"@type":"messageAudio","audio":a})))
                    .map(|a| self.shelf.put(a))
                    .collect();
                let next = if all.is_empty() {
                    0
                } else {
                    from + all.len() as i64
                };
                ready(json!({"items":items,"total":v["total_count"],"next":next}))
            }
            Step::Chats => ready(
                list(&v["chat_ids"])
                    .iter()
                    .filter_map(|id| self.dialogs.dialog(num(id)))
                    .map(|d| json!({"id":d.id,"title":d.title,"avatar":d.avatar,"status":self.dialogs.status(d.id)}))
                    .collect(),
            ),
            Step::People => {
                let mut people: Vec<_> = list(&v["user_ids"])
                    .iter()
                    .filter_map(|id| self.dialogs.person(num(id)))
                    .collect();
                people.sort_by_key(|p| string(&p["title"]).to_lowercase());
                ready(people.into())
            }
            Step::Calls => {
                let calls: Vec<_> = list(&v["messages"])
                    .iter()
                    .filter_map(|m| {
                        let who = self.dialogs.person(num(&m["chat_id"]))?;
                        let call = calls::Past::any(&m["content"])?;
                        Some(json!({"who":who,"id":m["id"],"date":m["date"],"out":m["is_outgoing"],"call":call}))
                    })
                    .collect();
                ready(json!({"calls":calls,"next":v["next_offset"]}))
            }
            Step::Moods => ready(self.moods(v).into()),
            Step::Packs => ready(self.packs(v).into()),
            // Without the full part only the sets of stickers stay unknown.
            Step::Style(chat) => ready(self.dialogs.style(chat, v)?),
            Step::Cover => ready(self.cover(v)?),
            Step::Gifts => ready(self.gifts(v).into()),
            Step::Received(mine) => ready(self.received(v, mine)),
            Step::Worth => ready(json!({"currency":v["currency"],"value":v["value"],"average":v["is_value_average"],
                "first":v["initial_sale_date"],"stars":v["initial_sale_star_count"],"last":v["last_sale_date"],"price":v["last_sale_price"]})),
            Step::Username => ready(json!(match kind(v) {
                "checkChatUsernameResultOk" => "ok",
                "checkChatUsernameResultUsernameInvalid" => "invalid",
                "checkChatUsernameResultUsernameOccupied" => "occupied",
                "checkChatUsernameResultUsernamePurchasable" => "sale",
                _ => "limit",
            })),
            Step::Shelf(key) => {
                self.dirty = true;
                self.shelf.arrived(&key, v).then_some(())?;
                ready(json!(true))
            }
            _ => None,
        }
    }
}

pub(super) fn sticker_type(custom: bool) -> Value {
    json!({"@type":if custom {"stickerTypeCustomEmoji"} else {"stickerTypeRegular"}})
}
pub(super) fn small(c: &Value) -> Option<Attachment> {
    let (file, media) = match kind(c) {
        "messagePhoto" => {
            let size = list(&c["photo"]["sizes"])
                .iter()
                .filter(|s| num(&s["width"]).max(num(&s["height"])) >= 200)
                .min_by_key(|s| num(&s["width"]))?;
            (&size["photo"], size)
        }
        "messageVideo" => {
            let t = &c["video"]["thumbnail"];
            (&t["file"], t)
        }
        _ => return None,
    };
    Attachment::of("photo", file, media, "thumb.jpg")
}
// Addresses in a message, in the order of the text.
fn links(c: &Value) -> Vec<Value> {
    let text = if kind(c) == "messageText" {
        &c["text"]
    } else {
        &c["caption"]
    };
    let units: Vec<u16> = string(&text["text"]).encode_utf16().collect();
    let mut found: Vec<Value> = vec![];
    for e in list(&text["entities"]) {
        let url = match kind(&e["type"]) {
            "textEntityTypeTextUrl" => string(&e["type"]["url"]).to_owned(),
            "textEntityTypeUrl" => {
                let from = num(&e["offset"]).max(0) as usize;
                let to = from + num(&e["length"]).max(0) as usize;
                String::from_utf16_lossy(units.get(from..to).unwrap_or_default())
            }
            _ => continue,
        };
        let url = if url.contains("://") {
            url
        } else {
            format!("https://{url}")
        };
        let known = |v: &Value| v["url"] == url.as_str();
        if (url.starts_with("https://") || url.starts_with("http://")) && !found.iter().any(known) {
            let preview = &c["link_preview"];
            let title = if found.is_empty() {
                string(&preview["title"])
            } else {
                ""
            };
            found.push(json!({"url":url,"title":title}));
        }
    }
    found
}

#[cfg(test)]
mod tests;
