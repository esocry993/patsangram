// A channel post and its discussion live in different chats. Only the forwarded
// copies returned by getMessageThread may appear here without the matching topic.
use super::*;

#[derive(Clone, Serialize, Default)]
pub(super) struct Comments {
    count: i64,
    unread: bool,
    recent: Vec<Value>,
    #[serde(skip)]
    allowed: bool,
}

impl Comments {
    pub(super) fn hidden(value: &Option<Self>) -> bool {
        !value.as_ref().is_some_and(|c| c.allowed)
    }
    pub(super) fn update(&mut self, info: &Value, dialogs: &Dialogs) {
        self.count = num(&info["reply_count"]);
        self.unread = self.count > 0
            && num(&info["last_message_id"])
                > num(&info["last_read_inbox_message_id"])
                    .max(num(&info["last_read_outbox_message_id"]));
        self.recent = list(&info["recent_replier_ids"])
            .iter()
            .filter_map(|s| dialogs.someone(s))
            .take(3)
            .collect();
    }
    pub(super) fn has_avatar(&self, id: i64) -> bool {
        self.allowed && self.recent.iter().any(|s| num(&s["avatar"]) == id)
    }
}

#[derive(Clone, Serialize)]
pub(super) struct Discussion {
    pub(super) channel: i64,
    pub(super) post: i64,
    pub(super) id: i64,
    count: i64,
    roots: Vec<i64>,
    #[serde(skip)]
    pub(super) last: i64,
    #[serde(skip)]
    unread: i64,
    #[serde(skip)]
    draft: Option<Draft>,
}
impl Discussion {
    pub(super) fn topic(&self) -> Value {
        json!({"@type":"messageTopicThread","message_thread_id":self.id})
    }
}
impl Thread {
    pub(super) fn root(&self, id: i64) -> bool {
        self.discussion
            .as_ref()
            .is_some_and(|d| d.roots.contains(&id))
    }
    pub(super) fn accepts(&self, m: &Value) -> bool {
        self.discussion.as_ref().is_none_or(|d| {
            self.root(num(&m["id"]))
                || kind(&m["topic_id"]) == "messageTopicThread"
                    && num(&m["topic_id"]["message_thread_id"]) == d.id
        })
    }
    pub(super) fn history(&self, mut q: Value) -> Value {
        if let Some(d) = &self.discussion {
            q["@type"] = "getMessageThreadHistory".into();
            q["chat_id"] = d.channel.into();
            q["message_id"] = d.post.into();
            q.as_object_mut().unwrap().remove("only_local");
        }
        q
    }
}
impl Model {
    // A notification from a different thread of this group isn't on screen.
    pub fn visible_chat(&self, event: &Value) -> i64 {
        if self.thread.discussion.is_some()
            && list(&event["added_notifications"])
                .iter()
                .any(|n| !self.thread.accepts(&n["type"]["message"]))
        {
            return 0;
        }
        self.active()
    }

