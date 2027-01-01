use crate::words::say;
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
        "messagePhoto" => say("Фото"),
        "messageVideo" => say("Видео"),
        "messageVoiceNote" => say("Голосовое сообщение"),
        "messageVideoNote" => say("Видеосообщение"),
        "messageAnimatedEmoji" => return string(&content["emoji"]).into(),
        "messageSticker" => say("Стикер"),
        "messageAnimation" => "GIF",
        "messageAudio" => {
            let a = &content["audio"];
            let name = match (string(&a["performer"]), string(&a["title"])) {
                (_, "") => string(&a["file_name"]).to_owned(),
                ("", title) => title.to_owned(),
                (who, title) => format!("{who} – {title}"),
            };
            return if name.is_empty() {
                say("Аудио").into()
            } else {
                name
            };
        }
        "messageDocument" => say("Файл"),
        "messagePoll" => {
            return crate::say!("Опрос · {0}", string(&content["poll"]["question"]["text"]))
        }
        "messageCall" if content["is_video"] == true => say("Видеозвонок"),
        "messageCall" => say("Звонок"),
        "messageLocation" | "messageLiveLocation" => say("Геопозиция"),
        "messageVenue" => say("Место"),
        "messageContact" => say("Контакт"),
        "messageDice" => return string(&content["emoji"]).into(),
        "messageStakeDice" => "🎲",
        "messagePinMessage" => say("Закреплено сообщение"),
        "messageBasicGroupChatCreate" | "messageSupergroupChatCreate" => say("Группа создана"),
        "messageChatChangeTitle" => {
            return crate::say!("Новое название: {0}", string(&content["title"]))
        }
        "messageChatChangePhoto" => say("Обновлено фото чата"),
        "messageChatDeletePhoto" => say("Фото чата удалено"),
        "messageChatAddMembers" => say("В группе новый участник"),
        "messageChatJoinByLink" | "messageChatJoinByRequest" => say("Новый участник по ссылке"),
        "messageChatDeleteMember" => say("Участник покинул группу"),
        "messageContactRegistered" => say("Теперь в Telegram"),
        "messageScreenshotTaken" => say("Сделан снимок экрана"),
        "messageChatSetBackground" => say("Изменены обои чата"),
        "messageChatSetTheme" => say("Изменена тема чата"),
        "messageChatSetMessageAutoDeleteTime" => match num(&content["message_auto_delete_time"]) {
            0 => say("Автоудаление выключено"),
            86400 => say("Автоудаление через день"),
            604800 => say("Автоудаление через неделю"),
            2678400 => say("Автоудаление через месяц"),
            _ => say("Изменён срок автоудаления"),
        },
        "messageVideoChatStarted" => say("Начат видеочат"),
        "messageVideoChatEnded" => say("Видеочат завершён"),
        "messageVideoChatScheduled" => say("Запланирован видеочат"),
        "messageInviteVideoChatParticipants" => say("Приглашение в видеочат"),
        "messageChatBoost" => say("Группа получила буст"),
        "messageChatOwnerChanged" | "messageChatOwnerLeft" => say("Сменился владелец"),
        "messageChatUpgradeTo" | "messageChatUpgradeFrom" => say("Группа стала супергруппой"),
        "messageChatHasProtectedContentToggled" if content["new_has_protected_content"] == true => {
            say("Копирование запрещено")
        }
        "messageChatHasProtectedContentToggled" => say("Копирование разрешено"),
        "messageChatHasProtectedContentDisableRequested" => say("Просьба разрешить копирование"),
        "messageForumTopicCreated" => {
            return crate::say!("Новая тема: {0}", string(&content["name"]))
        }
        "messageForumTopicEdited" => say("Тема изменена"),
        "messageForumTopicIsClosedToggled" if content["is_closed"] == true => say("Тема закрыта"),
        "messageForumTopicIsClosedToggled" => say("Тема снова открыта"),
        "messageForumTopicIsHiddenToggled" if content["is_hidden"] == true => say("Тема скрыта"),
        "messageForumTopicIsHiddenToggled" => say("Тема снова видна"),
        "messagePaidMessagePriceChanged" | "messageDirectMessagePriceChanged" => {
            say("Изменена цена сообщений")
        }
        "messagePaidMessagesRefunded" => say("Звёзды за сообщения вернулись"),
        "messagePaymentSuccessful" | "messagePaymentSuccessfulBot" => say("Оплата прошла"),
        "messagePaymentRefunded" => say("Оплату вернули"),
        "messagePollOptionAdded" => {
            return crate::say!(
                "В опрос добавлен ответ: {0}",
                string(&content["text"]["text"])
            )
        }
        "messagePollOptionDeleted" => {
            return crate::say!(
                "Из опроса убран ответ: {0}",
                string(&content["text"]["text"])
            )
        }
        "messageSuggestProfilePhoto" => say("Предложено фото профиля"),
        "messageSuggestBirthdate" => say("Предложена дата рождения"),
        "messageGameScore" => {
            let score = content["score"].as_i64().unwrap_or(0);
            return crate::say!("Счёт в игре: {0}", score);
        }
        "messageUsersShared" | "messageChatShared" => say("Боту передан контакт или чат"),
        "messageBotWriteAccessAllowed" => say("Боту разрешено писать"),
        "messageWebAppDataSent" | "messageWebAppDataReceived" => {
            return crate::say!(
                "Боту отправлены данные: {0}",
                string(&content["button_text"])
            )
        }
        "messageProximityAlertTriggered" => say("Собеседник рядом"),
        "messageSuggestedPostApproved" => say("Предложенная публикация принята"),
        "messageSuggestedPostDeclined" | "messageSuggestedPostApprovalFailed" => {
            say("Предложенная публикация отклонена")
        }
        "messageSuggestedPostPaid" => say("Предложенная публикация оплачена"),
        "messageSuggestedPostRefunded" => say("Деньги за публикацию вернулись"),
        "messageUpgradedGiftPurchaseOffer" | "messageUpgradedGiftOnChainPurchaseOffer" => {
            say("Предложение купить подарок")
        }
        "messageUpgradedGiftPurchaseOfferRejected" => say("Предложение купить подарок отклонено"),
        "messageStory" => say("История"),
        "messageGift" | "messageUpgradedGift" | "messageRefundedUpgradedGift" => say("Подарок"),
        "messageGiftedPremium" | "messagePremiumGiftCode" => say("Подарен Telegram Premium"),
        "messageGiftedStars" => say("Подарены звёзды"),
        "messagePaidMedia" => say("Платное фото или видео"),
        "messageChecklist" => {
            let list = &content["list"];
            let mut lines = vec![string(&list["title"]["text"]).to_owned()];
            for task in list["tasks"].as_array().into_iter().flatten() {
                let mark = if task["completion_date"].as_i64().unwrap_or(0) > 0 {
                    "☑"
                } else {
                    "☐"
                };
                lines.push(format!("{mark} {}", string(&task["text"]["text"])));
            }
            return lines.join("\n");
        }
        "messageChecklistTasksAdded" => say("В список добавлены задачи"),
        "messageChecklistTasksDone" => say("В списке отмечены задачи"),
        "messageGiveaway" | "messageGiveawayCreated" => say("Розыгрыш"),
        "messageGiveawayCompleted" | "messageGiveawayWinners" => say("Розыгрыш завершён"),
        "messageGiveawayPrizeStars" => say("Приз розыгрыша: звёзды"),
        "messageGroupCall" => say("Групповой звонок"),
        "messageGame" => say("Игра"),
        "messageInvoice" => say("Счёт"),
        "messageExpiredPhoto" => say("Одноразовое фото"),
        "messageExpiredVideo" => say("Одноразовое видео"),
        "messageExpiredVoiceNote" => say("Одноразовое голосовое"),
        "messageExpiredVideoNote" => say("Одноразовый кружок"),
        _ => say("Сообщение не поддерживается"),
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
                | "messageInviteVideoChatParticipants"
                | "messageChecklistTasksAdded"
                | "messageChecklistTasksDone"
                | "messageGiveawayCreated"
                | "messageGiveawayCompleted"
                | "messagePaidMessagePriceChanged"
                | "messageDirectMessagePriceChanged"
                | "messagePaidMessagesRefunded"
                | "messagePaymentSuccessful"
                | "messagePaymentSuccessfulBot"
                | "messagePaymentRefunded"
                | "messagePollOptionAdded"
                | "messagePollOptionDeleted"
                | "messageGameScore"
                | "messageUsersShared"
                | "messageBotWriteAccessAllowed"
                | "messageWebAppDataSent"
                | "messageWebAppDataReceived"
                | "messageProximityAlertTriggered"
                | "messageSuggestedPostApproved"
                | "messageSuggestedPostDeclined"
                | "messageSuggestedPostApprovalFailed"
                | "messageSuggestedPostPaid"
                | "messageSuggestedPostRefunded"
                | "messageUpgradedGiftPurchaseOfferRejected"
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
// The colours of a background and the angle of its gradient.
pub fn fill(v: &Value) -> (Vec<String>, i64) {
    match kind(v) {
        "backgroundFillSolid" => (color(&v["color"]).into_iter().collect(), 0),
        "backgroundFillGradient" => (
            [&v["top_color"], &v["bottom_color"]]
                .into_iter()
                .filter_map(color)
                .collect(),
            num(&v["rotation_angle"]),
        ),
        "backgroundFillFreeformGradient" => (
            list(&v["colors"])
                .iter()
                .take(4)
                .filter_map(color)
                .collect(),
            0,
        ),
        _ => (vec![], 0),
    }
}
// How a profile is painted: by the gift worn as a status, or by the chosen colour.
#[derive(Clone, Default, PartialEq)]
struct Look {
    worn: Option<Paint>,
    accent: Option<i64>,
    pattern: String,
    // The colour of the name, of the replies and of the links, and the symbol on them.
    name: i64,
    sign: String,
}
impl Look {
    fn of(v: &Value) -> Self {
        Self {
            worn: Self::worn(&v["emoji_status"]),
            accent: v["profile_accent_color_id"].as_i64().filter(|id| *id >= 0),
            pattern: emoji_id(&v["profile_background_custom_emoji_id"]),
            name: num(&v["accent_color_id"]),
            sign: emoji_id(&v["background_custom_emoji_id"]),
        }
    }
    fn worn(status: &Value) -> Option<Paint> {
        let t = &status["type"];
        (kind(t) == "emojiStatusTypeUpgradedGift")
            .then(|| Paint::gift(&t["backdrop_colors"], &t["symbol_custom_emoji_id"]))?
    }
}
// A colour that Telegram offers for a name or for a profile.
#[derive(Clone, Default)]
struct Shade {
    // One of the seven colours that every program has.
    basic: i64,
    // As it is shown among the others, on a dark ground and on a light one.
    dark: Vec<String>,
    light: Vec<String>,
    // The profile itself, from top to bottom.
    ground: Option<[String; 2]>,
    // The level of boosts that a group and a channel need for it.
    levels: [i64; 2],
}
// All known colours, and those that may be chosen, in the order of Telegram.
#[derive(Default)]
struct Shades {
    known: HashMap<i64, Shade>,
    offered: Vec<i64>,
}
impl Shades {
    fn parse(v: &Value, shade: impl Fn(&Value) -> Shade) -> Self {
        let colors = list(&v["colors"]).iter();
        Self {
            known: colors.map(|c| (num(&c["id"]), shade(c))).collect(),
            offered: list(&v["available_accent_color_ids"])
                .iter()
                .map(num)
                .collect(),
        }
    }
}
fn colors(v: &Value) -> Vec<String> {
    list(v).iter().filter_map(color).take(3).collect()
}
// The colours of names in Telegram are red, orange, violet, green, cyan, blue and pink,
// the interface keeps them in an order of its own.
fn tone(basic: i64) -> usize {
    [1, 4, 2, 3, 6, 0, 5][usize::try_from(basic).unwrap_or(5).min(6)]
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
    guest: bool,
    join_to_send: bool,
    linked: bool,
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
    // The chat of the answered message, when it is another one.
    from: i64,
    date: i64,
}
impl Draft {
    pub fn parse(v: &Value) -> Option<Self> {
        let text = &v["content"]["text"];
        let draft = Self {
            text: string(&text["text"]).into(),
            entities: list(&text["entities"]).to_vec(),
            answer: num(&v["reply_to"]["message_id"]),
            from: num(&v["reply_to"]["chat_id"]),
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
    // Only for channels: the colour of the name and the symbol on replies and links.
    #[serde(skip_serializing_if = "Option::is_none")]
    tone: Option<usize>,
    #[serde(skip_serializing_if = "String::is_empty")]
    sign: String,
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
    // Which reactions may be put there.
    #[serde(skip)]
    reactions: Value,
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
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub protected: bool,
    #[serde(skip)]
    pub ttl: i64,
    pub preview: String,
    // Kept apart from the general preview used in other places, e.g. profiles.
    #[serde(skip_serializing_if = "String::is_empty")]
    document: String,
    #[serde(skip)]
    allow_name: bool,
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
    // The last message of the others that the user has read.
    #[serde(skip)]
    pub seen: i64,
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
        self.allow_name = self.last != 0 && crate::downloads::eligible(m);
        self.document_name(&m["content"]);
        self.tick = match kind(&m["sending_state"]) {
            _ if m["is_outgoing"] != true || service(&m["content"]) => "",
            "messageSendingStatePending" => "clock",
            "messageSendingStateFailed" => "warn",
            _ => "check",
        };
    }
    fn document_name(&mut self, content: &Value) {
        self.document.clear();
        if self.allow_name
            && !self.protected
            && self.ttl == 0
            && kind(content) == "messageDocument"
            && content["is_secret"] != true
            && content["has_spoiler"] != true
        {
            let raw = string(&content["document"]["file_name"]);
            let name = raw.rsplit(['/', '\\']).next().unwrap_or_default().trim();
            // This is display text. Keep the extension even beyond the preview limit.
            self.document = name
                .chars()
                .filter(|c| {
                    !c.is_control()
                        && !matches!(*c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
                .collect();
        }
    }
    fn picture(&mut self, mini: &str) {
        self.thumb = if mini.is_empty() { 0 } else { self.last };
        self.mini = mini.into();
    }
}

// A folder of chats, as it is kept in Telegram.
#[derive(Clone, Default, Serialize)]
pub struct Folder {
    pub id: i64,
    name: Value,
    icon: String,
    // From 0 to 6, -1 without a colour.
    color: i64,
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
    // Own stories of the last day: how many there are and how many of them were seen.
    pub live: [usize; 2],
    // Chats with something unread, in the main list and in the archive, as Telegram counts
    // them: it knows of those that are not loaded here.
    counts: [Option<(i64, i64)>; 2],
    messages: [Option<i64>; 2],
    // For so many seconds a gift can be changed for stars.
    pub sell_period: i64,
    // Gifts that went for good here, and whether they were changed for stars. A message
    // that Telegram has not renewed yet must not offer them again.
    pub spent: HashMap<String, bool>,
    pub items: HashMap<i64, Dialog>,
    // The open chat, whose status is on the screen.
    pub focus: i64,
    pub users: HashMap<i64, User>,
    giving: HashMap<i64, Giving>,
    // Basic groups and supergroups have separate identifiers.
    groups: HashMap<(bool, i64), Group>,
    // Default mute of private chats, groups and channels, and the backgrounds of chat themes.
    scopes: HashMap<&'static str, bool>,
    themes: Vec<(String, Value)>,
    // All reactions that Telegram knows now.
    faces: Value,
    // Colours of names and of profiles.
    names: Shades,
    accents: Shades,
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

// Telegram leaves the chat with a deleted account without any title.
fn nameless(d: &mut Dialog) -> bool {
    let empty = d.kind == "user" && d.title.trim().is_empty();
    if empty {
        d.title = say("Удалённый аккаунт").into();
    }
    empty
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
    // How many chats of the archive have something unread, those not loaded here as well.
    pub fn stowed_unread(&self) -> Option<i64> {
        self.counts[1].map(|(total, _)| total)
    }
    // The chat with oneself may have no messages and no position in the list yet.
    pub fn own(&mut self, id: i64) -> Value {
        self.me = id;
        if let Some(d) = self.items.get_mut(&id) {
            d.title = say("Избранное").into();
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
    fn muted(&self, d: &Dialog) -> bool {
        if d.notify["use_default_mute_for"] != false {
            self.scopes.get(d.kind).copied().unwrap_or_default()
        } else {
            num(&d.notify["mute_for"]) > 0
        }
    }
    // The number beside the account: what is new in the main list and is not muted.
    pub fn waiting(&self) -> i64 {
        self.items
            .values()
            .filter(|d| d.order > 0 && (d.unread > 0 || d.marked) && !self.muted(d))
            .map(|d| d.unread.max(1))
            .sum()
    }
    // The badge counts messages, not chats. An unread mark alone is just a dot.
    pub fn badge_messages(&self) -> i64 {
        let count = |archive: bool| {
            self.messages[archive as usize].unwrap_or_else(|| {
                self.items
                    .values()
                    .filter(|d| {
                        if archive {
                            d.order == 0 && d.vault.0 > 0
                        } else {
                            d.order > 0
                        }
                    })
                    .map(|d| d.unread)
                    .sum()
            })
        };
        count(false) + count(true)
    }
    // TDLib updates both totals when a mute expires, even for chats not loaded here.
    // Until its first update use the effective notification settings of the loaded chats.
    pub fn badge(&self) -> u8 {
        let unread = |archive: bool| {
            self.counts[archive as usize].unwrap_or_else(|| {
                let mut total = 0;
                let mut audible = 0;
                for d in self.items.values().filter(|d| {
                    (d.unread > 0 || d.marked)
                        && if archive {
                            d.order == 0 && d.vault.0 > 0
                        } else {
                            d.order > 0
                        }
                }) {
                    total += 1;
                    audible += i64::from(!self.muted(d));
                }
                (total, audible)
            })
        };
        let (total, audible) = unread(false);
        if audible > 0 {
            2
        } else if total > 0 || unread(true).0 > 0 {
            1
        } else {
            0
        }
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
        d.muted = self.muted(d);
        if d.kind == "group" {
            d.by = match num(&d.from["user_id"]) {
                0 => self.name(&d.from),
                id if id == self.me => say("Вы").into(),
                _ => self.name(&d.from),
            };
        }
        if d.kind != "user" {
            if let Some(g) = self.group(d) {
                d.member = g.member;
                d.admin = g.admin;
                d.verified = g.verified;
            }
            if d.kind == "channel" {
                d.tone = Some(self.tone(d.look.name));
                d.sign = d.look.sign.clone();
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
    // Appearance belongs to supergroups and channels, not their direct message inbox.
    pub fn can_style(&self, id: i64) -> bool {
        let rights = self.rights(id);
        id < -1_000_000_000_000 && rights.info && !rights.direct
    }
    // Whether nothing may be copied from the chat.
    pub fn secret(&self, id: i64) -> bool {
        self.items.get(&id).is_some_and(|d| d.protected)
    }
    pub fn linked(&self, id: i64) -> bool {
        self.items
            .get(&id)
            .and_then(|d| self.group(d))
            .is_some_and(|g| g.linked)
    }

    // The discussion may accept comments from non-members. Being banned is
    // different from having left a group, even when it allows guest comments.
    pub fn commenting(&self, id: i64) -> (bool, bool) {
        let Some(d) = self.items.get(&id).filter(|d| d.kind == "group") else {
            return (false, false);
        };
        let Some(g) = self.group(d) else {
            return (false, false);
        };
        if g.guest {
            return (!g.join_to_send && !d.closed, g.join_to_send);
        }
        (self.writable(id), false)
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
        let own = &d.background["background"];
        // A channel may take the background of a theme, then only its name comes.
        if kind(&own["type"]) == "backgroundTypeChatTheme" {
            return self.theme(string(&own["type"]["theme_name"]));
        }
        if !own.is_null() {
            return Some(&d.background);
        }
        self.theme(&d.theme)
    }
    pub fn theme(&self, name: &str) -> Option<&Value> {
        self.themes.iter().find(|(n, _)| n == name).map(|(_, b)| b)
    }
    // The reactions of a chat: all, some or none, and those there are to choose from.
    pub fn reactions(&self, d: &Dialog) -> Value {
        let some = list(&d.reactions["reactions"]);
        let part = |field: &str| -> Vec<&Value> {
            some.iter()
                .map(|r| &r[field])
                .filter(|r| r.is_string())
                .collect()
        };
        json!({"all":kind(&d.reactions) == "chatAvailableReactionsAll","emoji":part("emoji"),"custom":part("custom_emoji_id"),
            "limit":num(&d.reactions["max_reaction_count"]).clamp(1, 11),"known":self.faces})
    }
    fn tone(&self, name: i64) -> usize {
        tone(self.names.known.get(&name).map_or(name, |s| s.basic))
    }
    // How the own account looks for everybody. All colours are open to the subscription.
    pub fn my_style(&self) -> Option<Value> {
        let u = self.users.get(&self.me())?;
        Some(
            json!({"channel":true,"group":0,"title":u.name,"avatar":u.photo,"emoji":u.emoji,"worn":u.look.worn,
            "name":{"id":u.look.name,"sign":u.look.sign},
            "profile":{"id":u.look.accent.unwrap_or(-1),"sign":u.look.pattern},
            "names":self.name_shades(0),"profiles":self.profile_shades(0),"themes":[],
            "wall":{"theme":"","own":false},"sets":false,"stickers":"","symbols":""}),
        )
    }
    // Built-in shades have no entry in "colors", but the list of choices still determines their
    // availability and position.
    fn name_shades(&self, side: usize) -> Vec<Value> {
        self.names.offered.iter().filter_map(|n| {
            if (0..=6).contains(n) {
                return Some(json!({"id":n,"tone":tone(*n),"dark":[],"light":[]}));
            }
            let s = self.names.known.get(n)?;
            Some(json!({"id":n,"tone":tone(s.basic),"dark":s.dark,"light":s.light,"level":s.levels[side]}))
        }).collect()
    }
    fn profile_shades(&self, side: usize) -> Vec<Value> {
        self.accents.offered.iter().filter_map(|n| {
            let s = self.accents.known.get(n)?;
            Some(json!({"id":n,"dark":s.dark,"light":s.light,"ground":s.ground.as_ref()?,"level":s.levels[side]}))
        }).collect()
    }
    // How a channel or a group looks now, and what else its administrator may choose.
    pub fn style(&self, id: i64, full: &Value) -> Option<Value> {
        let d = self.items.get(&id)?;
        let channel = d.kind == "channel";
        let side = usize::from(channel);
        let names = if channel {
            self.name_shades(side)
        } else {
            vec![]
        };
        let themes = self.themes.iter().map(|(name, b)| {
            let (colors, angle) = fill(&b["background"]["type"]["fill"]);
            json!({"name":name,"colors":colors,"angle":angle})
        });
        let own = &d.background["background"];
        let set = |v: &Value| emoji_id(v);
        Some(
            json!({"channel":channel,"group":d.peer,"title":d.title,"avatar":d.avatar,"emoji":d.emoji,"worn":d.look.worn,
            "name":{"id":d.look.name,"sign":d.look.sign},
            "profile":{"id":d.look.accent.unwrap_or(-1),"sign":d.look.pattern},
            "names":names,"profiles":self.profile_shades(side),"themes":themes.collect::<Vec<_>>(),
            // The name of a theme, or a background of its own.
            "wall":{"theme":string(&own["type"]["theme_name"]),"own":!own.is_null()},
            "sets":full["can_set_sticker_set"] == true,
            "stickers":set(&full["sticker_set_id"]),"symbols":set(&full["custom_emoji_sticker_set_id"])}),
        )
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
    // Whether the user may take this member out of the chat, by the rules of Telegram: the
    // owner may remove everybody else, an administrator those who are not above, and in a
    // small group also the one who has brought them.
    pub fn may_remove(&self, chat: i64, m: &Value) -> bool {
        let who = num(&m["member_id"]["user_id"]);
        let status = &m["status"];
        let admin = kind(status) == "chatMemberStatusAdministrator";
        let here = admin
            || kind(status) == "chatMemberStatusMember"
            || kind(status) == "chatMemberStatusRestricted" && status["is_member"] == true;
        let Some(g) = self.items.get(&chat).and_then(|d| self.group(d)) else {
            return false;
        };
        if who == 0 || who == self.me || !here || !g.member && !g.rights.owner {
            return false;
        }
        g.rights.owner
            || if chat < -1_000_000_000_000 {
                g.rights.restrict && (!admin || status["can_be_edited"] == true)
            } else {
                !admin && (g.admin || num(&m["inviter_user_id"]) == self.me)
            }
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
            let shade = self.accents.known.get(&look.accent?)?;
            let [top, bottom] = shade.ground.as_ref()?;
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
                "note":string(&full["note"]["text"]),"sponsored":full["has_sponsored_messages_enabled"],"business":full["business_info"]});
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
                    "chatMemberStatusCreator" => "owner",
                    "chatMemberStatusAdministrator" => "admin",
                    _ => "member",
                });
                // The own title of an administrator, or the tag of a member.
                p["tag"] = json!(string(&m["tag"]));
                p["kick"] = json!(self.may_remove(id, m));
                Some(p)
            })
            .collect();
        let g = self.group(d).cloned().unwrap_or_default();
        Some(
            json!({"kind":d.kind,"id":id,"title":d.title,"emoji":d.emoji,"paint":self.paint(&d.look),"verified":g.verified,"member":g.member,"admin":g.admin,
            // Only channels receive gifts, for a group Telegram has no list of them.
            "gifts":if d.kind == "channel" { num(&full["gift_count"]) } else { 0 },
            "manage":g.rights.info || g.rights.restrict || g.rights.invite,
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
            "updateOption" if v["name"] == "gift_sell_period" => {
                self.sell_period = string(&v["value"]["value"]).parse().unwrap_or_default();
                return false;
            }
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
                            color: num(&f["color_id"]),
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
                        say("Удалённый аккаунт").into()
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
                // The chat with a person has the number of the person.
                let renamed = deleted && self.items.get_mut(&id).is_some_and(nameless);
                return id == self.focus
                    || id == self.me
                    || (shown || renamed) && self.available(id);
            }
            "updateUnreadMessageCount" | "updateUnreadChatCount" => {
                let at = match kind(&v["chat_list"]) {
                    "chatListMain" => 0,
                    "chatListArchive" => 1,
                    _ => return false,
                };
                if kind(v) == "updateUnreadMessageCount" {
                    let count = num(&v["unread_count"]);
                    return self.messages[at].replace(count) != Some(count);
                }
                let before = (self.badge(), self.stowed_unread());
                self.counts[at] = Some((num(&v["unread_count"]), num(&v["unread_unmuted_count"])));
                return (self.badge(), self.stowed_unread()) != before;
            }
            "updateChatActiveStories" => {
                let all = &v["active_stories"];
                if num(&all["chat_id"]) != self.me {
                    return false;
                }
                let read = num(&all["max_read_story_id"]);
                let stories = list(&all["stories"]).iter();
                let stories: Vec<_> = stories.filter(|s| s["is_live"] != true).collect();
                let seen = stories.iter().filter(|s| num(&s["story_id"]) <= read);
                let live = [stories.len(), seen.count()];
                return std::mem::replace(&mut self.live, live) != live;
            }
            "updateActiveEmojiReactions" => {
                self.faces = v["emojis"].clone();
                return false;
            }
            "updateProfileAccentColors" => {
                self.accents = Shades::parse(v, |c| {
                    let ground = colors(&c["dark_theme_colors"]["background_colors"]);
                    let top = ground.first();
                    Shade {
                        dark: colors(&c["dark_theme_colors"]["palette_colors"]),
                        light: colors(&c["light_theme_colors"]["palette_colors"]),
                        ground: top.map(|t| [t.clone(), ground.get(1).unwrap_or(t).clone()]),
                        levels: [
                            num(&c["min_supergroup_chat_boost_level"]),
                            num(&c["min_channel_chat_boost_level"]),
                        ],
                        ..Default::default()
                    }
                });
                return false;
            }
            "updateAccentColors" => {
                self.names = Shades::parse(v, |c| Shade {
                    basic: num(&c["built_in_accent_color_id"]),
                    dark: colors(&c["dark_theme_colors"]),
                    light: colors(&c["light_theme_colors"]),
                    levels: [0, num(&c["min_channel_chat_boost_level"])],
                    ..Default::default()
                });
                return true;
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
                entry.guest = kind(&g["status"]) == "chatMemberStatusLeft";
                entry.join_to_send = g["join_to_send_messages"] != false;
                entry.linked = g["has_linked_chat"] == true;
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
                    seen: num(&c["last_read_inbox_message_id"]),
                    channel: c["type"]["is_channel"] == true,
                    marked: c["is_marked_as_unread"] == true,
                    blocked: kind(&c["block_list"]) == "blockListMain",
                    notify: c["notification_settings"].clone(),
                    closed: c["permissions"]["can_send_basic_messages"] == false,
                    permissions: c["permissions"].clone(),
                    reactions: c["available_reactions"].clone(),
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
                    d.title = say("Избранное").into();
                    d.saved = true;
                }
                d.positions(&c["positions"]);
                d.last(&c["last_message"]);
                let visible = d.listed();
                if self.users.get(&d.peer).is_some_and(|u| u.gone) {
                    nameless(&mut d);
                }
                self.items.insert(id, d);
                return visible;
            }
            _ => {}
        }
        let Some(d) = self.items.get_mut(&num(&v["chat_id"])) else {
            return false;
        };
        let gone = self.users.get(&d.peer).is_some_and(|u| u.gone);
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
            "updateChatAvailableReactions" => {
                d.reactions = v["available_reactions"].clone();
                return false;
            }
            "updateChatBackground" => d.background = v["background"].clone(),
            "updateChatTheme" => d.theme = string(&v["theme"]["name"]).into(),
            "updateChatHasProtectedContent" => {
                d.protected = v["has_protected_content"] != false;
                if d.protected {
                    d.document.clear();
                }
            }
            "updateChatMessageAutoDeleteTime" => {
                d.ttl = num(&v["message_auto_delete_time"]);
                if d.ttl != 0 {
                    d.document.clear();
                }
            }
            "updateChatTitle" if !d.saved => {
                d.title = string(&v["title"]).into();
                if gone {
                    nameless(d);
                }
            }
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
            "updateChatReadInbox" => {
                d.unread = num(&v["unread_count"]);
                d.seen = num(&v["last_read_inbox_message_id"])
            }
            "updateChatReadOutbox" => d.read = num(&v["last_read_outbox_message_id"]),
            "updateMessageContent" if d.last == num(&v["message_id"]) => {
                d.document_name(&v["new_content"]);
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
fn a_channel_shows_its_own_colours_and_the_ones_to_choose() {
    let mut d = Dialogs::default();
    let id = -1_000_000_000_044i64;
    d.update(&json!({"@type":"updateAccentColors","available_accent_color_ids":[5,9,8],"colors":[
        {"id":8,"built_in_accent_color_id":3,"dark_theme_colors":[1,2],"light_theme_colors":[3],"min_channel_chat_boost_level":6},
        {"id":9,"built_in_accent_color_id":0,"dark_theme_colors":[4],"light_theme_colors":[5],"min_channel_chat_boost_level":7}]}));
    d.update(&json!({"@type":"updateProfileAccentColors","available_accent_color_ids":[2,1],"colors":[
        {"id":1,"min_supergroup_chat_boost_level":4,"min_channel_chat_boost_level":5,
            "dark_theme_colors":{"palette_colors":[16],"background_colors":[17]},"light_theme_colors":{"palette_colors":[18]}},
        {"id":2,"min_supergroup_chat_boost_level":6,"min_channel_chat_boost_level":7,
            "dark_theme_colors":{"palette_colors":[19,20],"background_colors":[21,22]},"light_theme_colors":{"palette_colors":[23]}}]}));
    let theme = |name: &str, color: i64| {
        json!({"name":name,"dark_settings":{"background":{"type":{"@type":"backgroundTypeFill",
            "fill":{"@type":"backgroundFillGradient","top_color":color,"bottom_color":1,"rotation_angle":45}}}}})
    };
    d.update(
        &json!({"@type":"updateEmojiChatThemes","chat_themes":[theme("🏠", 7),theme("🐥", 8)]}),
    );
    for channel in [true, false] {
        d.update(&json!({"@type":"updateNewChat","chat":{"id":id,"title":"Канал","accent_color_id":8,"background_custom_emoji_id":"70",
            "profile_accent_color_id":2,"profile_background_custom_emoji_id":"0","background":{"background":{"type":{"@type":"backgroundTypeChatTheme","theme_name":"🐥"}}},
            "type":{"@type":"chatTypeSupergroup","supergroup_id":44,"is_channel":channel}}}));
        let s = d
            .style(id, &json!({"can_set_sticker_set":true,"sticker_set_id":"0","custom_emoji_sticker_set_id":"5"}))
            .unwrap();
        let ids = |v: &Value| list(v).iter().map(|x| num(&x["id"])).collect::<Vec<_>>();
        assert_eq!(ids(&s["profiles"]), [2, 1]);
        assert_eq!(s["profiles"][0]["ground"], json!(["#000015", "#000016"]));
        assert_eq!(s["profiles"][1]["ground"], json!(["#000011", "#000011"]));
        assert_eq!(s["profiles"][1]["level"], if channel { 5 } else { 4 });
        assert_eq!(s["profile"], json!({"id":2,"sign":""}));
        assert_eq!(s["wall"], json!({"theme":"🐥","own":true}));
        assert_eq!(
            s["themes"][0],
            json!({"name":"🏠","colors":["#000007","#000001"],"angle":45})
        );
        assert_eq!((&s["stickers"], &s["symbols"]), (&json!(""), &json!("5")));
        // The background of a theme is drawn although only its name has come.
        assert_eq!(
            d.background(id).unwrap()["background"]["type"]["fill"]["top_color"],
            8
        );
        let row = json!(d.dialog(id).unwrap());
        if channel {
            assert_eq!(ids(&s["names"]), [5, 9, 8]);
            assert_eq!(s["names"][1]["level"], 7);
            // The eighth colour is a kind of green.
            assert_eq!((&row["tone"], &row["sign"]), (&json!(3), &json!("70")));
        } else {
            assert!(list(&s["names"]).is_empty());
            assert!(row["tone"].is_null() && row["sign"].is_null());
        }
        // Only a channel has a list of gifts.
        let card = d.profile(id, &json!({"gift_count":12})).unwrap();
        assert_eq!(card["gifts"], if channel { 12 } else { 0 });
        assert_eq!(card["manage"], false);
    }
    d.update(&json!({"@type":"updateChatAccentColors","chat_id":id,"accent_color_id":5,"background_custom_emoji_id":"0","profile_accent_color_id":-1}));
    let s = d.style(id, &Value::Null).unwrap();
    assert_eq!(
        (&s["name"]["id"], &s["profile"]["id"]),
        (&json!(5), &json!(-1))
    );
    d.update(&json!({"@type":"updateChatBackground","chat_id":id,"background":null}));
    assert!(d.background(id).is_none());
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
fn document_names_follow_the_last_message_and_its_protection() {
    let mut d = Dialogs::default();
    let doc = |name: &str| json!({"@type":"messageDocument","document":{"file_name":name}});
    let name = format!("{}.7z", "Я".repeat(190));
    let m = json!({"id":10,"can_be_saved":true,"content":doc(&name)});
    d.update(&json!({"@type":"updateNewChat","chat":{"id":8,"has_protected_content":false,"last_message":m}}));
    assert_eq!(d.items[&8].document, name);
    let edit = |c: Value| json!({"@type":"updateMessageContent","chat_id":8,"message_id":10,"new_content":c});
    d.update(&edit(doc("dir/Те\u{202e}ст.pdf")));
    assert_eq!(d.items[&8].document, "Тест.pdf");
    d.update(&edit(
        json!({"@type":"messageAudio","audio":{"file_name":"Песня.mp3"}}),
    ));
    assert_eq!(d.items[&8].preview, "Песня.mp3");
    assert!(d.items[&8].document.is_empty());
    for key in ["can_be_saved", "auto_delete_in", "self_destruct_type"] {
        let mut hidden = m.clone();
        hidden[key] = if key == "can_be_saved" {
            json!(false)
        } else {
            json!(1)
        };
        d.items.get_mut(&8).unwrap().last(&hidden);
        d.update(&edit(doc("Скрыт.txt")));
        assert!(d.items[&8].document.is_empty());
    }
    let mut sent = m.clone();
    sent["is_outgoing"] = json!(true);
    d.items.get_mut(&8).unwrap().last(&sent);
    assert_eq!(d.items[&8].document, name);
    d.update(&json!({"@type":"updateChatMessageAutoDeleteTime","chat_id":8,"message_auto_delete_time":60}));
    assert!(d.items[&8].document.is_empty());
    d.update(&json!({"@type":"updateChatMessageAutoDeleteTime","chat_id":8,"message_auto_delete_time":0}));
    d.items.get_mut(&8).unwrap().last(&m);
    d.update(
        &json!({"@type":"updateChatHasProtectedContent","chat_id":8,"has_protected_content":true}),
    );
    d.update(&edit(doc("Скрыт.txt")));
    assert!(d.items[&8].document.is_empty());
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
#[test]
fn only_those_who_may_be_removed_are_offered() {
    let mut d = Dialogs::default();
    d.own(1);
    for id in [1, 5, 6] {
        d.update(&json!({"@type":"updateUser","user":{"id":id,"first_name":"Кто-то","last_name":"","type":{"@type":"userTypeRegular"}}}));
    }
    let (big, small) = (-1_000_000_000_044i64, -9i64);
    d.update(&json!({"@type":"updateNewChat","chat":{"id":big,"title":"Клуб","type":{"@type":"chatTypeSupergroup","supergroup_id":44},"positions":[]}}));
    d.update(&json!({"@type":"updateNewChat","chat":{"id":small,"title":"Дом","type":{"@type":"chatTypeBasicGroup","basic_group_id":9},"positions":[]}}));
    let me = |d: &mut Dialogs, status: Value| {
        d.update(&json!({"@type":"updateSupergroup","supergroup":{"id":44,"status":status}}));
        d.update(&json!({"@type":"updateBasicGroup","basic_group":{"id":9,"status":status}}));
    };
    let one = |id: i64, status: Value, by: i64| json!({"member_id":{"@type":"messageSenderUser","user_id":id},"inviter_user_id":by,"tag":"гном","status":status});
    let plain = || json!({"@type":"chatMemberStatusMember"});
    let admin = |edit: bool| json!({"@type":"chatMemberStatusAdministrator","can_be_edited":edit,"rights":{"can_restrict_members":true}});
    let owner = || json!({"@type":"chatMemberStatusCreator","is_member":true});
    let left = || json!({"@type":"chatMemberStatusLeft"});
    // Who is looked at: a member, one that I have invited, an administrator above me, one
    // that I have made, the owner, somebody who has left, and myself.
    let look = |d: &Dialogs, chat: i64| -> Vec<bool> {
        [
            one(5, plain(), 6),
            one(5, plain(), 1),
            one(5, admin(false), 6),
            one(5, admin(true), 1),
            one(5, owner(), 0),
            one(5, left(), 1),
            one(1, plain(), 0),
        ]
        .iter()
        .map(|m| d.may_remove(chat, m))
        .collect()
    };
    let yes = |list: [u8; 7]| list.map(|n| n == 1).to_vec();
    me(&mut d, owner());
    assert_eq!(look(&d, big), yes([1, 1, 1, 1, 0, 0, 0]));
    assert_eq!(look(&d, small), yes([1, 1, 1, 1, 0, 0, 0]));
    me(&mut d, admin(false));
    assert_eq!(look(&d, big), yes([1, 1, 0, 1, 0, 0, 0]));
    assert_eq!(look(&d, small), yes([1, 1, 0, 0, 0, 0, 0]));
    // An administrator who may not remove anybody.
    me(
        &mut d,
        json!({"@type":"chatMemberStatusAdministrator","rights":{"can_change_info":true}}),
    );
    assert_eq!(look(&d, big), yes([0; 7]));
    me(&mut d, plain());
    assert_eq!(look(&d, big), yes([0; 7]));
    assert_eq!(look(&d, small), yes([0, 1, 0, 0, 0, 0, 0]));
    me(&mut d, left());
    assert_eq!(look(&d, small), yes([0; 7]));
    // The card of the group tells the same, with the own titles.
    me(&mut d, owner());
    let full = json!({"members":[one(6, owner(), 0), one(5, admin(false), 6), one(1, plain(), 6)]});
    let card = d.profile(small, &full).unwrap();
    let told: Vec<_> = list(&card["members"])
        .iter()
        .map(|p| (string(&p["role"]), string(&p["tag"]), p["kick"] == true))
        .collect();
    assert_eq!(
        told,
        [
            ("owner", "гном", false),
            ("admin", "гном", true),
            ("member", "гном", false)
        ]
    );
}

#[test]
fn only_audible_chats_outside_the_archive_turn_the_badge_red() {
    let mut d = Dialogs::default();
    assert_eq!(d.badge(), 0);
    d.items.insert(
        5,
        Dialog {
            kind: "channel",
            order: 1,
            unread: 4,
            ..Default::default()
        },
    );
    d.update(&json!({"@type":"updateScopeNotificationSettings","scope":{"@type":"notificationSettingsScopeChannelChats"},"notification_settings":{"mute_for":900}}));
    assert_eq!(d.badge(), 1);
    assert_eq!(d.badge_messages(), 4);
    let messages = |list, n| json!({"@type":"updateUnreadMessageCount", "chat_list":{"@type":list},"unread_count":n});
    assert!(d.update(&messages("chatListMain", 12)));
    assert!(d.update(&messages("chatListArchive", 4)));
    assert_eq!(d.badge_messages(), 16);
    assert!(d.update(&messages("chatListMain", 0)));
    assert_eq!(d.badge_messages(), 4);
    assert!(d.update(&messages("chatListArchive", 0)));
    assert_eq!(d.badge_messages(), 0);
    let mute = |seconds| json!({"@type":"updateChatNotificationSettings","chat_id":5,"notification_settings":{"use_default_mute_for":false,"mute_for":seconds}});
    d.update(&mute(0));
    assert_eq!(d.badge(), 2);
    d.update(&mute(60));
    assert_eq!(d.badge(), 1);
    d.update(&mute(0));
    d.items.get_mut(&5).unwrap().order = 0;
    d.items.get_mut(&5).unwrap().vault.0 = 1;
    assert_eq!(d.badge(), 1);
    let count = |list, total, audible| json!({"@type":"updateUnreadChatCount","chat_list":{"@type":list},"unread_count":total,"unread_unmuted_count":audible});
    d.update(&count("chatListArchive", 1, 1));
    d.update(&count("chatListMain", 2, 0));
    assert_eq!(d.badge(), 1);
    // Temporary mute ends without a new message. A second account can still be grey.
    assert!(d.update(&count("chatListMain", 2, 1)));
    assert_eq!([1, d.badge(), 0].into_iter().max(), Some(2));
    assert!(d.update(&count("chatListMain", 0, 0)));
    assert_eq!(d.badge(), 1);
    // The row of the archive shows how many of its chats wait, muted ones too.
    assert_eq!(d.stowed_unread(), Some(1));
    assert!(d.update(&count("chatListArchive", 2, 0)));
    assert!(!d.update(&count("chatListArchive", 2, 0)));
    assert_eq!(d.stowed_unread(), Some(2));
    assert!(d.update(&count("chatListArchive", 0, 0)));
    assert_eq!(d.badge(), 0);
}
#[test]
fn the_chat_with_a_deleted_account_says_so() {
    let gone = |id: i64| json!({"@type":"updateUser","user":{"id":id,"first_name":"","last_name":"","type":{"@type":"userTypeDeleted"}}});
    let chat = |id: i64, title: &str| {
        json!({"@type":"updateNewChat","chat":{"id":id,"title":title,"type":{"@type":"chatTypePrivate","user_id":id},
            "positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}})
    };
    let mut d = Dialogs::default();
    let title = |d: &Dialogs, id: i64| d.items[&id].title.clone();
    // Deleted long ago.
    d.update(&gone(5));
    d.update(&chat(5, ""));
    assert_eq!(title(&d, 5), "Удалённый аккаунт");
    d.update(&json!({"@type":"updateChatTitle","chat_id":5,"title":""}));
    assert_eq!(title(&d, 5), "Удалённый аккаунт");
    // Deleted now, whatever comes first.
    d.update(&json!({"@type":"updateUser","user":{"id":6,"first_name":"Аня","type":{"@type":"userTypeRegular"}}}));
    d.update(&chat(6, "Аня"));
    d.update(&json!({"@type":"updateChatTitle","chat_id":6,"title":""}));
    assert_eq!(title(&d, 6), "");
    assert!(d.update(&gone(6)));
    assert_eq!(title(&d, 6), "Удалённый аккаунт");
    // A group may have the number of somebody, but nobody has deleted it.
    d.update(&json!({"@type":"updateNewChat","chat":{"id":-7,"title":"","type":{"@type":"chatTypeBasicGroup","basic_group_id":5}}}));
    assert_eq!(title(&d, -7), "");
}
