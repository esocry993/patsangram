use crate::{accounts::Mine, dialogs::*, messages::Command};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::oneshot;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub chat: Option<i64>,
    pub text: String,
    pub offset: String,
    // A mark in the saved messages: with it the words may be missing.
    #[serde(default)]
    pub tag: Option<Tag>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tag {
    emoji: String,
    custom: Option<String>,
}
#[derive(Serialize)]
pub struct Hit {
    pub chat: i64,
    pub id: i64,
    title: String,
    date: i64,
    text: String,
}
#[derive(Serialize)]
pub struct Results {
    pub hits: Vec<Hit>,
    pub next: String,
}
pub type Answer = oneshot::Sender<Result<Results, &'static str>>;
impl Query {
    pub fn build(&self, serial: u64, dialogs: &Dialogs) -> Option<Value> {
        let query = self.text.trim();
        if query.is_empty() && self.tag.is_none() || query.len() > 1024 || self.offset.len() > 4096
        {
            return None;
        }
        let mut q = if let Some(chat) = self.chat {
            dialogs.items.get(&chat)?;
            let from = if self.offset.is_empty() {
                0
            } else {
                self.offset.parse::<i64>().ok()?
            };
            if let Some(tag) = &self.tag {
                if chat != dialogs.me() {
                    return None;
                }
                let tag =
                    crate::messages::actions::reaction_type(&tag.emoji, tag.custom.as_deref())?;
                return Some(
                    json!({"@type":"searchSavedMessages","saved_messages_topic_id":0,"tag":tag,"query":query,
                    "from_message_id":from,"offset":0,"limit":30,"@extra":{"search":serial}}),
                );
            }
            json!({"@type":"searchChatMessages","chat_id":chat,"query":query,"from_message_id":from,"offset":0,"limit":30})
        } else {
            json!({"@type":"searchMessages","query":query,"offset":self.offset,"limit":30})
        };
        q["@extra"] = json!({"search":serial});
        Some(q)
    }
}
pub fn parse(v: &Value, dialogs: &Dialogs) -> Result<Results, &'static str> {
    let next = match kind(v) {
        "foundChatMessages" => {
            let n = num(&v["next_from_message_id"]);
            if n > 0 {
                n.to_string()
            } else {
                String::new()
            }
        }
        "foundMessages" => string(&v["next_offset"]).to_owned(),
        _ if v["code"] == 429 => return Err("limit"),
        _ => return Err("search"),
    };
    let hits = list(&v["messages"])
        .iter()
        .filter_map(|m| {
            let chat = num(&m["chat_id"]);
            let d = dialogs.items.get(&chat)?;
            let id = num(&m["id"]);
            if id <= 0 || !m["self_destruct_type"].is_null() || m["content"]["is_secret"] == true {
                return None;
            }
            Some(Hit {
                chat,
                id,
                title: d.title.clone(),
                date: num(&m["date"]),
                text: body(&m["content"]),
            })
        })
        .collect();
    Ok(Results { hits, next })
}

#[tauri::command]
pub async fn find_messages(service: Mine, query: Query) -> Result<Results, &'static str> {
    let (answer, result) = oneshot::channel();
    let (tx, ack) = oneshot::channel();
    service
        .commands
        .send((Command::Search { query, answer }, tx))
        .await
        .map_err(|_| "closed")?;
    crate::telegram::nudge();
    ack.await.map_err(|_| "closed")??;
    result.await.map_err(|_| "closed")?
}

#[test]
fn search_cursors_and_visibility() {
    let mut d = Dialogs::default();
    d.items.insert(11, Dialog::default());
    let mut q = Query {
        chat: Some(11),
        text: "  hi  ".into(),
        offset: "145".into(),
        tag: None,
    };
    let req = q.build(1, &d).unwrap();
    assert_eq!(req["from_message_id"], 145);
    assert_eq!(req["query"], "hi");
    q.chat = None;
    q.offset = "a/b".into();
    assert_eq!(q.build(2, &d).unwrap()["offset"], "a/b");
    let page = parse(
        &json!({"@type":"foundChatMessages","next_from_message_id":123,
    "messages":[{"id":5,"chat_id":11},{"id":6,"chat_id":12}]}),
        &d,
    )
    .unwrap();
    assert_eq!(page.next, "123");
    assert_eq!(page.hits.len(), 1);
    assert!(parse(&json!({"@type":"error"}), &d).is_err())
}
