use crate::dialogs::*;
use crate::words::say;
pub mod actions;
mod blocks;
mod bots;
mod comments;
use comments::{Comments, Discussion};
pub mod calls;
mod format;
mod gifs;
mod groups;
mod links;
mod manage;
mod near;
mod people;
pub mod perks;
mod pins;
pub mod rooms;
mod sending;
pub mod shelf;
mod stars;
use crate::downloads::{eligible, lasting, Access, Attachment};
use actions::*;
use calls::Call;
use people::{Account, DialogAction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::Arc,
};
use tokio::sync::oneshot;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    #[serde(skip)]
    Search {
        query: crate::search::Query,
        answer: crate::search::Answer,
    },
    #[serde(skip)]
    Inspect {
        request: Inspect,
        answer: Inspection,
    },
    Act {
        chat: i64,
        id: i64,
        action: Action,
    },
    Sticker {
        chat: i64,
        thread: Option<i64>,
        file: i64,
        answer: Option<sending::Answer>,
    },
    // One of the GIFs that were shown, by the key of its file.
    Gif {
        chat: i64,
        thread: Option<i64>,
        key: String,
        answer: Option<sending::Answer>,
    },
    SaveGif {
        key: String,
        on: bool,
    },
    Voice {
        chat: i64,
        thread: Option<i64>,
        audio: String,
        duration: u32,
        waveform: String,
        answer: Option<sending::Answer>,
    },
    // A round video message, MP4 with H.264.
    Round {
        chat: i64,
        thread: Option<i64>,
        video: String,
        duration: u32,
        length: u32,
        answer: Option<sending::Answer>,
    },
    // A button of the keyboard that a bot has put under the message line.
    Press {
        chat: i64,
        row: usize,
        column: usize,
    },
    // That keyboard is not needed any more.
    Unkey {
        chat: i64,
    },
    // A track in the own profile, by the key of the file.
    Song {
        key: String,
        on: bool,
    },
    // The chat itself: pin, mute, read, clear, leave.
    Dialog {
        chat: i64,
        action: DialogAction,
    },
    Contact {
        user: i64,
        first: String,
        last: String,
        phone: String,
        share: bool,
    },
    Uncontact {
        user: i64,
    },
    Block {
        user: i64,
        on: bool,
    },
    // The quick reaction of the account, on all of its devices.
    Quick {
        emoji: String,
        custom: Option<String>,
    },
    Gift {
        user: i64,
        gift: String,
        // The price that the user has seen.
        stars: i64,
        text: String,
        private: bool,
    },
    // A unique gift that somebody sells.
    Resold {
        user: i64,
        name: String,
        stars: i64,
        text: String,
        private: bool,
    },
    Account {
        edit: Account,
    },
    // The background of a chat: a picture or the one of a theme; without both it is removed.
    // Themes are only for channels and big groups.
    Wall {
        chat: i64,
        image: Option<String>,
        #[serde(default)]
        theme: Option<String>,
        blur: bool,
        dim: u8,
        both: bool,
    },
    Call {
        action: calls::Action,
    },
    Room {
        action: rooms::RoomAction,
    },
    Comments {
        chat: i64,
        id: i64,
    },
    LeaveComments {
        channel: i64,
        post: i64,
    },
    LocateComment {
        chat: i64,
        thread: i64,
        id: i64,
    },
    Jump {
        chat: i64,
        id: i64,
    },
    #[serde(skip)]
    Archive {
        request: crate::archive::Request,
        answer: crate::archive::Answer,
    },
    More,
    // The next archived chats.
    Stowed,
    // The chat is likely to be opened next: its end is made ready.
    Warm {
        chat: i64,
    },
    // The next chats of a folder.
    Folder {
        id: i64,
    },
    // Settings of the account and of own channels, see manage.rs.
    Set {
        name: String,
        args: Value,
    },
    // An own gift goes for so many stars, or for nothing. There is no way back.
    SellGift {
        id: String,
        stars: i64,
    },
    DropGift {
        id: String,
    },
    // A square JPEG, without it the photo is removed.
    ChatPhoto {
        chat: i64,
        image: Option<String>,
    },
    Story {
        chat: i64,
        // Who will see it, for the own stories.
        #[serde(default)]
        who: manage::Who,
        // Those who are chosen, or those who will not see it.
        #[serde(default)]
        people: Vec<i64>,
        image: String,
        caption: String,
        hours: i64,
        keep: bool,
    },
    // A list of things to do.
    Checklist {
        chat: i64,
        list: perks::Todo,
    },
    // Its ticks and new lines.
    Tick {
        chat: i64,
        id: i64,
        #[serde(default)]
        done: Vec<i64>,
        #[serde(default)]
        undone: Vec<i64>,
        #[serde(default)]
        add: Vec<String>,
    },
    Poll {
        chat: i64,
        poll: manage::NewPoll,
    },
    // A chat that is not in the list, such as the discussion of a channel, and a message there.
    Visit {
        chat: i64,
        #[serde(default)]
        id: i64,
    },
    Fetch {
        chat: i64,
        id: i64,
        key: String,
    },
    // Adds a set of stickers to the own ones or takes it away.
    Pack {
        id: String,
        on: bool,
    },
    Favorite {
        file: i64,
        on: bool,
    },
    // Stops the loading of a file, whoever has asked for it.
    Cancel {
        key: String,
    },
    Open {
        chat: i64,
    },
    // A chat is being pressed in the list: it is opened ahead, and what was open stays whole.
    Touch {
        chat: i64,
    },
    // The press was a click: the chat before goes.
    Settle,
    // The press was something else: the chat before is open again, as if nothing had been.
    Release,
    Back,
    // Open a private chat from a profile, even if it is not in the list.
    Chat {
        user: i64,
    },
    Terminate {
        session: String,
    },
    Newer {
        chat: i64,
    },
    Older {
        chat: i64,
    },
    Send {
        chat: i64,
        thread: Option<i64>,
        text: String,
        #[serde(default)]
        entities: Vec<Value>,
        answer: Option<sending::Answer>,
        #[serde(default)]
        quote: Option<sending::Quote>,
        // What was staged before, in this order.
        #[serde(default)]
        attachments: Vec<String>,
        // Photos and videos as files, everything in its own message.
        #[serde(default)]
        raw: bool,
        #[serde(default)]
        apart: bool,
        // Without what stands behind a link.
        #[serde(default)]
        plain: bool,
        #[serde(default)]
        how: sending::How,
    },
    Many {
        chat: i64,
        ids: Vec<i64>,
        action: sending::Bulk,
    },
    // A message that waits for its time.
    Planned {
        chat: i64,
        id: i64,
        action: sending::Planned,
    },
    // Makes a new group or channel and opens it.
    Create {
        title: String,
        about: String,
        channel: bool,
        users: Vec<i64>,
    },
    // Enters a chat by an invite link and opens it.
    Join {
        link: String,
    },
    Draft {
        chat: i64,
        thread: Option<i64>,
        text: String,
        #[serde(default)]
        entities: Vec<Value>,
        answer: Option<sending::Answer>,
    },
    #[serde(skip)]
    Stage {
        chat: i64,
        upload: crate::media::Upload,
    },
    #[serde(skip)]
    Avatar {
        id: i64,
        answer: crate::media::AvatarReply,
    },
    // A chosen photo that is looked at in full.
    #[serde(skip)]
    Staged {
        chat: i64,
        token: String,
        answer: crate::media::PhotoReply,
    },
    // One staged file, or all of them.
    Discard {
        chat: i64,
        #[serde(default)]
        token: Option<String>,
    },
    Seen {
        chat: i64,
        ids: Vec<i64>,
    },
    Sponsor {
        chat: i64,
        id: i64,
    },
}
pub type Reply = oneshot::Sender<Result<(), &'static str>>;
pub type Task = (Command, Reply);

