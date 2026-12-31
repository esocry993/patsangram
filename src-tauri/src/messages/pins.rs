use super::*;

// Enough to fill the window that shows a chat without opening it.
const SCREEN: usize = 25;

impl Model {
    pub(super) fn pins(&self, v: &Value) -> Vec<Value> {
        list(&v["messages"])
            .iter()
            .map(|m| json!({"id":m["id"],"text":body(&m["content"]),"mini":self.seen(m)}))
            .collect()
    }
}
// TDLib may answer with only what it already has, so a short answer is continued.
pub(super) fn history(chat: i64, from: i64, rows: Vec<Value>) -> Query {
    Query::Ask(
        json!({"@type":"getChatHistory","chat_id":chat,"from_message_id":from,"offset":0,"limit":if from == 0 {40} else {100},"only_local":false}),
        Step::Peek(chat, rows),
    )
}
impl Model {
    pub(super) fn pinned(&self, from: i64) -> Value {
        json!({"@type":"searchChatMessages","chat_id":self.thread.chat,"query":"","from_message_id":from,"offset":0,"limit":100,
            "filter":{"@type":"searchMessagesFilterPinned"},"@extra":{"pins":self.generation,"from":from}})
    }
    pub(super) fn peeked(&mut self, chat: i64, mut rows: Vec<Value>, v: &Value) -> Option<Query> {
        if kind(v) != "messages" {
            return None;
        }
        let more = list(&v["messages"]);
        rows.extend(more.iter().cloned());
        let last = rows.last().map_or(0, |m| num(&m["id"]));
        if !more.is_empty() && rows.len() < SCREEN {
            return Some(history(chat, last, rows));
        }
        let mut messages = vec![];
        for m in rows
            .iter()
            .rev()
            .filter(|m| m["scheduling_state"].is_null())
        {
            let mut message = self.build(m, chat, false, self.access(chat, m));
            message.link = self.shelf.link(&m["content"]);
            // The files belong to no open chat, so they are kept on the shelf.
            message.attachment = message.attachment.map(|a| self.shelf.put(a));
            messages.push(message);
        }
        let secret = self.dialogs.secret(chat)
            || messages
                .iter()
                .any(|m| m.attachment.as_ref().is_some_and(|a| a.locked));
        self.dirty = true;
        Some(Query::Ready(
            json!({"messages":messages,"next":if more.is_empty() {0} else {last},"secret":secret}),
        ))
    }
}

