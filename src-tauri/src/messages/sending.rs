use super::*;

// How something goes out: without a sound, or later.
#[derive(Deserialize, Default, Clone, Copy)]
#[serde(default, deny_unknown_fields)]
pub struct How {
    silent: bool,
    // The time in seconds. -1 means when the other side comes online.
    at: i64,
    // The effect that the message comes with, in a private chat.
    #[serde(deserialize_with = "wide")]
    effect: i64,
    // After how many seconds it goes out again, only with the subscription.
    every: i64,
    // Headings, lists and tables are made of the marks in the text, see blocks.rs.
    pub(super) rich: bool,
}
const DAY: i64 = 86400;
const PERIODS: [i64; 8] = [
    0,
    DAY,
    7 * DAY,
    14 * DAY,
    30 * DAY,
    91 * DAY,
    182 * DAY,
    365 * DAY,
];
// A number that is too long for the page and comes as a text.
fn wide<'d, D: serde::Deserializer<'d>>(d: D) -> Result<i64, D::Error> {
    String::deserialize(d)?
        .parse()
        .map_err(serde::de::Error::custom)
}
impl How {
    pub(super) fn now(self) -> bool {
        self.at == 0
    }
    fn options(self) -> Value {
        if !self.silent && self.at == 0 && self.effect == 0 {
            return Value::Null;
        }
        json!({"@type":"messageSendOptions","disable_notification":self.silent,"scheduling_state":later(self.at, self.every),"effect_id":self.effect.to_string()})
    }
}
fn later(at: i64, every: i64) -> Value {
    match at {
        0 => Value::Null,
        -1 => json!({"@type":"messageSchedulingStateSendWhenOnline"}),
        at => json!({"@type":"messageSchedulingStateSendAtDate","send_date":at,
            "repeat_period":if PERIODS.contains(&every) {every} else {0}}),
    }
}
// The part of a message that is answered.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Quote {
    text: String,
    entities: Vec<Value>,
    position: i64,
}
impl Quote {
    fn input(self) -> Option<Value> {
        let text = format::formatted(&self.text, self.entities)?;
        (self.position >= 0 && !self.text.is_empty())
            .then(|| json!({"@type":"inputTextQuote","text":text,"position":self.position}))
    }
}
// The message that is answered: of the same chat, or of another one that the user reads.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Answer {
    Here(i64),
    There { chat: i64, id: i64 },
}
impl Answer {
    pub(super) fn here(self) -> Option<i64> {
        match self {
            Self::Here(id) => Some(id),
            Self::There { .. } => None,
        }
    }
    pub(super) fn to(self, quote: Option<Value>) -> Value {
        match self {
            Self::Here(id) => {
                json!({"@type":"inputMessageReplyToMessage","message_id":id,"quote":quote})
            }
            Self::There { chat, id } => {
                json!({"@type":"inputMessageReplyToExternalMessage","chat_id":chat,"message_id":id,"quote":quote})
            }
        }
    }
}
#[derive(Default)]
pub(super) struct Post {
    pub chat: i64,
    pub answer: Option<Answer>,
    pub quote: Option<Quote>,
    pub how: How,
}

// Several messages at once.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Bulk {
    Delete {
        revoke: bool,
    },
    Forward {
        target: i64,
        // Words that go before the forwarded messages.
        #[serde(default)]
        text: String,
        // Without the name of the author, without the captions.
        #[serde(default)]
        copy: bool,
        #[serde(default)]
        bare: bool,
        #[serde(default)]
        how: How,
    },
}
// A message that waits for its time.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Planned {
    Now,
    Delete,
    At { at: i64 },
}

// Photos go together with videos and files with files, up to ten in one post.
pub(super) fn albums(contents: Vec<Value>, apart: bool) -> Vec<Vec<Value>> {
    let files = |c: &Value| kind(c) == "inputMessageDocument";
    let mut groups: Vec<Vec<Value>> = vec![];
    for c in contents {
        match groups.last_mut() {
            Some(g) if !apart && g.len() < 10 && files(&g[0]) == files(&c) => g.push(c),
            _ => groups.push(vec![c]),
        }
    }
    groups
}

