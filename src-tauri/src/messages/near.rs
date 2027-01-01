use super::*;
use std::collections::VecDeque;

// The chats that were open lately, and those that are likely to be opened next, stay ready
// in memory: they are shown at once and only then compared with Telegram.
const CHATS: usize = 40;
// Only the end of such a chat is kept.
const ROWS: usize = 70;
// How many chats wait to be asked for beforehand.
const QUEUE: usize = 20;

#[derive(Default)]
pub(super) struct Near {
    threads: Vec<Thread>,
    // Asked for beforehand, one after another.
    queue: VecDeque<i64>,
    // The chat that is being asked for, and how many answers it has taken.
    asked: Option<(i64, u8)>,
    started: bool,
}

impl Thread {
    // Without what belongs to an open window.
    fn rest(&mut self) {
        self.trim(ROWS);
        self.typing.clear();
        self.ads.clear();
        self.deleted.clear();
        self.anchor = 0;
        self.mark = 0;
        self.fetching = false;
        self.leading = false;
        self.problem = false;
        self.proof.clear();
        self.idle = 0;
    }
    // A load queued before removal can still arrive. As with own deletions,
    // ignore that reply. No Telegram request is involved (serial zero).
    pub(super) fn forget(&mut self, id: Option<i64>) {
        self.rows.retain(|i, m| {
            if m.deleted == 0 || id.is_some_and(|id| id != *i) {
                return true;
            }
            self.own.insert(*i, 0);
            false
        });
    }
    fn trim(&mut self, most: usize) {
        while self.rows.len() > most {
            self.rows.pop_first();
            self.end = false;
        }
    }
}
impl Near {
    fn place(&self, chat: i64) -> Option<usize> {
        self.threads.iter().position(|t| t.chat == chat)
    }
    fn room(&mut self) {
        // The one that was used longest ago goes.
        if self.threads.len() >= CHATS {
            self.threads.remove(0);
        }
    }
    pub(super) fn keep(&mut self, mut t: Thread) {
        // A part from the middle of a chat is no good for opening it.
        if t.discussion.is_some() || t.chat == 0 || t.newer || t.rows.is_empty() {
            return;
        }
        t.rest();
        self.drop(t.chat);
        self.room();
        self.threads.push(t);
    }
    pub(super) fn take(&mut self, chat: i64) -> Option<Thread> {
        let i = self.place(chat)?;
        let mut t = self.threads.remove(i);
        t.stale = true;
        Some(t)
    }
    pub(super) fn drop(&mut self, chat: i64) {
        self.threads.retain(|t| t.chat != chat)
    }
    // Saved copies that the user has removed.
    pub(super) fn forget(&mut self, chat: Option<i64>, id: Option<i64>) {
        for t in &mut self.threads {
            if chat.is_none_or(|c| c == t.chat) {
                t.forget(id)
            }
        }
    }
    // A file that is being loaded for a message of a chat that was left.
    pub(super) fn progress(&mut self, file: &Value) {
        let id = num(&file["id"]);
        let rows = self.threads.iter_mut().flat_map(|t| t.rows.values_mut());
        for f in rows.filter_map(|m| m.attachment.as_mut()) {
            if f.progress.is_some() && f.file == id {
                f.update(file, false)
            }
        }
    }
}