#[test]
fn a_protected_chat_hides_the_window() {
    let mut m = Model::default();
    for (id, protected) in [(1, false), (2, true)] {
        m.dialogs
            .update(&json!({"@type":"updateNewChat","chat":{"id":id,"title":"A","positions":[],"has_protected_content":protected}}));
        m.thread.chat = id;
        assert_eq!(m.snapshot(1).secret, protected);
        let page = json!({"@type":"messages","messages":[]});
        let Some(Query::Ready(shown)) = m.peeked(id, vec![], &page) else {
            panic!()
        };
        assert_eq!(shown["secret"], protected);
    }
    // The author may forbid it while the chat is open.
    m.thread.chat = 1;
    m.dialogs.update(
        &json!({"@type":"updateChatHasProtectedContent","chat_id":1,"has_protected_content":true}),
    );
    assert!(m.snapshot(1).secret);
    m.thread.chat = 0;
    assert!(!m.snapshot(1).secret);
}
#[test]
fn a_chat_is_looked_at_without_reading_it() {
    let mut m = Model::default();
    let photo = |id: i64| {
        json!({"@type":"message","id":id,"chat_id":2,"can_be_saved":true,"date":id,
        "content":{"@type":"messagePhoto","photo":{"sizes":[{"width":9,"height":9,"photo":{"id":id+1000,"size":10}}]}}})
    };
    m.dialogs.update(
        &json!({"@type":"updateNewChat","chat":{"id":2,"title":"B","has_protected_content":false,
        "positions":[{"list":{"@type":"chatListArchive"},"order":"8"}]}}),
    );
    let mut sent = vec![];
    let (answer, mut result) = oneshot::channel();
    let request = Inspect::Peek {
        chat: 2,
        from: 0,
        ticket: 1,
    };
    m.command(
        (Command::Inspect { request, answer }, oneshot::channel().0),
        |q| sent.push(q),
    );
    // The first answer is only the message known from the list.
    let reply = |q: &Value, ids: Vec<i64>| json!({"@type":"messages","messages":ids.into_iter().map(photo).collect::<Vec<_>>(),"@extra":q["@extra"]});
    let first = sent[0].clone();
    m.event(&reply(&first, vec![90]), |q| sent.push(q));
    assert_eq!(sent[1]["from_message_id"], 90);
    let second = sent[1].clone();
    m.event(&reply(&second, (50..90).rev().collect()), |q| sent.push(q));
    let v = result.try_recv().unwrap().unwrap();
    let rows = list(&v["messages"]);
    assert_eq!((rows.len(), num(&v["next"])), (41, 50));
    assert_eq!((num(&rows[0]["id"]), num(&rows[40]["id"])), (50, 90));
    // The files can be loaded by their keys, and no request opens or reads the chat.
    let key = string(&rows[40]["attachment"]["key"]);
    assert!(m.shelf.items.contains_key(key));
    assert!(sent.iter().all(|q| q["@type"] == "getChatHistory") && m.active() == 0);
}
#[test]
fn pinned_messages_follow_the_open_chat() {
    let mut m = Model::default();
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":2,"title":"B","positions":[{"list":{"@type":"chatListMain"},"order":"8"}]}}));
    let mut sent = vec![];
    m.command((Command::Open { chat: 2 }, oneshot::channel().0), |q| {
        sent.push(q)
    });
    let ask = sent
        .iter()
        .find(|q| q["@type"] == "searchChatMessages")
        .unwrap()
        .clone();
    let text = |id: i64, t: &str| json!({"id":id,"chat_id":2,"content":{"@type":"messageText","text":{"text":t}}});
    m.event(&json!({"@type":"foundChatMessages","messages":[text(9,"Новое"),text(4,"Старое")],"@extra":ask["@extra"]}), |_| {});
    let shown = |m: &Model| {
        m.thread
            .pins
            .iter()
            .map(|p| num(&p["id"]))
            .collect::<Vec<_>>()
    };
    assert_eq!(shown(&m), [9, 4]);
    // An answer for a chat that was left does not come here.
    m.event(
        &json!({"@type":"foundChatMessages","messages":[],"@extra":{"pins":0}}),
        |_| {},
    );
    m.event(&json!({"@type":"updateDeleteMessages","chat_id":2,"message_ids":[9],"is_permanent":true,"from_cache":false}), |_| {});
    assert_eq!(shown(&m), [4]);
    // Another part of the same chat is opened: the line stays until the new answer.
    let mut more = vec![];
    m.command(
        (Command::Jump { chat: 2, id: 4 }, oneshot::channel().0),
        |q| more.push(q),
    );
    assert_eq!(shown(&m), [4]);
    let ask = more.iter().find(|q| q["@type"] == "searchChatMessages");
    let ask = ask.unwrap().clone();
    let mut next = vec![];
    m.event(&json!({"@type":"foundChatMessages","next_from_message_id":3,"messages":[text(9,"Новое"),text(4,"Старое")],"@extra":ask["@extra"]}), |q| next.push(q));
    let page = &next[0];
    assert_eq!(page["from_message_id"], 3);
    m.event(&json!({"@type":"foundChatMessages","next_from_message_id":0,"messages":[text(2,"Самое старое")],"@extra":page["@extra"]}), |_| panic!());
    assert_eq!(shown(&m), [9, 4, 2]);
    let mut again = vec![];
    m.event(
        &json!({"@type":"updateMessageIsPinned","chat_id":2,"message_id":4,"is_pinned":false}),
        |q| again.push(q),
    );
    assert_eq!(again[0]["@type"], "searchChatMessages");
}
#[test]
fn requests_of_the_interface_are_understood() {
    for v in [
        json!({"kind":"stowed"}),
        json!({"kind":"act","chat":1,"id":2,"action":{"kind":"pin","on":true,"both":false}}),
        json!({"kind":"dialog","chat":1,"action":{"kind":"archive","on":true}}),
    ] {
        assert!(serde_json::from_value::<Command>(v).is_ok());
    }
    for v in [
        json!({"kind":"peek","chat":1,"from":0,"ticket":1}),
        json!({"kind":"thumb","chat":1}),
    ] {
        assert!(serde_json::from_value::<Inspect>(v).is_ok());
    }
    let mut m = Model::default();
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":2,"title":"B","positions":[{"list":{"@type":"chatListArchive"},"order":"8"}]}}));
    let mut ask = |action| m.request(Command::Dialog { chat: 2, action }).unwrap();
    let back = ask(DialogAction::Archive { on: false });
    assert_eq!(back["@type"], "addChatToList");
    assert_eq!(back["chat_list"]["@type"], "chatListMain");
    // A chat is pinned in the list where it is.
    let pin = ask(DialogAction::Pin {
        on: true,
        folder: None,
    });
    assert_eq!(pin["chat_list"]["@type"], "chatListArchive");
}
