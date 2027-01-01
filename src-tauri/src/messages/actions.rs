use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io::Write;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Inspect {
    // A user or a chat, by its identifier.
    Profile {
        id: i64,
    },
    Sessions,
    Properties {
        chat: i64,
        id: i64,
    },
    Reactions {
        chat: i64,
        id: i64,
    },
    // What a message says in another language.
    Translate {
        chat: i64,
        id: i64,
        to: String,
    },
    // The own text in another language or another tone.
    Reword {
        text: String,
        #[serde(default)]
        entities: Vec<Value>,
        #[serde(default)]
        to: String,
        #[serde(default)]
        style: String,
        #[serde(default)]
        emoji: bool,
    },
    // An effect of a message, by its number.
    Effect {
        id: String,
    },
    // What a sticker of the subscription throws around itself, by the key of the sticker.
    Burst {
        key: String,
    },
    // Who has read an own message and when.
    Read {
        chat: i64,
        id: i64,
    },
    Stickers {
        emoji: String,
        #[serde(default)]
        custom: bool,
    },
    Custom {
        id: String,
    },
    // The picture that Telegram has for an ordinary reaction.
    Mood {
        emoji: String,
    },
    Preview {
        file: i64,
    },
    // The cover of a track, by the key of its attachment.
    Art {
        key: String,
    },
    // The whole set: by its number, or by the key of a sticker that is seen in a chat.
    Set {
        id: Option<String>,
        key: Option<String>,
    },
    // The picture of a sticker pack, which is known only after the pack was loaded.
    Cover {
        id: String,
    },
    // What is written in the listed messages of a chat.
    Posts {
        chat: i64,
        ids: Vec<i64>,
    },
    // Public shares of a post in an own channel.
    Forwards {
        chat: i64,
        id: i64,
        offset: String,
    },
    // The tiny picture of the last message in the list of chats.
    Thumb {
        chat: i64,
    },
    // A part of the history that is only looked at: nothing is marked as read.
    Peek {
        ticket: u64,
        chat: i64,
        from: i64,
    },
    // Who is in a chat. See groups.rs.
    Members {
        chat: i64,
        list: String,
        #[serde(default)]
        query: String,
        #[serde(default)]
        offset: i64,
    },
    // What was done in a chat lately, for its administrators.
    Events {
        chat: i64,
        from: String,
    },
    // Where a link leads. See links.rs.
    Follow {
        url: String,
    },
    // What a link in an unfinished message will show.
    Preload {
        text: String,
    },
    // Chats and people anywhere in Telegram.
    Find {
        query: String,
    },
    // Members of a chat who can be named in it.
    Mention {
        chat: i64,
        query: String,
    },
    // The oldest message where the user is named, or with a new reaction.
    Unseen {
        chat: i64,
        hearts: bool,
    },
    // The messages of a chat that wait for their time.
    Waiting {
        chat: i64,
    },
    // One of the listed methods with its own fields, see manage.rs.
    Get {
        name: String,
        args: Value,
    },
    // What can be done with a chat besides writing to it.
    Tools {
        chat: i64,
    },
    // The colours, the symbols and the background of a channel or a group.
    Style {
        chat: i64,
    },
    Symbols,
    Names {
        ids: Vec<i64>,
    },
    Replies,
    // Old stories: all of the own ones, or those that a profile shows to everybody.
    Stories {
        chat: i64,
        from: i64,
        #[serde(default)]
        page: bool,
        #[serde(default)]
        album: i64,
        #[serde(default)]
        limit: i64,
    },
    Albums {
        chat: i64,
    },
    // The stories of the last day, the oldest first.
    Live {
        chat: i64,
    },
    // The music of a profile.
    Songs {
        id: i64,
        from: i64,
    },
    // A button under a message of a bot.
    Press {
        chat: i64,
        id: i64,
        row: usize,
        column: usize,
    },
    // What a bot understands after a slash.
    Commands {
        id: i64,
    },
    // Everything below belongs to a person or a chat, open or not.
    Photos {
        id: i64,
    },
    Counts {
        id: i64,
    },
    Shared {
        id: i64,
        filter: String,
        from: i64,
        // How many newer ones are wanted together with it.
        #[serde(default)]
        newer: i64,
    },
    // Which photo or video of the chat this message is, counted from the newest.
    Place {
        chat: i64,
        id: i64,
    },
    // Where the stars came from and went to.
    Ledger {
        // "in", "out" or both.
        way: String,
        offset: String,
    },
    Common {
        id: i64,
    },
    Contacts,
    // The calls of the account, the newest first.
    Calls {
        #[serde(default)]
        offset: String,
    },
    // The kinds of emoji that Telegram offers beside a search.
    Moods,
    Packs {
        custom: bool,
    },
    Pack {
        id: String,
    },
    Recent,
    Favorites,
    // The saved GIFs, and those that are looked for. See gifs.rs.
    Gifs,
    Hunt {
        chat: i64,
        query: String,
        offset: String,
    },
    Known {
        ids: Vec<String>,
    },
    Gifts,
    // What a unique gift cost and when it was sold.
    Worth {
        name: String,
    },
    Received {
        id: i64,
        offset: String,
    },
    Username {
        name: String,
    },
    // The files of a voice or of a list of tracks stay at hand when another chat is opened.
    Keep {
        keys: Vec<String>,
    },
    // Load a file of the shelf.
    Fetch {
        key: String,
    },
    Line {
        call: i64,
    },
    // A call of several people: without a payload only a link is made, with it the user enters.
    Room {
        attempt: u64,
        link: String,
        payload: String,
        source: i64,
        muted: bool,
    },
    // Unique gifts of one kind that their owners sell for stars.
    Market {
        gift: String,
        query: String,
        order: String,
        offset: String,
    },
    // Buying stars: what is offered, the form for one offer, the payment itself.
    // For oneself, or for a friend.
    Offers {
        #[serde(default)]
        friend: i64,
    },
    Checkout {
        #[serde(default)]
        friend: i64,
        stars: i64,
        currency: String,
        amount: i64,
    },
    // Telegram Premium: the state of the subscription and the ways to pay for it, then the
    // form for one of them.
    Premium,
    Subscribe {
        name: String,
    },
    Pay {
        form: String,
        // What the payment system gave for the card, never the card itself.
        credentials: Option<String>,
        saved: Option<String>,
        save: bool,
        password: Option<String>,
    },
}
pub type Inspection = oneshot::Sender<Option<Value>>;