impl Model {
    // Runs something with a chat that is not open as if it were. Nothing of it is seen.
    pub(super) fn beside<T>(&mut self, chat: i64, run: impl FnOnce(&mut Self) -> T) -> Option<T> {
        if chat == 0 || chat == self.thread.chat {
            return None;
        }
        if self.channel.as_ref().is_some_and(|c| c.chat == chat) {
            std::mem::swap(&mut self.thread, self.channel.as_mut().unwrap());
            let result = run(self);
            std::mem::swap(&mut self.thread, self.channel.as_mut().unwrap());
            return Some(result);
        }
        if self.before.as_ref().is_some_and(|c| c.chat == chat) {
            std::mem::swap(&mut self.thread, self.before.as_mut().unwrap());
            let result = run(self);
            std::mem::swap(&mut self.thread, self.before.as_mut().unwrap());
            return Some(result);
        }
        let i = self.near.place(chat)?;
        std::mem::swap(&mut self.thread, &mut self.near.threads[i]);
        let dirty = self.dirty;
        let result = run(self);
        self.dirty = dirty;
        std::mem::swap(&mut self.thread, &mut self.near.threads[i]);
        Some(result)
    }
    // What happens in a chat that is kept ready happens there too.
    pub(super) fn follow(&mut self, v: &Value) {
        let of = &v["message"]["chat_id"];
        let chat = num(if of.is_null() { &v["chat_id"] } else { of });
        let aside = [&self.channel, &self.before];
        if aside.into_iter().flatten().any(|c| c.chat == chat) {
            self.beside(chat, |m| m.happen(v, |_| {}));
            return;
        }
        if chat == 0 || self.near.place(chat).is_none() {
            return;
        }
        let closed = matches!(
            kind(v),
            "updateChatHasProtectedContent" | "updateChatMessageAutoDeleteTime"
        );
        // Such a chat is read anew when it is opened.
        if closed || !self.dialogs.available(chat) {
            return self.near.drop(chat);
        }
        // The end of the open chat may be kept as well, while an old part of it is shown.
        if chat == self.thread.chat {
            return;
        }
        // Who is typing and the background are asked for again when the chat is opened.
        if matches!(
            kind(v),
            "updateChatAction" | "updateChatBackground" | "updateChatTheme"
        ) {
            return;
        }
        self.beside(chat, |m| {
            m.happen(v, |_| {});
            m.thread.trim(ROWS + 30);
        });
    }
    // A chat is opened while it is being pressed, so that it is there when the button goes up.
    // Until then what was open waits as it is: the press may turn out to be something else.
    pub(super) fn settle_touch(&mut self) {
        if let Some(last) = self.before.take() {
            self.near.keep(last)
        }
    }
    pub(super) fn release_touch(&mut self, mut send: impl FnMut(Value)) {
        let Some(mut old) = self.before.take() else {
            return;
        };
        send(json!({"@type":"closeChat","chat_id":self.thread.chat}));
        self.generation += 1;
        self.dirty = true;
        self.urgent = true;
        let last = std::mem::take(&mut self.thread);
        self.near.keep(last);
        self.dialogs.focus = 0;
        // It may have become closed in the meantime.
        let known = self.dialogs.items.contains_key(&old.chat);
        if !known || !self.dialogs.available(old.chat) && !old.external {
            return;
        }
        self.near.drop(old.chat);
        self.dialogs.focus = old.chat;
        // The pages that were on their way are asked for once more.
        let pages = (
            std::mem::take(&mut old.fetching),
            std::mem::take(&mut old.leading),
        );
        self.thread = old;
        send(json!({"@type":"openChat","chat_id":self.thread.chat}));
        if pages.0 {
            send(self.page())
        }
        if pages.1 {
            send(self.next_page())
        }
    }
    // Asks for the end of a chat before it is opened. Nothing in it becomes read.
    pub(super) fn warm(&mut self, chat: i64, mut send: impl FnMut(Value)) {
        let known = self.near.place(chat).is_some() || chat == self.thread.chat;
        let asked = self.near.asked.is_some_and(|(c, _)| c == chat);
        if known || asked || !self.keepable(chat) {
            return;
        }
        // The last wish comes first: that is where the pointer is now.
        self.near.queue.retain(|c| *c != chat);
        self.near.queue.push_front(chat);
        self.near.queue.truncate(QUEUE);
        self.warm_next(&mut send);
    }
    // Protected and temporary chats are never kept ready.
    fn keepable(&self, chat: i64) -> bool {
        let d = self.dialogs.items.get(&chat);
        self.dialogs.available(chat) && d.is_some_and(|d| !d.protected && d.ttl == 0)
    }
    // The first chats of the list, once after the start.
    pub(super) fn warm_first(&mut self, send: impl FnMut(Value)) {
        if std::mem::replace(&mut self.near.started, true) {
            return;
        }
        let rows = self.dialogs.sorted();
        let first = rows.iter().filter(|d| !d.archived && !d.apart).take(QUEUE);
        self.near.queue.extend(first.map(|d| d.id));
        self.warm_next(send);
    }
    fn warm_next(&mut self, mut send: impl FnMut(Value)) {
        while self.near.asked.is_none() {
            let Some(chat) = self.near.queue.pop_front() else {
                return;
            };
            let known = self.near.place(chat).is_some() || chat == self.thread.chat;
            if known || !self.keepable(chat) {
                continue;
            }
            self.near.asked = Some((chat, 0));
            send(warming(chat, 0));
        }
    }
    pub(super) fn warmed(&mut self, chat: i64, v: &Value, mut send: impl FnMut(Value)) {
        let Some((_, times)) = self.near.asked.take().filter(|(c, _)| *c == chat) else {
            return;
        };
        let rows = list(&v["messages"]);
        // It was opened in the meantime, or there is nothing to show.
        if kind(v) == "messages"
            && chat != self.thread.chat
            && !rows.is_empty()
            && self.keepable(chat)
        {
            if self.near.place(chat).is_none() {
                self.near.room();
                self.near.threads.push(Thread {
                    chat,
                    ..Default::default()
                });
            }
            let first = self.beside(chat, |m| {
                rows.iter().for_each(|r| m.insert(r, false));
                m.thread.trim(ROWS);
                (m.oldest(), m.thread.rows.len())
            });
            if let Some((first, count)) = first.filter(|(id, _)| *id != 0) {
                // The first answer may be only the message that is known from the list.
                if count < 25 && times < 2 {
                    self.near.asked = Some((chat, times + 1));
                    return send(warming(chat, first));
                }
                if let Some(a) = self.archive.as_ref().filter(|a| a.enabled()) {
                    a.load(chat, first, i64::MAX)
                }
            }
        }
        self.warm_next(send)
    }
    // Takes a part of the end of a chat that is shown from memory. Says whether it is enough:
    // at first TDLib may know only the last message.
    pub(super) fn proved(&mut self, rows: &[Value], cursor: i64) -> bool {
        let ids = rows.iter().map(|m| num(&m["id"]));
        // Whether this part has reached what was shown from memory: no hole is between them.
        let joined = ids
            .clone()
            .any(|id| id != cursor && self.thread.rows.get(&id).is_some_and(|m| m.deleted == 0));
        rows.iter().for_each(|m| self.renew(m));
        let on = ids.clone().any(|id| cursor == 0 || id < cursor);
        self.thread.proof.extend(ids);
        if on && self.thread.proof.len() < 20 {
            return false;
        }
        // The user may be reading the older rows already: they are not taken away and loaded
        // again, the comparison goes on to the first of them.
        let low = self.thread.proof.iter().copied().min().unwrap_or(0);
        let left = |m: &Message| m.id < low && m.deleted == 0 && m.state == "sent";
        if on && joined && self.thread.rows.values().any(left) {
            return false;
        }
        self.confirm(!on);
        true
    }
    // Only what Telegram has just told without a gap stays. Older messages from memory could
    // stand behind a hole, and what is missing in a hole would be taken for deleted.
    fn confirm(&mut self, whole: bool) {
        let t = &mut self.thread;
        let proof: HashSet<i64> = std::mem::take(&mut t.proof).into_iter().collect();
        let low = proof.iter().copied().min().unwrap_or(0);
        let high = proof.iter().copied().max().unwrap_or(i64::MAX);
        t.stale = false;
        t.end = whole;
        t.rows.retain(|id, m| {
            m.state != "sent"
                || *id > high
                || proof.contains(id)
                // Saved copies come again together with the older pages.
                || m.deleted > 0 && (whole || *id > low)
        });
        self.dirty = true;
    }
    // A message that is shown from memory, as Telegram has it now.
    pub(super) fn renew(&mut self, m: &Value) {
        let id = num(&m["id"]);
        let old = self.thread.rows.get(&id).filter(|o| o.deleted == 0);
        let Some(old) = old.map(|o| (o.attachment.clone(), o.state)) else {
            return self.insert(m, false);
        };
        if old.1 != "sent" {
            return;
        }
        self.thread.rows.remove(&id);
        self.insert(m, false);
        // The file that is loaded already stays.
        let Some(new) = self.thread.rows.get_mut(&id) else {
            return;
        };
        if let (Some(was), Some(now)) = (old.0, new.attachment.as_ref()) {
            if was.file == now.file {
                new.attachment = Some(was)
            }
        }
    }
}
fn warming(chat: i64, from: i64) -> Value {
    json!({"@type":"getChatHistory","chat_id":chat,"from_message_id":from,"offset":0,"limit":50,
        "only_local":false,"@extra":{"warm":chat}})
}

