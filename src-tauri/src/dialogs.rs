use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;

pub fn num(v: &Value) -> i64 {
    v.as_i64().unwrap_or_default()
}
pub fn string(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
pub fn kind(v: &Value) -> &str {
    string(&v["@type"])
}
pub fn list(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}

pub fn body(content: &Value) -> String {
    let label = match kind(content) {
        "messageText" => return string(&content["text"]["text"]).to_owned(),
        "messagePhoto" => "Фото",
        "messageVideo" => "Видео",
        "messageVoiceNote" => "Голосовое сообщение",
        "messageVideoNote" => "Видеосообщение",
        "messageAnimatedEmoji" => return string(&content["emoji"]).into(),
        "messageSticker" => "Стикер",
        "messageAnimation" => "GIF",
        "messageAudio" => {
            let a = &content["audio"];
            let name = match (string(&a["performer"]), string(&a["title"])) {
                (_, "") => string(&a["file_name"]).to_owned(),
                ("", title) => title.to_owned(),
                (who, title) => format!("{who} – {title}"),
            };
            return if name.is_empty() {
                "Аудио".into()
            } else {
                name
            };
        }
        "messageDocument" => "Файл",
        "messagePoll" => {
            return format!("Опрос · {}", string(&content["poll"]["question"]["text"]))
        }
        "messageCall" if content["is_video"] == true => "Видеозвонок",
        "messageCall" => "Звонок",
        "messageLocation" => "Геопозиция",
        "messageVenue" => "Место",
        "messageContact" => "Контакт",
        "messageDice" => return string(&content["emoji"]).into(),
        "messagePinMessage" => "Закреплено сообщение",
        "messageBasicGroupChatCreate" | "messageSupergroupChatCreate" => "Группа создана",
        "messageChatChangeTitle" => {
            return format!("Новое название: {}", string(&content["title"]))
        }
        "messageChatChangePhoto" => "Обновлено фото чата",
        "messageChatDeletePhoto" => "Фото чата удалено",
        "messageChatAddMembers" => "В группе новый участник",
        "messageChatJoinByLink" | "messageChatJoinByRequest" => "Новый участник по ссылке",
        "messageChatDeleteMember" => "Участник покинул группу",
        "messageContactRegistered" => "Теперь в Telegram",
        "messageScreenshotTaken" => "Сделан снимок экрана",
        "messageChatSetBackground" => "Изменены обои чата",
        "messageChatSetTheme" => "Изменена тема чата",
        "messageChatSetMessageAutoDeleteTime" => "Изменён срок автоудаления",
        "messageVideoChatStarted" => "Начат видеочат",
        "messageVideoChatEnded" => "Видеочат завершён",
        "messageStory" => "История",
        "messageGift" | "messageUpgradedGift" | "messageRefundedUpgradedGift" => "Подарок",
        "messageGiftedPremium" | "messagePremiumGiftCode" => "Подарен Telegram Premium",
        "messageGiftedStars" => "Подарены звёзды",
        "messagePaidMedia" => "Платное фото или видео",
        "messageChecklist" => "Список задач",
        "messageGiveaway" | "messageGiveawayWinners" => "Розыгрыш",
        "messageGroupCall" => "Групповой звонок",
        "messageGame" => "Игра",
        "messageInvoice" => "Счёт",
        "messageExpiredPhoto" => "Одноразовое фото",
        "messageExpiredVideo" => "Одноразовое видео",
        "messageExpiredVoiceNote" => "Одноразовое голосовое",
        "messageExpiredVideoNote" => "Одноразовый кружок",
        _ => "Сообщение не поддерживается",
    };
    let caption = string(&content["caption"]["text"]);
    if caption.is_empty() {
        label.into()
    } else {
        format!("{label} · {caption}")
    }
}

// A picture, a video or a voice that Telegram shows once or for a few seconds. Its content
// is never kept or shown here, only that there was one.
pub fn once(m: &Value) -> Option<Value> {
    let c = &m["content"];
    let hidden = !m["self_destruct_type"].is_null() || c["is_secret"] == true;
    let kind = match kind(c) {
        "messagePhoto" if hidden => "messageExpiredPhoto",
        "messageVideo" if hidden => "messageExpiredVideo",
        "messageVoiceNote" if hidden => "messageExpiredVoiceNote",
        "messageVideoNote" if hidden => "messageExpiredVideoNote",
        k if expired(k) => k,
        _ => return None,
    };
    Some(serde_json::json!({ "@type": kind }))
}
pub fn expired(kind: &str) -> bool {
    kind.starts_with("messageExpired")
}

// The tiny picture that comes inside the message itself, as base64 JPEG.
// Hidden and disappearing media stay hidden in the lists too.
pub fn mini(m: &Value) -> &str {
    let c = &m["content"];
    if c["has_spoiler"] == true || c["is_secret"] == true || !m["self_destruct_type"].is_null() {
        return "";
    }
    string(
        &match kind(c) {
            "messagePhoto" => &c["photo"],
            "messageVideo" => &c["video"],
            "messageAnimation" => &c["animation"],
            "messageVideoNote" => &c["video_note"],
            _ => return "",
        }["minithumbnail"]["data"],
    )
}

// Events shown as a line in the middle of the chat, not as somebody's message.
pub fn service(content: &Value) -> bool {
    let k = kind(content);
    k.starts_with("messageChat")
        || k.starts_with("messageVideoChat")
        || k.starts_with("messageForumTopic")
        || matches!(
            k,
            "messagePinMessage"
                | "messageBasicGroupChatCreate"
                | "messageSupergroupChatCreate"
                | "messageContactRegistered"
                | "messageScreenshotTaken"
                | "messageCustomServiceAction"
        )
}

#[derive(Clone, Copy, Default, PartialEq, Serialize)]
pub struct Presence {
    pub kind: &'static str,
    // When the user was last seen.
    pub at: i64,
    pub members: i64,
    pub online: i64,
}
#[derive(Clone, Default)]
pub struct User {
    pub name: String,
    first: String,
    last: String,
    // The custom emoji beside the name.
    pub emoji: String,
    // The name of the gift that is worn there.
    tag: String,
    look: Look,
    pub photo: i64,
    pub big: i64,
    pub presence: Presence,
    username: String,
    phone: String,
    contact: bool,
    mutual: bool,
    pub premium: bool,
    verified: bool,
    scam: bool,
    gone: bool,
}
// Whether a gift can be offered beside the message field.
#[derive(Clone, Copy, Default, PartialEq, Serialize)]
pub struct Giving {
    button: bool,
    // The birthday, zeros when it is not known.
    day: i64,
    month: i64,
    #[serde(skip)]
    refused: bool,
}
pub fn color(v: &Value) -> Option<String> {
    v.as_i64().map(|c| format!("#{:06x}", c & 0xff_ffff))
}
// Telegram writes a missing custom emoji as "0".
fn emoji_id(v: &Value) -> String {
    match string(v) {
        "0" => String::new(),
        id => id.into(),
    }
}
// The background of a gift: two colours with a pattern of one custom emoji.
#[derive(Clone, Default, PartialEq, Serialize)]
pub struct Paint {
    center: String,
    edge: String,
    // From top to bottom instead of from the centre.
    linear: bool,
    ink: String,
    symbol: String,
    pattern: String,
}
impl Paint {
    pub fn gift(colors: &Value, pattern: &Value) -> Option<Self> {
        Some(Self {
            center: color(&colors["center_color"])?,
            edge: color(&colors["edge_color"])?,
            linear: false,
            ink: color(&colors["text_color"]).unwrap_or_else(|| "#ffffff".into()),
            symbol: color(&colors["symbol_color"]).unwrap_or_else(|| "#000000".into()),
            pattern: emoji_id(pattern),
        })
    }
    pub fn unique(gift: &Value) -> Option<Self> {
        let sticker = &gift["symbol"]["sticker"];
        let custom = &sticker["full_type"]["custom_emoji_id"];
        let pattern = if custom.is_string() {
            custom
        } else {
            &sticker["id"]
        };
        Self::gift(&gift["backdrop"]["colors"], pattern)
    }
}
// How a profile is painted: by the gift worn as a status, or by the chosen colour.
#[derive(Clone, Default, PartialEq)]
struct Look {
    worn: Option<Paint>,
    accent: Option<i64>,
    pattern: String,
}
impl Look {
    fn of(v: &Value) -> Self {
        Self {
            worn: Self::worn(&v["emoji_status"]),
            accent: v["profile_accent_color_id"].as_i64().filter(|id| *id >= 0),
            pattern: emoji_id(&v["profile_background_custom_emoji_id"]),
        }
    }
    fn worn(status: &Value) -> Option<Paint> {
        let t = &status["type"];
        (kind(t) == "emojiStatusTypeUpgradedGift")
            .then(|| Paint::gift(&t["backdrop_colors"], &t["symbol_custom_emoji_id"]))?
    }
}
// An upgraded gift worn as a status looks like its model.
fn status_emoji(v: &Value) -> String {
    let t = &v["type"];
    emoji_id(match kind(t) {
        "emojiStatusTypeUpgradedGift" => &t["model_custom_emoji_id"],
        _ => &t["custom_emoji_id"],
    })
}
// "Restless Jar #21544"
fn tag(status: &Value) -> String {
    let t = &status["type"];
    let title = string(&t["gift_title"]);
    match string(&t["gift_name"]).rsplit_once('-') {
        // Telegram usually writes the number into the title itself.
        Some((_, n)) if !title.is_empty() && !title.contains('#') => format!("{title} #{n}"),
        _ => title.into(),
    }
}
fn presence(v: &Value) -> Presence {
    Presence {
        kind: match kind(v) {
            "userStatusOnline" => "online",
            "userStatusOffline" => "offline",
            "userStatusRecently" => "recently",
            "userStatusLastWeek" => "week",
            "userStatusLastMonth" => "month",
            _ => "long",
        },
        at: num(&v["was_online"]),
        ..Default::default()
    }
}
// The track that a profile shows first.
fn song(a: &Value) -> Option<Value> {
    let (title, artist) = (string(&a["title"]), string(&a["performer"]));
    let title = if title.is_empty() {
        string(&a["file_name"])
    } else {
        title
    };
    (!title.is_empty()).then(|| json!({"title":title,"artist":artist}))
}
fn username(v: &Value) -> String {
    list(&v["usernames"]["active_usernames"])
        .first()
        .map(|n| string(n).to_owned())
        .unwrap_or_default()
}
#[derive(Clone, Default)]
struct Group {
    members: i64,
    username: String,
    // What the user may do there: to be a member, to write, to manage.
    member: bool,
    post: bool,
    admin: bool,
    verified: bool,
    rights: Rights,
}
// What the user may change in a group or a channel.
#[derive(Clone, Default)]
pub struct Rights {
    pub owner: bool,
    pub info: bool,
    pub story: bool,
    pub stories: bool,
    // Posts are signed with the names of their authors.
    pub sign: bool,
    // The chat where subscribers write to the channel, as its administrators see it.
    pub direct: bool,
    // The members: who may be removed, invited and made an administrator.
    pub restrict: bool,
    pub invite: bool,
    pub promote: bool,
    pub username: String,
}
impl Group {
    fn status(&mut self, v: &Value, channel: bool) {
        let rights = &v["rights"];
        let owner = kind(v) == "chatMemberStatusCreator";
        let may = |name: &str| owner || rights[name] == true;
        self.rights.owner = owner;
        self.rights.info = may("can_change_info");
        self.rights.restrict = may("can_restrict_members");
        self.rights.invite = may("can_invite_users");
        self.rights.promote = may("can_promote_members");
        self.rights.story = may("can_post_stories");
        self.rights.stories = may("can_edit_stories") || may("can_post_stories");
        (self.member, self.post, self.admin) = match kind(v) {
            "chatMemberStatusCreator" => (v["is_member"] != false, true, true),
            "chatMemberStatusAdministrator" => {
                (true, !channel || rights["can_post_messages"] == true, true)
            }
            "chatMemberStatusMember" => (true, !channel, false),
            "chatMemberStatusRestricted" => (
                v["is_member"] == true,
                !channel && v["permissions"]["can_send_basic_messages"] == true,
                false,
            ),
            _ => (false, false, false),
        };
    }
}

// An unfinished message, the same on all devices of the user.
#[derive(Clone, Serialize)]
pub struct Draft {
    text: String,
    entities: Vec<Value>,
    answer: i64,
    date: i64,
}
impl Draft {
    fn parse(v: &Value) -> Option<Self> {
        let text = &v["content"]["text"];
        let draft = Self {
            text: string(&text["text"]).into(),
            entities: list(&text["entities"]).to_vec(),
            answer: num(&v["reply_to"]["message_id"]),
            date: num(&v["date"]),
        };
        (!draft.text.is_empty() || draft.answer != 0).then_some(draft)
    }
}

#[derive(Clone, Default, Serialize)]
pub struct Dialog {
    pub kind: &'static str,
    // The user or the group behind the chat.
    pub peer: i64,
    pub online: bool,
    pub emoji: String,
    #[serde(skip)]
    look: Look,
    // The message whose keyboard is shown under the message line.
    #[serde(skip)]
    pub keys: i64,
    pub premium: bool,
    pub verified: bool,
    pub muted: bool,
    // Marked as unread by hand.
    pub marked: bool,
    pub write: bool,
    pub member: bool,
    pub admin: bool,
    pub contact: bool,
    pub blocked: bool,
    #[serde(skip)]
    pub notify: Value,
    // Members may write unless the group forbids it to everyone.
    #[serde(skip)]
    closed: bool,
    // What every member of a group may do.
    #[serde(skip)]
    pub permissions: Value,
    // Whether the history can be erased for oneself and for everyone.
    #[serde(skip)]
    pub erase: (bool, bool),
    #[serde(skip)]
    pub background: Value,
    #[serde(skip)]
    pub theme: String,
    #[serde(skip)]
    big: i64,
    pub id: i64,
    pub title: String,
    pub avatar: i64,
    #[serde(skip)]
    pub protected: bool,
    #[serde(skip)]
    pub ttl: i64,
    pub preview: String,
    // In a group: who has written the last message.
    pub by: String,
    #[serde(skip)]
    from: Value,
    pub date: i64,
    pub unread: i64,
    pub pinned: bool,
    pub channel: bool,
    // The chat with oneself. Telegram titles it with the user's own name.
    pub saved: bool,
    pub read: i64,
    // The last message is the own one: waiting, failed, sent or read.
    tick: &'static str,
    // The message whose tiny picture can be asked for, 0 without a picture.
    thumb: i64,
    #[serde(skip)]
    pub mini: String,
    pub archived: bool,
    // Messages wait there for their time.
    pub scheduled: bool,
    // Unread messages where the user is named, and unread reactions to own ones.
    pub mentions: i64,
    pub hearts: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub draft: Option<Draft>,
    // Only known from a folder, its place in the main list is not loaded yet.
    pub apart: bool,
    // Folder, order and whether it is pinned there.
    #[serde(skip)]
    places: Vec<(i64, i64, bool)>,
    // The place among the archived chats and whether it is pinned there.
    #[serde(skip)]
    vault: (i64, bool),
    #[serde(skip)]
    pub order: i64,
    #[serde(skip)]
    pub last: i64,
}

impl Dialog {
    fn position(&mut self, p: &Value) {
        let order = string(&p["order"])
            .parse()
            .unwrap_or_else(|_| num(&p["order"]));
        let pinned = p["is_pinned"] == true;
        match kind(&p["list"]) {
            "chatListMain" => (self.order, self.pinned) = (order, pinned),
            "chatListArchive" => self.vault = (order, pinned),
            "chatListFolder" => {
                let id = num(&p["list"]["chat_folder_id"]);
                self.places.retain(|f| f.0 != id);
                if order > 0 {
                    self.places.push((id, order, pinned));
                }
            }
            _ => {}
        }
    }
    // Shown in the main list, in the archive or in a folder.
    pub fn listed(&self) -> bool {
        self.order > 0 || self.vault.0 > 0 || self.saved || !self.places.is_empty()
    }
    fn positions(&mut self, v: &Value) {
        self.order = 0;
        self.vault = (0, false);
        self.places.clear();
        for p in list(v) {
            self.position(p)
        }
    }
    fn last(&mut self, m: &Value) {
        self.last = num(&m["id"]);
        self.date = num(&m["date"]);
        self.picture(mini(m));
        self.from = if self.last == 0 || service(&m["content"]) {
            Value::Null
        } else {
            m["sender_id"].clone()
        };
        self.preview = if self.last == 0 {
            String::new()
        } else {
            body(&m["content"]).chars().take(160).collect()
        };
        self.tick = match kind(&m["sending_state"]) {
            _ if m["is_outgoing"] != true || service(&m["content"]) => "",
            "messageSendingStatePending" => "clock",
            "messageSendingStateFailed" => "warn",
            _ => "check",
        };
    }
    fn picture(&mut self, mini: &str) {
        self.thumb = if mini.is_empty() { 0 } else { self.last };
        self.mini = mini.into();
    }
}

const SAVED: &str = "Избранное";

// A folder of chats, as it is kept in Telegram.
#[derive(Clone, Default, Serialize)]
pub struct Folder {
    pub id: i64,
    name: Value,
    icon: String,
    // Chats with something new in them, and whether any of them is not muted.
    unread: i64,
    loud: bool,
    more: bool,
    // Pinned ones first, then by the time of the last message.
    chats: Vec<i64>,
    pinned: Vec<i64>,
    #[serde(skip)]
    loading: bool,
    #[serde(skip)]
    refused: Option<std::time::Instant>,
}

#[derive(Default)]
pub struct Dialogs {
    me: i64,
    pub items: HashMap<i64, Dialog>,
    // The open chat, whose status is on the screen.
    pub focus: i64,
    pub users: HashMap<i64, User>,
    giving: HashMap<i64, Giving>,
    // Basic groups and supergroups have separate identifiers.
    groups: HashMap<(bool, i64), Group>,
    // Default mute of private chats, groups and channels, and the backgrounds of chat themes.
    scopes: HashMap<&'static str, bool>,
    themes: HashMap<String, Value>,
    // Colours of profiles by their number, from top to bottom.
    accents: HashMap<i64, [String; 2]>,
    online: HashMap<i64, i64>,
    pub loading: bool,
    pub end: bool,
    pub failed: bool,
    folders: Vec<Folder>,
    // The same for the archive.
    stowing: bool,
    stowed: bool,
    refused: Option<std::time::Instant>,
}

impl Dialogs {
    pub fn page(&mut self) -> Option<Value> {
        if self.loading || self.end {
            return None;
        }
        self.loading = true;
        self.failed = false;
        Some(
            json!({"@type":"loadChats","chat_list":{"@type":"chatListMain"},"limit":60,"@extra":"dialogs"}),
        )
    }
    // The next chats of a folder. The first ones come at once, so that it can show its number.
    pub fn folder(&mut self, id: i64) -> Option<Value> {
        let f = self.folders.iter_mut().find(|f| f.id == id)?;
        if f.loading || !f.more || f.refused.is_some_and(|t| t.elapsed().as_secs() < 10) {
            return None;
        }
        f.loading = true;
        Some(
            json!({"@type":"loadChats","chat_list":{"@type":"chatListFolder","chat_folder_id":id},"limit":60,"@extra":{"folder":id}}),
        )
    }
    // Folders that have not been asked for their chats yet.
    pub fn unopened(&mut self) -> Vec<Value> {
        let new: Vec<_> = self
            .folders
            .iter()
            .filter(|f| f.more && !f.loading && f.refused.is_none())
            .map(|f| f.id)
            .collect();
        new.into_iter().filter_map(|id| self.folder(id)).collect()
    }
    pub fn folders(&self, rows: &[Dialog]) -> Vec<Folder> {
        let mut folders = self.folders.clone();
        for f in &mut folders {
            let mut chats: Vec<_> = rows
                .iter()
                .filter_map(|d| {
                    let p = d.places.iter().find(|p| p.0 == f.id)?;
                    Some((p.1, d.id, p.2, (d.unread > 0 || d.marked) as i64, d.muted))
                })
                .collect();
            chats.sort_unstable_by_key(|c| std::cmp::Reverse((c.0, c.1)));
            f.unread = chats.iter().map(|c| c.3).sum();
            f.loud = chats.iter().any(|c| c.3 > 0 && !c.4);
            f.pinned = chats.iter().filter(|c| c.2).map(|c| c.1).collect();
            f.chats = chats.into_iter().map(|c| c.1).collect();
        }
        folders
    }
    // Archived chats come in smaller portions, most people never open them.
    pub fn vault(&mut self) -> Option<Value> {
        let recent = |t: std::time::Instant| t.elapsed().as_secs() < 10;
        if self.stowing || self.stowed || self.refused.is_some_and(recent) {
            return None;
        }
        self.stowing = true;
        Some(
            json!({"@type":"loadChats","chat_list":{"@type":"chatListArchive"},"limit":40,"@extra":"vault"}),
        )
    }
    pub fn vault_more(&self) -> bool {
        !self.stowed
    }
    // The chat with oneself may have no messages and no position in the list yet.
    pub fn own(&mut self, id: i64) -> Value {
        self.me = id;
        if let Some(d) = self.items.get_mut(&id) {
            d.title = SAVED.into();
            d.saved = true;
        }
        json!({"@type":"createPrivateChat","user_id":id,"force":false,"@extra":"saved"})
    }
    // Settings of gifts come only with the full information about a person.
    pub fn wanted(&self, chat: i64) -> Vec<i64> {
        let peer = self
            .items
            .get(&chat)
            .filter(|d| d.kind == "user" && !d.saved);
        let own = (!self.giving.contains_key(&self.me)).then_some(self.me);
        peer.map(|d| std::iter::once(d.peer).chain(own).collect())
            .unwrap_or_default()
    }
    pub fn known(&mut self, id: i64, full: &Value) -> bool {
        let settings = &full["gift_settings"];
        let types = &settings["accepted_gift_types"];
        let next = Giving {
            button: settings["show_gift_button"] == true,
            day: num(&full["birthdate"]["day"]),
            month: num(&full["birthdate"]["month"]),
            refused: types.is_object()
                && [
                    "unlimited_gifts",
                    "limited_gifts",
                    "upgraded_gifts",
                    "premium_subscription",
                ]
                .iter()
                .all(|t| types[*t] != true),
        };
        self.giving.insert(id, next) != Some(next)
    }
    // The setting of either side turns the button on for both.
    pub fn giving(&self, chat: i64) -> Option<Giving> {
        let d = self.items.get(&chat)?;
        let person = self.users.get(&d.peer)?;
        let theirs = self.giving.get(&d.peer)?;
        if d.kind != "user"
            || d.saved
            || theirs.refused
            || person.gone
            || matches!(person.presence.kind, "bot" | "service")
        {
            return None;
        }
        let mine = self.giving.get(&self.me).is_some_and(|g| g.button);
        Some(Giving {
            button: theirs.button || mine,
            ..*theirs
        })
    }
    pub fn available(&self, id: i64) -> bool {
        self.items.get(&id).is_some_and(Dialog::listed)
    }
    pub fn sorted(&self) -> Vec<Dialog> {
        let mut rows: Vec<_> = self
            .items
            .values()
            .filter(|d| d.listed())
            .cloned()
            .collect();
        for d in &mut rows {
            self.fill(d);
        }
        rows.sort_unstable_by_key(|d| std::cmp::Reverse((d.order.max(d.vault.0), d.id)));
        rows
    }
    pub fn dialog(&self, id: i64) -> Option<Dialog> {
        let mut d = self.items.get(&id)?.clone();
        self.fill(&mut d);
        Some(d)
    }
    fn group(&self, d: &Dialog) -> Option<&Group> {
        self.groups.get(&(d.id < -1_000_000_000_000, d.peer))
    }
    // Everything that comes from the user or the group behind the chat.
    fn fill(&self, d: &mut Dialog) {
        d.write = self.writable(d.id);
        d.member = true;
        d.archived = d.order == 0 && d.vault.0 > 0;
        d.apart = d.order == 0 && d.vault.0 == 0 && !d.saved;
        if d.archived {
            d.pinned = d.vault.1;
        }
        if d.saved || d.channel {
            d.tick = "";
        } else if d.tick == "check" && d.last <= d.read {
            d.tick = "checks";
        }
        if d.notify["use_default_mute_for"] != false {
            d.muted = self.scopes.get(d.kind).copied().unwrap_or_default();
        } else {
            d.muted = num(&d.notify["mute_for"]) > 0;
        }
        if d.kind == "group" {
            d.by = match num(&d.from["user_id"]) {
                0 => self.name(&d.from),
                id if id == self.me => "Вы".into(),
                _ => self.name(&d.from),
            };
        }
        if d.kind != "user" {
            if let Some(g) = self.group(d) {
                d.member = g.member;
                d.admin = g.admin;
                d.verified = g.verified;
            }
        } else if let Some(u) = self.users.get(&d.peer).filter(|_| !d.saved) {
            d.online = u.presence.kind == "online";
            d.emoji = u.emoji.clone();
            d.premium = u.premium;
            d.verified = u.verified;
            d.contact = u.contact;
        }
    }
    // The own number and name, as a contact for a bot that has asked for them.
    pub fn contact(&self, id: i64) -> Option<Value> {
        let u = self.users.get(&id).filter(|u| !u.phone.is_empty())?;
        Some(
            json!({"phone_number":u.phone,"first_name":u.first,"last_name":u.last,"vcard":"","user_id":id}),
        )
    }
    pub fn rights(&self, id: i64) -> Rights {
        // Everybody has stories of their own.
        if id != 0 && id == self.me() {
            return Rights {
                story: true,
                stories: true,
                ..Default::default()
            };
        }
        let group = self.items.get(&id).and_then(|d| self.group(d));
        group.map(|g| g.rights.clone()).unwrap_or_default()
    }
    // Whether the user may write to the chat.
    pub fn writable(&self, id: i64) -> bool {
        let Some(d) = self.items.get(&id) else {
            return false;
        };
        match d.kind {
            "channel" => self.group(d).is_some_and(|g| g.post),
            "group" => self
                .group(d)
                .is_none_or(|g| g.post && g.member && (g.admin || !d.closed)),
            _ => !d.channel && d.peer != 777000 && self.users.get(&d.peer).is_none_or(|u| !u.gone),
        }
    }
    // The background chosen in Telegram for this chat, or the one of its theme.
    pub fn background(&self, id: i64) -> Option<&Value> {
        let d = self.items.get(&id)?;
        if !d.background["background"].is_null() {
            return Some(&d.background);
        }
        self.themes.get(&d.theme)
    }
    pub fn name(&self, sender: &Value) -> String {
        if let Some(id) = sender["user_id"].as_i64() {
            self.users.get(&id).map(|u| u.name.clone())
        } else {
            self.items
                .get(&num(&sender["chat_id"]))
                .map(|c| c.title.clone())
        }
        .unwrap_or_default()
    }
    // The name and the photo of who has written or reacted.
    pub fn someone(&self, sender: &Value) -> Option<Value> {
        if let Some(id) = sender["user_id"].as_i64() {
            let u = self.users.get(&id)?;
            return Some(json!({"id":id,"title":u.name,"avatar":u.photo}));
        }
        let d = self.items.get(&num(&sender["chat_id"]))?;
        Some(json!({"id":d.id,"title":d.title,"avatar":d.avatar}))
    }
    pub fn status(&self, chat: i64) -> Presence {
        let Some(d) = self.items.get(&chat) else {
            return Presence::default();
        };
        if d.kind == "user" {
            return if d.saved {
                Presence::default()
            } else {
                self.users
                    .get(&d.peer)
                    .map(|u| u.presence)
                    .unwrap_or_default()
            };
        }
        Presence {
            kind: d.kind,
            members: self
                .groups
                .get(&(chat < -1_000_000_000_000, d.peer))
                .map_or(0, |g| g.members),
            online: self.online.get(&chat).copied().unwrap_or_default(),
            at: 0,
        }
    }
    pub fn me(&self) -> i64 {
        self.me
    }
    // The small picture of a person or a chat.
    pub fn face(&self, id: i64) -> i64 {
        let person = self.users.get(&id).map(|u| u.photo);
        person
            .or_else(|| self.items.get(&id).map(|d| d.avatar))
            .unwrap_or_default()
    }
    pub fn person(&self, id: i64) -> Option<Value> {
        let u = self.users.get(&id)?;
        Some(
            json!({"id":id,"title":u.name,"avatar":u.photo,"emoji":u.emoji,"premium":u.premium,"username":u.username,"status":u.presence}),
        )
    }
    // The public name of a chat or of the person behind it.
    pub fn handle(&self, id: i64) -> &str {
        let Some(d) = self.items.get(&id) else {
            return "";
        };
        match self.group(d) {
            Some(g) => &g.rights.username,
            None => self.users.get(&d.peer).map_or("", |u| &u.username),
        }
    }
    // Full-size profile photos that the interface may ask for.
    pub fn portrait(&self, file: i64) -> bool {
        file > 0
            && (self
                .users
                .values()
                .any(|u| u.big == file || u.photo == file)
                || self
                    .items
                    .values()
                    .any(|d| d.big == file || d.avatar == file))
    }
    pub fn full_info(&self, id: i64) -> Option<Value> {
        if self.users.contains_key(&id) {
            return Some(json!({"@type":"getUserFullInfo","user_id":id}));
        }
        let d = self.items.get(&id)?;
        Some(if d.kind == "user" {
            json!({"@type":"getUserFullInfo","user_id":d.peer})
        } else if id < -1_000_000_000_000 {
            json!({"@type":"getSupergroupFullInfo","supergroup_id":d.peer})
        } else {
            json!({"@type":"getBasicGroupFullInfo","basic_group_id":d.peer})
        })
    }
    fn paint(&self, look: &Look) -> Option<Paint> {
        look.worn.clone().or_else(|| {
            let [top, bottom] = self.accents.get(&look.accent?)?;
            Some(Paint {
                center: top.clone(),
                edge: bottom.clone(),
                linear: true,
                ink: "#ffffff".into(),
                symbol: "#ffffff".into(),
                pattern: look.pattern.clone(),
            })
        })
    }
    // The card is useful even when Telegram refuses the detailed part.
    pub fn profile(&self, id: i64, full: &Value) -> Option<Value> {
        let person = self
            .items
            .get(&id)
            .filter(|d| d.kind == "user")
            .map(|d| d.peer);
        if let Some((id, u)) = person
            .or(Some(id))
            .and_then(|id| Some((id, self.users.get(&id)?)))
        {
            let channel = num(&full["personal_chat_id"]);
            let mut card = json!({"kind":"user","id":id,"title":u.name,"first":u.first,"last":u.last,"username":u.username,
                "phone":u.phone,"contact":u.contact,"mutual":u.mutual,"premium":u.premium,"verified":u.verified,"scam":u.scam,
                "emoji":u.emoji,"tag":u.tag,"paint":self.paint(&u.look),"bot":u.presence.kind=="bot","service":id==777000||u.gone,
                "status":u.presence,"avatar":u.photo,"big":u.big,"me":id==self.me,
                "about":full["bio"]["text"].as_str().or(full["bot_info"]["short_description"].as_str()).unwrap_or_default(),
                "birthdate":full["birthdate"],"common":num(&full["group_in_common_count"]),"members":[],
                "call":full["can_be_called"]==true,"video":full["supports_video_calls"]==true,
                "blocked":kind(&full["block_list"])=="blockListMain","gifts":num(&full["gift_count"]),
                "note":string(&full["note"]["text"]),"business":full["business_info"]});
            let rating = |r: &Value| {
                r["level"].is_number().then(|| json!({"level":r["level"],"last":r["is_maximum_level_reached"]==true,
                    "points":r["rating"],"from":r["current_level_rating"],"to":r["next_level_rating"]}))
            };
            card["rating"] = json!(rating(&full["rating"]));
            // Only for oneself: what the level will be when the last purchases count.
            card["soon"] = json!(rating(&full["pending_rating"]));
            card["soon_at"] = json!(num(&full["pending_rating_date"]));
            card["song"] = json!(song(&full["first_profile_audio"]));
            card["stories"] = json!(full["has_posted_to_profile_stories"] == true);
            card["personal"] = json!(self
                .items
                .get(&channel)
                .map(|d| json!({"id":d.id,"title":d.title,"avatar":d.avatar,
                "preview":d.preview,"thumb":d.thumb,"date":d.date,"status":self.status(d.id)})));
            return Some(card);
        }
        let d = self.items.get(&id)?;
        let members: Vec<Value> = list(&full["members"])
            .iter()
            .filter_map(|m| {
                let mut p = self.person(num(&m["member_id"]["user_id"]))?;
                p["role"] = json!(match kind(&m["status"]) {
                    "chatMemberStatusCreator" => "владелец",
                    "chatMemberStatusAdministrator" => "админ",
                    _ => "",
                });
                Some(p)
            })
            .collect();
        let g = self.group(d).cloned().unwrap_or_default();
        Some(
            json!({"kind":d.kind,"id":id,"title":d.title,"emoji":d.emoji,"paint":self.paint(&d.look),"verified":g.verified,"member":g.member,"admin":g.admin,
            "username":g.username,"link":string(&full["invite_link"]["invite_link"]),
            "status":self.status(id),"avatar":d.avatar,"big":d.big,"me":false,
            "about":string(&full["description"]),"members":members}),
        )
    }
    pub fn update(&mut self, v: &Value) -> bool {
        if v["@extra"] == "dialogs" {
            self.loading = false;
            self.end = v["code"] == 404;
            self.failed = kind(v) == "error" && !self.end;
            return true;
        }
        if v["@extra"] == "vault" {
            self.stowing = false;
            // Any other refusal is tried again, but not at once.
            self.stowed = v["code"] == 404;
            self.refused = (kind(v) == "error" && !self.stowed).then(std::time::Instant::now);
            return true;
        }
        if let Some(id) = v["@extra"]["folder"].as_i64() {
            let Some(f) = self.folders.iter_mut().find(|f| f.id == id) else {
                return false;
            };
            f.loading = false;
            f.more = v["code"] != 404;
            f.refused = (kind(v) == "error" && f.more).then(std::time::Instant::now);
            return true;
        }
        match kind(v) {
            "updateChatFolders" => {
                let mut old = std::mem::take(&mut self.folders);
                self.folders = list(&v["chat_folders"])
                    .iter()
                    .map(|f| {
                        let id = num(&f["id"]);
                        let was = old.iter_mut().find(|o| o.id == id).map(std::mem::take);
                        Folder {
                            id,
                            name: f["name"]["text"].clone(),
                            icon: string(&f["icon"]["name"]).into(),
                            ..was.unwrap_or(Folder {
                                more: true,
                                ..Default::default()
                            })
                        }
                    })
                    .collect();
                return true;
            }
            "updateUser" => {
                let u = &v["user"];
                let id = num(&u["id"]);
                let name = format!("{} {}", string(&u["first_name"]), string(&u["last_name"]));
                let deleted = kind(&u["type"]) == "userTypeDeleted";
                let user = User {
                    first: string(&u["first_name"]).into(),
                    last: string(&u["last_name"]).into(),
                    emoji: status_emoji(&u["emoji_status"]),
                    tag: tag(&u["emoji_status"]),
                    look: Look::of(u),
                    mutual: u["is_mutual_contact"] == true,
                    scam: u["verification_status"]["is_scam"] == true
                        || u["verification_status"]["is_fake"] == true,
                    gone: deleted,
                    name: if deleted {
                        "Удалённый аккаунт".into()
                    } else {
                        name.trim().to_owned()
                    },
                    photo: num(&u["profile_photo"]["small"]["id"]),
                    big: num(&u["profile_photo"]["big"]["id"]),
                    presence: match kind(&u["type"]) {
                        _ if id == 777000 => Presence {
                            kind: "service",
                            ..Default::default()
                        },
                        "userTypeBot" => Presence {
                            kind: "bot",
                            ..Default::default()
                        },
                        _ => presence(&u["status"]),
                    },
                    username: username(u),
                    phone: string(&u["phone_number"]).into(),
                    contact: u["is_contact"] == true,
                    premium: u["is_premium"] == true,
                    verified: u["verification_status"]["is_verified"] == true,
                };
                let shown = self.users.get(&id).is_none_or(|old| {
                    old.emoji != user.emoji
                        || old.premium != user.premium
                        || old.contact != user.contact
                });
                self.users.insert(id, user);
                return id == self.focus || id == self.me || shown && self.available(id);
            }
            "updateProfileAccentColors" => {
                self.accents = list(&v["colors"])
                    .iter()
                    .filter_map(|c| {
                        let colors = list(&c["dark_theme_colors"]["background_colors"]);
                        let top = color(colors.first()?)?;
                        let bottom = colors.get(1).and_then(color).unwrap_or(top.clone());
                        Some((num(&c["id"]), [top, bottom]))
                    })
                    .collect();
                return false;
            }
            "updateUserFullInfo" => {
                return self.known(num(&v["user_id"]), &v["user_full_info"]);
            }
            "updateUserStatus" => {
                let id = num(&v["user_id"]);
                let Some(u) = self.users.get_mut(&id) else {
                    return false;
                };
                if matches!(u.presence.kind, "bot" | "service") {
                    return false;
                }
                let before = std::mem::replace(&mut u.presence, presence(&v["status"]));
                let changed = before != u.presence;
                // Other people's times change all the time, the list shows only the dot.
                let dot = (before.kind == "online") != (u.presence.kind == "online");
                return changed && (id == self.focus || dot && self.available(id));
            }
            "updateBasicGroup" | "updateSupergroup" => {
                let supergroup = kind(v) == "updateSupergroup";
                let g = &v[if supergroup {
                    "supergroup"
                } else {
                    "basic_group"
                }];
                let entry = self.groups.entry((supergroup, num(&g["id"]))).or_default();
                // The count is zero while it is unknown.
                if num(&g["member_count"]) > 0 {
                    entry.members = num(&g["member_count"]);
                }
                entry.username = username(g);
                entry.verified = g["verification_status"]["is_verified"] == true;
                entry.status(&g["status"], g["is_channel"] == true);
                entry.rights.sign = g["sign_messages"] == true;
                entry.rights.direct = g["is_administered_direct_messages_group"] == true;
                entry.rights.username = entry.username.clone();
                return self.focus < 0;
            }
            "updateSupergroupFullInfo" => {
                let n = num(&v["supergroup_full_info"]["member_count"]);
                if n > 0 {
                    self.groups
                        .entry((true, num(&v["supergroup_id"])))
                        .or_default()
                        .members = n;
                }
                return self.focus < 0;
            }
            "updateScopeNotificationSettings" => {
                let scope = match kind(&v["scope"]) {
                    "notificationSettingsScopePrivateChats" => "user",
                    "notificationSettingsScopeGroupChats" => "group",
                    _ => "channel",
                };
                let muted = num(&v["notification_settings"]["mute_for"]) > 0;
                return self.scopes.insert(scope, muted) != Some(muted);
            }
            "updateEmojiChatThemes" => {
                self.themes = list(&v["chat_themes"])
                    .iter()
                    .map(|t| {
                        let background = &t["dark_settings"]["background"];
                        (
                            string(&t["name"]).to_owned(),
                            json!({"background":background,"dark_theme_dimming":0}),
                        )
                    })
                    .filter(|(_, b)| !b["background"].is_null())
                    .collect();
                return true;
            }
            "updateChatReplyMarkup" => {
                if let Some(d) = self.items.get_mut(&num(&v["chat_id"])) {
                    d.keys = num(&v["reply_markup_message"]["id"]);
                }
            }
            "updateChatOnlineMemberCount" => {
                let chat = num(&v["chat_id"]);
                self.online.insert(chat, num(&v["online_member_count"]));
                return chat == self.focus;
            }
            "updateNewChat" => {
                let c = &v["chat"];
                if kind(&c["type"]) == "chatTypeSecret" {
                    return false;
                }
                let id = num(&c["id"]);
                let t = &c["type"];
                let (sort, peer) = match kind(t) {
                    "chatTypeBasicGroup" => ("group", num(&t["basic_group_id"])),
                    "chatTypeSupergroup" if t["is_channel"] == true => {
                        ("channel", num(&t["supergroup_id"]))
                    }
                    "chatTypeSupergroup" => ("group", num(&t["supergroup_id"])),
                    _ => ("user", num(&t["user_id"])),
                };
                let mut d = Dialog {
                    id,
                    kind: sort,
                    peer,
                    big: num(&c["photo"]["big"]["id"]),
                    title: string(&c["title"]).into(),
                    avatar: num(&c["photo"]["small"]["id"]),
                    protected: c["has_protected_content"] != false,
                    ttl: num(&c["message_auto_delete_time"]),
                    unread: num(&c["unread_count"]),
                    read: num(&c["last_read_outbox_message_id"]),
                    channel: c["type"]["is_channel"] == true,
                    marked: c["is_marked_as_unread"] == true,
                    blocked: kind(&c["block_list"]) == "blockListMain",
                    notify: c["notification_settings"].clone(),
                    closed: c["permissions"]["can_send_basic_messages"] == false,
                    permissions: c["permissions"].clone(),
                    erase: (
                        c["can_be_deleted_only_for_self"] == true,
                        c["can_be_deleted_for_all_users"] == true,
                    ),
                    background: c["background"].clone(),
                    theme: string(&c["theme"]["name"]).into(),
                    emoji: status_emoji(&c["emoji_status"]),
                    look: Look::of(c),
                    keys: num(&c["reply_markup_message_id"]),
                    scheduled: c["has_scheduled_messages"] == true,
                    mentions: num(&c["unread_mention_count"]),
                    hearts: num(&c["unread_reaction_count"]),
                    draft: Draft::parse(&c["draft_message"]),
                    ..Default::default()
                };
                if id == self.me && id != 0 {
                    d.title = SAVED.into();
                    d.saved = true;
                }
                d.positions(&c["positions"]);
                d.last(&c["last_message"]);
                let visible = d.listed();
                self.items.insert(id, d);
                return visible;
            }
            _ => {}
        }
        let Some(d) = self.items.get_mut(&num(&v["chat_id"])) else {
            return false;
        };
        let visible = d.listed();
        match kind(v) {
            "updateChatPosition" => d.position(&v["position"]),
            "updateChatPhoto" => {
                d.avatar = num(&v["photo"]["small"]["id"]);
                d.big = num(&v["photo"]["big"]["id"])
            }
            "updateChatEmojiStatus" => {
                d.emoji = status_emoji(&v["emoji_status"]);
                d.look.worn = Look::worn(&v["emoji_status"]);
            }
            "updateChatAccentColors" => {
                let worn = d.look.worn.take();
                d.look = Look {
                    worn,
                    ..Look::of(v)
                };
            }
            "updateChatNotificationSettings" => d.notify = v["notification_settings"].clone(),
            "updateChatIsMarkedAsUnread" => d.marked = v["is_marked_as_unread"] == true,
            "updateChatBlockList" => d.blocked = kind(&v["block_list"]) == "blockListMain",
            "updateChatPermissions" => {
                d.permissions = v["permissions"].clone();
                d.closed = v["permissions"]["can_send_basic_messages"] == false
            }
            "updateChatBackground" => d.background = v["background"].clone(),
            "updateChatTheme" => d.theme = string(&v["theme"]["name"]).into(),
            "updateChatHasProtectedContent" => d.protected = v["has_protected_content"] != false,
            "updateChatMessageAutoDeleteTime" => d.ttl = num(&v["message_auto_delete_time"]),
            "updateChatTitle" if !d.saved => d.title = string(&v["title"]).into(),
            "updateChatLastMessage" => {
                d.last(&v["last_message"]);
                d.positions(&v["positions"])
            }
            "updateChatDraftMessage" => {
                d.draft = Draft::parse(&v["draft_message"]);
                d.positions(&v["positions"])
            }
            "updateChatHasScheduledMessages" => d.scheduled = v["has_scheduled_messages"] == true,
            "updateChatUnreadMentionCount" | "updateMessageMentionRead" => {
                d.mentions = num(&v["unread_mention_count"])
            }
            "updateChatUnreadReactionCount" | "updateMessageUnreadReactions" => {
                d.hearts = num(&v["unread_reaction_count"])
            }
            "updateChatReadInbox" => d.unread = num(&v["unread_count"]),
            "updateChatReadOutbox" => d.read = num(&v["last_read_outbox_message_id"]),
            "updateMessageContent" if d.last == num(&v["message_id"]) => {
                d.preview = body(&v["new_content"]).chars().take(160).collect();
                d.picture(mini(&json!({"content":v["new_content"]})))
            }
            "updateDeleteMessages"
                if v["from_cache"] != true
                    && list(&v["message_ids"]).iter().any(|id| num(id) == d.last) =>
            {
                d.last(&Value::Null)
            }
            _ => return false,
        }
        visible || d.listed()
    }
}

#[test]
fn statuses_and_profiles() {
    let mut d = Dialogs::default();
    let status = |s: Value| json!({"@type":"updateUserStatus","user_id":5,"status":s});
    d.update(&json!({"@type":"updateUser","user":{"id":5,"first_name":"Анна","last_name":"К","phone_number":"7900",
        "usernames":{"active_usernames":["anna"]},"status":{"@type":"userStatusRecently"},"type":{"@type":"userTypeRegular"},
        "profile_photo":{"small":{"id":31},"big":{"id":32}}}}));
    d.update(&json!({"@type":"updateNewChat","chat":{"id":5,"title":"Анна К","type":{"@type":"chatTypePrivate","user_id":5},
        "positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}));
    assert_eq!(d.status(5).kind, "recently");
    // The dot in the list changes, the exact time matters only for the open chat.
    assert!(d.update(&status(json!({"@type":"userStatusOnline","expires":100}))));
    assert!(d.sorted()[0].online);
    assert!(d.update(&status(
        json!({"@type":"userStatusOffline","was_online":90})
    )));
    assert!(!d.update(&status(
        json!({"@type":"userStatusOffline","was_online":95})
    )));
    d.focus = 5;
    assert!(d.update(&status(
        json!({"@type":"userStatusOffline","was_online":99})
    )));
    assert_eq!((d.status(5).kind, d.status(5).at), ("offline", 99));
    assert_eq!(d.full_info(5).unwrap()["@type"], "getUserFullInfo");
    let card = d
        .profile(
            5,
            &json!({"@type":"userFullInfo","bio":{"text":"Привет"},"group_in_common_count":2}),
        )
        .unwrap();
    assert_eq!(card["username"], "anna");
    assert_eq!(card["about"], "Привет");
    assert_eq!(
        d.profile(5, &json!({"@type":"error"})).unwrap()["phone"],
        "7900"
    );
    assert!(d.portrait(32) && !d.portrait(33) && !d.portrait(0));

    let group = -1_000_000_000_044i64;
    d.update(&json!({"@type":"updateSupergroup","supergroup":{"id":44,"member_count":12}}));
    d.update(&json!({"@type":"updateNewChat","chat":{"id":group,"title":"Группа","type":{"@type":"chatTypeSupergroup","supergroup_id":44,"is_channel":false}}}));
    d.update(
        &json!({"@type":"updateChatOnlineMemberCount","chat_id":group,"online_member_count":3}),
    );
    let s = d.status(group);
    assert_eq!((s.kind, s.members, s.online), ("group", 12, 3));
    assert_eq!(d.full_info(group).unwrap()["supergroup_id"], 44);
    // A bot has no last seen time.
    d.update(&json!({"@type":"updateUser","user":{"id":6,"first_name":"B","type":{"@type":"userTypeBot"}}}));
    d.update(&json!({"@type":"updateUserStatus","user_id":6,"status":{"@type":"userStatusOffline","was_online":1}}));
    assert_eq!(d.users[&6].presence.kind, "bot");
}

#[test]
fn profiles_are_painted_by_the_worn_gift() {
    let mut d = Dialogs::default();
    d.update(&json!({"@type":"updateProfileAccentColors","colors":[{"id":4,"dark_theme_colors":{"background_colors":[1,2]}},
        {"id":5,"dark_theme_colors":{"background_colors":[3]}}]}));
    let user = |status: Value, accent: i64| {
        json!({"@type":"updateUser","user":{"id":5,"first_name":"Анна","type":{"@type":"userTypeRegular"},
        "emoji_status":status,"profile_accent_color_id":accent,"profile_background_custom_emoji_id":"99"}})
    };
    let paint = |d: &Dialogs| d.profile(5, &Value::Null).unwrap()["paint"].clone();
    d.update(&user(Value::Null, -1));
    assert!(paint(&d).is_null());
    d.update(&user(Value::Null, 4));
    assert_eq!(paint(&d)["linear"], true);
    assert_eq!(paint(&d)["edge"], "#000002");
    assert_eq!(paint(&d)["pattern"], "99");
    d.update(&user(Value::Null, 5));
    assert_eq!(paint(&d)["edge"], "#000003");
    let gift = json!({"type":{"@type":"emojiStatusTypeUpgradedGift","model_custom_emoji_id":"70","symbol_custom_emoji_id":"710",
        "gift_title":"Restless Jar","gift_name":"RestlessJar-21","backdrop_colors":{"center_color":10,"edge_color":11,"symbol_color":12,"text_color":13}}});
    let mut numbered = gift.clone();
    numbered["type"]["gift_title"] = json!("Restless Jar #21");
    for v in [numbered, gift] {
        d.update(&user(v, 4));
        assert_eq!(
            d.profile(5, &Value::Null).unwrap()["tag"],
            "Restless Jar #21"
        );
    }
    assert_eq!(
        paint(&d),
        json!({"center":"#00000a","edge":"#00000b","linear":false,"ink":"#00000d","symbol":"#00000c","pattern":"710"})
    );
}

#[test]
fn saved_messages_are_always_listed() {
    let chat = |id: i64, order: &str| json!({"@type":"updateNewChat","chat":{"id":id,"title":"Имя Фамилия","positions":[{"list":{"@type":"chatListMain"},"order":order}]}});
    // The identifier may arrive before or after the chat.
    for early in [true, false] {
        let mut d = Dialogs::default();
        if early {
            d.own(7);
        }
        assert_eq!(d.update(&chat(7, "0")), early);
        d.update(&chat(8, "5"));
        let q = d.own(7);
        assert_eq!(q["@type"], "createPrivateChat");
        assert_eq!(q["user_id"], 7);
        let rows = d.sorted();
        assert_eq!(rows.iter().map(|d| d.id).collect::<Vec<_>>(), [8, 7]);
        assert_eq!(rows[1].title, "Избранное");
        assert!(rows[1].saved && !rows[0].saved);
        assert!(d.available(7) && !d.available(9));
        d.update(&json!({"@type":"updateChatTitle","chat_id":7,"title":"Новое имя"}));
        assert_eq!(d.items[&7].title, "Избранное");
        d.update(&json!({"@type":"updateChatPosition","chat_id":7,"position":{"list":{"@type":"chatListMain"},"order":"9"}}));
        assert_eq!(d.sorted()[0].id, 7);
    }
    // Before sign-in the identifier is unknown and nothing may be marked.
    let mut d = Dialogs::default();
    d.update(&chat(0, "1"));
    assert!(!d.items[&0].saved);
}

#[test]
fn list_order_and_removal() {
    let mut d = Dialogs::default();
    assert!(d.page().is_some());
    assert!(d.page().is_none());
    for (id, order) in [(1, "9007199254740993"), (2, "9007199254740992")] {
        d.update(&json!({"@type":"updateNewChat","chat":{"id":id,"positions":[{"list":{"@type":"chatListMain"},"order":order}]}}));
    }
    assert_eq!(d.sorted()[0].id, 1);
    d.update(&json!({"@type":"updateChatPosition","chat_id":1,"position":{"list":{"@type":"chatListMain"},"order":"0"}}));
    assert_eq!(d.sorted()[0].id, 2);
    d.update(&json!({"@type":"error","code":404,"@extra":"dialogs"}));
    assert!(d.end && !d.failed);
}

#[test]
fn folders_have_their_own_order() {
    let mut d = Dialogs::default();
    let info = |id: i64, name: &str| json!({"id":id,"name":{"text":{"text":name,"entities":[]}},"icon":{"name":"Work"}});
    let place = |id: i64, order: &str, pinned: bool| json!({"list":{"@type":"chatListFolder","chat_folder_id":id},"order":order,"is_pinned":pinned});
    d.update(
        &json!({"@type":"updateChatFolders","chat_folders":[info(2,"Работа"), info(3,"Дом")]}),
    );
    let asked = d.unopened();
    assert_eq!(asked.len(), 2);
    assert_eq!(asked[0]["chat_list"]["chat_folder_id"], 2);
    assert!(d.unopened().is_empty() && d.folder(2).is_none());
    let mut chat = |id: i64, positions: Value, unread: i64| {
        d.update(&json!({"@type":"updateNewChat","chat":{"id":id,"title":"Ч","unread_count":unread,"positions":positions}}));
    };
    let main = json!({"list":{"@type":"chatListMain"},"order":"5"});
    chat(1, json!([main, place(2, "5", false)]), 4);
    chat(7, json!([place(2, "9", true), place(3, "9", false)]), 0);
    let rows = d.sorted();
    // The second chat is known only from the folders.
    assert_eq!(
        rows.iter().map(|r| (r.id, r.apart)).collect::<Vec<_>>(),
        [(1, false), (7, true)]
    );
    let f = d.folders(&rows);
    assert_eq!((f[0].chats.clone(), f[0].unread), (vec![7, 1], 1));
    assert_eq!(
        (f[0].pinned.clone(), f[1].chats.clone()),
        (vec![7], vec![7])
    );
    assert_eq!(string(&f[0].name["text"]), "Работа");
    // Taken out of a folder, and all of them are loaded.
    d.update(&json!({"@type":"updateChatPosition","chat_id":1,"position":place(2, "0", false)}));
    d.update(&json!({"@type":"error","code":404,"@extra":{"folder":2}}));
    let f = d.folders(&d.sorted());
    assert_eq!(
        (f[0].chats.clone(), f[0].more, f[1].more),
        (vec![7], false, true)
    );
    // Another name keeps what is known about it.
    d.update(&json!({"@type":"updateChatFolders","chat_folders":[info(2,"Дела")]}));
    let f = d.folders(&d.sorted());
    assert_eq!((f.len(), f[0].more), (1, false));
}
#[test]
fn a_group_says_who_has_written_last() {
    let mut d = Dialogs::default();
    d.me = 5;
    d.update(&json!({"@type":"updateUser","user":{"id":6,"first_name":"Аня","last_name":""}}));
    let last = |sender: Value, content: Value| json!({"id":9,"date":5,"sender_id":sender,"content":content});
    let text = json!({"@type":"messageText","text":{"text":"Привет"}});
    d.update(&json!({"@type":"updateNewChat","chat":{"id":-7,"title":"Г","type":{"@type":"chatTypeBasicGroup","basic_group_id":7},
        "positions":[{"list":{"@type":"chatListMain"},"order":"9"}],"last_message":last(json!({"user_id":6}), text.clone())}}));
    assert_eq!(d.sorted()[0].by, "Аня");
    let mut next = |m: Value| {
        d.update(&json!({"@type":"updateChatLastMessage","chat_id":-7,"last_message":m,"positions":[{"list":{"@type":"chatListMain"},"order":"9"}]}));
        d.sorted()[0].by.clone()
    };
    assert_eq!(next(last(json!({"user_id":5}), text)), "Вы");
    // What the group says about itself has nobody's name.
    assert_eq!(
        next(last(
            json!({"user_id":6}),
            json!({"@type":"messageChatDeletePhoto"})
        )),
        ""
    );
}
#[test]
fn archived_chats_and_pictures_in_the_list() {
    let mut d = Dialogs::default();
    let place = |list: &str, order: &str, pinned: bool| json!({"list":{"@type":list},"order":order,"is_pinned":pinned});
    let photo = |id: i64, more: Value| {
        let mut m = json!({"id":id,"date":5,"content":{"@type":"messagePhoto","photo":{"minithumbnail":{"data":"AAAA"}},"caption":{"text":"Море"}}});
        for (k, v) in more.as_object().unwrap() {
            m[k] = v.clone()
        }
        m
    };
    assert_eq!(d.vault().unwrap()["chat_list"]["@type"], "chatListArchive");
    assert!(d.vault().is_none());
    d.update(&json!({"@type":"updateNewChat","chat":{"id":1,"title":"A","positions":[place("chatListMain","9",true)],"last_message":photo(70,json!({}))}}));
    assert!(d.update(&json!({"@type":"updateNewChat","chat":{"id":2,"title":"B","positions":[place("chatListArchive","8",true)]}})));
    let rows = d.sorted();
    assert_eq!(
        rows.iter()
            .map(|r| (r.id, r.archived, r.pinned))
            .collect::<Vec<_>>(),
        [(1, false, true), (2, true, true)]
    );
    assert_eq!(
        (
            rows[0].thumb,
            rows[0].mini.as_str(),
            rows[0].preview.as_str()
        ),
        (70, "AAAA", "Фото · Море")
    );
    assert!(d.available(2));
    // Taken out of the archive, whatever comes first.
    for p in [
        place("chatListMain", "7", false),
        place("chatListArchive", "0", false),
    ] {
        d.update(&json!({"@type":"updateChatPosition","chat_id":2,"position":p}));
    }
    assert!(!d.sorted()[1].archived && !d.sorted()[1].pinned);
    // Disappearing and covered pictures are not shown.
    for m in [
        photo(
            71,
            json!({"self_destruct_type":{"@type":"messageSelfDestructTypeImmediately"}}),
        ),
        json!({"id":72,"content":{"@type":"messagePhoto","has_spoiler":true,"photo":{"minithumbnail":{"data":"AAAA"}}}}),
    ] {
        d.update(&json!({"@type":"updateChatLastMessage","chat_id":1,"last_message":m,"positions":[place("chatListMain","9",true)]}));
        assert_eq!(d.sorted()[0].thumb, 0);
    }
    d.update(&json!({"@type":"error","code":429,"@extra":"vault"}));
    assert!(d.vault_more() && d.vault().is_none());
    d.refused = None;
    assert!(d.vault().is_some());
    d.update(&json!({"@type":"error","code":404,"@extra":"vault"}));
    assert!(!d.vault_more() && d.vault().is_none());
}