// An answer that is already known, or a request and what to do with its result.
pub(super) enum Query {
    Ready(Value),
    Ask(Value, Step),
}
pub(super) enum Step {
    Message,
    Reworded,
    Effect,
    Read,
    // The chat and the messages that have already come.
    Peek(i64, Vec<Value>),
    Waiting(i64),
    // The list of members and the search in it.
    // The chat, the list and the words that are looked for.
    Crowd(i64, String, String),
    Events,
    Follow,
    // What is written beforehand for the chat behind a link.
    Behind(Value),
    BusinessLink,
    BusinessSearch,
    BusinessUser,
    ConnectedBot,
    ReplyMessages(i64),
    Invite(String),
    Preload,
    Find(String, Vec<Value>),
    Mention,
    Unseen,
    Room,
    Joined(u64),
    Left,
    Plain,
    Tools(i64),
    Style(i64),
    Replies,
    // Where the page of an album has begun, for the others nothing.
    Stories(Option<i64>),
    Albums,
    // The stories that are still to be asked for, and those that have come.
    Live {
        chat: i64,
        rest: Vec<i64>,
        items: Vec<Value>,
        read: i64,
    },
    Songs(i64),
    Callback,
    Commands,
    Card(i64),
    Members(i64, Value),
    Sessions,
    Custom,
    Mood,
    Preview(bool),
    Cover,
    Set,
    // The file of a track and whether it is here: its picture did not come from Telegram.
    Art(i64, bool),
    Head,
    Forwards,
    Posts,
    Stickers,
    Gifs,
    // First comes the name of the bot, then the bot.
    Hunter(gifs::Hunt),
    Found,
    Then(Value, Box<Step>),
    // What stands before the photos of a person: the one that the user has set for him.
    Portrait(i64),
    Photos(Vec<Value>),
    Counts,
    Shared(i64),
    Place,
    Ledger,
    Chats,
    People,
    Calls,
    Moods,
    Packs,
    Gifts,
    // Whether the gifts belong to the user or to a channel where the user posts.
    Received(bool),
    Worth,
    Username,
    Shelf(String),
    Market,
    Offers(i64),
    Premium,
    Checkout(Value, i64),
    Unlock(Value),
    Pay,
}
impl Step {
    // The answer makes sense only while the same chat is open.
    pub(super) fn bound(&self) -> bool {
        matches!(
            self,
            Step::Message | Step::Read | Step::Hunter(_) | Step::Found
        )
    }
}