    pub(super) fn writable(&self, chat: i64) -> bool {
        if self.thread.discussion.is_some() {
            self.dialogs.commenting(chat).0
        } else {
            self.dialogs.writable(chat)
        }
    }
    pub(super) fn current_dialog(&self) -> Option<Dialog> {
        let mut chat = self.dialogs.dialog(self.thread.chat)?;
        if let Some(d) = &self.thread.discussion {
            let (write, join) = self.dialogs.commenting(chat.id);
            chat.write = write;
            chat.member = !join;
            chat.draft = d.draft.clone();
            chat.unread = d.unread;
            chat.mentions = 0;
            chat.hearts = 0;
            chat.scheduled = false;
        }
        Some(chat)
    }
    pub(super) fn seen_comments(&mut self, ids: &[i64]) {
        if let Some(d) = self.thread.discussion.as_mut() {
            if d.last > 0 && ids.iter().any(|id| *id >= d.last) {
                d.unread = 0;
                if let Some(c) = self
                    .channel
                    .as_mut()
                    .and_then(|t| t.rows.get_mut(&d.post))
                    .and_then(|m| m.comments.as_mut())
                {
                    c.unread = false;
                }
                self.dirty = true;
            }
        }
    }
    pub(super) fn post_info(&self, chat: i64, m: &Value) -> Option<Comments> {
        let info = &m["interaction_info"]["reply_info"];
        if !self.dialogs.items.get(&chat)?.channel
            || (!info.is_object() && !self.dialogs.linked(chat))
        {
            return None;
        }
        let mut c = Comments::default();
        c.update(info, &self.dialogs);
        Some(c)
    }
    // getMessageProperties is local to TDLib. Don't ask about private chats,
    // discussion messages, ads, or copies restored from the archive.
    pub(super) fn check_posts(&self, rows: &[Value], mut send: impl FnMut(Value)) {
        let chat = self.thread.chat;
        if !self.dialogs.items.get(&chat).is_some_and(|d| d.channel) {
            return;
        }
        for m in rows {
            let id = num(&m["id"]);
            if self.thread.rows.get(&id).is_some_and(|r| {
                r.comments.is_some() && !r.service && r.deleted == 0 && r.state == "sent"
            }) {
                send(
                    json!({"@type":"getMessageProperties","chat_id":chat,"message_id":id,"@extra":{"commentable":id,"generation":self.generation}}),
                );
            }
        }
    }
    pub(super) fn properties(&mut self, id: i64, v: &Value) {
        if v["@extra"]["generation"] != self.generation || kind(v) != "messageProperties" {
            return;
        }
        if let Some(c) = self
            .thread
            .rows
            .get_mut(&id)
            .and_then(|m| m.comments.as_mut())
        {
            let allowed = v["can_get_message_thread"] == true;
            self.dirty |= allowed != c.allowed;
            c.allowed = allowed;
        }
    }
    pub(super) fn commentable(&self, id: i64) -> bool {
        self.thread.discussion.is_none()
            && self
                .thread
                .rows
                .get(&id)
                .is_some_and(|m| m.deleted == 0 && !Comments::hidden(&m.comments))
    }
    // A request can stay queued indefinitely while the connection is down.
    // Ignore its late answer after a retry, like after any other jump.
    pub fn check_discussion(&mut self) {
        if self.thread.discussion.is_some()
            && self.thread.fetching
            && self
                .thread
                .waiting_since
                .is_some_and(|t| t.elapsed().as_secs() >= 20)
        {
            self.thread.fetching = false;
            self.thread.leading = false;
            self.thread.problem = true;
            self.generation += 1;
            self.dirty = true;
        }
    }
    pub(super) fn cancel_comments(&mut self) {
        if let Some((_, _, reply)) = self.opening.take() {
            let _ = reply.send(Err("cancelled"));
        }
    }
    pub(super) fn open_comments(&mut self, serial: u64, v: &Value, mut send: impl FnMut(Value)) {
        if self
            .opening
            .as_ref()
            .is_none_or(|(pending, _, _)| *pending != serial)
        {
            return;
        }
        let (_, post, reply) = self.opening.take().unwrap();
        let chat = num(&v["chat_id"]);
        let id = num(&v["message_thread_id"]);
        let channel = self.thread.chat;
        let messages = list(&v["messages"]);
        if kind(v) != "messageThreadInfo"
            || !self.commentable(post)
            || chat == 0
            || chat == channel
            || id <= 0
            || !self
                .dialogs
                .items
                .get(&chat)
                .is_some_and(|d| d.kind == "group")
            || messages.is_empty()
            || messages
                .iter()
                .any(|m| num(&m["chat_id"]) != chat || num(&m["id"]) <= 0)
        {
            let _ = reply.send(Err(if v["code"] == 429 {
                "limit"
            } else {
                "discussion"
            }));
            return;
        }
        let info = &v["reply_info"];
        let unread = num(&v["unread_message_count"]);
        let read = num(&info["last_read_inbox_message_id"]);
        let anchor = if unread > 0 && read > id { read } else { 0 };
        let discussion = Discussion {
            channel,
            post,
            id,
            count: num(&info["reply_count"]),
            last: num(&info["last_message_id"]),
            unread,
            roots: messages.iter().map(|m| num(&m["id"])).collect(),
            draft: Draft::parse(&v["draft_message"]),
        };
        self.generation += 1;
        if let Some(c) = self
            .thread
            .rows
            .get_mut(&post)
            .and_then(|m| m.comments.as_mut())
        {
            c.count = discussion.count;
            c.unread = unread > 0;
        }
        self.dialogs.focus = chat;
        self.near.drop(chat);
        self.channel = Some(std::mem::replace(
            &mut self.thread,
            Thread {
                chat,
                external: true,
                anchor,
                newer: anchor != 0,
                discussion: Some(discussion),
                ..Default::default()
            },
        ));
        for m in messages {
            self.insert(m, false);
        }
        send(json!({"@type":"closeChat","chat_id":channel}));
        send(json!({"@type":"openChat","chat_id":chat}));
        self.wall(&mut send);
        send(self.page());
        let _ = reply.send(Ok(()));
    }
    pub(super) fn locate_comment(&mut self, id: i64, mut send: impl FnMut(Value)) {
        self.generation += 1;
        let t = &mut self.thread;
        let d = t.discussion.as_ref().unwrap();
        t.rows.retain(|id, _| d.roots.contains(id));
        t.anchor = id;
        t.newer = id != 0;
        t.end = false;
        t.leading = false;
        t.idle = 0;
        send(self.page());
    }
    pub(super) fn leave_comments(&mut self, mut send: impl FnMut(Value)) {
        let Some(mut channel) = self.channel.take() else {
            return;
        };
        send(json!({"@type":"closeChat","chat_id":self.thread.chat}));
        self.generation += 1;
        self.dirty = true;
        let chat = channel.chat;
        if !self.dialogs.items.contains_key(&chat)
            || (!self.dialogs.available(chat) && !channel.external)
        {
            self.dialogs.focus = 0;
            self.thread = Thread::default();
            return;
        }
        self.dialogs.focus = chat;
        let fetching = std::mem::take(&mut channel.fetching);
        channel.leading = false;
        self.thread = channel;
        send(json!({"@type":"openChat","chat_id":chat}));
        if fetching {
            send(self.page());
        }
        send(self.pinned(0));
        if let Some(q) = self.keys() {
            send(q);
        }
        self.wall(&mut send);
        // Some property requests may have arrived while the group was active.
        let posts: Vec<_> = self
            .thread
            .rows
            .values()
            .filter(|m| m.comments.as_ref().is_some_and(|c| !c.allowed))
            .map(|m| json!({"id":m.id}))
            .collect();
        self.check_posts(&posts, send);
    }
    pub(super) fn discussion_update(&mut self, v: &Value, mut send: impl FnMut(Value)) {
        let chat = self.thread.chat;
        if self.thread.discussion.is_none() {
            if !self.dialogs.items.get(&chat).is_some_and(|c| c.channel) {
                return;
            }
            match kind(v) {
                "updateNewMessage" | "updateMessageSendSucceeded"
                    if num(&v["message"]["chat_id"]) == chat =>
                {
                    self.check_posts(std::slice::from_ref(&v["message"]), send)
                }
                "updateMessageInteractionInfo" if num(&v["chat_id"]) == chat => {
                    let id = num(&v["message_id"]);
                    let c = self.post_info(chat, v);
                    if let Some(m) = self.thread.rows.get_mut(&id) {
                        if m.comments.is_none() {
                            m.comments = c;
                        }
                    }
                    self.check_posts(&[json!({"id":id})], send);
                }
                _ => {}
            }
            return;
        }
        let d = self.thread.discussion.as_mut().unwrap();
        let source = num(&v["chat_id"]);
        if kind(v) == "updateDeleteMessages"
            && v["from_cache"] != true
            && list(&v["message_ids"])
                .iter()
                .map(num)
                .any(|id| (source == d.channel && id == d.post) || (source == chat && id == d.id))
        {
            return self.leave_comments(&mut send);
        }
        if kind(v) == "updateMessageInteractionInfo"
            && ((source == d.channel && num(&v["message_id"]) == d.post)
                || (source == chat && num(&v["message_id"]) == d.id))
        {
            let info = &v["interaction_info"]["reply_info"];
            if info.is_object() {
                d.count = num(&info["reply_count"]);
                d.last = num(&info["last_message_id"]);
                if d.last <= num(&info["last_read_inbox_message_id"]) {
                    d.unread = 0;
                }
                if let Some(c) = self
                    .channel
                    .as_mut()
                    .and_then(|t| t.rows.get_mut(&d.post))
                    .and_then(|m| m.comments.as_mut())
                {
                    if source == d.channel {
                        c.update(info, &self.dialogs);
                    } else {
                        // Discussion roots often lack the recent repliers from the channel.
                        c.count = d.count;
                        c.unread = d.unread > 0;
                    }
                }
                self.dirty = true;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const CHANNEL: i64 = -1_000_000_000_011;
    const GROUP: i64 = -1_000_000_000_012;
    fn run(m: &mut Model, cmd: Command) -> Vec<Value> {
        let mut requests = vec![];
        m.command((cmd, oneshot::channel().0), |q| requests.push(q));
        requests
    }
    fn answer(m: &mut Model, q: &Value, mut result: Value) -> Vec<Value> {
        result["@extra"] = q["@extra"].clone();
        let mut requests = vec![];
        m.event(&result, |q| requests.push(q));
        requests
    }
    fn topic(id: i64) -> Value {
        json!({"@type":"messageTopicThread","message_thread_id":id})
    }
    fn message(id: i64, thread: i64) -> Value {
        json!({"@type":"message","id":id,"chat_id":GROUP,"topic_id":topic(thread),
               "content":{"@type":"messageText","text":{"text":"Сообщение"}}})
    }
    fn info() -> Value {
        json!({"@type":"messageThreadInfo","chat_id":GROUP,"message_thread_id":100,
          "reply_info":{"reply_count":5,"last_message_id":130,"last_read_inbox_message_id":105},
          "unread_message_count":2,"messages":[message(100,0)],
          "draft_message":{"content":{"text":{"text":"Черновик"}}}})
    }
    fn status(m: &mut Model, state: &str, join: bool) {
        m.event(&json!({"@type":"updateSupergroup","supergroup":{"id":12,"status":{"@type":state},"join_to_send_messages":join}}),|_|{});
    }
    fn channel() -> Model {
        let mut m = Model::default();
        for (id, kind, peer) in [(CHANNEL, "channel", 11), (GROUP, "group", 12)] {
            let mut d = Dialog::default();
            d.id = id;
            d.kind = kind;
            d.peer = peer;
            d.channel = id == CHANNEL;
            d.order = 1;
            m.dialogs.items.insert(id, d);
        }
        status(&mut m, "chatMemberStatusMember", true);
        run(&mut m, Command::Open { chat: CHANNEL });
        m.thread.fetching = false;
        let mut post = message(7, 0);
        post["chat_id"] = CHANNEL.into();
        post["interaction_info"] = json!({"reply_info":{"reply_count":2,"last_message_id":80,"last_read_inbox_message_id":70}});
        let mut q = Value::Null;
        m.event(&json!({"@type":"updateNewMessage","message":post}), |v| {
            q = v
        });
        assert_eq!(kind(&q), "getMessageProperties");
        assert!(!m.commentable(7));
        answer(
            &mut m,
            &q,
            json!({"@type":"messageProperties","can_get_message_thread":true}),
        );
        assert!(m.commentable(7));
        assert!(m.thread.rows[&7].comments.as_ref().unwrap().unread);
        m
    }
    fn open(m: &mut Model) -> Value {
        let q = run(
            m,
            Command::Comments {
                chat: CHANNEL,
                id: 7,
            },
        )
        .remove(0);
        assert_eq!(kind(&q), "getMessageThread");
        let requests = answer(m, &q, info());
        assert!(requests
            .iter()
            .any(|q| kind(q) == "openChat" && q["chat_id"] == GROUP));
        requests
            .into_iter()
            .find(|q| kind(q) == "getMessageThreadHistory")
            .unwrap()
    }
    #[test]
    fn only_this_thread_is_read_restored_and_followed() {
        let mut m = channel();
        let q = open(&mut m);
        assert_eq!(q["chat_id"], CHANNEL);
        assert_eq!(q["message_id"], 7);
        assert_eq!(q["from_message_id"], 105);
        assert_eq!(m.oldest(), 0);
        assert!(m.snapshot(0).current.unwrap().draft.is_some());
        let more = answer(
            &mut m,
            &q,
            json!({"@type":"messages","messages":[message(109,200),message(105,100)]}),
        );
        assert_eq!(more[0]["from_message_id"], 105);
        answer(&mut m, &more[0], json!({"@type":"messages","messages":[]}));
        assert!(m.thread.end);
        assert_eq!(m.oldest(), 105);
        let newer = run(&mut m, Command::Newer { chat: GROUP }).remove(0);
        assert_eq!(kind(&newer), "getMessageThreadHistory");
        assert_eq!(newer["from_message_id"], 105);
        answer(
            &mut m,
            &newer,
            json!({"@type":"messages","messages":[message(130,100)]}),
        );
        for thread in [100, 200] {
            m.event(
                &json!({"@type":"updateNewMessage","message":message(thread+40,thread)}),
                |_| {},
            );
            m.event(&json!({"@type":"updateChatAction","chat_id":GROUP,"topic_id":topic(thread),"sender_id":{"user_id":thread},"action":{"@type":"chatActionTyping"}}),|_|{});
            m.restored(crate::archive::Kept {
                chat: GROUP,
                rows: vec![crate::archive::KeptRow {
                    id: thread + 20,
                    raw: message(thread + 20, thread),
                    deleted: 1,
                    file: None,
                }],
            });
        }
        assert_eq!(
            m.thread.rows.keys().copied().collect::<Vec<_>>(),
            [100, 105, 120, 130, 140]
        );
        assert_eq!(m.thread.typing.len(), 1);
        let seen = run(
            &mut m,
            Command::Seen {
                chat: GROUP,
                ids: vec![105, 120, 240],
            },
        );
        assert_eq!(
            seen[0]["source"]["@type"],
            "messageSourceMessageThreadHistory"
        );
        assert_eq!(seen[0]["message_ids"], json!([105]));
        m.event(&json!({"@type":"updateMessageInteractionInfo","chat_id":CHANNEL,"message_id":7,"interaction_info":{"reply_info":{"reply_count":9}}}),|_|{});
        assert_eq!(m.snapshot(1).discussion.unwrap().count, 9);
        let back = run(&mut m, Command::Back);
        assert_eq!(kind(&back[0]), "closeChat");
        assert_eq!(m.thread.chat, CHANNEL);
        assert_eq!(m.thread.rows[&7].comments.as_ref().unwrap().count, 9);
        assert!(m.near.take(GROUP).is_none());
    }
    #[test]
    fn opening_and_history_cannot_overtake_back_or_account_switch() {
        let mut m = channel();
        for switch in [false, true] {
            let q = run(
                &mut m,
                Command::Comments {
                    chat: CHANNEL,
                    id: 7,
                },
            )
            .remove(0);
            if switch {
                m.rest(|_| {});
            } else {
                run(&mut m, Command::Back);
            }
            assert!(answer(&mut m, &q, info()).is_empty());
            assert_eq!(m.thread.chat, CHANNEL);
        }
        let old = open(&mut m);
        run(&mut m, Command::Back);
        open(&mut m);
        answer(
            &mut m,
            &old,
            json!({"@type":"messages","messages":[message(112,100)]}),
        );
        assert!(!m.thread.rows.contains_key(&112));
        assert!(m.thread.fetching);
        run(&mut m, Command::Open { chat: GROUP });
        assert!(m.thread.discussion.is_none() && m.thread.rows.is_empty());
    }
    #[test]
    fn unavailable_comments_and_timeouts_leave_a_way_back() {
        let mut m = channel();
        let q = run(
            &mut m,
            Command::Comments {
                chat: CHANNEL,
                id: 7,
            },
        )
        .remove(0);
        answer(&mut m, &q, json!({"@type":"error","code":403}));
        assert_eq!(m.thread.chat, CHANNEL);
        assert!(m.opening.is_none());
        let old = open(&mut m);
        m.thread.waiting_since =
            std::time::Instant::now().checked_sub(std::time::Duration::from_secs(21));
        m.check_discussion();
        assert!(m.thread.problem && !m.thread.fetching);
        let retry = run(&mut m, Command::Older { chat: GROUP });
        assert_ne!(retry[0]["@extra"], old["@extra"]);
        m.event(&json!({"@type":"updateDeleteMessages","chat_id":GROUP,"message_ids":[100],"from_cache":false}),|_|{});
        assert_eq!(m.thread.chat, CHANNEL);
        assert!(m.channel.is_none());
    }
    #[test]
    fn comment_sends_and_drafts_are_bound_to_the_topic() {
        let mut m = channel();
        open(&mut m);
        let send = |id, answer: Option<i64>| {
            serde_json::from_value(
                json!({"kind":"send","chat":GROUP,"thread":id,"answer":answer,"text":"Ответ"}),
            )
            .unwrap()
        };
        for answer in [None, Some(104)] {
            let q = run(&mut m, send(100, answer)).remove(0);
            assert_eq!(q["topic_id"], topic(100));
            assert_eq!(q["reply_to"]["message_id"], answer.unwrap_or(100));
        }
        assert!(run(&mut m, send(200, None)).is_empty());
        status(&mut m, "chatMemberStatusLeft", true);
        assert!(!m.current_dialog().unwrap().member);
        assert!(run(&mut m, send(100, None)).is_empty());
        status(&mut m, "chatMemberStatusLeft", false);
        assert!(m.current_dialog().unwrap().write);
        assert_eq!(run(&mut m, send(100, None))[0]["topic_id"], topic(100));
        status(&mut m, "chatMemberStatusBanned", false);
        assert!(!m.current_dialog().unwrap().write);
        run(&mut m, Command::Back);
        let draft = run(
            &mut m,
            Command::Draft {
                chat: GROUP,
                thread: Some(100),
                text: "Черновик".into(),
                entities: vec![],
                answer: None,
            },
        );
        assert_eq!(draft[0]["topic_id"], topic(100));
        assert!(m.draft(GROUP, None, "Группа", vec![], None).unwrap()["topic_id"].is_null());
    }
}