impl Model {
    // One post may need several requests. The answer comes after the last of them.
    pub(super) fn post(
        &mut self,
        post: Post,
        groups: Vec<Vec<Value>>,
        reply: Reply,
        mut send: impl FnMut(Value),
    ) {
        let Post {
            chat,
            answer,
            quote,
            how,
        } = post;
        // Subscribers write to a channel in one chat, an answer goes to one of them.
        let topic = answer
            .and_then(Answer::here)
            .and_then(|id| Some(self.thread.rows.get(&id)?.topic.clone()));
        let topic = self
            .thread
            .discussion
            .as_ref()
            .map(|d| d.topic())
            .or_else(|| topic.filter(|_| self.dialogs.rights(chat).direct));
        if topic.is_none() && self.dialogs.rights(chat).direct {
            let _ = reply.send(Err("topic"));
            return;
        }
        let quote = match quote.map(Quote::input) {
            Some(None) => {
                let _ = reply.send(Err("invalid"));
                return;
            }
            quote => quote.flatten(),
        };
        let mut to = answer
            .or_else(|| {
                let d = self.thread.discussion.as_ref()?;
                Some(Answer::Here(d.id))
            })
            .map(|a| a.to(quote));
        self.serial += 1;
        self.pending.insert(self.serial, reply);
        self.parts.insert(self.serial, groups.len());
        for mut group in groups {
            let mut q = json!({"chat_id":chat,"topic_id":topic,"reply_to":to.take(),"options":how.options(),
                "@extra":{"send":self.serial}});
            if group.len() == 1 {
                q["@type"] = "sendMessage".into();
                q["input_message_content"] = group.remove(0);
            } else {
                q["@type"] = "sendMessageAlbum".into();
                q["input_message_contents"] = group.into();
            }
            send(q)
        }
    }
    pub(super) fn posted(&mut self, serial: u64, v: &Value) {
        let result = match kind(v) {
            "message" => {
                self.insert(v, false);
                Ok(())
            }
            "messages" => {
                for m in list(&v["messages"]) {
                    self.insert(m, false)
                }
                Ok(())
            }
            _ if v["code"] == 429 => Err("limit"),
            _ => Err("rejected"),
        };
        let left = self.parts.remove(&serial).unwrap_or(1);
        if result.is_ok() && left > 1 {
            self.parts.insert(serial, left - 1);
        } else if let Some(reply) = self.pending.remove(&serial) {
            let _ = reply.send(result);
        }
    }
    // Selected chat messages or photos from a profile.
    pub(super) fn many(
        &mut self,
        chat: i64,
        mut ids: Vec<i64>,
        action: Bulk,
        reply: Reply,
        mut send: impl FnMut(Value),
    ) {
        let active = chat == self.thread.chat;
        ids.sort_unstable();
        ids.dedup();
        let sent = |m: &Message| {
            m.deleted == 0 && m.state == "sent" && !m.attachment.as_ref().is_some_and(|a| a.locked)
        };
        let known = |id: &i64| self.thread.rows.get(id).filter(|_| active);
        let photo = |id: &i64| self.shelf.photo_file(chat, *id).is_some();
        let mut requests = vec![];
        match action {
            Bulk::Delete { revoke } if ids.iter().all(|id| known(id).is_some() || photo(id)) => {
                // What is kept only here is removed at once.
                let (kept, live): (Vec<i64>, Vec<i64>) = ids
                    .into_iter()
                    .partition(|id| known(id).is_some_and(|m| m.deleted > 0));
                for id in &kept {
                    self.thread.rows.remove(id);
                    if let Some(a) = &self.archive {
                        a.forget(chat, *id)
                    }
                    self.dirty = true;
                }
                if live.is_empty() {
                    let _ = reply.send(Ok(()));
                    return;
                }
                if active {
                    for id in &live {
                        self.thread.own.insert(*id, self.serial + 1);
                    }
                }
                if live.iter().any(photo) {
                    self.photo_deletes
                        .insert(self.serial + 1, (chat, live.clone()));
                }
                requests.push(json!({"@type":"deleteMessages","chat_id":chat,"message_ids":live,"revoke":revoke}));
            }
            Bulk::Forward {
                target,
                text,
                copy,
                bare,
                how,
            } if self.dialogs.available(target)
                && self.dialogs.writable(target)
                && !self.dialogs.rights(target).direct
                && !self.dialogs.items.get(&chat).is_none_or(|d| d.protected)
                && text.encode_utf16().count() <= 4096
                && !text.contains('\0')
                && ids
                    .iter()
                    .all(|id| known(id).map_or_else(|| self.shelf.has_photo(chat, *id), sent)) =>
            {
                if !text.trim().is_empty() {
                    requests.push(json!({"@type":"sendMessage","chat_id":target,"options":how.options(),
                        "input_message_content":{"@type":"inputMessageText","text":{"@type":"formattedText","text":text}}}));
                }
                requests.push(json!({"@type":"forwardMessages","from_chat_id":chat,"chat_id":target,"message_ids":ids,
                    "options":how.options(),"send_copy":copy,"remove_caption":copy && bare}));
            }
            _ => {
                let _ = reply.send(Err("invalid"));
                return;
            }
        }
        self.serial += 1;
        self.pending.insert(self.serial, reply);
        if let Some(q) = requests.last_mut() {
            q["@extra"] = json!({"action":self.serial});
        }
        requests.into_iter().for_each(&mut send);
    }
    pub(super) fn planned(&self, chat: i64, id: i64, action: Planned) -> Option<Value> {
        self.dialogs.items.get(&chat)?;
        Some(match action {
            Planned::Delete => {
                json!({"@type":"deleteMessages","chat_id":chat,"message_ids":[id],"revoke":true})
            }
            Planned::At { at } if at == -1 || at > 0 => {
                json!({"@type":"editMessageSchedulingState","chat_id":chat,"message_id":id,"scheduling_state":later(at, 0)})
            }
            Planned::Now => {
                json!({"@type":"editMessageSchedulingState","chat_id":chat,"message_id":id,"scheduling_state":null})
            }
            _ => return None,
        })
    }
    // Everything that waits in one chat, the nearest first.
    pub(super) fn waiting(&mut self, chat: i64, v: &Value) -> Option<Query> {
        if kind(v) != "messages" {
            return None;
        }
        let mut rows: Vec<(i64, i64, Message)> = vec![];
        for m in list(&v["messages"]) {
            let mut message = self.build(m, chat, false, self.access(chat, m));
            message.attachment = message.attachment.map(|a| self.shelf.put(a));
            message.link = self.shelf.link(&m["content"]);
            let at = match kind(&m["scheduling_state"]) {
                "messageSchedulingStateSendAtDate" => num(&m["scheduling_state"]["send_date"]),
                _ => -1,
            };
            let every = num(&m["scheduling_state"]["repeat_period"]);
            rows.push((at, every, message));
        }
        rows.sort_by_key(|(at, _, m)| (*at, m.id));
        self.dirty = true;
        Some(Query::Ready(
            rows.into_iter()
                .map(|(at, every, message)| json!({"at":at,"every":every,"message":message}))
                .collect(),
        ))
    }
    // An unfinished message that all devices of the user see.
    pub(super) fn draft(
        &self,
        chat: i64,
        thread: Option<i64>,
        text: &str,
        entities: Vec<Value>,
        answer: Option<Answer>,
    ) -> Option<Value> {
        self.dialogs.items.get(&chat)?;
        if text.encode_utf16().count() > 4096 {
            return None;
        }
        let formatted = format::formatted(text, entities)?;
        let draft = (!text.trim().is_empty() || answer.is_some()).then(|| {
            json!({"@type":"draftMessage","content":{"@type":"draftMessageContentText","text":formatted},
                "reply_to":answer.map(|a| a.to(None))})
        });
        Some(
            json!({"@type":"setChatDraftMessage","chat_id":chat,"topic_id":thread.map(|id|json!({"@type":"messageTopicThread","message_thread_id":id})),"draft_message":draft}),
        )
    }
}

#[test]
fn albums_hold_ten_and_do_not_mix_files_with_photos() {
    let c = |k: &str| json!({ "@type": k });
    let mut all = vec![c("inputMessagePhoto"); 11];
    all.push(c("inputMessageVideo"));
    all.push(c("inputMessageDocument"));
    all.push(c("inputMessageDocument"));
    let sizes = |g: Vec<Vec<Value>>| g.iter().map(Vec::len).collect::<Vec<_>>();
    assert_eq!(sizes(albums(all.clone(), false)), [10, 2, 2]);
    assert_eq!(albums(all, true).len(), 14);
}