#[tauri::command]
pub async fn inspect(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    service: crate::accounts::Mine,
    request: Inspect,
) -> Result<Value, ()> {
    let peek = match &request {
        Inspect::Peek { ticket, .. } => Some(*ticket),
        _ => None,
    };
    let preview = matches!(
        request,
        Inspect::Preview { .. }
            | Inspect::Custom { .. }
            | Inspect::Mood { .. }
            | Inspect::Art { .. }
            | Inspect::Burst { .. }
    );
    let song = match &request {
        Inspect::Art { key } => Some(key.clone()),
        _ => None,
    };
    let (answer, result) = oneshot::channel();
    let (tx, rx) = oneshot::channel();
    service
        .commands
        .try_send((Command::Inspect { request, answer }, tx))
        .map_err(|_| ())?;
    crate::telegram::nudge();
    rx.await.map_err(|_| ())?.map_err(|_| ())?;
    let value = result.await.map_err(|_| ())?.ok_or(())?;
    if value["secret"] == true && peek.is_some_and(|ticket| !crate::guard::preview(&window, ticket))
    {
        return Err(());
    }
    if !preview {
        return Ok(value);
    }
    let (root, base) = (service.dir.clone(), service.root.clone());
    tauri::async_runtime::spawn_blocking(move || {
        if !value["tags"].is_null() {
            // A complete file is found by its key, a beginning lies among the files of TDLib.
            let own = song.and_then(|key| crate::downloads::resolve(&app, &key));
            let part = || {
                let p = std::path::Path::new(value["tags"].as_str()?);
                let p = p.canonicalize().ok()?;
                p.starts_with(root.canonicalize().ok()?).then_some(p)
            };
            let path = own.map(|(_, p)| p).or_else(part).ok_or(())?;
            return crate::cover::from_file(&path).map(Value::String).ok_or(());
        }
        let p = std::path::Path::new(string(&value["path"]));
        // Some emoji are only a shape and take the colour of the text.
        let mark = if value["tint"] == true { "tint:" } else { "" };
        crate::media::sticker_image(p, &root, &base)
            .map(|data| Value::String(mark.to_owned() + &data))
            .ok_or(())
    })
    .await
    .map_err(|_| ())?
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Edit {
        text: String,
        entities: Vec<Value>,
    },
    Delete {
        revoke: bool,
    },
    Forward {
        target: i64,
    },
    // A usual emoji, or a custom one by its identifier.
    React {
        emoji: String,
        custom: Option<String>,
        remove: bool,
    },
    Listen,
    // For a private chat: also for the other side.
    Pin {
        on: bool,
        both: bool,
    },
    // Remove a deleted message from this computer too.
    Forget,
}
#[derive(Clone, Serialize)]
pub(super) struct Reaction {
    // Empty for a custom one. A star is paid for and can only be seen here.
    emoji: String,
    custom: Option<String>,
    paid: bool,
    pub(super) count: i64,
    pub(super) chosen: bool,
    // Who has put it, where Telegram tells that: a few people of a private chat or a group.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    who: Vec<Value>,
}