#[cfg(test)]
mod tests {
    use super::*;
    fn model() -> Model {
        let mut m = Model::default();
        for id in [1, 2, 3] {
            m.dialogs.items.insert(id, Dialog::default());
            m.dialogs.items.get_mut(&id).unwrap().order = 1;
        }
        m
    }
    fn msg(chat: i64, id: i64, text: &str) -> Value {
        json!({"@type":"message","id":id,"chat_id":chat,"content":{"@type":"messageText","text":{"text":text}}})
    }
    fn page(chat: i64, ids: std::ops::RangeInclusive<i64>) -> Value {
        let rows: Vec<_> = ids.rev().map(|id| msg(chat, id, "Текст")).collect();
        json!({"@type":"messages","messages":rows})
    }
    fn open(m: &mut Model, chat: i64) -> Vec<Value> {
        let mut sent = vec![];
        m.command((Command::Open { chat }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        sent
    }
    fn history(sent: &[Value]) -> Value {
        sent.iter()
            .find(|q| q["@type"] == "getChatHistory")
            .cloned()
            .unwrap()
    }
    fn answer(m: &mut Model, q: &Value, mut v: Value) -> Vec<Value> {
        v["@extra"] = q["@extra"].clone();
        let mut sent = vec![];
        m.event(&v, |q| sent.push(q));
        sent
    }
    // Chat 1 is opened and loaded, then chat 2 is opened.
    fn left() -> Model {
        let mut m = model();
        let q = history(&open(&mut m, 1));
        answer(&mut m, &q, page(1, 1..=30));
        open(&mut m, 2);
        m
    }
    fn texts(m: &Model) -> Vec<(i64, String)> {
        m.thread
            .rows
            .values()
            .map(|r| (r.id, r.text.clone()))
            .collect()
    }

    #[test]
    fn a_chat_that_was_open_comes_back_at_once() {
        let mut m = left();
        let sent = open(&mut m, 1);
        assert_eq!(m.thread.rows.len(), 30);
        assert!(m.thread.stale);
        // It is compared with Telegram from its end.
        let q = history(&sent);
        assert_eq!(q["from_message_id"], 0);
        let next = answer(&mut m, &q, page(1, 3..=31));
        // What stands above is still being read, so it stays until its turn comes.
        assert!(m.thread.stale);
        assert_eq!(m.thread.rows.len(), 31);
        let q = history(&next);
        assert_eq!(q["from_message_id"], 3);
        let q = history(&answer(&mut m, &q, page(1, 2..=2)));
        answer(&mut m, &q, json!({"@type":"messages","messages":[]}));
        assert!(!m.thread.stale && m.thread.end);
        assert_eq!(m.thread.rows.len(), 30);
    }

    fn tell(m: &mut Model, command: Command) -> Vec<String> {
        let mut sent = vec![];
        m.command((command, oneshot::channel().0), |q| {
            sent.push(kind(&q).to_owned())
        });
        sent
    }
    #[test]
    fn a_press_that_was_no_click_gives_the_chat_back_whole() {
        let mut m = model();
        let q = history(&open(&mut m, 1));
        answer(&mut m, &q, page(1, 1..=90));
        // An old part of the chat is being read, and its next page is on its way.
        m.thread.newer = true;
        m.thread.leading = true;
        m.thread.anchor = 40;
        tell(&mut m, Command::Touch { chat: 2 });
        assert_eq!(m.snapshot(1).active, 2);
        assert!(m.near.place(1).is_none());
        // What happens there meanwhile is followed as always.
        m.event(
            &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[7],"is_permanent":true,"from_cache":false}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateMessageContent","chat_id":1,"message_id":5,
            "new_content":{"@type":"messageText","text":{"text":"Изменено"}}}),
            |_| {},
        );
        let sent = tell(&mut m, Command::Release);
        assert_eq!(sent, ["closeChat", "openChat", "getChatHistory"]);
        assert_eq!((m.snapshot(2).active, m.dialogs.focus), (1, 1));
        assert!(m.thread.newer && m.thread.leading && m.thread.anchor == 40);
        assert_eq!(m.thread.rows.len(), 89);
        assert_eq!(m.thread.rows[&5].text, "Изменено");
        // Once more it means nothing.
        assert!(tell(&mut m, Command::Release).is_empty());
        assert_eq!(m.thread.chat, 1);
    }
    #[test]
    fn a_press_that_was_a_click_leaves_the_chat_before() {
        let mut m = model();
        let q = history(&open(&mut m, 1));
        answer(&mut m, &q, page(1, 1..=90));
        tell(&mut m, Command::Touch { chat: 2 });
        tell(&mut m, Command::Settle);
        assert!(m.before.is_none());
        assert_eq!(m.near.threads[0].rows.len(), ROWS);
        assert!(tell(&mut m, Command::Release).is_empty());
        assert_eq!(m.thread.chat, 2);
        // Another chat is opened before anybody has said what the press was.
        tell(&mut m, Command::Touch { chat: 3 });
        open(&mut m, 1);
        assert!(m.before.is_none() && m.thread.chat == 1);
        // Nothing was open.
        tell(&mut m, Command::Back);
        tell(&mut m, Command::Touch { chat: 2 });
        tell(&mut m, Command::Release);
        assert_eq!((m.thread.chat, m.dialogs.focus), (0, 0));
    }

    #[test]
    fn rows_above_do_not_go_while_the_chat_is_compared() {
        let mut m = model();
        let q = history(&open(&mut m, 1));
        answer(&mut m, &q, page(1, 1..=70));
        open(&mut m, 2);
        let mut q = history(&open(&mut m, 1));
        // Telegram answers with small parts, and one message is gone.
        for (from, to) in [(45, 70), (20, 44), (1, 19)] {
            assert_eq!(m.thread.rows.len(), 70);
            let mut v = page(1, from..=to);
            v["messages"]
                .as_array_mut()
                .unwrap()
                .retain(|r| r["id"] != 30);
            let sent = answer(&mut m, &q, v);
            if from > 1 {
                q = history(&sent)
            }
        }
        assert!(!m.thread.stale && !m.thread.fetching);
        assert_eq!(m.thread.rows.len(), 69);
        assert!(!m.thread.rows.contains_key(&30));
    }

    #[test]
    fn what_happens_in_a_closed_chat_is_followed() {
        let mut m = left();
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(1, 31, "Новое")}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateMessageContent","chat_id":1,"message_id":5,
            "new_content":{"@type":"messageText","text":{"text":"Изменено"}}}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[7],
            "is_permanent":true,"from_cache":false}),
            |_| {},
        );
        // Updates of other chats are not seen in the open one.
        assert!(m.thread.rows.is_empty());
        open(&mut m, 1);
        let rows = texts(&m);
        assert!(rows.contains(&(31, "Новое".into())));
        assert!(rows.contains(&(5, "Изменено".into())));
        assert!(!rows.iter().any(|(id, _)| *id == 7));
    }

    #[test]
    fn an_album_edited_then_deleted_in_a_closed_chat() {
        let root = tempfile::tempdir().unwrap();
        let mut m = left();
        m.archive = Some(crate::archive::Archive::start(root.path().to_owned(), 1));
        let settle = |m: &mut Model| {
            let (tx, rx) = oneshot::channel();
            m.archive
                .as_ref()
                .unwrap()
                .query(crate::archive::Request::Info, tx);
            rx.blocking_recv().unwrap().unwrap();
            m.restore();
        };
        settle(&mut m);
        let photo = |caption: &str| json!({"@type":"messagePhoto","caption":{"text":caption}});
        for id in [31, 32] {
            let mut row = msg(1, id, "");
            row["can_be_saved"] = json!(true);
            row["media_album_id"] = json!("123");
            row["content"] = photo("Начало");
            m.event(&json!({"@type":"updateNewMessage","message":row}), |_| {});
        }
        m.event(
            &json!({"@type":"updateMessageContent","chat_id":1,"message_id":31,
            "new_content":photo("Итог")}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[31,32],
            "is_permanent":true,"from_cache":false}),
            |_| {},
        );
        settle(&mut m);
        assert!(m.thread.rows.is_empty());
        open(&mut m, 1);
        for id in [31, 32] {
            let row = &m.thread.rows[&id];
            assert!(row.deleted > 0);
            assert_eq!(row.album, "123");
            assert_eq!(
                row.text,
                if id == 31 {
                    "Фото · Итог"
                } else {
                    "Фото · Начало"
                }
            );
        }
        assert!(m.thread.rows[&31].edited);
    }

    #[test]
    fn a_gap_after_a_lost_network_is_not_shown_as_whole() {
        let mut m = left();
        let q = history(&open(&mut m, 1));
        // Many messages came while nothing was heard: the old part is not joined.
        answer(&mut m, &q, page(1, 100..=140));
        assert!(m.thread.rows.keys().all(|id| *id >= 100));
        assert!(!m.thread.end);
        // The next page goes on from the new part.
        let mut sent = vec![];
        m.command((Command::Older { chat: 1 }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        assert_eq!(history(&sent)["from_message_id"], 100);
    }

    #[test]
    fn messages_gone_meanwhile_go_and_saved_copies_stay() {
        let mut m = left();
        // Kept as deleted by the local database.
        m.near.threads[0].rows.get_mut(&10).unwrap().deleted = 1;
        let q = history(&open(&mut m, 1));
        let mut rows = page(1, 1..=30);
        rows["messages"]
            .as_array_mut()
            .unwrap()
            .retain(|r| ![10, 12].contains(&r["id"].as_i64().unwrap()));
        answer(&mut m, &q, rows);
        assert!(m.thread.rows[&10].deleted > 0);
        assert!(!m.thread.rows.contains_key(&12));
    }

    #[test]
    fn the_first_short_answer_is_asked_again() {
        let mut m = left();
        let q = history(&open(&mut m, 1));
        let again = answer(&mut m, &q, page(1, 30..=30));
        assert!(m.thread.stale);
        assert_eq!(m.thread.rows.len(), 30);
        let q = history(&again);
        // It goes on from what is known, so nothing between can be missed.
        assert_eq!(q["from_message_id"], 30);
        answer(&mut m, &q, page(1, 1..=29));
        assert!(!m.thread.stale);
    }

    #[test]
    fn a_hole_before_the_last_known_messages_is_noticed() {
        let mut m = left();
        // Something new is heard after a gap: it is known, what stands before it is not.
        m.event(
            &json!({"@type":"updateNewMessage","message":msg(1, 91, "Новое")}),
            |_| {},
        );
        let q = history(&open(&mut m, 1));
        let q = history(&answer(&mut m, &q, page(1, 60..=100)));
        // The page before it does not reach what was known, so that part goes.
        assert_eq!(q["from_message_id"], 60);
        answer(&mut m, &q, page(1, 35..=59));
        assert_eq!(m.oldest(), 35);
        assert!(!m.thread.end && !m.thread.stale);
    }

    #[test]
    fn a_failed_comparison_can_be_repeated() {
        let mut m = left();
        m.near.threads[0].end = true;
        let q = history(&open(&mut m, 1));
        answer(&mut m, &q, json!({"@type":"error","code":500}));
        assert!(m.thread.problem && m.thread.rows.len() == 30);
        let mut sent = vec![];
        m.command((Command::Older { chat: 1 }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        assert_eq!(history(&sent)["from_message_id"], 0);
    }

    #[test]
    fn a_kept_end_of_the_open_chat_goes_when_it_becomes_protected() {
        let mut m = left();
        open(&mut m, 1);
        m.command(
            (Command::Jump { chat: 1, id: 5 }, oneshot::channel().0),
            |_| {},
        );
        assert!(m.near.place(1).is_some());
        m.dialogs.items.get_mut(&1).unwrap().protected = true;
        m.event(
            &json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":true}),
            |_| {},
        );
        assert!(m.near.place(1).is_none());
        let mut sent = vec![];
        m.command((Command::Warm { chat: 1 }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        assert!(sent.is_empty());
    }

    #[test]
    fn a_removed_copy_does_not_come_back_from_memory() {
        let mut m = left();
        for id in [5, 6] {
            m.near.threads[0].rows.get_mut(&id).unwrap().deleted = 1;
        }
        m.near.forget(Some(1), Some(5));
        assert!(!m.near.threads[0].rows.contains_key(&5));
        assert!(m.near.threads[0].rows.contains_key(&6));
        m.near.forget(None, None);
        assert_eq!(m.near.threads[0].rows.len(), 28);
    }

    #[test]
    fn a_file_that_comes_after_leaving_is_kept() {
        let mut m = model();
        let q = history(&open(&mut m, 1));
        let mut photo = msg(1, 22, "");
        photo["can_be_saved"] = json!(true);
        photo["content"] = json!({"@type":"messagePhoto","photo":{"sizes":[{"width":16,"height":16,"photo":{"id":91,"size":1024}}]}});
        answer(&mut m, &q, json!({"@type":"messages","messages":[photo]}));
        let key = m.thread.rows[&22].attachment.as_ref().unwrap().key.clone();
        let mut fetch = Value::Null;
        m.command(
            (
                Command::Fetch {
                    chat: 1,
                    id: 22,
                    key: key.clone(),
                },
                oneshot::channel().0,
            ),
            |q| fetch = q,
        );
        open(&mut m, 2);
        answer(
            &mut m,
            &fetch,
            json!({"@type":"file","id":91,"local":{"is_downloading_completed":true,"path":"a.jpg"}}),
        );
        open(&mut m, 1);
        assert!(m.thread.rows[&22].attachment.as_ref().unwrap().ready);
        // The new answer does not take it away.
        let q = history(&open(&mut m, 1));
        let mut again = photo.clone();
        again["id"] = json!(22);
        answer(
            &mut m,
            &q,
            json!({"@type":"messages","messages":[again, msg(1, 21, "a")]}),
        );
        assert!(m.thread.rows[&22].attachment.as_ref().unwrap().ready);
    }

    #[test]
    fn a_chat_that_became_protected_is_forgotten() {
        let mut m = left();
        m.dialogs.items.get_mut(&1).unwrap().protected = true;
        m.event(
            &json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":true}),
            |_| {},
        );
        open(&mut m, 1);
        assert!(m.thread.rows.is_empty());
    }

    #[test]
    fn chats_are_read_beforehand_without_being_read() {
        let mut m = model();
        let mut sent = vec![];
        m.command((Command::Warm { chat: 3 }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        let q = sent.pop().unwrap();
        assert_eq!(q["@type"], "getChatHistory");
        assert!(sent.is_empty());
        // Another wish waits until the first answer.
        m.command((Command::Warm { chat: 2 }, oneshot::channel().0), |q| {
            sent.push(q)
        });
        assert!(sent.is_empty());
        let next = answer(&mut m, &q, page(3, 1..=40));
        assert_eq!(next.len(), 1);
        assert_eq!(next[0]["chat_id"], 2);
        assert!(next.iter().all(|q| q["@type"] != "viewMessages"));
        let sent = open(&mut m, 3);
        assert_eq!(m.thread.rows.len(), 40);
        assert!(sent.iter().all(|q| q["@type"] != "viewMessages"));
    }

    #[test]
    fn a_chat_is_opened_at_its_first_unread_message() {
        let mut m = left();
        let unread = |m: &mut Model, seen: i64| {
            let d = m.dialogs.items.get_mut(&1).unwrap();
            (d.unread, d.seen) = (5, seen);
        };
        // All of it is kept: the end is shown and compared as always.
        unread(&mut m, 25);
        let q = history(&open(&mut m, 1));
        assert_eq!(q["from_message_id"], 0);
        assert!(m.thread.mark == 25 && !m.thread.newer);
        open(&mut m, 2);
        // It begins farther up than what is kept.
        m.near.threads[0].rows.retain(|id, _| *id > 10);
        unread(&mut m, 5);
        let q = history(&open(&mut m, 1));
        assert_eq!(
            (&q["from_message_id"], &q["offset"]),
            (&json!(5), &json!(-37))
        );
        assert!(m.thread.mark == 5 && m.thread.newer && m.thread.anchor == 0);
        // The arrow leads to the very end.
        let mut sent = vec![];
        let end = Command::Jump { chat: 1, id: 0 };
        m.command((end, oneshot::channel().0), |q| sent.push(q));
        assert_eq!(history(&sent)["from_message_id"], 0);
        assert!(m.thread.mark == 0 && !m.thread.newer);
    }
    #[test]
    fn the_place_of_reading_is_found_behind_a_hole() {
        let mut m = left();
        let d = m.dialogs.items.get_mut(&1).unwrap();
        (d.unread, d.seen, d.last) = (5, 25, 140);
        let q = history(&open(&mut m, 1));
        assert!(m.thread.mark == 25 && !m.thread.newer);
        // Telegram knows much that came while there was no connection.
        let sent = answer(&mut m, &q, page(1, 101..=140));
        let q = history(&sent);
        assert_eq!(
            (&q["from_message_id"], &q["offset"]),
            (&json!(25), &json!(-37))
        );
        assert!(m.thread.newer && m.thread.rows.is_empty());
        answer(&mut m, &q, page(1, 13..=62));
        assert!(m.thread.newer && m.thread.mark == 25 && !m.thread.fetching);
        assert!(m.thread.rows.contains_key(&25) && m.thread.rows.contains_key(&26));
    }
    #[test]
    fn only_so_many_chats_stay() {
        let mut m = model();
        for id in 10..10 + CHATS as i64 + 5 {
            m.dialogs.items.insert(id, Dialog::default());
            m.dialogs.items.get_mut(&id).unwrap().order = 1;
            let q = history(&open(&mut m, id));
            answer(&mut m, &q, page(id, 1..=200));
        }
        open(&mut m, 1);
        assert_eq!(m.near.threads.len(), CHATS);
        assert!(m.near.threads.iter().all(|t| t.rows.len() <= ROWS));
    }
}