#[derive(Clone, Serialize, Default)]
pub struct Message {
    entities: Vec<Value>,
    #[serde(skip_serializing_if = "Comments::hidden")]
    comments: Option<Comments>,
    reactions: Vec<Reaction>,
    caption: Option<String>,
    plain: bool,
    // Told from blocks, see rich.rs: an edit would lose what the text could not tell.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    rich: bool,
    #[serde(skip)]
    above: bool,
    attachment: Option<Attachment>,
    #[serde(skip)]
    access: Access,
    id: i64,
    date: i64,
    out: bool,
    sender: String,
    // The emoji status of the sender.
    emoji: String,
    premium: bool,
    views: i64,
    shares: i64,
    call: Option<calls::Past>,
    gift: Option<stars::Present>,
    poll: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    todo: Option<Value>,
    // The number of the effect that it came with.
    #[serde(skip_serializing_if = "String::is_empty")]
    effect: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<links::Link>,
    // The part of the other message that is answered.
    #[serde(skip_serializing_if = "String::is_empty")]
    quote: String,
    // What a bot offers to press under its message.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    buttons: Vec<Vec<Value>>,
    #[serde(skip)]
    payloads: HashMap<bots::Spot, String>,
    // The part of a chat where the message belongs.
    #[serde(skip)]
    topic: Value,
    avatar: i64,
    reply: i64,
    // The answered message of another chat: what Telegram tells about it.
    #[serde(skip_serializing_if = "Value::is_null")]
    abroad: Value,
    text: String,
    edited: bool,
    state: &'static str,
    sponsor: Option<String>,
    // The sender's user identifier, 0 for channels and anonymous administrators.
    from: i64,
    forward: String,
    // Where it was written: a post of a channel, a chat or a person.
    #[serde(skip_serializing_if = "Value::is_null")]
    origin: Value,
    album: String,
    service: bool,
    // When the deletion was noticed. The message is shown from the local database.
    deleted: i64,
    #[serde(skip)]
    keep: bool,
}
#[derive(Clone, Serialize)]
struct Typing {
    name: String,
    action: &'static str,
}
#[derive(Clone, Serialize, Default)]
pub struct Inbox {
    me: i64,
    live: [usize; 2],
    presence: Presence,
    typing: Option<Typing>,
    alerts_ready: Option<bool>,
    anchor: i64,
    mark: i64,
    perks: perks::Perks,
    current: Option<Dialog>,
    pub revision: u64,
    dialogs: Vec<Dialog>,
    more: bool,
    loading: bool,
    failed: bool,
    pub active: i64,
    discussion: Option<Discussion>,
    messages: Vec<Message>,
    older: bool,
    // The end of the chat is not reached yet, after a jump to an old message.
    newer: bool,
    leading: bool,
    fetching: bool,
    problem: bool,
    ads: Vec<Message>,
    wall: Option<shelf::Wall>,
    call: Option<Call>,
    room: Option<rooms::Room>,
    // Nothing until Telegram has told the number.
    stars: Option<i64>,
    // The quick reaction of the account, the same on all of its devices.
    quick: Option<Value>,
    giving: Option<Giving>,
    folders: Vec<Folder>,
    // Whether there may be more archived chats.
    stowed: bool,
    // How many of them have something unread, nothing until Telegram has told it.
    stowed_unread: Option<i64>,
    // Pinned messages of the open chat, the newest first.
    pins: Vec<Value>,
    // The keyboard of a bot under the message line.
    keyboard: Option<Value>,
    // The open chat forbids to copy from it, see guard.rs.
    #[serde(skip)]
    pub secret: bool,
    // Files outside the open chat, by key.
    #[serde(skip)]
    shelf: Arc<HashMap<String, Attachment>>,
    // Files of the chat that is still seen while the next one is being pressed.
    #[serde(skip)]
    before: Vec<Attachment>,
}
impl Inbox {
    pub fn calling(&self) -> bool {
        self.call.is_some() || self.room.is_some()
    }
    pub fn resource(&self, key: &str) -> Option<Attachment> {
        self.messages
            .iter()
            .filter_map(|m| m.attachment.as_ref())
            .find(|f| f.key == key && f.ready)
            .or_else(|| self.shelf.get(key).filter(|f| f.ready))
            .or_else(|| self.before.iter().find(|f| f.key == key && f.ready))
            .cloned()
    }
}
#[derive(Default)]
struct Thread {
    discussion: Option<Discussion>,
    waiting_since: Option<std::time::Instant>,
    anchor: i64,
    // What had been read last when the chat was opened: the unread begins after it. The chat is
    // shown from there, as in Telegram.
    mark: i64,
    external: bool,
    chat: i64,
    rows: BTreeMap<i64, Message>,
    fetching: bool,
    end: bool,
    // After a jump the newer messages are loaded page by page, until there are none.
    newer: bool,
    leading: bool,
    // Answers in a row that brought nothing new.
    idle: u8,
    problem: bool,
    // Shown from memory, Telegram has not confirmed it yet.
    stale: bool,
    // The messages that Telegram has confirmed since then, without a gap.
    proof: Vec<i64>,
    // Updates can arrive before the corresponding page or sendMessage response.
    deleted: HashSet<i64>,
    // Deleted from this window: these are really removed, with the request serial.
    own: HashMap<i64, u64>,
    typing: BTreeMap<i64, Typing>,
    ads: Vec<Message>,
    wall: Option<shelf::Wall>,
    pins: Vec<Value>,
    keyboard: Option<Value>,
}
#[derive(Default)]
pub struct Model {
    alerts_ready: Option<bool>,
    perks: perks::Perks,
    call: Option<Call>,
    room: Option<rooms::Room>,
    stars: Option<i64>,
    // The balance is asked for, and there is no answer yet.
    counting: bool,
    quick: Option<Value>,
    // Prices of the gifts that were shown to the user.
    gifts: HashMap<String, i64>,
    // Offers of stars that were shown: their number, the currency and the price.
    offers: HashSet<(i64, i64, String, i64)>,
    // Prices of the unique gifts on sale that were shown.
    market: HashMap<String, i64>,
    checkout: Option<stars::Checkout>,
    // Invoices for Telegram Premium that were offered, with their prices.
    plans: HashMap<String, i64>,
    stickers: HashMap<i64, Value>,
    // The bot that looks for GIFs, as soon as it is known.
    hunter: i64,
    shelf: shelf::Shelf,
    // Answers that must not come before the snapshot with their file.
    late: Vec<(Inspection, Value)>,
    // Chats that the user is clearing: their copies are not kept.
    clearing: HashMap<u64, i64>,
    // What is being done with own gifts: nothing else is done with them until the answer.
    parting: HashMap<u64, (String, stars::Fate)>,
    replies: BTreeMap<i64, Value>,
    reply_messages: HashMap<i64, Value>,
    inspections: HashMap<u64, (Inspection, Step, Option<u64>)>,
    recordings: HashMap<String, crate::media::Kept>,
    searches: HashMap<u64, crate::search::Answer>,
    pub archive: Option<crate::archive::Archive>,
    media: crate::media::Media,
    pub dialogs: Dialogs,
    thread: Thread,
    // The exact channel window, including pages loaded above a jump.
    channel: Option<Thread>,
    // What was open before the chat that is being pressed, see near.rs.
    before: Option<Thread>,
    touching: bool,
    opening: Option<(u64, i64, Reply)>,
    // For the chat that is being opened, see Thread::mark.
    mark: i64,
    // Chats that are not open but are ready to be shown at once.
    near: near::Near,
    generation: u64,
    serial: u64,
    pending: HashMap<u64, Reply>,
    photo_deletes: HashMap<u64, (i64, Vec<i64>)>,
    // The own gifts that were shown, by their number.
    owned: HashMap<String, stars::Own>,
    // How many answers a post still waits for.
    parts: HashMap<u64, usize>,
    pub dirty: bool,
    // The next snapshot shows another chat.
    pub urgent: bool,
}
impl Model {
    pub fn active(&self) -> i64 {
        if !self.thread.newer {
            self.thread.chat
        } else {
            0
        }
    }
    pub fn calling(&self) -> bool {
        self.call.as_ref().is_some_and(|c| c.state != "ended") || self.room.is_some()
    }
    // Another account is shown now. The open chat stays as it is, but Telegram does not have
    // to follow it, and nothing in it counts as looked at.
    pub fn rest(&mut self, mut send: impl FnMut(Value)) {
        self.cancel_comments();
        if self.thread.chat != 0 {
            send(json!({"@type":"closeChat","chat_id":self.thread.chat}))
        }
    }
    pub fn wake(&mut self, mut send: impl FnMut(Value)) {
        if self.thread.chat != 0 {
            send(json!({"@type":"openChat","chat_id":self.thread.chat}))
        }
        if let Some(q) = self.balance() {
            send(q)
        }
    }
    // Telegram tells the number of stars by itself only when it changes, so a new session would
    // not know it. The list of payments always comes with the number.
    pub fn balance(&mut self) -> Option<Value> {
        let me = self.dialogs.me();
        if me == 0 || self.counting {
            return None;
        }
        self.counting = true;
        Some(
            json!({"@type":"getStarTransactions","owner_id":{"@type":"messageSenderUser","user_id":me},
            "subscription_id":"","direction":null,"offset":"","limit":1,"@extra":"balance"}),
        )
    }
    pub fn counted(&self) -> bool {
        self.stars.is_some()
    }
    pub fn snapshot(&self, revision: u64) -> Inbox {
        let t = &self.thread;
        let dialogs = self.dialogs.sorted();
        Inbox {
            folders: self.dialogs.folders(&dialogs),
            me: self.dialogs.me(),
            live: self.dialogs.live,
            presence: self.dialogs.status(t.chat),
            typing: t.typing.values().next().cloned(),
            alerts_ready: self.alerts_ready,
            anchor: t.anchor,
            mark: t.mark,
            perks: self.allowed(),
            current: self.current_dialog(),
            discussion: t.discussion.clone(),
            revision,
            dialogs,
            loading: self.dialogs.loading,
            more: !self.dialogs.end,
            failed: self.dialogs.failed,
            active: t.chat,
            messages: t.rows.values().cloned().collect(),
            older: !t.end,
            newer: t.newer,
            leading: t.leading,
            fetching: t.fetching,
            problem: t.problem,
            ads: t.ads.clone(),
            wall: t.wall.clone(),
            call: self.call.clone(),
            room: self.room.clone(),
            stars: self.stars,
            quick: self.quick.clone(),
            giving: self.dialogs.giving(t.chat),
            stowed: self.dialogs.vault_more(),
            stowed_unread: self.dialogs.stowed_unread(),
            pins: t.pins.clone(),
            keyboard: t.keyboard.clone(),
            // One message may be protected in a chat that is not.
            secret: self.dialogs.secret(t.chat)
                || t.rows
                    .values()
                    .any(|m| m.attachment.as_ref().is_some_and(|a| a.locked)),
            shelf: self.shelf.items.clone(),
            before: self
                .before
                .iter()
                .flat_map(|t| t.rows.values())
                .filter_map(|m| m.attachment.clone())
                .collect(),
        }
    }
    // Called when the snapshot has been published.
    pub fn published(&mut self) {
        for (answer, value) in self.late.drain(..) {
            let _ = answer.send(Some(value));
        }
    }
    // The server does not know the messages restored from the local database.
    fn oldest(&self) -> i64 {
        self.thread
            .rows
            .values()
            .find(|m| m.deleted == 0 && !self.thread.root(m.id))
            .map_or(0, |m| m.id)
    }
    fn newest(&self) -> i64 {
        let mut rows = self.thread.rows.values().rev();
        rows.find(|m| m.deleted == 0 && !self.thread.root(m.id))
            .map_or(0, |m| m.id)
    }
    // Whether the end of the chat is loaded. From then on new messages come by themselves.
    fn approach(&mut self) {
        let last = self.dialogs.items.get(&self.thread.chat);
        let last = self
            .thread
            .discussion
            .as_ref()
            .map_or_else(|| last.map_or(0, |d| d.last), |d| d.last);
        // Telegram may answer with less than there is, so one empty answer proves nothing.
        self.thread.newer =
            self.thread.newer && self.thread.idle < 2 && (last == 0 || self.newest() < last);
    }
    // The page after the last message that is loaded. It comes with this message itself.
    fn next_page(&mut self) -> Value {
        let cursor = self.newest();
        self.thread.leading = true;
        self.dirty = true;
        self.thread.history(json!({"@type":"getChatHistory","chat_id":self.thread.chat,"from_message_id":cursor,"offset":-50,"limit":51,
            "only_local":false,"@extra":{"next":self.generation,"cursor":cursor}}))
    }
    fn page(&mut self) -> Value {
        // What is shown from memory is asked for again from its end.
        let cursor = if self.thread.stale {
            self.thread.proof.iter().copied().min().unwrap_or(0)
        } else {
            self.oldest()
        };
        let t = &mut self.thread;
        t.fetching = true;
        t.waiting_since = t.discussion.as_ref().map(|_| std::time::Instant::now());
        t.problem = false;
        self.dirty = true;
        let focus = cursor == 0 && (t.anchor != 0 || t.newer && t.mark != 0);
        // Of the unread more is wanted than of what stands above it.
        let (from, back) = if t.anchor != 0 {
            (t.anchor, -12)
        } else {
            (t.mark, -37)
        };
        // The first answer has to be quick, the pages after it as large as Telegram gives them.
        let limit = if cursor == 0 && !t.stale { 50 } else { 100 };
        t.history(json!({"@type":"getChatHistory","chat_id":t.chat,"from_message_id":if focus{from}else{cursor},
            "offset":if focus{back}else{0},"limit":limit,"only_local":false,
            "@extra":{"page":self.generation,"cursor":cursor}}))
    }
    pub fn command(&mut self, (cmd, reply): Task, mut send: impl FnMut(Value)) {
        let current = self.thread.chat;
        match cmd {
            Command::Inspect { request, answer } => {
                self.serial += 1;
                match self.inspect_query(request) {
                    Some(Query::Ready(value)) => {
                        let _ = answer.send(Some(value));
                    }
                    Some(Query::Ask(mut q, step)) => {
                        q["@extra"] = json!({"inspect":self.serial});
                        let generation = step.bound().then_some(self.generation);
                        self.inspections
                            .insert(self.serial, (answer, step, generation));
                        send(q)
                    }
                    None => {
                        let _ = reply.send(Err("invalid"));
                        return;
                    }
                }
            }
            Command::Act {
                chat,
                id,
                action: Action::Forget,
            } if chat != 0 && chat == current => {
                if self.thread.rows.get(&id).is_none_or(|m| m.deleted == 0) {
                    let _ = reply.send(Err("invalid"));
                    return;
                }
                self.thread.forget(Some(id));
                self.near.forget(Some(chat), Some(id));
                if let Some(a) = &self.archive {
                    a.forget(chat, id)
                }
                self.dirty = true;
            }
            Command::Chat { user } if self.dialogs.users.contains_key(&user) => {
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                send(
                    json!({"@type":"createPrivateChat","user_id":user,"force":false,"@extra":{"open":self.serial}}),
                );
                return;
            }
            Command::Visit { chat, id } if chat != 0 && id >= 0 => {
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                send(if id > 0 {
                    // The answer tells whether the chat can be read at all.
                    json!({"@type":"getMessage","chat_id":chat,"message_id":id,"@extra":{"open":self.serial,"visit":chat}})
                } else {
                    json!({"@type":"getChat","chat_id":chat,"@extra":{"open":self.serial}})
                });
                return;
            }
            Command::Create {
                title,
                about,
                channel,
                users,
            } if !title.trim().is_empty()
                && title.chars().count() <= 128
                && about.chars().count() <= 255
                && users.len() <= 200 =>
            {
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                // Such a group grows into a big one by itself.
                let mut q = if channel {
                    json!({"@type":"createNewSupergroupChat","title":title.trim(),"is_forum":false,"is_channel":true,"description":about.trim()})
                } else {
                    json!({"@type":"createNewBasicGroupChat","title":title.trim(),"user_ids":users})
                };
                q["@extra"] = json!({"open":self.serial});
                send(q);
                return;
            }
            Command::Join { link } if !link.is_empty() && link.len() <= 512 => {
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                send(
                    json!({"@type":"joinChatByInviteLink","invite_link":link,"@extra":{"open":self.serial}}),
                );
                return;
            }
            Command::Poll { chat, poll } if chat != 0 && chat == current && self.writable(chat) => {
                let Some(content) = poll.content() else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.send_content(chat, None, content, reply, send);
                return;
            }
            Command::Checklist { chat, list }
                if chat != 0 && chat == current && self.premium() && self.writable(chat) =>
            {
                let Some(content) = list.content() else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.send_content(chat, None, content, reply, send);
                return;
            }
            Command::Terminate { session } if session.parse::<i64>().is_ok_and(|id| id != 0) => {
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                send(
                    json!({"@type":"terminateSession","session_id":session,"@extra":{"action":self.serial}}),
                );
                return;
            }
            Command::Act { chat, id, action } if chat != 0 && chat == current => {
                let own = matches!(action, Action::Delete { .. });
                let Some(mut q) = self.action_query(chat, id, action) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.serial += 1;
                self.pending.insert(self.serial, reply);
                if own {
                    self.thread.own.insert(id, self.serial);
                }
                q["@extra"] = json!({"action":self.serial});
                send(q);
                return;
            }
            Command::Press { chat, row, column }
                if chat != 0 && chat == current && self.writable(chat) =>
            {
                let Some((content, answer, once)) = self.press((row, column)) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.send_content(chat, answer, content, reply, &mut send);
                if let Some(q) = once.then(|| self.drop_keys()).flatten() {
                    send(q)
                }
                return;
            }
            Command::Unkey { chat } if chat != 0 && chat == current => {
                if let Some(q) = self.drop_keys() {
                    send(q)
                }
            }
            Command::Sticker {
                chat,
                thread,
                answer,
                ..
            }
            | Command::Gif {
                chat,
                thread,
                answer,
                ..
            }
            | Command::Voice {
                chat,
                thread,
                answer,
                ..
            }
            | Command::Round {
                chat,
                thread,
                answer,
                ..
            } if chat != 0
                && chat == current
                && self.thread.discussion.as_ref().map(|d| d.id) == thread
                && self.writable(chat)
                && self.answerable(answer) =>
            {
                let Some(content) = self.special_content(cmd) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.send_content(chat, answer, content, reply, send);
                return;
            }
            Command::Search { query, answer } => {
                self.serial += 1;
                let Some(q) = query.build(self.serial, &self.dialogs) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.searches.insert(self.serial, answer);
                send(q)
            }
            Command::Comments { chat, id } if chat == current && self.commentable(id) => {
                self.cancel_comments();
                self.serial += 1;
                self.opening = Some((self.serial, id, reply));
                send(
                    json!({"@type":"getMessageThread","chat_id":chat,"message_id":id,"@extra":{"comments":self.serial}}),
                );
                return;
            }
            Command::LeaveComments { channel, post } => {
                if self
                    .opening
                    .as_ref()
                    .is_some_and(|(_, id, _)| channel == current && post == *id)
                {
                    self.cancel_comments();
                } else if self
                    .thread
                    .discussion
                    .as_ref()
                    .is_some_and(|d| d.channel == channel && d.post == post)
                {
                    self.leave_comments(&mut send);
                }
            }
            Command::LocateComment { chat, thread, id }
                if id >= 0
                    && chat == current
                    && self
                        .thread
                        .discussion
                        .as_ref()
                        .is_some_and(|d| d.id == thread) =>
            {
                self.locate_comment(id, &mut send);
            }
            Command::Jump { chat, id } if id >= 0 && self.dialogs.items.contains_key(&chat) => {
                let mark = std::mem::take(&mut self.mark);
                // Comments have a way back of their own.
                let touching =
                    std::mem::take(&mut self.touching) && self.thread.discussion.is_none();
                self.cancel_comments();
                self.channel = None;
                self.settle_touch();
                self.urgent = true;
                if current != 0 {
                    send(json!({"@type":"closeChat","chat_id":current}))
                }
                self.generation += 1;
                self.dialogs.focus = chat;
                // The line above the chat stays while another part of it is loaded.
                // So does the keyboard below it.
                let last = std::mem::take(&mut self.thread);
                let (pins, keyboard) = if chat == current {
                    (last.pins.clone(), last.keyboard.clone())
                } else {
                    Default::default()
                };
                if touching && chat != current {
                    self.before = Some(last)
                } else {
                    self.near.keep(last)
                }
                // A chat that was open lately is shown at once and then compared with Telegram.
                let ready = if id == 0 { self.near.take(chat) } else { None };
                // Only its end is kept. The first unread may be farther up than that.
                let ready = ready.filter(|t| {
                    mark == 0 || t.end || t.rows.values().any(|m| m.deleted == 0 && m.id <= mark)
                });
                let external = !self.dialogs.available(chat);
                self.thread = match ready {
                    Some(t) => Thread {
                        external,
                        mark,
                        ..t
                    },
                    None => Thread {
                        chat,
                        pins,
                        keyboard,
                        anchor: id,
                        mark,
                        newer: id != 0 || mark != 0,
                        external,
                        ..Default::default()
                    },
                };
                send(json!({"@type":"openChat","chat_id":chat}));
                send(self.page());
                send(self.pinned(0));
                if let Some(q) = self.keys() {
                    send(q)
                }
                self.wall(&mut send);
                for id in self.dialogs.wanted(chat) {
                    send(json!({"@type":"getUserFullInfo","user_id":id,"@extra":{"full":id}}))
                }
                if self.dialogs.items[&chat].channel {
                    send(
                        json!({"@type":"getChatSponsoredMessages","chat_id":chat,"@extra":{"ads":self.generation}}),
                    )
                }
            }
            Command::Fetch { chat, id, key } if chat != 0 && chat == current => {
                let Some(f) = self
                    .thread
                    .rows
                    .get_mut(&id)
                    .and_then(|m| m.attachment.as_mut())
                    .filter(|a| a.key == key)
                else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                if f.progress.is_none() {
                    f.failed = false;
                    f.progress = Some(0);
                    self.dirty = true;
                    send(
                        json!({"@type":"downloadFile","file_id":f.file,"priority":18,"synchronous":true,
                        "@extra":{"download":key,"id":id,"chat":chat}}),
                    );
                }
            }
            Command::Cancel { key } => {
                let rows = || self.thread.rows.values();
                let loading = rows()
                    .filter_map(|m| m.attachment.as_ref())
                    .find(|a| a.key == key && a.progress.is_some())
                    .or_else(|| self.shelf.items.get(&key).filter(|a| !a.ready))
                    .map(|a| a.file);
                let Some(file) = loading else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                // The same file can be in several messages.
                for a in self
                    .thread
                    .rows
                    .values_mut()
                    .filter_map(|m| m.attachment.as_mut())
                    .filter(|a| a.file == file)
                {
                    a.progress = None;
                }
                self.dirty = true;
                send(json!({"@type":"cancelDownloadFile","file_id":file,"only_if_pending":false}));
            }
            Command::Archive { request, answer } => {
                if let Some(a) = &self.archive {
                    // The open chat shows the same records.
                    match request {
                        crate::archive::Request::Forget { chat, id } => {
                            if chat == current {
                                self.thread.forget(Some(id));
                                self.dirty = true;
                            }
                            self.near.forget(Some(chat), Some(id))
                        }
                        crate::archive::Request::Clear { chat } => {
                            self.near.forget(chat, None);
                            if chat.is_none_or(|c| c == current) {
                                self.thread.forget(None);
                                self.dirty = true;
                            }
                        }
                        _ => {}
                    }
                    a.query(request, answer)
                } else {
                    let _ = reply.send(Err("storage"));
                    return;
                }
            }
            Command::More => {
                if let Some(q) = self.dialogs.page() {
                    send(q);
                    self.dirty = true
                }
            }
            Command::Stowed => {
                if let Some(q) = self.dialogs.vault() {
                    send(q)
                }
            }
            Command::Warm { chat } => self.warm(chat, send),
            Command::Folder { id } => {
                if let Some(q) = self.dialogs.folder(id) {
                    send(q)
                }
            }
            Command::Open { chat } if self.dialogs.available(chat) => {
                let d = &self.dialogs.items[&chat];
                self.mark = if d.unread > 0 { d.seen } else { 0 };
                return self.command((Command::Jump { chat, id: 0 }, reply), send);
            }
            Command::Touch { chat } if chat != current && self.dialogs.available(chat) => {
                self.touching = true;
                return self.command((Command::Open { chat }, reply), send);
            }
            Command::Settle => self.settle_touch(),
            Command::Release => self.release_touch(send),
            Command::Back if self.opening.is_some() => self.cancel_comments(),
            Command::Back if self.channel.is_some() => self.leave_comments(&mut send),
            Command::Back => {
                self.settle_touch();
                self.urgent = true;
                if current != 0 {
                    send(json!({"@type":"closeChat","chat_id":current}))
                }
                let last = std::mem::take(&mut self.thread);
                self.near.keep(last);
                self.dialogs.focus = 0;
                self.generation += 1;
                self.dirty = true
            }
            Command::Older { chat } if chat != 0 && chat == current => {
                if !self.thread.fetching && (!self.thread.end || self.thread.stale) {
                    send(self.page())
                }
            }
            Command::Newer { chat } if chat != 0 && chat == current => {
                let t = &self.thread;
                if t.newer && !t.leading && !t.fetching && self.newest() != 0 {
                    send(self.next_page())
                }
            }
            Command::Stage { chat, upload } if chat != 0 && chat == current => {
                self.media.uploads.entry(chat).or_default().push(upload);
            }
            Command::Staged {
                chat,
                token,
                answer,
            } => {
                let all = self
                    .media
                    .uploads
                    .get(&chat)
                    .filter(|_| chat != 0 && chat == current);
                let one = all.and_then(|l| l.iter().find(|u| u.info.token == token));
                let _ = answer.send(one.and_then(crate::media::Upload::photo));
            }
            Command::Discard { chat, token } => match token {
                Some(token) => {
                    if let Some(all) = self.media.uploads.get_mut(&chat) {
                        all.retain(|u| u.info.token != token)
                    }
                }
                None => {
                    self.media.uploads.remove(&chat);
                }
            },
            Command::Many { chat, ids, action } if chat != 0 && (1..=100).contains(&ids.len()) => {
                return self.many(chat, ids, action, reply, send)
            }
            Command::Draft {
                chat,
                thread,
                text,
                entities,
                answer,
            } => {
                let Some(q) = self.draft(chat, thread, &text, entities, answer) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                send(q)
            }
            Command::Avatar { id, answer }
                if id > 0
                    && (self
                        .dialogs
                        .items
                        .values()
                        .any(|d| d.avatar == id && d.listed())
                        || self.dialogs.portrait(id)
                        || self.thread.rows.values().any(|m| {
                            m.avatar == id || m.comments.as_ref().is_some_and(|c| c.has_avatar(id))
                        })) =>
            {
                let queue = self.media.avatars.entry(id).or_default();
                if queue.is_empty() {
                    send(
                        json!({"@type":"downloadFile","file_id":id,"priority":8,"synchronous":true,"@extra":{"avatar":id}}),
                    )
                }
                queue.push(answer);
            }
            Command::Send {
                chat,
                thread,
                text,
                entities,
                answer,
                quote,
                attachments,
                raw,
                apart,
                plain,
                how,
            } if chat != 0
                && chat == current
                && self.thread.discussion.as_ref().map(|d| d.id) == thread
                && self.writable(chat)
                && (!attachments.is_empty() || !text.trim().is_empty())
                && attachments.len() <= 50
                && text.encode_utf16().count()
                    <= if attachments.is_empty() {
                        4096
                    } else {
                        self.allowed().caption as usize
                    }
                && self.answerable(answer)
                && !text.contains('\0') =>
            {
                let Some(formatted) = format::formatted(&text, entities) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                let rich = (how.rich && attachments.is_empty() && self.premium())
                    .then(|| blocks::rich(&text, list(&formatted["entities"])))
                    .flatten();
                let groups = if let Some(mut rich) = rich {
                    rich["clear_draft"] = how.now().into();
                    vec![vec![rich]]
                } else if attachments.is_empty() {
                    vec![vec![
                        json!({"@type":"inputMessageText","text":formatted,"clear_draft":how.now(),
                            "link_preview_options":plain.then(|| json!({"@type":"linkPreviewOptions","is_disabled":true}))}),
                    ]]
                } else {
                    let Some(contents) = self.media.take(chat, &attachments, raw) else {
                        let _ = reply.send(Err("file"));
                        return;
                    };
                    let mut all = vec![];
                    for (content, own) in contents {
                        all.push(content);
                        if let Some(f) = own {
                            // Telegram reads the pasted picture while it is being uploaded.
                            self.hold(f);
                        }
                    }
                    // Under files the words stand after the last one.
                    let files = all.iter().all(|c| kind(c) == "inputMessageDocument");
                    let place = if files { all.len() - 1 } else { 0 };
                    all[place]["caption"] = formatted;
                    sending::albums(all, apart)
                };
                let post = sending::Post {
                    chat,
                    answer,
                    quote,
                    how,
                };
                return self.post(post, groups, reply, send);
            }
            Command::Sponsor { chat, id }
                if chat != 0 && chat == current && self.thread.ads.iter().any(|a| a.id == id) =>
            {
                send(
                    json!({"@type":"clickChatSponsoredMessage","chat_id":chat,"message_id":id,"is_media_click":false,"from_fullscreen":false}),
                )
            }
            Command::Seen { chat, ids } if chat != 0 && chat == current => {
                let ids: Vec<_> = ids
                    .into_iter()
                    .filter(|i| {
                        self.thread.rows.get(i).is_some_and(|m| m.deleted == 0)
                            || self.thread.ads.iter().any(|a| a.id == *i)
                    })
                    .take(100)
                    .collect();
                if !ids.is_empty() {
                    self.seen_comments(&ids);
                    send(
                        json!({"@type":"viewMessages","chat_id":chat,"message_ids":ids,
                        "source":{"@type":if self.thread.discussion.is_some(){"messageSourceMessageThreadHistory"}else{"messageSourceChatHistory"}},"force_read":false}),
                    )
                }
            }
            Command::Call { action } => return self.call_command(action, reply, send),
            Command::Room { action } => return self.room_command(action, reply, send),
            cmd => {
                let q = match cmd {
                    Command::Tick {
                        chat,
                        id,
                        done,
                        undone,
                        add,
                    } => self.list_change(chat, id, &done, &undone, &add),
                    Command::Planned { chat, id, action } => self.planned(chat, id, action),
                    cmd @ (Command::Set { .. }
                    | Command::SellGift { .. }
                    | Command::DropGift { .. }
                    | Command::ChatPhoto { .. }
                    | Command::Story { .. }) => self.manage(cmd),
                    cmd => self.request(cmd),
                };
                let Some(q) = q else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                self.ask(q, reply, send);
                return;
            }
        }
        let _ = reply.send(Ok(()));
    }
    // A request whose only result is success or a reason of the refusal.
    fn ask(&mut self, mut q: Value, reply: Reply, mut send: impl FnMut(Value)) {
        self.serial += 1;
        self.pending.insert(self.serial, reply);
        if matches!(kind(&q), "deleteChatHistory" | "leaveChat") {
            self.clearing.insert(self.serial, num(&q["chat_id"]));
        }
        if let Some(fate) = stars::Fate::of(&q) {
            let id = string(&q["received_gift_id"]).to_owned();
            self.parting.insert(self.serial, (id, fate));
        }
        q["@extra"] = json!({"done":self.serial});
        send(q)
    }
    fn answerable(&self, answer: Option<sending::Answer>) -> bool {
        answer.is_none_or(|a| match a {
            // An old message may be not loaded, Telegram knows it better.
            sending::Answer::Here(id) => {
                id > 0
                    && self
                        .thread
                        .rows
                        .get(&id)
                        .is_none_or(|m| m.state == "sent" && m.deleted == 0)
            }
            sending::Answer::There { chat, id } => {
                id > 0 && self.dialogs.items.get(&chat).is_some_and(|d| !d.protected)
            }
        })
    }
    fn insert(&mut self, m: &Value, failed: bool) {
        let id = num(&m["id"]);
        let t = &self.thread;
        if id == 0
            || t.chat == 0
            || num(&m["chat_id"]) != t.chat
            || !t.accepts(m)
            || t.deleted.contains(&id)
            || !m["scheduling_state"].is_null()
        {
            return;
        }
        let d = self.dialogs.items.get(&t.chat);
        let mut message = self.build(m, t.chat, failed, self.access(t.chat, m));
        message.keep = d.is_some_and(|d| crate::archive::keepable(m, d));
        message.link = self.shelf.link(&m["content"]);
        if failed {
            self.thread.rows.insert(id, message);
        } else {
            self.thread.rows.entry(id).or_insert(message);
        }
        self.dirty = true;
    }
    // Messages that were deleted earlier, from the local database.
    pub fn restore(&mut self) {
        let Some(a) = &self.archive else { return };
        let batches: Vec<_> = std::iter::from_fn(|| a.next()).collect();
        for batch in batches {
            if batch.chat == self.thread.chat {
                self.restored(batch)
            } else {
                // A chat that is kept ready gets them too, but nothing is seen.
                self.beside(batch.chat, |m| m.restored(batch));
            }
        }
    }
    fn restored(&mut self, batch: crate::archive::Kept) {
        for row in batch.rows {
            if !self.thread.accepts(&row.raw) {
                continue;
            }
            if self
                .thread
                .rows
                .get(&row.id)
                .is_some_and(|m| m.deleted == 0)
                || self.thread.own.contains_key(&row.id)
            {
                continue;
            }
            let mut message = self.build(&row.raw, batch.chat, false, Access::Hidden);
            message.link = self.shelf.link(&row.raw["content"]);
            message.id = row.id;
            message.deleted = row.deleted;
            message.attachment = Attachment::saved(&row.raw["content"], row.file);
            self.thread.rows.insert(row.id, message);
            self.dirty = true;
        }
    }
    // What a chat forbids to take away is still shown to the one who reads it. The window is
    // hidden from screenshots before it gets there, see guard.rs.
    fn access(&self, chat: i64, m: &Value) -> Access {
        match self.dialogs.items.get(&chat) {
            Some(d) if d.ttl == 0 && lasting(m) => {
                if !d.protected && eligible(m) {
                    Access::Free
                } else {
                    Access::Seen
                }
            }
            _ => Access::Hidden,
        }
    }
    // The small picture of a message, unless it is one that goes away by itself.
    fn seen(&self, m: &Value) -> Value {
        if self.access(num(&m["chat_id"]), m) == Access::Hidden {
            Value::Null
        } else {
            json!(mini(m))
        }
    }
    fn build(&self, m: &Value, chat: i64, failed: bool, access: Access) -> Message {
        let id = num(&m["id"]);
        let from = &m["sender_id"];
        let sender = self.dialogs.name(from);
        let author = self.dialogs.users.get(&num(&from["user_id"]));
        let origin = &m["forward_info"]["origin"];
        let out = m["is_outgoing"] == true;
        let gift = stars::Present::parse(&m["content"], out, num(&m["date"]), &self.dialogs);
        let state = match kind(&m["sending_state"]) {
            _ if failed => "failed",
            "messageSendingStateFailed" => "failed",
            "messageSendingStatePending" => "pending",
            _ => "sent",
        };
        Message {
            entities: format::entities(&m["content"]),
            comments: self.post_info(chat, m),
            reactions: reactions(&m["interaction_info"], &self.dialogs),
            plain: format::plain(&m["content"]),
            rich: m["content"]["rich"] == true,
            caption: caption(&m["content"]),
            above: m["content"]["show_caption_above_media"] == true,
            access,
            // The picture of a gift belongs to Telegram, not to the chat.
            attachment: if gift.is_some() {
                Attachment::parse(&m["content"])
            } else {
                Attachment::shown(&m["content"], access)
            },
            id,
            date: num(&m["date"]),
            out: m["is_outgoing"] == true,
            sender,
            avatar: author.map_or(0, |u| u.photo),
            emoji: author.map(|u| u.emoji.clone()).unwrap_or_default(),
            premium: author.is_some_and(|u| u.premium),
            views: num(&m["interaction_info"]["view_count"]),
            shares: num(&m["interaction_info"]["forward_count"]),
            call: calls::Past::parse(&m["content"]),
            gift,
            poll: manage::poll(&m["content"]),
            todo: perks::todo(&m["content"], &self.dialogs),
            effect: string(&m["effect_id"]).trim_start_matches('0').into(),
            link: None,
            quote: string(&m["reply_to"]["quote"]["text"]["text"]).into(),
            buttons: bots::buttons(&m["reply_markup"]),
            payloads: bots::payloads(&m["reply_markup"]),
            topic: m["topic_id"].clone(),
            from: num(&from["user_id"]),
            forward: self.source(origin),
            origin: match kind(origin) {
                "messageOriginUser" => json!({"user":origin["sender_user_id"]}),
                "messageOriginChat" => json!({"chat":origin["sender_chat_id"],"id":0}),
                "messageOriginChannel" => {
                    json!({"chat":origin["chat_id"],"id":num(&origin["message_id"])})
                }
                _ => Value::Null,
            },
            album: string(&m["media_album_id"]).trim_matches('0').into(),
            service: service(&m["content"]),
            deleted: 0,
            keep: false,
            reply: if kind(&m["reply_to"]) == "messageReplyToMessage"
                && num(&m["reply_to"]["chat_id"]) == chat
            {
                num(&m["reply_to"]["message_id"])
            } else {
                0
            },
            abroad: self.abroad(&m["reply_to"], chat),
            text: body(once(m).as_ref().unwrap_or(&m["content"])),
            edited: num(&m["edit_date"]) > 0 || m["edited"] == true,
            state,
            sponsor: None,
        }
    }
    // Who has written what was forwarded or answered.
    fn source(&self, origin: &Value) -> String {
        match kind(origin) {
            "messageOriginUser" => self
                .dialogs
                .name(&json!({"user_id":origin["sender_user_id"]})),
            "messageOriginHiddenUser" => string(&origin["sender_name"]).into(),
            "messageOriginChat" => self
                .dialogs
                .name(&json!({"chat_id":origin["sender_chat_id"]})),
            "messageOriginChannel" => self.dialogs.name(&json!({"chat_id":origin["chat_id"]})),
            _ => String::new(),
        }
    }
    // An answer to a message of another chat. That one may be out of reach: then only the words
    // and the name that came with the answer are known.
    fn abroad(&self, to: &Value, chat: i64) -> Value {
        let from = num(&to["chat_id"]);
        if kind(to) != "messageReplyToMessage" || from == chat {
            return Value::Null;
        }
        let known = self.dialogs.items.contains_key(&from);
        let mut name = self.source(&to["origin"]);
        if name.is_empty() && known {
            name = self.dialogs.name(&json!({"chat_id":from}))
        }
        let words = match string(&to["quote"]["text"]["text"]) {
            "" if to["content"].is_object() => {
                caption(&to["content"]).unwrap_or_else(|| body(&to["content"]))
            }
            words => words.into(),
        };
        json!({"chat":if known {from} else {0},"id":num(&to["message_id"]),"name":name,"text":words})
    }
    // A file of a message has come, or could not.
    fn brought(&mut self, key: &str, v: &Value) {
        let chat = self.thread.chat;
        let Some(m) = self.thread.rows.get_mut(&num(&v["@extra"]["id"])) else {
            return;
        };
        let Some(f) = m.attachment.as_mut().filter(|f| f.key == key) else {
            return;
        };
        // The user has stopped it, that is no failure.
        if f.progress.is_none() && kind(v) == "error" {
            return;
        }
        f.update(v, true);
        if m.out && f.ready {
            f.selected = self
                .media
                .selected(chat, string(&v["local"]["path"]))
                .or_else(|| {
                    self.recordings
                        .get(string(&v["local"]["path"]))
                        .and_then(crate::media::SelectedFile::recording)
                });
        }
        self.dirty = true;
        if let Some(a) = self.archive.as_ref().filter(|_| m.keep && m.deleted == 0) {
            a.keep(chat, m.id, v)
        }
    }
    pub fn event(&mut self, v: &Value, mut send: impl FnMut(Value)) {
        if v["@extra"] == "notification-option" {
            self.alerts_ready = Some(kind(v) == "ok");
            self.dirty = true;
            return;
        }
        self.dirty |= self.dialogs.update(v);
        self.dirty |= self.perks.update(v);
        // A retained key can outlive the open thread and its pending downloads.
        if matches!(
            kind(v),
            "updateChatHasProtectedContent" | "updateChatMessageAutoDeleteTime"
        ) {
            let chat = num(&v["chat_id"]);
            if self
                .dialogs
                .items
                .get(&chat)
                .is_none_or(|d| d.protected || d.ttl != 0)
            {
                self.shelf.revoke(chat);
                self.dirty = true;
            }
        }
        // The folders wait until the chats that are seen first have come.
        if !self.dialogs.loading && (v["@extra"] == "dialogs" || kind(v) == "updateChatFolders") {
            self.dialogs.unopened().into_iter().for_each(&mut send);
            if v["@extra"] == "dialogs" {
                self.warm_first(&mut send);
            }
        }
        if let Some(a) = &self.archive {
            a.observe(v, &self.dialogs);
            if matches!(kind(v), "updateNewMessage" | "updateMessageSendSucceeded") {
                if let Some(q) = a.wanted(&v["message"], &self.dialogs) {
                    send(q)
                }
            }
            if v["@extra"]["keep"].is_number() {
                a.keep(num(&v["@extra"]["chat"]), num(&v["@extra"]["keep"]), v);
                return;
            }
        }
        self.media.receive(v);
        self.shelf_event(v);
        self.reply_event(v);
        self.call_event(v, &mut send);
        self.room_event(v, &mut send);
        let extra = &v["@extra"];
        if let Some(serial) = extra["comments"].as_u64() {
            return self.open_comments(serial, v, send);
        }
        if let Some(id) = extra["commentable"].as_i64() {
            return self.properties(id, v);
        }
        if let Some(serial) = extra["inspect"].as_u64() {
            let Some((answer, step, generation)) = self.inspections.remove(&serial) else {
                return;
            };
            if generation.is_some_and(|g| g != self.generation) {
                return;
            }
            let file = matches!(step, Step::Shelf(_));
            let joined = matches!(step, Step::Joined(_));
            let next = self.inspected(step, v);
            if joined {
                self.room_named(&mut send);
            }
            match next {
                Some(Query::Ready(value)) => {
                    if file {
                        self.late.push((answer, value))
                    } else {
                        let _ = answer.send(Some(value));
                    }
                }
                Some(Query::Ask(mut q, step)) => {
                    q["@extra"] = extra.clone();
                    self.inspections.insert(serial, (answer, step, generation));
                    send(q)
                }
                None => {}
            }
            return;
        }
        if let Some(id) = extra["full"].as_i64() {
            self.dirty |= kind(v) == "userFullInfo" && self.dialogs.known(id, v);
            return;
        }
        if let Some(serial) = extra["done"].as_u64() {
            if let Some(chat) = self.clearing.remove(&serial) {
                self.near.drop(chat);
                if let Some(a) = self.archive.as_ref().filter(|_| kind(v) != "error") {
                    a.forget_chat(chat)
                }
            }
            if let Some((id, fate)) = self.parting.remove(&serial) {
                if kind(v) != "error" {
                    self.settled(&id, fate);
                }
            }
            if let Some(reply) = self.pending.remove(&serial) {
                let _ = reply.send(if kind(v) == "error" {
                    Err(people::reason(v))
                } else if kind(v) == "chatJoinResultRequestSent" {
                    Err("requested")
                } else if v["failed_to_add_members"]
                    .as_array()
                    .is_some_and(|x| kind(v) == "failedToAddMembers" && !x.is_empty())
                {
                    Err("refused")
                } else if kind(v) == "giftResaleResultPriceIncreased" {
                    // Nothing was bought, the user has not agreed to the new price.
                    Err("price")
                } else {
                    Ok(())
                });
            }
            return;
        }
        if let Some(serial) = extra["action"].as_u64() {
            if let Some(reply) = self.pending.remove(&serial) {
                let ok = matches!(kind(v), "ok" | "message")
                    || (kind(v) == "messages" && kind(&v["messages"][0]) == "message");
                if let Some((chat, ids)) = self.photo_deletes.remove(&serial) {
                    if ok {
                        self.shelf.forget_photos(chat, &ids);
                        if let Some(a) = &self.archive {
                            for id in ids {
                                a.forget(chat, id);
                            }
                        }
                    }
                }
                if !ok {
                    self.thread.own.retain(|_, s| *s != serial)
                }
                let _ = reply.send(if ok { Ok(()) } else { Err("rejected") });
            }
            return;
        }
        if let Some(serial) = extra["open"].as_u64() {
            if let Some(reply) = self.pending.remove(&serial) {
                if let Some(chat) = extra["visit"].as_i64() {
                    let found = kind(v) == "message";
                    // Without the post its channel is opened at the end.
                    if found || v["code"] == 404 {
                        let id = if found { num(&v["id"]) } else { 0 };
                        self.command((Command::Jump { chat, id }, reply), send)
                    } else {
                        let _ = reply.send(Err(match people::reason(v) {
                            "limit" => "limit",
                            _ => "closed",
                        }));
                    }
                    return;
                }
                let id = match kind(v) {
                    "chat" => num(&v["id"]),
                    "createdBasicGroupChat" | "chatJoinResultSuccess" => num(&v["chat_id"]),
                    _ => 0,
                };
                if id != 0 {
                    self.command((Command::Jump { chat: id, id: 0 }, reply), send)
                } else {
                    let _ = reply.send(Err(match kind(v) {
                        // The administrators will decide.
                        "chatJoinResultRequestSent" => "requested",
                        "error" => people::reason(v),
                        _ => "rejected",
                    }));
                }
            }
            return;
        }
        if let Some(serial) = extra["search"].as_u64() {
            if let Some(answer) = self.searches.remove(&serial) {
                let _ = answer.send(crate::search::parse(v, &self.dialogs));
            }
            return;
        }
        if let Some(chat) = extra["warm"].as_i64() {
            return self.warmed(chat, v, send);
        }
        if let Some(key) = extra["download"].as_str() {
            let chat = num(&extra["chat"]);
            if chat == self.thread.chat {
                self.brought(key, v)
            } else {
                // The chat was left before its file came.
                self.beside(chat, |m| m.brought(key, v));
            }
            return;
        }
        if v["@extra"] == "balance" {
            self.counting = false;
        }
        if kind(v) == "updateOwnedStarCount" || v["@extra"] == "balance" {
            if v["star_amount"].is_object() {
                self.own_stars(v);
            }
            return;
        }
        if kind(v) == "updateDefaultReactionType" {
            self.quick = actions::emote(&v["reaction_type"]);
            self.dirty = true;
            return;
        }
        if kind(v) == "updateFile" {
            let file = &v["file"];
            for f in self
                .thread
                .rows
                .values_mut()
                .filter_map(|m| m.attachment.as_mut())
                .filter(|a| a.progress.is_some() && a.file == num(&file["id"]))
            {
                let previous = f.progress;
                f.update(file, false);
                self.dirty |= previous != f.progress;
            }
            self.near.progress(file);
            return;
        }
        if let Some(serial) = extra["send"].as_u64() {
            return self.posted(serial, v);
        }
        if let Some(generation) = extra["page"].as_u64() {
            if generation != self.generation {
                return;
            }
            self.dirty = true;
            self.thread.fetching = false;
            if kind(v) != "messages" {
                self.thread.problem = true;
                return;
            }
            let cursor = num(&extra["cursor"]);
            let rows = list(&v["messages"]);
            // What was shown from memory is compared until enough of the end is known.
            let stale = self.thread.stale;
            if stale {
                if !self.proved(rows, cursor) {
                    self.check_posts(rows, &mut send);
                    send(self.page());
                    return;
                }
                // What was kept ended before a hole, and the place where the reading
                // has stopped went with it: the chat is asked for from there.
                let t = &mut self.thread;
                let has = |m: &Message| m.deleted == 0 && m.id <= t.mark;
                if t.mark != 0 && !t.end && !t.rows.values().any(has) {
                    t.rows.clear();
                    t.newer = true;
                    send(self.page());
                    return;
                }
            } else {
                rows.iter().for_each(|m| self.insert(m, false));
            }
            self.check_posts(rows, &mut send);
            self.approach();
            let first = self.oldest();
            if self.thread.discussion.is_some() && first == 0 {
                self.thread.newer = false;
            }
            if !stale {
                self.thread.end = rows.is_empty() || first == 0 || (cursor != 0 && first >= cursor);
            }
            if let Some(a) = self.archive.as_ref().filter(|a| a.enabled()) {
                let live = |m: &&Message| m.deleted == 0;
                let newest = self.newest();
                let from = if self.thread.end { 1 } else { first };
                let to = match cursor {
                    _ if stale => i64::MAX,
                    0 if !self.thread.newer => i64::MAX,
                    0 => newest,
                    c => c - 1,
                };
                let present = self.thread.rows.values().filter(live).map(|m| m.id);
                if self.thread.discussion.is_none() {
                    a.compare(self.thread.chat, from, to, present.collect());
                }
                a.load(self.thread.chat, from, to);
            }
            // TDLib may return just the cached last message on the first request.
            if !stale && cursor == 0 && !self.thread.end && rows.len() < 20 {
                send(self.page())
            }
            return;
        }
        if let Some(generation) = extra["next"].as_u64() {
            if generation != self.generation {
                return;
            }
            self.dirty = true;
            self.thread.leading = false;
            // The next scroll to the end asks again.
            if kind(v) != "messages" {
                return;
            }
            let cursor = num(&extra["cursor"]);
            for m in list(&v["messages"]) {
                self.insert(m, false)
            }
            self.check_posts(list(&v["messages"]), &mut send);
            let newest = self.newest();
            self.thread.idle = if newest > cursor {
                0
            } else {
                self.thread.idle + 1
            };
            self.approach();
            if let Some(a) = self.archive.as_ref().filter(|a| a.enabled()) {
                let to = if self.thread.newer { newest } else { i64::MAX };
                let present = self
                    .thread
                    .rows
                    .range(cursor + 1..)
                    .filter(|(_, m)| m.deleted == 0)
                    .map(|(id, _)| *id);
                if self.thread.discussion.is_none() {
                    a.compare(self.thread.chat, cursor + 1, to, present.collect());
                }
                a.load(self.thread.chat, cursor + 1, to);
            }
            return;
        }
        if let Some(generation) = extra["pins"].as_u64() {
            if generation == self.generation && kind(v) == "foundChatMessages" {
                if extra["from"] == 0 {
                    self.thread.pins.clear();
                }
                let more = self.pins(v);
                self.thread.pins.extend(more);
                self.dirty = true;
                let next = num(&v["next_from_message_id"]);
                if next != 0 && !list(&v["messages"]).is_empty() && self.thread.pins.len() < 1000 {
                    send(self.pinned(next))
                }
            }
            return;
        }
        if let Some(generation) = extra["keys"].as_u64() {
            if generation == self.generation && kind(v) == "message" {
                self.show_keys(v)
            }
            return;
        }
        if extra["ads"].as_u64() == Some(self.generation) {
            self.thread.ads = list(&v["messages"])
                .iter()
                .map(|m| Message {
                    id: num(&m["message_id"]),
                    sender: string(&m["title"]).into(),
                    text: body(&m["content"]),
                    sponsor: Some(string(&m["sponsor"]["url"]).into()),
                    ..Default::default()
                })
                .collect();
            self.dirty = true;
            return;
        }
        self.follow(v);
        let chat = self.thread.chat;
        if chat == 0 {
            return;
        }
        if !self.dialogs.items.contains_key(&chat)
            || !self.dialogs.available(chat) && !self.thread.external
        {
            self.generation += 1;
            self.cancel_comments();
            self.channel = None;
            self.thread = Thread::default();
            self.dialogs.focus = 0;
            self.dirty = true;
            send(json!({"@type":"closeChat","chat_id":chat}));
            return;
        }
        self.happen(v, &mut send);
        self.discussion_update(v, &mut send);
    }
    // What an update changes in the chat of `self.thread`.
    fn happen(&mut self, v: &Value, mut send: impl FnMut(Value)) {
        let chat = self.thread.chat;
        match kind(v) {
            "updateNewMessage" if !self.thread.newer => self.insert(&v["message"], false),
            "updateMessageSendSucceeded" | "updateMessageSendFailed"
                if num(&v["message"]["chat_id"]) == chat =>
            {
                let old = num(&v["old_message_id"]);
                self.thread.rows.remove(&old);
                if old != num(&v["message"]["id"]) {
                    self.thread.deleted.insert(old);
                }
                let failed = kind(v) == "updateMessageSendFailed";
                self.insert(&v["message"], failed);
            }
            "updateEmojiChatThemes" if chat != 0 => self.wall(&mut send),
            _ if num(&v["chat_id"]) != chat => return,
            "updateChatBackground" | "updateChatTheme" if chat != 0 => self.wall(&mut send),
            "updateChatHasProtectedContent" | "updateChatMessageAutoDeleteTime"
                if self
                    .dialogs
                    .items
                    .get(&chat)
                    .is_some_and(|d| d.protected || d.ttl != 0) =>
            {
                // Copies of a chat that became protected or temporary are erased as well.
                let hidden = self.dialogs.items[&chat].ttl != 0;
                self.thread.rows.retain(|_, m| m.deleted == 0);
                for m in self.thread.rows.values_mut() {
                    if hidden || m.access == Access::Hidden {
                        m.access = Access::Hidden;
                    } else {
                        m.access = Access::Seen;
                    }
                    if m.gift.is_none() {
                        m.attachment = m.attachment.take().filter(|_| !hidden);
                        if let Some(a) = &mut m.attachment {
                            a.locked = true;
                        }
                    }
                    m.keep = false;
                }
                self.dirty = true;
            }
            "updateMessageIsPinned" if self.thread.discussion.is_none() => send(self.pinned(0)),
            "updateMessageContentOpened" => {
                let row = self.thread.rows.get_mut(&num(&v["message_id"]));
                if let Some(a) = row.and_then(|m| m.attachment.as_mut()) {
                    a.heard = true;
                    self.dirty = true
                }
            }
            "updateChatReplyMarkup" if self.thread.discussion.is_none() => {
                self.show_keys(&v["reply_markup_message"])
            }
            "updateChatAction" if !self.thread.accepts(v) => return,
            "updateChatAction" => {
                let from = &v["sender_id"];
                let id = num(&from["user_id"]) + num(&from["chat_id"]);
                let action = match kind(&v["action"]) {
                    "chatActionCancel" => {
                        self.dirty |= self.thread.typing.remove(&id).is_some();
                        return;
                    }
                    "chatActionTyping" => say("печатает"),
                    "chatActionRecordingVoiceNote" => say("записывает голосовое"),
                    "chatActionRecordingVideoNote" | "chatActionRecordingVideo" => {
                        say("записывает видео")
                    }
                    "chatActionChoosingSticker" => say("выбирает стикер"),
                    "chatActionUploadingPhoto" => say("отправляет фото"),
                    "chatActionUploadingVideo" | "chatActionUploadingVideoNote" => {
                        say("отправляет видео")
                    }
                    "chatActionUploadingDocument" => say("отправляет файл"),
                    _ => say("печатает"),
                };
                let name = if chat > 0 {
                    String::new()
                } else {
                    self.dialogs.name(from)
                };
                self.thread.typing.insert(id, Typing { name, action });
                self.dirty = true
            }
            "updateDeleteMessages" if v["from_cache"] != true => {
                let clearing = self.clearing.values().any(|c| *c == chat);
                let archive = self.archive.as_ref().filter(|a| a.enabled() && !clearing);
                for id in list(&v["message_ids"]).iter().map(num) {
                    self.thread.deleted.insert(id);
                    self.thread.pins.retain(|p| num(&p["id"]) != id);
                    let own = self.thread.own.contains_key(&id);
                    let row = self.thread.rows.get_mut(&id);
                    match (archive, row) {
                        (Some(a), Some(m)) if m.keep && !own && v["is_permanent"] == true => {
                            // The saved copy of the attachment follows from the database.
                            m.deleted = crate::archive::now();
                            m.reactions.clear();
                            a.load(chat, id, id);
                        }
                        _ => {
                            self.thread.rows.remove(&id);
                        }
                    }
                    if own {
                        if let Some(a) = &self.archive {
                            a.forget(chat, id)
                        }
                    }
                }
                self.dirty = true
            }
            "updateMessageInteractionInfo" => {
                if let Some(m) = self.thread.rows.get_mut(&num(&v["message_id"])) {
                    m.reactions = reactions(&v["interaction_info"], &self.dialogs);
                    m.views = num(&v["interaction_info"]["view_count"]);
                    m.shares = num(&v["interaction_info"]["forward_count"]);
                    if let Some(c) = &mut m.comments {
                        c.update(&v["interaction_info"]["reply_info"], &self.dialogs);
                    }
                    self.dirty = true;
                }
            }
            "updateMessageContent" | "updateMessageEdited" => {
                let id = num(&v["message_id"]);
                if kind(v) == "updateMessageContent"
                    && self.thread.pins.iter().any(|p| num(&p["id"]) == id)
                {
                    send(self.pinned(0))
                }
                if let Some(m) = self.thread.rows.get_mut(&id).filter(|m| m.deleted == 0) {
                    if kind(v) == "updateMessageContent" {
                        m.entities = format::entities(&v["new_content"]);
                        m.plain = format::plain(&v["new_content"]);
                        m.rich = v["new_content"]["rich"] == true;
                        m.caption = caption(&v["new_content"]);
                        m.above = v["new_content"]["show_caption_above_media"] == true;
                        m.text = body(&v["new_content"]);
                        m.gift =
                            stars::Present::parse(&v["new_content"], m.out, m.date, &self.dialogs);
                        m.poll = manage::poll(&v["new_content"]);
                        m.todo = perks::todo(&v["new_content"], &self.dialogs);
                        m.link = self.shelf.link(&v["new_content"]);
                        let old = m.attachment.take();
                        m.attachment = if m.gift.is_some() {
                            Attachment::parse(&v["new_content"])
                        } else {
                            Attachment::shown(&v["new_content"], m.access)
                        };
                        if let (Some(new), Some(old)) = (&mut m.attachment, old) {
                            new.keep(old)
                        }
                    } else {
                        m.edited = num(&v["edit_date"]) > 0;
                        m.buttons = bots::buttons(&v["reply_markup"]);
                        m.payloads = bots::payloads(&v["reply_markup"]);
                    }
                    self.dirty = true
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Requires an existing signed-in Windows profile and a closed application"]
    fn live_history() {
        use std::time::{Duration, Instant};
        let path = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
            .join("dev.rustgram.desktop");
        assert!(path.join("session.dpapi").exists());
        let _turn = crate::telegram::TURN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let hub = crate::accounts::Hub::start(path.clone(), None);
        let service = hub.service(hub.roster.borrow().active).unwrap();
        let start = Instant::now();
        let mut opened = false;
        let mut loaded = false;
        while start.elapsed() < Duration::from_secs(35) {
            std::thread::sleep(Duration::from_millis(100));
            let state = service.inbox.borrow();
            if !opened {
                if let Some(d) = state
                    .dialogs
                    .iter()
                    .find(|d| d.unread == 0 && d.date > 0 && !d.channel)
                {
                    opened = service
                        .commands
                        .try_send((Command::Open { chat: d.id }, oneshot::channel().0))
                        .is_ok();
                }
            } else if !state.fetching && !state.messages.is_empty() {
                loaded = true;
                break;
            }
        }
        let file = service
            .inbox
            .borrow()
            .dialogs
            .iter()
            .find(|d| d.avatar > 0)
            .map(|d| d.avatar);
        let mut avatar_ok = false;
        if let Some(id) = file {
            let (answer, mut rx) = oneshot::channel();
            let _ = service
                .commands
                .try_send((Command::Avatar { id, answer }, oneshot::channel().0));
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(15) {
                if let Ok(result) = rx.try_recv() {
                    avatar_ok = result.is_some_and(|p| {
                        crate::media::image(std::path::Path::new(&p), &path).is_some()
                    });
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
        let (answer, rx) = oneshot::channel();
        let _ = service.commands.try_send((
            Command::Archive {
                request: crate::archive::Request::List {
                    chat: None,
                    before: None,
                    view: crate::archive::View::All,
                },
                answer,
            },
            oneshot::channel().0,
        ));
        let archive_ok = matches!(rx.blocking_recv(), Ok(Ok(_)));
        let mut searches_ok = true;
        let chat = service.inbox.borrow().active;
        for scope in [Some(chat), None] {
            let (answer, mut rx) = oneshot::channel();
            let query = crate::search::Query {
                chat: scope,
                text: "Potsangram".into(),
                offset: String::new(),
                tag: None,
            };
            let _ = service
                .commands
                .try_send((Command::Search { query, answer }, oneshot::channel().0));
            let start = Instant::now();
            loop {
                if let Ok(res) = rx.try_recv() {
                    searches_ok &= res.is_ok();
                    break;
                }
                if start.elapsed() > Duration::from_secs(20) {
                    searches_ok = false;
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
        let alerts_ok = service.inbox.borrow().alerts_ready == Some(true);
        let mut context_ok = false;
        let target = service.inbox.borrow().messages.last().map(|m| m.id);
        if let Some(id) = target {
            let _ = service
                .commands
                .try_send((Command::Jump { chat, id }, oneshot::channel().0));
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(12) {
                std::thread::sleep(Duration::from_millis(100));
                let state = service.inbox.borrow();
                if state.anchor == id && !state.fetching {
                    context_ok = state.messages.iter().any(|m| m.id == id);
                    break;
                }
            }
        }
        hub.close();
        assert!(alerts_ok, "Notification option not accepted");
        assert!(context_ok, "Target message not loaded");
        assert!(searches_ok, "Search not available");
        assert!(archive_ok, "Archive not available");
        assert!(avatar_ok, "Avatar not available");
        assert!(opened, "No eligible dialog loaded");
        assert!(loaded, "No history loaded");
    }
    use sending::Answer;
    fn model() -> Model {
        let mut model = Model::default();
        for id in [1, 2] {
            model.dialogs.items.insert(id, Dialog::default());
            model.dialogs.items.get_mut(&id).unwrap().order = 1;
        }
        model.command((Command::Open { chat: 1 }, oneshot::channel().0), |_| {});
        model
    }
    fn msg(id: i64) -> Value {
        json!({"@type":"message","id":id,"chat_id":1,"content":{"@type":"messageText","text":{"text":"Текст"}}})
    }
    #[test]
    fn a_protected_chat_is_seen_but_nothing_is_taken_from_it() {
        let mut m = model();
        let photo = |id: i64, more: Value| {
            let mut v = msg(id);
            v["can_be_saved"] = json!(false);
            v["content"] = json!({"@type":"messagePhoto","photo":{"sizes":[{"width":16,"height":16,"photo":{"id":90 + id,"size":1024}}]}});
            v.as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
            json!({"@type":"updateNewMessage","message":v})
        };
        let file = |m: &Model, id: i64| m.thread.rows[&id].attachment.clone();
        // One message with a ban in an ordinary chat hides the window as well.
        assert!(!m.snapshot(1).secret);
        m.event(&photo(1, json!({})), |_| {});
        assert!(file(&m, 1).unwrap().locked && m.snapshot(1).secret);
        m.event(&photo(2, json!({"can_be_saved":true})), |_| {});
        assert!(!file(&m, 2).unwrap().locked);
        assert!(m
            .action_query(1, 1, Action::Forward { target: 2 })
            .is_none());
        assert!(m
            .action_query(1, 2, Action::Forward { target: 2 })
            .is_some());
        let bulk = from_ui(
            json!({"kind":"many","chat":1,"ids":[1,2],"action":{"kind":"forward","target":2}}),
        );
        m.command((bulk, oneshot::channel().0), |_| {
            panic!("locked attachment")
        });
        // Two messages can refer to the same underlying photo with different permissions.
        let free = photo(2, json!({"can_be_saved":true}))["message"].clone();
        let mut restricted = free.clone();
        restricted["id"] = json!(8);
        restricted["can_be_saved"] = json!(false);
        let grid = m.shared(1, &json!({"messages":[free,restricted]}));
        let a = &grid["items"][0]["file"];
        let b = &grid["items"][1]["file"];
        assert_ne!(a["key"], b["key"]);
        assert!(a["locked"].is_null() && b["locked"] == true);
        assert!(m.shelf.has_photo(1, 2) && !m.shelf.has_photo(1, 8));
        assert!(m.shelf.photo_file(1, 8).unwrap().locked);
        let bulk = from_ui(
            json!({"kind":"many","chat":1,"ids":[8],"action":{"kind":"forward","target":2}}),
        );
        m.command((bulk, oneshot::channel().0), |_| {
            panic!("locked grid photo")
        });
        // What is to disappear stays unseen in any chat.
        m.event(&photo(3, json!({"self_destruct_in":5.0})), |_| {});
        m.event(&photo(4, json!({"auto_delete_in":5.0})), |_| {});
        assert!(file(&m, 3).is_none() && file(&m, 4).is_none());
        // The whole chat is closed: what was free is locked, and what is locked stays seen.
        let close = |on: bool| json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":on});
        m.event(&close(true), |_| {});
        assert!(file(&m, 1).unwrap().locked && file(&m, 2).unwrap().locked);
        assert!(file(&m, 3).is_none() && m.snapshot(1).secret);
        let edited = json!({"@type":"updateMessageContent","chat_id":1,"message_id":2,"new_content":photo(2, json!({}))["message"]["content"]});
        m.event(&edited, |_| {});
        assert!(file(&m, 2).unwrap().locked);
        assert!(m
            .action_query(1, 2, Action::Forward { target: 2 })
            .is_none());
        let key = file(&m, 2).unwrap().key;
        assert!(m.keep_gif(&key, true).is_none());
        // The grid of a profile shows them only over the open chat, which hides the window.
        let page = json!({"messages":[photo(2, json!({}))["message"]],"total_count":1});
        assert_eq!(m.shared(1, &page)["items"][0]["file"]["locked"], true);
        assert!(!m.shelf.has_photo(1, 2));
        m.thread.chat = 2;
        assert!(m.shared(1, &page)["items"][0]["file"].is_null());
        m.thread.chat = 1;
        // A timer for the whole chat hides everything, as before.
        m.event(&json!({"@type":"updateChatMessageAutoDeleteTime","chat_id":1,"message_auto_delete_time":60}), |_| {});
        assert!(file(&m, 1).is_none() && file(&m, 2).is_none());
    }
    #[test]
    fn transfer_bound_to_message_and_revoked_on_delete() {
        let mut m = model();
        let mut photo = msg(22);
        photo["can_be_saved"] = json!(true);
        photo["content"] = json!({"@type":"messagePhoto","photo":{"sizes":[{"width":16,"height":16,"photo":{"id":91,"size":1024}}]}});
        m.event(&json!({"@type":"updateNewMessage","message":photo}), |_| {});
        let key = m.thread.rows[&22].attachment.as_ref().unwrap().key.clone();
        let mut request = Value::Null;
        m.command(
            (
                Command::Fetch {
                    chat: 1,
                    id: 22,
                    key: key.clone(),
                },
                oneshot::channel().0,
            ),
            |q| request = q,
        );
        assert_eq!(request["file_id"], 91);
        m.event(
            &json!({"@type":"updateFile","file":{"id":91,"local":{"downloaded_size":512}}}),
            |_| {},
        );
        assert_eq!(
            m.thread.rows[&22].attachment.as_ref().unwrap().progress,
            Some(50)
        );
        let response = json!({"@type":"file","id":91,"@extra":request["@extra"],"local":{"is_downloading_completed":true,"path":"test.jpg"}});
        m.event(&response, |_| {});
        assert!(m.snapshot(1).resource(&key).is_some());
        assert!(!serde_json::to_string(&m.snapshot(1))
            .unwrap()
            .contains("test.jpg"));
        m.event(&json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[22],"from_cache":false}),|_|{});
        m.event(&response, |_| {});
        assert!(m.snapshot(2).resource(&key).is_none());
    }
    #[test]
    fn message_actions_and_updates() {
        let mut m = model();
        m.insert(&msg(11), false);
        let edit = |s: &str| Action::Edit {
            text: s.to_owned(),
            entities: vec![],
        };
        assert!(m.action_query(1, 11, edit("  ")).is_none());
        let q = m.action_query(1, 11, edit("Привет")).unwrap();
        assert_eq!(q["@type"], "editMessageText");
        assert_eq!(q["input_message_content"]["text"]["text"], "Привет");
        m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":11,"new_content":{"@type":"messagePhoto","caption":{"text":"фото"},"show_caption_above_media":true}}),|_|{});
        let q = m.action_query(1, 11, edit("")).unwrap();
        assert_eq!(q["@type"], "editMessageCaption");
        assert_eq!(q["show_caption_above_media"], true);
        assert!(m.action_query(1, 11, edit(&"a".repeat(1025))).is_none());
        for revoke in [true, false] {
            let q = m.action_query(1, 11, Action::Delete { revoke }).unwrap();
            assert_eq!(q["message_ids"], json!([11]));
            assert_eq!(q["revoke"], revoke);
        }
        let q = m
            .action_query(1, 11, Action::Forward { target: 2 })
            .unwrap();
        assert_eq!(q["from_chat_id"], 1);
        assert_eq!(q["chat_id"], 2);
        m.dialogs.items.get_mut(&1).unwrap().protected = true;
        assert!(m
            .action_query(1, 11, Action::Forward { target: 2 })
            .is_none());
        m.event(
            &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[11]}),
            |_| {},
        );
        assert!(m.action_query(1, 11, edit("привет")).is_none());
    }
    fn rich() -> Value {
        json!({"@type":"formattedText","text":"Привет 🙂 мир","entities":[
            {"@type":"textEntity","offset":0,"length":6,"type":{"@type":"textEntityTypeBold"}},
            {"@type":"textEntity","offset":7,"length":2,"type":{"@type":"textEntityTypeCustomEmoji","custom_emoji_id":"5368324170671202286"}},
            {"@type":"textEntity","offset":10,"length":3,"type":{"@type":"textEntityTypeTextUrl","url":"https://example.com/a?b=1#c"}}]})
    }
    // The JSON shape sent by inbox.ts, with entities in the order the editor made them.
    fn from_ui(value: Value) -> Command {
        serde_json::from_value(value).unwrap()
    }
    fn editor_entities() -> Vec<Value> {
        list(&rich()["entities"])
            .iter()
            .rev()
            .map(|e| json!({"offset":e["offset"],"length":e["length"],"type":e["type"]}))
            .collect()
    }
    #[test]
    fn formatting_reaches_every_request() {
        let mut m = model();
        let mut q = Value::Null;
        m.command(
            (
                from_ui(json!({"kind":"send","chat":1,"text":rich()["text"],"entities":editor_entities()})),
                oneshot::channel().0,
            ),
            |v| q = v,
        );
        assert_eq!(q["@type"], "sendMessage");
        assert_eq!(q["input_message_content"]["@type"], "inputMessageText");
        assert_eq!(q["input_message_content"]["text"], rich());

        let edit = || {
            from_ui(json!({"kind":"act","chat":1,"id":11,
                "action":{"kind":"edit","text":rich()["text"],"entities":editor_entities()}}))
        };
        m.insert(&msg(11), false);
        m.command((edit(), oneshot::channel().0), |v| q = v);
        assert_eq!(q["@type"], "editMessageText");
        assert_eq!(q["input_message_content"]["text"], rich());

        for above in [true, false] {
            m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":11,"new_content":{"@type":"messagePhoto","caption":{"text":"фото"},"show_caption_above_media":above}}),|_|{});
            m.command((edit(), oneshot::channel().0), |v| q = v);
            assert_eq!(q["@type"], "editMessageCaption");
            assert_eq!(q["caption"], rich());
            assert_eq!(q["show_caption_above_media"], above);
        }
    }
    #[test]
    fn formatting_returns_from_content_updates() {
        let mut m = model();
        let mut first = msg(11);
        first["content"]["text"] = rich();
        m.insert(&first, false);
        assert_eq!(json!(m.thread.rows[&11].entities), rich()["entities"]);
        let mut next = rich();
        next["entities"].as_array_mut().unwrap().remove(0);
        m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":11,"new_content":{"@type":"messageText","text":next}}),|_|{});
        assert_eq!(json!(m.thread.rows[&11].entities), next["entities"]);
        m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":11,"new_content":{"@type":"messagePhoto","caption":rich()}}),|_|{});
        let row = &m.thread.rows[&11];
        assert_eq!(json!(row.entities), rich()["entities"]);
        assert_eq!(row.caption.as_deref(), rich()["text"].as_str());
        assert!(!row.plain);
        // The snapshot, not only the model, must carry the exact ID to the editor.
        let sent = serde_json::to_value(m.snapshot(1)).unwrap();
        assert_eq!(sent["messages"][0]["entities"], rich()["entities"]);
    }
    #[test]
    fn empty_saved_messages_can_be_opened_and_used() {
        let mut m = model();
        m.dialogs.own(7);
        m.event(
            &json!({"@type":"updateNewChat","chat":{"id":7,"title":"Имя","positions":[],"has_protected_content":false}}),
            |_| {},
        );
        let mut sent = vec![];
        let mut open = |m: &mut Model, chat| {
            m.command((Command::Open { chat }, oneshot::channel().0), |q| {
                sent.push(q["@type"].clone())
            })
        };
        open(&mut m, 7);
        assert_eq!(m.active(), 7);
        // Unrelated updates must not close a chat that has no position yet.
        m.event(&json!({"@type":"updateUser","user":{"id":5}}), |_| panic!());
        assert_eq!(m.active(), 7);
        let mut q = Value::Null;
        m.command(
            (
                from_ui(json!({"kind":"send","chat":7,"text":rich()["text"],"entities":editor_entities()})),
                oneshot::channel().0,
            ),
            |v| q = v,
        );
        assert_eq!(q["chat_id"], 7);
        assert_eq!(q["input_message_content"]["text"], rich());
        m.command((Command::Open { chat: 1 }, oneshot::channel().0), |_| {});
        m.insert(&msg(11), false);
        let forward = m
            .action_query(1, 11, Action::Forward { target: 7 })
            .unwrap();
        assert_eq!(forward["chat_id"], 7);
        assert_eq!(
            sent,
            [
                "closeChat",
                "openChat",
                "getChatHistory",
                "searchChatMessages"
            ]
        );
    }
    fn settled(m: &mut Model) {
        // Ask the worker something: everything sent to it before is done by then.
        let (tx, rx) = oneshot::channel();
        m.archive
            .as_ref()
            .unwrap()
            .query(crate::archive::Request::Info, tx);
        rx.blocking_recv().unwrap().unwrap();
        m.restore();
    }
    fn deletion(ids: &[i64]) -> Value {
        json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":ids,"from_cache":false,"is_permanent":true})
    }
    fn kept(id: i64) -> Value {
        let mut m = msg(id);
        m["can_be_saved"] = json!(true);
        m["date"] = json!(80);
        m
    }
    #[test]
    fn deleted_messages_stay_in_the_chat() {
        let root = tempfile::tempdir().unwrap();
        let start = |m: &mut Model| {
            m.archive = Some(crate::archive::Archive::start(root.path().to_owned(), 1));
            settled(m);
        };
        let mut m = model();
        start(&mut m);
        let page = |ids: &[i64], cursor: i64, generation: u64| {
            json!({"@type":"messages","@extra":{"page":generation,"cursor":cursor},
                "messages":ids.iter().map(|i|kept(*i)).collect::<Vec<_>>()})
        };
        for id in [10, 11, 12] {
            m.event(
                &json!({"@type":"updateNewMessage","message":kept(id)}),
                |_| {},
            );
        }
        // Somebody else deleted 11, the user deleted 12 in this window.
        m.event(&deletion(&[11]), |_| {});
        let mut q = Value::Null;
        m.command(
            (
                from_ui(
                    json!({"kind":"act","chat":1,"id":12,"action":{"kind":"delete","revoke":true}}),
                ),
                oneshot::channel().0,
            ),
            |v| q = v,
        );
        assert_eq!(q["@type"], "deleteMessages");
        m.event(&deletion(&[12]), |_| {});
        settled(&mut m);
        let ids = |m: &Model| {
            m.thread
                .rows
                .values()
                .map(|r| (r.id, r.deleted > 0))
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(&m), [(10, false), (11, true)]);
        // A deleted message cannot be answered, edited or reported as read.
        assert!(!m.answerable(Some(Answer::Here(11))) && m.answerable(Some(Answer::Here(10))));
        assert!(m
            .action_query(1, 11, Action::Delete { revoke: false })
            .is_none());
        m.command(
            (
                Command::Seen {
                    chat: 1,
                    ids: vec![11],
                },
                oneshot::channel().0,
            ),
            |_| panic!(),
        );

        // After a restart 11 comes back from the database, 13 was deleted in between.
        m.event(
            &json!({"@type":"updateNewMessage","message":kept(13)}),
            |_| {},
        );
        settled(&mut m);
        drop(m);
        let mut m = model();
        start(&mut m);
        let generation = m.generation;
        m.event(&page(&[10], 0, generation), |_| {});
        settled(&mut m);
        assert_eq!(ids(&m), [(10, false), (11, true), (13, true)]);
        assert_eq!(m.thread.rows[&11].text, "Текст");
        assert_eq!(m.thread.rows[&11].date, 80);
        // The next page is requested from a message that the server knows.
        assert_eq!(m.page()["from_message_id"], 10);

        // A restore already requested before "Remove for good" must not put it back.
        m.archive.as_ref().unwrap().load(1, 11, 11);
        m.command(
            (
                from_ui(json!({"kind":"act","chat":1,"id":11,"action":{"kind":"forget"}})),
                oneshot::channel().0,
            ),
            |_| panic!("nothing to ask Telegram"),
        );
        settled(&mut m);
        m.archive.as_ref().unwrap().load(1, 1, i64::MAX);
        settled(&mut m);
        assert_eq!(ids(&m), [(10, false), (13, true)]);

        // Temporary and protected messages disappear as Telegram intends.
        let mut secret = kept(14);
        secret["can_be_saved"] = json!(false);
        let mut timed = kept(15);
        timed["auto_delete_in"] = json!(30.0);
        for x in [secret, timed] {
            m.event(&json!({"@type":"updateNewMessage","message":x}), |_| {});
        }
        m.event(&deletion(&[14, 15]), |_| {});
        settled(&mut m);
        assert_eq!(ids(&m), [(10, false), (13, true)]);
        // With saving off the client behaves like an ordinary one.
        let (tx, rx) = oneshot::channel();
        m.archive
            .as_ref()
            .unwrap()
            .query(crate::archive::Request::Toggle { enabled: false }, tx);
        rx.blocking_recv().unwrap().unwrap();
        settled(&mut m);
        m.event(&deletion(&[10]), |_| {});
        assert_eq!(ids(&m), [(13, true)]);
    }
    #[test]
    fn status_typing_and_profile() {
        let mut m = Model::default();
        m.event(&json!({"@type":"updateUser","user":{"id":1,"first_name":"Анна","type":{"@type":"userTypeRegular"},"status":{"@type":"userStatusOffline","was_online":50}}}),|_|{});
        m.event(&json!({"@type":"updateNewChat","chat":{"id":1,"title":"Анна","type":{"@type":"chatTypePrivate","user_id":1},"positions":[{"list":{"@type":"chatListMain"},"order":"1"}]}}),|_|{});
        m.command((Command::Open { chat: 1 }, oneshot::channel().0), |_| {});
        assert_eq!(m.snapshot(1).presence.at, 50);
        let action = |a: &str| json!({"@type":"updateChatAction","chat_id":1,"sender_id":{"@type":"messageSenderUser","user_id":1},"action":{"@type":a}});
        m.event(&action("chatActionTyping"), |_| {});
        assert_eq!(m.snapshot(1).typing.unwrap().action, "печатает");
        m.event(&action("chatActionCancel"), |_| {});
        assert!(m.snapshot(1).typing.is_none());

        // A profile works without an open chat, for example the user's own one.
        m.command((Command::Back, oneshot::channel().0), |_| {});
        let (answer, mut card) = oneshot::channel();
        let mut q = Value::Null;
        m.command(
            (
                Command::Inspect {
                    request: Inspect::Profile { id: 1 },
                    answer,
                },
                oneshot::channel().0,
            ),
            |v| q = v,
        );
        assert_eq!(q["@type"], "getUserFullInfo");
        m.event(
            &json!({"@type":"userFullInfo","bio":{"text":"О себе"},"@extra":q["@extra"]}),
            |_| {},
        );
        let card = card.try_recv().unwrap().unwrap();
        assert_eq!(
            (&card["title"], &card["about"]),
            (&json!("Анна"), &json!("О себе"))
        );

        let (tx, mut opened) = oneshot::channel();
        m.command((Command::Chat { user: 1 }, tx), |v| q = v);
        assert_eq!(q["@type"], "createPrivateChat");
        m.event(&json!({"@type":"chat","id":1,"@extra":q["@extra"]}), |_| {});
        assert_eq!(opened.try_recv(), Ok(Ok(())));
        assert_eq!(m.active(), 1);
    }
    #[test]
    fn supergroup_members_follow_the_description() {
        let group = -1_000_000_000_044i64;
        let mut m = Model::default();
        m.event(&json!({"@type":"updateUser","user":{"id":5,"first_name":"Пётр","type":{"@type":"userTypeRegular"}}}),|_|{});
        m.event(&json!({"@type":"updateNewChat","chat":{"id":group,"title":"Группа","type":{"@type":"chatTypeSupergroup","supergroup_id":44}}}),|_|{});
        let (answer, mut card) = oneshot::channel();
        let mut q = Value::Null;
        m.command(
            (
                Command::Inspect {
                    request: Inspect::Profile { id: group },
                    answer,
                },
                oneshot::channel().0,
            ),
            |v| q = v,
        );
        let extra = q["@extra"].clone();
        m.event(&json!({"@type":"supergroupFullInfo","description":"О группе","can_get_members":true,"@extra":extra}),|v|q=v);
        assert_eq!(q["@type"], "getSupergroupMembers");
        assert_eq!(q["supergroup_id"], 44);
        m.event(&json!({"@type":"chatMembers","members":[{"member_id":{"@type":"messageSenderUser","user_id":5}}],"@extra":q["@extra"]}),|_|{});
        let card = card.try_recv().unwrap().unwrap();
        assert_eq!(card["about"], "О группе");
        assert_eq!(card["members"][0]["title"], "Пётр");
    }
    #[test]
    fn rights_follow_message_properties() {
        let m = model();
        let rights = m
            .inspect_result(
                &json!({"@type":"messageProperties","can_be_edited":true,"can_be_saved":false,"can_be_forwarded":false,"can_be_deleted_only_for_self":true,"can_be_deleted_for_all_users":false}),
            )
            .unwrap();
        assert_eq!(
            rights,
            json!({"edit":true,"copy":false,"forward":false,"local":true,"all":false,"read":false,"pin":false,"stats":false,"elsewhere":false})
        );
    }
    #[test]
    fn single_animated_emoji_stays_editable() {
        let id = "5368324170671202286";
        let content = |regular: bool, sticker: Value| json!({"@type":"messageAnimatedEmoji","emoji":"👨‍👩‍👧","animated_emoji":{"@type":"animatedEmoji","is_regular_emoji":regular,"sticker":sticker}});
        let mut m = model();
        let mut row = msg(11);
        row["content"] = content(
            false,
            json!({"@type":"sticker","full_type":{"@type":"stickerFullTypeCustomEmoji","custom_emoji_id":id}}),
        );
        m.insert(&row, false);
        let sent = &m.thread.rows[&11];
        assert!(sent.plain);
        assert_eq!(
            sent.entities,
            [
                json!({"@type":"textEntity","offset":0,"length":8,"type":{"@type":"textEntityTypeCustomEmoji","custom_emoji_id":id}})
            ]
        );
        let (text, entities) = (sent.text.clone() + "!", sent.entities.clone());
        let q = m
            .action_query(1, 11, Action::Edit { text, entities })
            .unwrap();
        assert_eq!(q["@type"], "editMessageText");
        assert_eq!(
            q["input_message_content"]["text"]["entities"][0]["type"]["custom_emoji_id"],
            id
        );
        let mut update = |c: Value| {
            m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":11,"new_content":c}),|_|{});
            let row = &m.thread.rows[&11];
            (row.plain, row.entities.len())
        };
        assert_eq!(update(content(true, json!({"@type":"sticker"}))), (true, 0));
        // Without the sticker the ID is unknown, so editing would lose the emoji.
        assert_eq!(update(content(false, Value::Null)), (false, 0));
    }
    #[test]
    fn a_reaction_knows_who_has_put_it() {
        let mut m = model();
        m.event(&json!({"@type":"updateUser","user":{"id":7,"first_name":"Аня","last_name":"","type":{"@type":"userTypeRegular"},"status":{"@type":"userStatusEmpty"},"profile_photo":{"small":{"id":70},"big":{"id":71}}}}), |_| {});
        m.insert(&msg(11), false);
        m.event(&json!({"@type":"updateMessageInteractionInfo","chat_id":1,"message_id":11,"interaction_info":{"reactions":{"reactions":[
            {"type":{"@type":"reactionTypeEmoji","emoji":"🔥"},"total_count":1,"is_chosen":false,"recent_sender_ids":[{"@type":"messageSenderUser","user_id":7}]},
            {"type":{"@type":"reactionTypeEmoji","emoji":"👍"},"total_count":900,"is_chosen":false}]}}}), |_| {});
        let r = serde_json::to_value(&m.thread.rows[&11].reactions).unwrap();
        assert_eq!(r[0]["who"][0]["title"], "Аня");
        assert_eq!(r[0]["who"][0]["avatar"], 70);
        assert!(r[1].get("who").is_none());
    }
    #[test]
    fn a_voice_has_a_dot_until_it_is_heard() {
        let mut m = model();
        let mut v = msg(11);
        v["content"] = json!({"@type":"messageVoiceNote","is_listened":false,"caption":{"text":""},"voice_note":{"duration":3,"voice":{"id":5}}});
        v["can_be_saved"] = json!(true);
        m.insert(&v, false);
        let heard = |m: &Model| m.thread.rows[&11].attachment.as_ref().unwrap().heard;
        assert!(!heard(&m));
        m.event(
            &json!({"@type":"updateMessageContentOpened","chat_id":2,"message_id":11}),
            |_| {},
        );
        assert!(!heard(&m));
        m.event(
            &json!({"@type":"updateMessageContentOpened","chat_id":1,"message_id":11}),
            |_| {},
        );
        assert!(heard(&m));
        // A round video has the same dot.
        for (id, viewed) in [(12, false), (13, true)] {
            let mut v = msg(id);
            v["content"] = json!({"@type":"messageVideoNote","is_viewed":viewed,"video_note":{"duration":3,"video":{"id":6}}});
            v["can_be_saved"] = json!(true);
            m.insert(&v, false);
            assert_eq!(
                m.thread.rows[&id].attachment.as_ref().unwrap().heard,
                viewed
            );
        }
    }
    #[test]
    fn reactions_follow_server_and_reject_stale_chat() {
        let mut m = model();
        m.insert(&msg(11), false);
        m.event(&json!({"@type":"updateMessageInteractionInfo","chat_id":1,"message_id":11,"interaction_info":{"reactions":{"reactions":[{"type":{"@type":"reactionTypeEmoji","emoji":"🔥"},"total_count":2,"is_chosen":true}]}}}),|_|{});
        let r = &m.thread.rows[&11].reactions[0];
        assert!(r.chosen);
        assert_eq!(r.count, 2);
        let act = |chat| Command::Act {
            chat,
            id: 11,
            action: Action::React {
                emoji: "🔥".into(),
                custom: None,
                remove: true,
            },
        };
        m.command((act(2), oneshot::channel().0), |_| panic!());
        let (tx, rx) = oneshot::channel();
        let mut q = Value::Null;
        m.command((act(1), tx), |v| q = v);
        assert_eq!(q["@type"], "removeMessageReaction");
        m.event(&json!({"@type":"ok","@extra":q["@extra"]}), |_| {});
        assert_eq!(rx.blocking_recv().unwrap(), Ok(()));
    }
    #[test]
    fn custom_reactions_are_seen_and_put() {
        let mut m = model();
        m.insert(&msg(11), false);
        let heart = json!({"@type":"reactionTypeEmoji","emoji":"❤"});
        let own =
            json!({"@type":"reactionTypeCustomEmoji","custom_emoji_id":"5368324170671202286"});
        let star = json!({"@type":"reactionTypePaid"});
        m.event(&json!({"@type":"updateMessageInteractionInfo","chat_id":1,"message_id":11,"interaction_info":{"view_count":9,"forward_count":4,"reactions":{"reactions":[
            {"type":heart,"total_count":2},{"type":own,"total_count":1,"is_chosen":true},{"type":star,"total_count":5}]}}}),|_|{});
        let row = serde_json::to_value(&m.thread.rows[&11]).unwrap();
        assert_eq!((num(&row["views"]), num(&row["shares"])), (9, 4));
        let r = &row["reactions"];
        assert_eq!(
            (&r[0]["emoji"], &r[0]["custom"]),
            (&json!("❤"), &Value::Null)
        );
        assert_eq!(r[1]["custom"], "5368324170671202286");
        assert_eq!((&r[2]["paid"], &r[2]["count"]), (&json!(true), &json!(5)));
        // All that the chat allows, without what needs Premium or costs stars.
        let shown = |v: Value| m.inspect_result(&v).unwrap();
        let list = shown(
            json!({"@type":"availableReactions","allow_custom_emoji":true,"top_reactions":[{"type":{"@type":"reactionTypeEmoji","emoji":"👍"}},{"type":star}],
            "recent_reactions":[{"type":own},{"type":{"@type":"reactionTypeEmoji","emoji":"👍"}}],"popular_reactions":[{"type":heart},{"type":{"@type":"reactionTypeEmoji","emoji":"🐳"},"needs_premium":true}]}),
        );
        assert_eq!(
            list,
            json!({"any":false,"list":[{"emoji":"👍","custom":null},{"emoji":"","custom":"5368324170671202286"},{"emoji":"❤","custom":null}]})
        );
        assert_eq!(
            shown(
                json!({"@type":"savedMessagesTags","tags":[{"tag":own,"label":"дела","count":2}]})
            ),
            json!([{"emoji":"","custom":"5368324170671202286","label":"дела","count":2}])
        );
        let react = |emoji: &str, custom: Option<&str>| {
            let action = Action::React {
                emoji: emoji.into(),
                custom: custom.map(Into::into),
                remove: false,
            };
            m.action_query(1, 11, action)
        };
        let q = react("", Some("5368324170671202286")).unwrap();
        assert_eq!(q["reaction_type"], own);
        assert!(react("", None).is_none() && react("", Some("x")).is_none());
        assert!(react("❤", Some("1")).is_none());
    }
    #[test]
    fn sticker_selection_is_scoped_to_results() {
        let mut m = model();
        let pick = || Command::Sticker {
            thread: None,
            chat: 1,
            file: 22,
            answer: None,
        };
        assert!(m.special_content(pick()).is_none());
        let page = json!({"@type":"stickers","stickers":[{"sticker":{"id":22},"thumbnail":{"file":{"id":7}},"emoji":"👍"}]});
        let inspected = |m: &mut Model, v: &Value| m.inspected(Step::Stickers, v).is_some();
        assert!(!inspected(&mut m, &json!({"@type":"error"})));
        assert!(inspected(&mut m, &page));
        let Some(Query::Ask(q, _)) = m.inspect_query(Inspect::Preview { file: 22 }) else {
            panic!()
        };
        assert_eq!(q["file_id"], 7);
        assert!(m.inspect_query(Inspect::Preview { file: 23 }).is_none());
        assert_eq!(
            m.special_content(pick()).unwrap()["sticker"]["sticker"]["id"],
            22
        );
        // A sticker goes only to the open chat.
        m.command((Command::Back, oneshot::channel().0), |_| {});
        m.command((pick(), oneshot::channel().0), |_| panic!());
    }
    #[test]
    fn a_reaction_is_drawn_by_the_picture_of_telegram() {
        let mut m = model();
        let Some(Query::Ask(q, Step::Mood)) = m.inspect_query(Inspect::Mood { emoji: "❤".into() })
        else {
            panic!()
        };
        assert_eq!(q, json!({"@type":"getEmojiReaction","emoji":"❤"}));
        assert!(m
            .inspect_query(Inspect::Mood { emoji: "".into() })
            .is_none());
        let still = json!({"@type":"emojiReaction","emoji":"❤","static_icon":{"sticker":{"id":31},
            "format":{"@type":"stickerFormatWebp"},"emoji":"❤"}});
        let Some(Query::Ask(q, _)) = m.inspected(Step::Mood, &still) else {
            panic!()
        };
        assert_eq!(q["file_id"], 31);
        // Not every emoji is a reaction.
        let none = json!({"@type":"error","code":404});
        assert!(m.inspected(Step::Mood, &none).is_none());
    }
    #[test]
    fn voice_input_and_temp_lifetime() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let mut m = model();
        let voice = |bytes: &[u8]| Command::Voice {
            thread: None,
            chat: 1,
            audio: STANDARD.encode(bytes),
            duration: 2,
            waveform: STANDARD.encode([0; 63]),
            answer: None,
        };
        assert!(m.special_content(voice(b"invalid")).is_none());
        let mut sample = b"OggS".to_vec();
        sample.resize(28, 0);
        sample.extend_from_slice(b"OpusHead");
        let content = m.special_content(voice(&sample)).unwrap();
        assert_eq!(content["@type"], "inputMessageVoiceNote");
        let path = std::path::Path::new(
            content["voice_note"]["voice_note"]["path"]
                .as_str()
                .unwrap(),
        );
        assert_eq!(std::fs::read(path).unwrap(), sample);
        drop(m);
        assert!(!path.exists());
    }
    #[test]
    fn cached_tail_and_live_updates() {
        let mut m = model();
        let mut next = Value::Null;
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(11)}),
            |_| {},
        );
        m.event(
            &json!({"@type":"messages","@extra":{"page":1,"cursor":0},"messages":[msg(10)]}),
            |q| next = q,
        );
        assert_eq!(next["from_message_id"], 10);
        m.event(&json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[9],"from_cache":false}),|_|{});
        m.event(
            &json!({"@type":"messages","@extra":next["@extra"],"messages":[msg(10),msg(9),msg(8)]}),
            |_| {},
        );
        assert_eq!(
            m.thread.rows.keys().copied().collect::<Vec<_>>(),
            [8, 10, 11]
        );
        m.event(&json!({"@type":"updateMessageContent","chat_id":1,"message_id":10,"new_content":{"@type":"messageText","text":{"text":"Правка"}}}),|_|{});
        assert_eq!(m.thread.rows[&10].text, "Правка");
        m.command((Command::Open { chat: 2 }, oneshot::channel().0), |_| {});
        m.event(
            &json!({"@type":"messages","@extra":next["@extra"],"messages":[msg(8)]}),
            |_| {},
        );
        assert!(m.thread.rows.is_empty() && m.thread.fetching);
    }
    #[test]
    fn a_download_can_be_stopped() {
        let mut m = model();
        let clip = |id: i64| {
            json!({"@type":"message","id":id,"chat_id":1,"can_be_saved":true,
            "content":{"@type":"messageVideo","video":{"video":{"id":70,"size":100}}}})
        };
        m.event(
            &json!({"@type":"updateNewMessage","message":clip(3)}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateNewMessage","message":clip(4)}),
            |_| {},
        );
        let file = |m: &Model, id: i64| m.thread.rows[&id].attachment.clone().unwrap();
        let key = file(&m, 3).key;
        let run = |m: &mut Model, c| {
            let (mut out, (tx, mut rx)) = (vec![], oneshot::channel());
            m.command((c, tx), |q| out.push(q));
            (out, rx.try_recv())
        };
        let stop = || Command::Cancel { key: key.clone() };
        // Nothing is being loaded yet.
        assert_eq!(run(&mut m, stop()).1, Ok(Err("invalid")));
        let load = || Command::Fetch {
            chat: 1,
            id: 3,
            key: key.clone(),
        };
        let ask = run(&mut m, load()).0.remove(0);
        m.event(
            &json!({"@type":"updateFile","file":{"id":70,"local":{"downloaded_size":40}}}),
            |_| {},
        );
        assert_eq!(file(&m, 3).progress, Some(40));
        let (sent, answer) = run(&mut m, stop());
        assert_eq!(answer, Ok(Ok(())));
        assert_eq!(
            sent[0],
            json!({"@type":"cancelDownloadFile","file_id":70,"only_if_pending":false})
        );
        m.event(
            &json!({"@type":"error","code":400,"message":"Canceled","@extra":ask["@extra"]}),
            |_| {},
        );
        let a = file(&m, 3);
        assert!(a.progress.is_none() && !a.failed && !a.ready);
        // It can be started again, and a real refusal is still told.
        let ask = run(&mut m, load()).0.remove(0);
        m.event(
            &json!({"@type":"error","code":400,"@extra":ask["@extra"]}),
            |_| {},
        );
        assert!(file(&m, 3).failed);
    }
    #[test]
    fn a_forwarded_post_leads_to_its_channel() {
        let mut m = model();
        let chat = -1_000_000_000_044i64;
        let mut post = msg(3);
        post["forward_info"] =
            json!({"origin":{"@type":"messageOriginChannel","chat_id":chat,"message_id":7}});
        m.event(&json!({"@type":"updateNewMessage","message":post}), |_| {});
        assert_eq!(m.thread.rows[&3].origin, json!({"chat":chat,"id":7}));
        assert!(m.thread.rows[&3].origin.is_object());
        let run = |m: &mut Model, c| {
            let (tx, rx) = oneshot::channel();
            let mut out = vec![];
            m.command((c, tx), |q| out.push(q));
            (out, rx)
        };
        // The channel is learnt together with the post.
        let visit = || Command::Visit { chat, id: 7 };
        let (sent, mut told) = run(&mut m, visit());
        assert_eq!(
            (&sent[0]["@type"], &sent[0]["message_id"]),
            (&json!("getMessage"), &json!(7))
        );
        m.event(
            &json!({"@type":"error","code":400,"message":"Can't access the chat","@extra":sent[0]["@extra"]}),
            |_| {},
        );
        assert_eq!(told.try_recv().unwrap(), Err("closed"));
        assert_eq!(m.thread.chat, 1);
        m.event(
            &json!({"@type":"updateNewChat","chat":{"id":chat,"title":"Канал","positions":[],
                "type":{"@type":"chatTypeSupergroup","supergroup_id":44,"is_channel":true}}}),
            |_| {},
        );
        // The post is gone, the channel is not.
        for (answer, at) in [
            (json!({"@type":"error","code":404,"message":"Not Found"}), 0),
            (json!({"@type":"message","id":7,"chat_id":chat}), 7),
        ] {
            m.command((Command::Open { chat: 1 }, oneshot::channel().0), |_| {});
            let (sent, mut told) = run(&mut m, visit());
            let mut answer = answer;
            answer["@extra"] = sent[0]["@extra"].clone();
            m.event(&answer, |_| {});
            assert_eq!(told.try_recv().unwrap(), Ok(()));
            assert_eq!((m.thread.chat, m.thread.anchor), (chat, at));
        }
    }
    #[test]
    fn a_jump_leads_to_the_end_of_the_chat() {
        let mut m = model();
        let mut sent = vec![];
        let run = |m: &mut Model, c| {
            let mut out = vec![];
            m.command((c, oneshot::channel().0), |q| out.push(q));
            out
        };
        let first = run(&mut m, Command::Jump { chat: 1, id: 20 });
        let page = first
            .iter()
            .find(|q| q["@type"] == "getChatHistory")
            .unwrap();
        // Nothing to continue from yet.
        assert!(run(&mut m, Command::Newer { chat: 1 }).is_empty());
        m.event(
            &json!({"@type":"messages","@extra":page["@extra"],"messages":(5..=25).rev().map(msg).collect::<Vec<_>>()}),
            |q| sent.push(q),
        );
        // The end is somewhere further, so a new message has no place here.
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(90)}),
            |_| {},
        );
        assert!(m.thread.newer && m.active() == 0 && !m.thread.rows.contains_key(&90));
        let next = run(&mut m, Command::Newer { chat: 1 }).remove(0);
        assert_eq!(
            (num(&next["from_message_id"]), num(&next["offset"])),
            (25, -50)
        );
        // While a page is on its way no other one is asked for.
        assert!(m.thread.leading && run(&mut m, Command::Newer { chat: 1 }).is_empty());
        m.event(
            &json!({"@type":"messages","@extra":next["@extra"],"messages":(25..=75).rev().map(msg).collect::<Vec<_>>()}),
            |_| {},
        );
        assert!(m.thread.newer && m.thread.rows.contains_key(&75));
        // A refusal changes nothing, the next attempt goes on.
        let next = run(&mut m, Command::Newer { chat: 1 }).remove(0);
        m.event(
            &json!({"@type":"error","code":500,"@extra":next["@extra"]}),
            |_| {},
        );
        let next = run(&mut m, Command::Newer { chat: 1 }).remove(0);
        m.event(
            &json!({"@type":"messages","@extra":next["@extra"],"messages":[msg(90),msg(75)]}),
            |_| {},
        );
        for _ in 0..2 {
            assert!(m.thread.newer);
            let next = run(&mut m, Command::Newer { chat: 1 }).remove(0);
            m.event(
                &json!({"@type":"messages","@extra":next["@extra"],"messages":[msg(90)]}),
                |_| {},
            );
        }
        // The end: the chat is live again, the place of the jump stays marked.
        assert!(!m.thread.newer && m.active() == 1 && m.thread.anchor == 20);
        assert!(run(&mut m, Command::Newer { chat: 1 }).is_empty());
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(91)}),
            |_| {},
        );
        assert!(m.thread.rows.contains_key(&91));
        // When the last message is known, its appearance is the end at once.
        let first = run(&mut m, Command::Jump { chat: 1, id: 80 });
        let page = first.iter().find(|q| q["@type"] == "getChatHistory");
        m.event(
            &json!({"@type":"updateChatLastMessage","chat_id":1,"last_message":msg(91),"positions":[{"list":{"@type":"chatListMain"},"order":"9"}]}),
            |_| {},
        );
        m.event(
            &json!({"@type":"messages","@extra":page.unwrap()["@extra"],"messages":(60..=91).rev().map(msg).collect::<Vec<_>>()}),
            |_| {},
        );
        assert!(!m.thread.newer && m.active() == 1);
    }
    #[test]
    fn duplicate_and_failed_updates() {
        let mut m = model();
        let event = json!({"@type":"updateNewMessage","message":msg(12)});
        m.event(&event, |_| {});
        m.event(&event, |_| {});
        assert_eq!(m.thread.rows.len(), 1);
        m.event(
            &json!({"@type":"updateMessageSendFailed","old_message_id":12,"message":msg(12)}),
            |_| {},
        );
        assert_eq!(m.thread.rows[&12].state, "failed");
        let mut other = msg(15);
        other["chat_id"] = json!(2);
        m.event(&json!({"@type":"updateNewMessage","message":other}), |_| {});
        assert_eq!(m.thread.rows.len(), 1);
        let mut visible = Value::Null;
        m.command(
            (
                Command::Seen {
                    chat: 1,
                    ids: vec![12, 15],
                },
                oneshot::channel().0,
            ),
            |q| visible = q,
        );
        assert_eq!(visible["message_ids"], json!([12]));
    }
    #[test]
    fn several_messages_files_and_a_later_time() {
        let mut m = model();
        for id in [11, 12, 13] {
            m.insert(&msg(id), false)
        }
        let run = |m: &mut Model, c: Value| {
            let (tx, rx) = oneshot::channel();
            let mut sent = vec![];
            m.command((from_ui(c), tx), |q| sent.push(q));
            (sent, rx)
        };
        // Forwarded in the order of the chat, the words go first.
        let (sent, mut rx) = run(
            &mut m,
            json!({"kind":"many","chat":1,"ids":[13,11,11],"action":{"kind":"forward","target":2,"text":"смотри","copy":true,"bare":true,"how":{"silent":true}}}),
        );
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0]["input_message_content"]["text"]["text"], "смотри");
        assert_eq!(sent[1]["message_ids"], json!([11, 13]));
        assert_eq!(sent[1]["options"]["disable_notification"], true);
        assert_eq!(
            (&sent[1]["send_copy"], &sent[1]["remove_caption"]),
            (&json!(true), &json!(true))
        );
        assert!(rx.try_recv().is_err());
        m.event(
            &json!({"@type":"messages","messages":[{"@type":"message"}],"@extra":sent[1]["@extra"]}),
            |_| {},
        );
        assert_eq!(rx.try_recv().unwrap(), Ok(()));
        // An own deletion is final, a message kept from before goes away at once.
        m.thread.rows.get_mut(&12).unwrap().deleted = 5;
        let (sent, _rx) = run(
            &mut m,
            json!({"kind":"many","chat":1,"ids":[12,13],"action":{"kind":"delete","revoke":true}}),
        );
        assert_eq!(sent[0]["message_ids"], json!([13]));
        assert!(!m.thread.rows.contains_key(&12) && m.thread.own.contains_key(&13));
        assert_eq!(sent[0]["@extra"]["action"], json!(m.thread.own[&13]));
        // A protected chat gives nothing away.
        m.dialogs.items.get_mut(&1).unwrap().protected = true;
        let forward =
            json!({"kind":"many","chat":1,"ids":[11],"action":{"kind":"forward","target":2}});
        assert!(run(&mut m, forward).0.is_empty());
        // Files in one post. The words of files stand under the last one.
        for name in ["Cargo.toml", "Cargo.lock"] {
            let upload = crate::media::Upload::of_file(name);
            run(&mut m, json!({"kind":"back"})).0.clear();
            m.thread.chat = 1;
            m.media.uploads.entry(1).or_default().push(upload);
        }
        let tokens: Vec<_> = m.media.uploads[&1]
            .iter()
            .map(|u| u.info.token.clone())
            .collect();
        let send = json!({"kind":"send","chat":1,"text":"вот","attachments":tokens,"how":{"at":1900000000}});
        let (sent, mut rx) = run(&mut m, send);
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0]["@type"], "sendMessageAlbum");
        let parts = list(&sent[0]["input_message_contents"]);
        assert_eq!(
            (
                parts[0]["caption"].is_null(),
                string(&parts[1]["caption"]["text"])
            ),
            (true, "вот")
        );
        assert_eq!(
            sent[0]["options"]["scheduling_state"]["send_date"],
            1900000000
        );
        let mut waits = msg(31);
        waits["scheduling_state"] =
            json!({"@type":"messageSchedulingStateSendAtDate","send_date":1900000000});
        m.event(
            &json!({"@type":"messages","messages":[waits.clone()],"@extra":sent[0]["@extra"]}),
            |_| {},
        );
        // It is not a message of the chat yet.
        assert_eq!(rx.try_recv().unwrap(), Ok(()));
        assert!(!m.thread.rows.contains_key(&31));
        let Some(Query::Ready(list)) =
            m.waiting(1, &json!({"@type":"messages","messages":[waits]}))
        else {
            panic!()
        };
        assert_eq!(list[0]["at"], 1900000000);
        assert_eq!(list[0]["message"]["id"], 31);
        let (sent, _rx) = run(
            &mut m,
            json!({"kind":"planned","chat":1,"id":31,"action":{"kind":"now"}}),
        );
        assert_eq!(sent[0]["@type"], "editMessageSchedulingState");
        assert!(sent[0]["scheduling_state"].is_null());
        // Each file apart: three requests and one answer after the last.
        let tokens: Vec<_> = m.media.uploads[&1]
            .iter()
            .map(|u| u.info.token.clone())
            .collect();
        let (sent, mut rx) = run(
            &mut m,
            json!({"kind":"send","chat":1,"text":"","attachments":tokens,"apart":true}),
        );
        assert_eq!(sent.len(), 2);
        let mut done = msg(41);
        done["@extra"] = sent[0]["@extra"].clone();
        m.event(&done, |_| {});
        assert!(rx.try_recv().is_err());
        m.event(&done, |_| {});
        assert_eq!(rx.try_recv().unwrap(), Ok(()));
        // The unfinished words are kept for the other devices, empty ones are removed.
        let (sent, _rx) = run(
            &mut m,
            json!({"kind":"draft","chat":1,"text":"потом","entities":[],"answer":11}),
        );
        assert_eq!(sent[0]["draft_message"]["content"]["text"]["text"], "потом");
        assert_eq!(sent[0]["draft_message"]["reply_to"]["message_id"], 11);
        m.event(
            &json!({"@type":"updateChatDraftMessage","chat_id":1,"draft_message":sent[0]["draft_message"],"positions":[]}),
            |_| {},
        );
        let seen = serde_json::to_value(&m.dialogs.items[&1]).unwrap();
        assert_eq!(
            (
                string(&seen["draft"]["text"]),
                num(&seen["draft"]["answer"])
            ),
            ("потом", 11)
        );
        let (sent, _rx) = run(
            &mut m,
            json!({"kind":"draft","chat":1,"text":" ","entities":[]}),
        );
        assert!(sent[0]["draft_message"].is_null());
    }
    #[test]
    fn rejected_send() {
        let mut m = model();
        let (tx, mut rx) = oneshot::channel();
        let mut extra = Value::Null;
        m.command(
            (
                Command::Send {
                    thread: None,
                    entities: vec![],
                    chat: 1,
                    text: "test".into(),
                    answer: None,
                    quote: None,
                    attachments: vec![],
                    raw: false,
                    apart: false,
                    plain: false,
                    how: Default::default(),
                },
                tx,
            ),
            |q| extra = q["@extra"].clone(),
        );
        m.event(&json!({"@type":"error","code":429,"@extra":extra}), |_| {});
        assert_eq!(rx.try_recv(), Ok(Err("limit")));
        assert!(m.thread.rows.is_empty() && m.pending.is_empty());
        for text in [" ".to_owned(), "я".repeat(4097)] {
            m.command(
                (
                    Command::Send {
                        thread: None,
                        entities: vec![],
                        chat: 1,
                        text,
                        answer: None,
                        quote: None,
                        attachments: vec![],
                        raw: false,
                        apart: false,
                        plain: false,
                        how: Default::default(),
                    },
                    oneshot::channel().0,
                ),
                |_| panic!("invalid text"),
            );
        }
    }
    #[test]
    fn reply_targets_current_thread() {
        let mut m = model();
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(7)}),
            |_| {},
        );
        let mut q = Value::Null;
        let to = |answer, quote| Command::Send {
            thread: None,
            entities: vec![],
            chat: 1,
            text: "response".into(),
            answer: Some(answer),
            quote,
            attachments: vec![],
            raw: false,
            apart: false,
            plain: false,
            how: Default::default(),
        };
        let answer = |id| to(Answer::Here(id), None);
        let mut q2 = Value::Null;
        // A message of another chat is answered by the chat it is in, together with the words.
        let words: sending::Quote =
            serde_json::from_value(json!({"text":"слова","entities":[],"position":2})).unwrap();
        let there = serde_json::from_value(json!({"chat":2,"id":9})).unwrap();
        assert_eq!(there, Answer::There { chat: 2, id: 9 });
        m.command((to(there, Some(words)), oneshot::channel().0), |v| q2 = v);
        let whom = &q2["reply_to"];
        assert_eq!(whom["@type"], "inputMessageReplyToExternalMessage");
        assert_eq!((num(&whom["chat_id"]), num(&whom["message_id"])), (2, 9));
        assert_eq!(whom["quote"]["text"]["text"], "слова");
        assert_eq!(q2["chat_id"], 1);
        // Not of a chat that is unknown, and not what may not be taken out of its chat.
        for chat in [3, 2] {
            m.dialogs.items.get_mut(&2).unwrap().protected = true;
            let (tx, mut rx) = oneshot::channel();
            m.command((to(Answer::There { chat, id: 9 }, None), tx), |_| panic!());
            assert!(rx.try_recv().unwrap().is_err());
        }
        m.dialogs.items.get_mut(&2).unwrap().protected = false;
        m.command((answer(7), oneshot::channel().0), |v| q = v);
        assert_eq!(q["reply_to"]["message_id"], 7);
        assert_eq!(q["reply_to"]["@type"], "inputMessageReplyToMessage");
        // An old message may be not loaded, but one that is gone cannot be answered.
        m.command((answer(6), oneshot::channel().0), |v| q = v);
        assert_eq!(q["reply_to"]["message_id"], 6);
        m.thread.rows.get_mut(&7).unwrap().deleted = 1;
        m.command((answer(7), oneshot::channel().0), |_| {
            panic!("deleted message")
        });
    }
    #[test]
    fn an_answer_to_another_chat_tells_what_it_is_about() {
        let mut m = model();
        m.event(
            &json!({"@type":"updateChatTitle","chat_id":2,"title":"Новости"}),
            |_| {},
        );
        let mut put = |id: i64, to: Value| {
            let mut v = msg(id);
            v["reply_to"] = to;
            m.event(&json!({"@type":"updateNewMessage","message":v}), |_| {});
            let m = &m.thread.rows[&id];
            (m.reply, m.abroad.clone())
        };
        let (reply, abroad) = put(
            21,
            json!({"@type":"messageReplyToMessage","chat_id":2,"message_id":9,
            "quote":{"text":{"text":"слова"}},"content":{"@type":"messageText","text":{"text":"Все слова"}}}),
        );
        assert_eq!(reply, 0);
        assert_eq!(
            (num(&abroad["chat"]), num(&abroad["id"]), string(&abroad["text"])),
            (2, 9, "слова")
        );
        // Of a chat that is not here only the words and the name are known.
        let (_, abroad) = put(
            22,
            json!({"@type":"messageReplyToMessage","chat_id":-5,"message_id":9,
            "origin":{"@type":"messageOriginHiddenUser","sender_name":"Кто-то"},
            "content":{"@type":"messageText","text":{"text":"Все слова"}}}),
        );
        assert_eq!(
            (num(&abroad["chat"]), string(&abroad["name"]), string(&abroad["text"])),
            (0, "Кто-то", "Все слова")
        );
        let (reply, abroad) = put(
            23,
            json!({"@type":"messageReplyToMessage","chat_id":1,"message_id":21}),
        );
        assert!(reply == 21 && abroad.is_null());
        // The unfinished answer is the same on the other devices.
        let draft = m
            .draft(1, None, "", vec![], Some(Answer::There { chat: 2, id: 9 }))
            .unwrap();
        m.event(
            &json!({"@type":"updateChatDraftMessage","chat_id":1,"draft_message":draft["draft_message"]}),
            |_| {},
        );
        let seen = serde_json::to_value(&m.dialogs.items[&1].draft).unwrap();
        assert_eq!((num(&seen["answer"]), num(&seen["from"])), (9, 2));
    }
    #[test]
    fn send_ack_and_replace() {
        let mut m = model();
        let mut request = Value::Null;
        let (tx, mut rx) = oneshot::channel();
        m.command(
            (
                Command::Send {
                    thread: None,
                    entities: vec![],
                    chat: 1,
                    text: "Привет".into(),
                    answer: None,
                    quote: None,
                    attachments: vec![],
                    raw: false,
                    apart: false,
                    plain: false,
                    how: Default::default(),
                },
                tx,
            ),
            |q| request = q,
        );
        assert_eq!(request["input_message_content"]["text"]["text"], "Привет");
        let mut result = msg(12);
        result["@extra"] = request["@extra"].clone();
        m.event(&result, |_| {});
        assert_eq!(rx.try_recv(), Ok(Ok(())));
        m.event(
            &json!({"@type":"updateMessageSendSucceeded","old_message_id":12,"message":msg(13)}),
            |_| {},
        );
        assert_eq!(m.thread.rows.len(), 1);
        assert!(m.thread.rows.contains_key(&13));
        m.command(
            (
                Command::Send {
                    thread: None,
                    entities: vec![],
                    chat: 2,
                    text: "x".into(),
                    answer: None,
                    quote: None,
                    attachments: vec![],
                    raw: false,
                    apart: false,
                    plain: false,
                    how: Default::default(),
                },
                oneshot::channel().0,
            ),
            |_| panic!("wrong chat"),
        );
    }
}