pub(super) fn custom(reaction: &Value) -> Option<String> {
    let id = &reaction["custom_emoji_id"];
    let id = id
        .as_str()
        .map_or_else(|| num(id).to_string(), str::to_owned);
    (id != "0").then_some(id)
}
// A reaction as the page knows it. The paid one is no choice for every day.
pub(super) fn emote(t: &Value) -> Option<Value> {
    let one = json!({"emoji":string(&t["emoji"]),"custom":custom(t)});
    matches!(kind(t), "reactionTypeEmoji" | "reactionTypeCustomEmoji").then_some(one)
}
// And back, as Telegram takes it.
pub(crate) fn reaction_type(emoji: &str, custom: Option<&str>) -> Option<Value> {
    if emoji.len() > 64 || emoji.is_empty() != custom.is_some() {
        return None;
    }
    match custom {
        Some(id) if id.parse::<i64>().is_ok() => {
            Some(json!({"@type":"reactionTypeCustomEmoji","custom_emoji_id":id}))
        }
        Some(_) => None,
        None => Some(json!({"@type":"reactionTypeEmoji","emoji":emoji})),
    }
}
pub(super) fn reactions(info: &Value, dialogs: &crate::dialogs::Dialogs) -> Vec<Reaction> {
    list(&info["reactions"]["reactions"])
        .iter()
        .map(|r| Reaction {
            emoji: string(&r["type"]["emoji"]).into(),
            custom: custom(&r["type"]),
            paid: kind(&r["type"]) == "reactionTypePaid",
            count: num(&r["total_count"]),
            chosen: r["is_chosen"] == true,
            who: list(&r["recent_sender_ids"])
                .iter()
                .filter_map(|from| dialogs.someone(from))
                .collect(),
        })
        .collect()
}
pub(super) fn caption(c: &Value) -> Option<String> {
    match kind(c) {
        "messagePhoto" | "messageVideo" | "messageVoiceNote" | "messageAudio"
        | "messageDocument" | "messageAnimation" => Some(string(&c["caption"]["text"]).into()),
        _ => None,
    }
}
fn preview(s: &Value) -> Option<Query> {
    let id = if matches!(
        kind(&s["format"]),
        "stickerFormatWebm" | "stickerFormatTgs" | "stickerFormatWebp"
    ) {
        num(&s["sticker"]["id"])
    } else {
        thumbnail(s)
    };
    (id > 0).then(|| {
        Query::Ask(
            json!({"@type":"downloadFile","file_id":id,"priority":6,"synchronous":true}),
            Step::Preview(s["tint"] == true),
        )
    })
}
fn thumbnail(s: &Value) -> i64 {
    let thumb = num(&s["thumbnail"]["file"]["id"]);
    if thumb > 0 {
        thumb
    } else if kind(&s["format"]) == "stickerFormatWebp" {
        num(&s["sticker"]["id"])
    } else {
        0
    }
}
// The cover inside a track: from the file that is here, or from its beginning.
fn inner(file: i64, here: bool) -> Query {
    if here {
        return Query::Ready(json!({"tags":""}));
    }
    Query::Ask(
        json!({"@type":"downloadFile","file_id":file,"priority":3,"offset":0,"limit":crate::cover::HEAD,"synchronous":true}),
        Step::Head,
    )
}
impl Model {
    pub(super) fn inspect_query(&mut self, request: Inspect) -> Option<Query> {
        let t = &self.thread;
        Some(match request {
            Inspect::Profile { id } => Query::Ask(self.dialogs.full_info(id)?, Step::Card(id)),
            Inspect::Commands { id } => Query::Ask(self.dialogs.full_info(id)?, Step::Commands),
            Inspect::Press {
                chat,
                id,
                row,
                column,
            } => return self.callback(chat, id, (row, column)),
            Inspect::Sessions => Query::Ask(json!({"@type":"getActiveSessions"}), Step::Sessions),
            Inspect::Properties { chat, id } | Inspect::Reactions { chat, id }
                if chat != 0
                    && ((chat == t.chat && t.rows.contains_key(&id))
                        || (matches!(request, Inspect::Properties { .. })
                            && self.shelf.photo_file(chat, id).is_some())) =>
            {
                Query::Ask(
                    if matches!(request, Inspect::Properties { .. }) {
                        json!({"@type":"getMessageProperties","chat_id":chat,"message_id":id})
                    } else {
                        json!({"@type":"getMessageAvailableReactions","chat_id":chat,"message_id":id,"row_size":8})
                    },
                    Step::Message,
                )
            }
            Inspect::Read { chat, id }
                if chat != 0
                    && chat == t.chat
                    && t.rows.get(&id).is_some_and(|m| m.out && m.deleted == 0) =>
            {
                let method = if self.dialogs.items.get(&chat)?.kind == "user" {
                    "getMessageReadDate"
                } else {
                    "getMessageViewers"
                };
                Query::Ask(
                    json!({"@type":method,"chat_id":chat,"message_id":id}),
                    Step::Read,
                )
            }
            Inspect::Translate { chat, id, to }
                if chat != 0
                    && chat == t.chat
                    && t.rows.get(&id).is_some_and(|m| m.deleted == 0) =>
            {
                perks::translation(chat, id, &to)?
            }
            Inspect::Reword {
                text,
                entities,
                to,
                style,
                emoji,
            } => perks::reworded(&text, entities, &to, &style, emoji)?,
            Inspect::Effect { id } if id.parse::<i64>().ok()? != 0 => Query::Ask(
                json!({"@type":"getMessageEffect","effect_id":id}),
                Step::Effect,
            ),
            Inspect::Burst { key } => {
                let burst = t
                    .rows
                    .values()
                    .filter_map(|m| m.attachment.as_ref())
                    .find(|a| a.key == key)?
                    .burst;
                if burst == 0 {
                    return None;
                }
                Query::Ask(
                    json!({"@type":"downloadFile","file_id":burst,"priority":6,"synchronous":true}),
                    Step::Preview(false),
                )
            }
            Inspect::Thumb { chat } => {
                Query::Ready(self.dialogs.items.get(&chat)?.mini.as_str().into())
            }
            Inspect::Peek { chat, from, .. }
                if from >= 0 && self.dialogs.items.contains_key(&chat) =>
            {
                pins::history(chat, from, vec![])
            }
            Inspect::Waiting { chat } if self.dialogs.items.contains_key(&chat) => Query::Ask(
                json!({"@type":"getChatScheduledMessages","chat_id":chat}),
                Step::Waiting(chat),
            ),
            Inspect::Custom { id } if id.parse::<i64>().ok()? != 0 => Query::Ask(
                json!({"@type":"getCustomEmojiStickers","custom_emoji_ids":[id]}),
                Step::Custom,
            ),
            Inspect::Mood { emoji } if !emoji.is_empty() && emoji.len() <= 64 => Query::Ask(
                json!({"@type":"getEmojiReaction","emoji":emoji}),
                Step::Mood,
            ),
            Inspect::Stickers { emoji, custom } if !emoji.is_empty() && emoji.len() <= 256 => {
                Query::Ask(
                    json!({"@type":"searchStickers","sticker_type":people::sticker_type(custom),"emojis":emoji,"query":"","offset":0,"limit":60}),
                    Step::Stickers,
                )
            }
            Inspect::Preview { file } => preview(self.stickers.get(&file)?)?,
            Inspect::Art { key } => {
                let rows = self.thread.rows.values();
                let art = rows
                    .filter_map(|m| m.attachment.as_ref())
                    .find(|a| a.key == key)
                    .or_else(|| self.shelf.items.get(&key))
                    .filter(|a| a.is_song())?;
                match art.art() {
                    Some(id) => Query::Ask(
                        json!({"@type":"downloadFile","file_id":id,"priority":4,"synchronous":true}),
                        Step::Art(art.file, art.ready),
                    ),
                    None => inner(art.file, art.ready),
                }
            }
            request @ (Inspect::Market { .. }
            | Inspect::Offers { .. }
            | Inspect::Ledger { .. }
            | Inspect::Premium
            | Inspect::Subscribe { .. }
            | Inspect::Checkout { .. }
            | Inspect::Pay { .. }) => return self.stars_query(request),
            request @ (Inspect::Gifs | Inspect::Hunt { .. }) => return self.gif_query(request),
            request @ Inspect::Room { .. } => return self.room_query(request),
            request @ (Inspect::Members { .. } | Inspect::Events { .. }) => {
                return self.crowd_query(request)
            }
            request @ (Inspect::Follow { .. }
            | Inspect::Preload { .. }
            | Inspect::Find { .. }
            | Inspect::Mention { .. }
            | Inspect::Unseen { .. }) => return self.link_query(request),
            other => return self.people_query(other),
        })
    }
    pub(super) fn inspected(&mut self, step: Step, v: &Value) -> Option<Query> {
        let ready = |v: Value| Some(Query::Ready(v));
        match step {
            Step::Room | Step::Joined(_) | Step::Left => self.room_result(step, v),
            Step::Card(id) if kind(v) == "supergroupFullInfo" && v["can_get_members"] == true => {
                // A supergroup lists its members separately.
                Some(Query::Ask(
                    json!({"@type":"getSupergroupMembers","supergroup_id":self.dialogs.items.get(&id)?.peer,"offset":0,"limit":100}),
                    Step::Members(id, v.clone()),
                ))
            }
            Step::Card(id) => {
                let mut card = self.dialogs.profile(id, v)?;
                if kind(v) == "error" {
                    card["businessUnavailable"] = json!(true);
                }
                if card["business"]["start_page"].is_object() {
                    let page = &mut card["business"]["start_page"];
                    page["sticker"] = self.sticker(&page["sticker"]).unwrap_or(Value::Null);
                }
                ready(card)
            }
            Step::BusinessSearch if kind(&v["type"]) == "chatTypePrivate" => Some(Query::Ask(
                json!({"@type":"getUser","user_id":v["type"]["user_id"]}),
                Step::BusinessUser,
            )),
            Step::BusinessUser if kind(v) == "user" => ready(json!({
                "id":v["id"],"name":v["first_name"],"username":v["usernames"]["active_usernames"][0],
                "allowed":kind(&v["type"])=="userTypeBot" && v["type"]["can_connect_to_business"]==true
            })),
            Step::ConnectedBot if kind(v) == "businessConnectedBotInfo" => ready(v["bot"].clone()),
            Step::ConnectedBot if kind(v) == "error" && v["code"] == 404 => ready(json!({})),
            Step::ReplyMessages(id) if kind(v) == "ok" => {
                ready(self.reply_messages.get(&id)?.clone())
            }
            Step::Commands => ready(bots::commands(v, &self.dialogs)),
            Step::Reworded => ready(perks::answer(v)?),
            Step::Effect => ready(self.effect(v)?),
            Step::Callback if kind(v) == "callbackQueryAnswer" => {
                ready(json!({"text":v["text"],"alert":v["show_alert"],"url":v["url"]}))
            }
            Step::Members(id, mut full) => {
                full["members"] = v["members"].clone();
                ready(self.dialogs.profile(id, &full)?)
            }
            // Telegram itself decides whose time it tells, the reason is shown as it is.
            Step::Read => ready(match kind(v) {
                "messageReadDateRead" => json!({"at":v["read_date"]}),
                "messageReadDateUserPrivacyRestricted" => json!({"why":"theirs"}),
                "messageReadDateMyPrivacyRestricted" => json!({"why":"mine"}),
                "messageReadDateTooOld" => json!({"why":"old"}),
                "messageReadDateUnread" => json!({"why":"unread"}),
                "messageViewers" => {
                    let viewers = list(&v["viewers"]).iter().filter_map(|w| {
                        let mut p = self.dialogs.person(num(&w["user_id"]))?;
                        p["at"] = w["view_date"].clone();
                        Some(p)
                    });
                    json!({"viewers":viewers.collect::<Vec<_>>()})
                }
                _ => return None,
            }),
            Step::Peek(chat, rows) => self.peeked(chat, rows, v),
            Step::Waiting(chat) => self.waiting(chat, v),
            Step::Custom if kind(v) == "stickers" => {
                let s = &v["stickers"][0];
                self.sticker(s)?;
                preview(self.stickers.get(&num(&s["sticker"]["id"]))?)
            }
            Step::Mood if kind(v) == "emojiReaction" => {
                let s = &v["static_icon"];
                self.sticker(s)?;
                preview(self.stickers.get(&num(&s["sticker"]["id"]))?)
            }
            Step::Preview(tint) if v["local"]["is_downloading_completed"] == true => {
                ready(json!({"path":v["local"]["path"],"tint":tint}))
            }
            Step::Art(..) if v["local"]["is_downloading_completed"] == true => {
                ready(json!({"path":v["local"]["path"]}))
            }
            // Telegram has no picture after all.
            Step::Art(file, here) => Some(inner(file, here)),
            Step::Head if !string(&v["local"]["path"]).is_empty() => {
                ready(json!({"tags":v["local"]["path"]}))
            }
            Step::Set if kind(v) == "stickerSet" => {
                let mut items = vec![];
                for s in list(&v["stickers"]).iter().take(200) {
                    items.extend(self.sticker(s));
                }
                ready(json!({"id":v["id"],"title":v["title"],"stickers":items,
                    "installed":v["is_installed"] == true && v["is_archived"] != true,
                    "custom":kind(&v["sticker_type"]) == "stickerTypeCustomEmoji"}))
            }
            Step::Stickers if matches!(kind(v), "stickers" | "foundStickers" | "stickerSet") => {
                let mut items = vec![];
                for s in list(&v["stickers"]).iter().take(200) {
                    items.extend(self.sticker(s));
                }
                ready(items.into())
            }
            Step::Message | Step::Sessions => ready(self.inspect_result(v)?),
            step @ (Step::Plain
            | Step::Tools(_)
            | Step::Replies
            | Step::Stories(_)
            | Step::Albums
            | Step::Live { .. }
            | Step::Posts
            | Step::Forwards) => self.managed(step, v),
            step @ (Step::Crowd(..) | Step::Events) => self.crowd_result(step, v),
            step @ (Step::Gifs | Step::Hunter(_) | Step::Found) => self.gif_result(step, v),
            step @ (Step::Follow
            | Step::BusinessLink
            | Step::Behind(_)
            | Step::Invite(_)
            | Step::Preload
            | Step::Find(..)
            | Step::Mention
            | Step::Unseen) => self.link_result(step, v),
            step @ (Step::Market
            | Step::Offers(_)
            | Step::Ledger
            | Step::Premium
            | Step::Checkout(..)
            | Step::Unlock(_)
            | Step::Pay) => self.stars_result(step, v),
            step => self.people_result(step, v),
        }
    }
    pub(super) fn inspect_result(&self, v: &Value) -> Option<Value> {
        Some(match kind(v) {
            "sessions" => list(&v["sessions"])
                .iter()
                .map(|s| {
                    json!({"id":s["id"],"current":s["is_current"],"app":format!("{} {}",string(&s["application_name"]),string(&s["application_version"])),
                        "device":string(&s["device_model"]),"system":format!("{} {}",string(&s["platform"]),string(&s["system_version"])),
                        "active":s["last_active_date"],"place":s["location"],"pending":s["is_password_pending"]})
                })
                .collect(),
            // Reactions of the subscription are for those who have it.
            "messageProperties" => {
                json!({"edit":v["can_be_edited"],"copy":v["can_be_saved"],"forward":v["can_be_forwarded"],"local":v["can_be_deleted_only_for_self"],"all":v["can_be_deleted_for_all_users"],"read":v["can_get_read_date"]==true||v["can_get_viewers"]==true,"pin":v["can_be_pinned"]==true,"stats":v["can_get_statistics"]==true,
                    "elsewhere":v["can_be_replied_in_another_chat"]==true})
            }
            "availableReactions" => {
                let mut result: Vec<Value> = Vec::new();
                // As in Telegram Desktop: the ones put most often, then the last ones, then the rest.
                // Ordinary and custom ones alike.
                for row in ["top_reactions", "recent_reactions", "popular_reactions"] {
                    for r in list(&v[row]) {
                        let t = &r["type"];
                        let one = json!({"emoji":string(&t["emoji"]),"custom":custom(t)});
                        if kind(t) != "reactionTypePaid"
                            && (r["needs_premium"] != true || self.premium())
                            && !result.contains(&one)
                        {
                            result.push(one)
                        }
                    }
                }
                // Where it is allowed, any custom emoji can be a reaction.
                json!({"list":result,"any":v["allow_custom_emoji"] == true && self.premium()})
            }
            "savedMessagesTags" => json!(perks::tags(v)),
            _ => return None,
        })
    }
    pub(super) fn action_query(&self, chat: i64, id: i64, action: Action) -> Option<Value> {
        let m = self.thread.rows.get(&id)?;
        if m.deleted != 0
            || m.state != "sent" && !matches!(action, Action::Delete { revoke: false })
        {
            return None;
        }
        Some(match action {
            // A message of blocks would lose what a text cannot tell.
            Action::Edit { text, entities } if !text.contains('\0') && !m.rich => {
                let n = text.encode_utf16().count();
                let formatted = format::formatted(&text, entities)?;
                if m.plain && n <= 4096 && !text.trim().is_empty() {
                    json!({"@type":"editMessageText","chat_id":chat,"message_id":id,"input_message_content":{"@type":"inputMessageText","text":formatted}})
                } else if m.caption.is_some() && n as i64 <= self.allowed().caption {
                    json!({"@type":"editMessageCaption","chat_id":chat,"message_id":id,"caption":formatted,"show_caption_above_media":m.above})
                } else {
                    return None;
                }
            }
            Action::Delete { revoke } => {
                json!({"@type":"deleteMessages","chat_id":chat,"message_ids":[id],"revoke":revoke})
            }
            Action::Forward { target }
                if self.dialogs.available(target)
                    && self.dialogs.writable(target)
                    && !self.dialogs.items.get(&chat)?.protected
                    && !m.attachment.as_ref().is_some_and(|a| a.locked) =>
            {
                json!({"@type":"forwardMessages","from_chat_id":chat,"chat_id":target,"message_ids":[id],"send_copy":false,"remove_caption":false})
            }
            Action::React {
                emoji,
                custom,
                remove,
            } => {
                let kind = reaction_type(&emoji, custom.as_deref())?;
                let mut q = json!({"@type":if remove {"removeMessageReaction"}else{"addMessageReaction"},"chat_id":chat,"message_id":id,"reaction_type":kind});
                if !remove {
                    q["update_recent_reactions"] = json!(true)
                }
                q
            }
            Action::Pin { on: true, both } => {
                json!({"@type":"pinChatMessage","chat_id":chat,"message_id":id,"disable_notification":false,"only_for_self":!both})
            }
            Action::Pin { on: false, .. } => {
                json!({"@type":"unpinChatMessage","chat_id":chat,"message_id":id})
            }
            Action::Listen
                if m.attachment
                    .as_ref()
                    .is_some_and(|a| a.kind == "voice" && a.ready) =>
            {
                json!({"@type":"openMessageContent","chat_id":chat,"message_id":id})
            }
            _ => return None,
        })
    }
    pub(super) fn special_content(&mut self, cmd: Command) -> Option<Value> {
        Some(match cmd {
            Command::Sticker { file, .. } => {
                let s = self.stickers.get(&file)?;
                json!({"@type":"inputMessageSticker","sticker":{"@type":"inputSticker","sticker":{"@type":"inputFileId","id":file},"width":s["width"],"height":s["height"]},"emoji":s["emoji"]})
            }
            Command::Gif { key, .. } => self.gif_content(&key)?,
            Command::Voice {
                audio,
                duration,
                waveform,
                ..
            } if (1..=300).contains(&duration)
                && audio.len() <= 4_000_000
                && waveform.len() <= 128 =>
            {
                let bytes = STANDARD.decode(audio).ok()?;
                if !bytes.starts_with(b"OggS")
                    || bytes.get(28..36) != Some(b"OpusHead")
                    || STANDARD.decode(&waveform).ok()?.len() != 63
                {
                    return None;
                }
                let mut f = tempfile::Builder::new().suffix(".ogg").tempfile().ok()?;
                f.write_all(&bytes).ok()?;
                let path = self.hold(f)?;
                json!({"@type":"inputMessageVoiceNote","voice_note":{"@type":"inputVoiceNote","voice_note":{"@type":"inputFileLocal","path":path},"duration":duration,"waveform":waveform}})
            }
            Command::Round {
                video,
                duration,
                length,
                ..
            } if (1..=60).contains(&duration)
                && (1..=640).contains(&length)
                && video.len() <= 28_000_000 =>
            {
                let bytes = STANDARD.decode(video).ok()?;
                let mut f = tempfile::Builder::new().suffix(".mp4").tempfile().ok()?;
                f.write_all(&bytes).ok()?;
                if !crate::media::round(f.path(), length) {
                    return None;
                }
                let path = self.hold(f)?;
                json!({"@type":"inputMessageVideoNote","video_note":{"@type":"inputVideoNote","duration":duration,"length":length,
                    "video_note":{"@type":"inputFileLocal","path":path}}})
            }
            _ => return None,
        })
    }
    pub(super) fn send_content(
        &mut self,
        chat: i64,
        answer: Option<sending::Answer>,
        content: Value,
        reply: Reply,
        send: impl FnMut(Value),
    ) {
        let post = sending::Post {
            chat,
            answer,
            ..Default::default()
        };
        self.post(post, vec![vec![content]], reply, send)
    }
}
