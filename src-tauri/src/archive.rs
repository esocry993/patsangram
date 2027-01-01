use crate::{accounts::Mine, dialogs::*, messages::Command, session::dpapi};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{sqlite::SqliteConnectOptions, Connection, Row, SqliteConnection};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicI64, Ordering},
        mpsc, Arc,
    },
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::oneshot;
use zeroize::Zeroizing;
#[cfg(test)]
mod tests;

// The sender of the own messages in the saved copies, the same in every language.
const OWN: &str = "Вы"; // data

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    List {
        chat: Option<i64>,
        before: Option<i64>,
        view: View,
    },
    // One record, with its file.
    Forget {
        chat: i64,
        id: i64,
    },
    Toggle {
        enabled: bool,
    },
    // The largest attachment to keep in bytes, 0 keeps none.
    Media {
        limit: i64,
    },
    Info,
    Clear {
        chat: Option<i64>,
    },
    History {
        chat: i64,
        id: i64,
        before: Option<i64>,
    },
}
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum View {
    Deleted,
    // A later deletion does not hide earlier edits.
    Edited,
    All,
}
#[derive(Serialize, Default)]
pub struct Page {
    enabled: bool,
    failed: bool,
    limit: i64,
    count: i64,
    bytes: u64,
    rows: Vec<Entry>,
}
#[derive(Serialize)]
struct Entry {
    chat: i64,
    id: i64,
    seq: i64,
    sent: i64,
    received: i64,
    deleted: Option<i64>,
    captured: i64,
    count: i64,
    content: Content,
}
#[derive(Serialize, Deserialize, Default)]
struct Content {
    title: String,
    sender: String,
    text: String,
    // The message as TDLib sent it, to show a deleted one the same way as before.
    #[serde(default, skip_serializing_if = "Value::is_null")]
    raw: Value,
}
pub struct KeptRow {
    pub id: i64,
    pub deleted: i64,
    pub raw: Value,
    pub file: Option<PathBuf>,
}
pub struct Kept {
    pub chat: i64,
    pub rows: Vec<KeptRow>,
}
pub type Answer = oneshot::Sender<Result<Page, &'static str>>;
enum Job {
    Record {
        chat: i64,
        id: i64,
        sent: i64,
        time: i64,
        content: Content,
    },
    Change {
        chat: i64,
        id: i64,
        time: i64,
        text: String,
        content: Value,
    },
    Delete {
        chat: i64,
        ids: Vec<i64>,
        time: i64,
        permanent: bool,
    },
    Forget(i64, Option<i64>),
    Keep {
        chat: i64,
        id: i64,
        path: PathBuf,
    },
    // Messages recorded in a range that the server no longer returns.
    Compare {
        chat: i64,
        from: i64,
        to: i64,
        present: Vec<i64>,
        time: i64,
    },
    Load {
        chat: i64,
        from: i64,
        to: i64,
    },
    Query(Request, Answer),
}
pub struct Archive {
    tx: Option<mpsc::SyncSender<Job>>,
    kept: mpsc::Receiver<Kept>,
    // Negative while saving is off, otherwise the attachment limit.
    limit: Arc<AtomicI64>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Drop for Archive {
    fn drop(&mut self) {
        self.tx.take();
        if let Some(h) = self.worker.take() {
            let _ = h.join();
        }
    }
}
impl Archive {
    pub fn start(dir: PathBuf, account: i64) -> Self {
        let (tx, rx) = mpsc::sync_channel(512);
        let (found, kept) = mpsc::channel();
        let limit = Arc::new(AtomicI64::new(-1));
        let shared = limit.clone();
        let worker = thread::spawn(move || {
            let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            else {
                return;
            };
            rt.block_on(async move {
                let opts = SqliteConnectOptions::new()
                    .filename(dir.join(format!("archive-{account}.sqlite")))
                    .create_if_missing(true)
                    .foreign_keys(true)
                    .pragma("secure_delete", "ON")
                    .pragma("temp_store", "MEMORY");
                let files = dir.join("saved").join(account.to_string());
                let Ok(mut db) = Store::open(opts, files).await else {
                    return;
                };
                db.sweep().await;
                loop {
                    shared.store(if db.enabled { db.limit } else { -1 }, Ordering::Release);
                    let Ok(job) = rx.recv() else { break };
                    match job {
                        Job::Load { chat, from, to } if db.enabled => {
                            if let Ok(rows) = db.load(chat, from, to).await {
                                if !rows.is_empty() {
                                    let _ = found.send(Kept { chat, rows });
                                }
                            }
                        }
                        Job::Query(req, answer) => {
                            let page = db.request(req).await.map_err(|_| "storage");
                            let _ = answer.send(page);
                        }
                        other => {
                            if db.apply(other).await.is_err() {
                                db.failed = true;
                            }
                        }
                    }
                }
                let _ = db.conn.close().await;
            })
        });
        Archive {
            tx: Some(tx),
            kept,
            limit,
            worker: Some(worker),
        }
    }
    fn push(&self, job: Job) {
        let _ = self.tx.as_ref().unwrap().send(job);
    }
    pub fn query(&self, req: Request, answer: Answer) {
        self.push(Job::Query(req, answer))
    }
    pub fn enabled(&self) -> bool {
        self.limit.load(Ordering::Acquire) >= 0
    }
    pub fn next(&self) -> Option<Kept> {
        self.kept.try_recv().ok()
    }
    pub fn load(&self, chat: i64, from: i64, to: i64) {
        self.push(Job::Load { chat, from, to })
    }
    pub fn compare(&self, chat: i64, from: i64, to: i64, present: Vec<i64>) {
        self.push(Job::Compare {
            chat,
            from,
            to,
            present,
            time: now(),
        })
    }
    pub fn forget(&self, chat: i64, id: i64) {
        self.push(Job::Forget(chat, Some(id)))
    }
    pub fn forget_chat(&self, chat: i64) {
        self.push(Job::Forget(chat, None))
    }
    // TDLib removes the local file together with a deleted message, so link it in advance.
    pub fn keep(&self, chat: i64, id: i64, file: &Value) {
        let path = string(&file["local"]["path"]);
        if self.limit.load(Ordering::Acquire) > 0
            && file["local"]["is_downloading_completed"] == true
            && !path.is_empty()
        {
            self.push(Job::Keep {
                chat,
                id,
                path: path.into(),
            })
        }
    }
    // The attachment of a new message that has to be fetched before it can be deleted.
    pub fn wanted(&self, m: &Value, dialogs: &Dialogs) -> Option<Value> {
        let limit = self.limit.load(Ordering::Acquire);
        let d = dialogs.items.get(&num(&m["chat_id"]))?;
        if limit <= 0 || d.channel || !recordable(m, d) {
            return None;
        }
        let file = crate::downloads::file(&m["content"])?;
        let size = num(&file["size"]).max(num(&file["expected_size"]));
        if num(&file["id"]) <= 0 || size > limit {
            return None;
        }
        Some(
            json!({"@type":"downloadFile","file_id":file["id"],"priority":2,"synchronous":true,
            "@extra":{"keep":m["id"],"chat":m["chat_id"]}}),
        )
    }
    pub fn observe(&self, v: &Value, dialogs: &Dialogs) {
        let time = now();
        let chat = num(&v["chat_id"]);
        let id = num(&v["message_id"]);
        let record = |m: &Value| {
            if let Some(job) = capture(m, dialogs, time) {
                self.push(job)
            }
        };
        match kind(v) {
            "updateNewMessage" | "updateMessageSendSucceeded" => record(&v["message"]),
            "messages"
                if ["page", "warm", "next"]
                    .iter()
                    .any(|key| v["@extra"][*key].is_number()) =>
            {
                for m in list(&v["messages"]) {
                    record(m)
                }
            }
            "updateNewChat" => {
                let c = &v["chat"];
                if c["has_protected_content"] == true || num(&c["message_auto_delete_time"]) > 0 {
                    self.push(Job::Forget(num(&c["id"]), None))
                } else {
                    record(&c["last_message"])
                }
            }
            "updateChatLastMessage" => record(&v["last_message"]),
            "updateChatHasProtectedContent" if v["has_protected_content"] == true => {
                self.push(Job::Forget(chat, None))
            }
            "updateChatMessageAutoDeleteTime" if num(&v["message_auto_delete_time"]) > 0 => {
                self.push(Job::Forget(chat, None))
            }
            "updateDeleteMessages" if v["from_cache"] == false => self.push(Job::Delete {
                chat,
                ids: list(&v["message_ids"]).iter().map(num).collect(),
                time,
                permanent: v["is_permanent"] == true,
            }),
            "updateMessageContent"
                if dialogs
                    .items
                    .get(&chat)
                    .is_some_and(|d| !d.protected && d.ttl == 0) =>
            {
                let c = &v["new_content"];
                if expired(kind(c)) || c["is_secret"] == true {
                    // Never replace a one-time placeholder with its content.
                } else if supported(c) {
                    self.push(Job::Change {
                        chat,
                        id,
                        time,
                        text: archive_text(c),
                        content: slim(c),
                    })
                } else {
                    self.push(Job::Forget(chat, Some(id)))
                }
            }
            _ => {}
        }
    }
}
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
// Previews are for loading, a saved file does not need them.
fn slim(c: &Value) -> Value {
    let mut c = c.clone();
    fn prune(v: &mut Value) {
        match v {
            Value::Object(o) => {
                o.retain(|k, _| {
                    !matches!(
                        k.as_str(),
                        "link_preview" | "speech_recognition_result" | "outline"
                    )
                });
                o.values_mut().for_each(prune)
            }
            Value::Array(a) => a.iter_mut().for_each(prune),
            _ => {}
        }
    }
    prune(&mut c);
    c
}
fn supported(c: &Value) -> bool {
    matches!(
        kind(c),
        "messageText"
            | "messagePhoto"
            | "messageVideo"
            | "messageAudio"
            | "messageDocument"
            | "messageAnimation"
            | "messageVoiceNote"
            | "messageVideoNote"
            | "messageSticker"
            | "messageAnimatedEmoji"
            | "messagePoll"
            | "messageLocation"
            | "messageVenue"
            | "messageContact"
            | "messageDice"
            | "messageCall"
    )
}
// Protected and disappearing messages are never saved.
pub fn recordable(m: &Value, d: &Dialog) -> bool {
    !(d.protected
        || d.ttl != 0
        || m["can_be_saved"] != true
        || !m["self_destruct_type"].is_null()
        || m["self_destruct_in"].as_f64().unwrap_or_default() != 0.0
        || m["auto_delete_in"].as_f64().unwrap_or_default() != 0.0
        || !m["ephemeral_content"].is_null()
        || num(&m["ephemeral_message_id"]) != 0
        || !m["restriction_info"].is_null()
        || m["content"]["is_secret"] == true
        || !supported(&m["content"]))
}
// Of a message that is shown once only the fact is kept: no picture, no words.
pub fn keepable(m: &Value, d: &Dialog) -> bool {
    recordable(m, d) || (!d.protected && d.ttl == 0 && once(m).is_some())
}
fn archive_text(c: &Value) -> String {
    let label = body(c);
    let caption = string(&c["caption"]["text"]);
    if kind(c) == "messageAudio" && !caption.is_empty() {
        format!("{label} · {caption}")
    } else {
        label
    }
}
fn capture(m: &Value, dialogs: &Dialogs, time: i64) -> Option<Job> {
    let chat = num(&m["chat_id"]);
    let id = num(&m["id"]);
    let d = dialogs.items.get(&chat)?;
    if id <= 0 || !m["sending_state"].is_null() || !m["scheduling_state"].is_null() {
        return None;
    }
    if !keepable(m, d) {
        return Some(Job::Forget(chat, Some(id)));
    }
    let hidden = once(m);
    let content = hidden.as_ref().unwrap_or(&m["content"]);
    let name = dialogs.name(&m["sender_id"]);
    let sender = if m["is_outgoing"] == true && m["sender_id"]["chat_id"].is_null() {
        OWN.into()
    } else if name.is_empty() {
        d.title.clone()
    } else {
        name
    };
    Some(Job::Record {
        chat,
        id,
        sent: num(&m["date"]),
        time,
        content: Content {
            title: d.title.clone(),
            sender,
            text: archive_text(content),
            raw: json!({"id":id,"chat_id":chat,"date":m["date"],"edit_date":m["edit_date"],
                "topic_id":m["topic_id"],"media_album_id":m["media_album_id"],"is_outgoing":m["is_outgoing"],"sender_id":m["sender_id"],"reply_to":m["reply_to"],
                "forward_info":m["forward_info"],"content":slim(content)}),
        },
    })
}

// What a person wrote in a message. The label of a picture or a track is made by this
// program and may be another one in the next version, that is not a change of the message.
fn words(c: &Content) -> Option<String> {
    let raw = &c.raw["content"];
    match kind(raw) {
        // Saved by the first version of the program, only with the label.
        "" => None,
        "messageText" => Some(string(&raw["text"]["text"]).into()),
        "messageAnimatedEmoji" => Some(string(&raw["emoji"]).into()),
        "messagePoll" => {
            let poll = &raw["poll"];
            let options = list(&poll["options"])
                .iter()
                .map(|o| string(&o["text"]["text"]));
            let question = string(&poll["question"]["text"]);
            Some(
                [question]
                    .into_iter()
                    .chain(options)
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
        }
        _ => Some(string(&raw["caption"]["text"]).into()),
    }
}
fn same(a: &Content, b: &Content) -> bool {
    match (words(a), words(b)) {
        (Some(a), Some(b)) => a == b,
        // Only the first version knew nothing but the text: labels were short words then.
        _ => {
            a.text == b.text
                || [a, b].iter().any(|c| {
                    let k = kind(&c.raw["content"]);
                    !k.is_empty() && k != "messageText"
                })
        }
    }
}

type DbResult<T> = Result<T, sqlx::Error>;
fn invalid() -> sqlx::Error {
    sqlx::Error::Protocol("archive data unavailable".into())
}
fn seal(content: &Content) -> DbResult<Vec<u8>> {
    let mut clear = Zeroizing::new(serde_json::to_vec(content).map_err(|_| invalid())?);
    Ok(dpapi(&mut clear, true).map_err(|_| invalid())?.to_vec())
}
fn open_content(mut bytes: Vec<u8>) -> DbResult<Content> {
    let clear = dpapi(&mut bytes, false).map_err(|_| invalid())?;
    serde_json::from_slice(&clear).map_err(|_| invalid())
}
struct Store {
    conn: SqliteConnection,
    files: PathBuf,
    enabled: bool,
    limit: i64,
    failed: bool,
}
impl Store {
    async fn open(opts: SqliteConnectOptions, files: PathBuf) -> DbResult<Self> {
        let mut conn = SqliteConnection::connect_with(&opts).await?;
        let version = sqlx::query_scalar::<_, i64>("PRAGMA user_version")
            .fetch_one(&mut conn)
            .await?;
        let steps = [
            include_str!("../migrations/001_archive.sql"),
            include_str!("../migrations/002_kept.sql"),
        ];
        let done = usize::try_from(version).map_err(|_| invalid())?;
        for step in steps.get(done..).ok_or_else(invalid)? {
            sqlx::raw_sql(*step).execute(&mut conn).await?;
        }
        let (enabled, limit) = sqlx::query_as("SELECT enabled,media FROM settings WHERE id=1")
            .fetch_one(&mut conn)
            .await?;
        Ok(Self {
            conn,
            files,
            enabled,
            limit,
            failed: false,
        })
    }
    // Files left behind by an interrupted cleanup.
    async fn sweep(&mut self) {
        let Ok(known) = sqlx::query_scalar::<_, String>("SELECT name FROM files")
            .fetch_all(&mut self.conn)
            .await
        else {
            return;
        };
        let known: std::collections::HashSet<_> = known.into_iter().collect();
        for f in std::fs::read_dir(&self.files)
            .into_iter()
            .flatten()
            .flatten()
        {
            if !f.file_name().to_str().is_some_and(|n| known.contains(n)) {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    async fn erase(&mut self, chat: Option<i64>, id: Option<i64>) -> DbResult<()> {
        let names: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM files WHERE (?1 IS NULL OR chat=?1) AND (?2 IS NULL OR mid=?2)",
        )
        .bind(chat)
        .bind(id)
        .fetch_all(&mut self.conn)
        .await?;
        sqlx::query(
            "DELETE FROM messages WHERE (?1 IS NULL OR chat=?1) AND (?2 IS NULL OR mid=?2)",
        )
        .bind(chat)
        .bind(id)
        .execute(&mut self.conn)
        .await?;
        for name in names {
            let _ = std::fs::remove_file(self.files.join(name));
        }
        Ok(())
    }
    async fn keep(&mut self, chat: i64, id: i64, path: &Path) -> DbResult<()> {
        let missing = sqlx::query_scalar::<_, i64>(
            "SELECT 1 FROM messages m WHERE chat=?1 AND mid=?2
            AND NOT EXISTS(SELECT 1 FROM files f WHERE f.chat=?1 AND f.mid=?2)",
        )
        .bind(chat)
        .bind(id)
        .fetch_optional(&mut self.conn)
        .await?;
        let size = path.metadata().map(|m| m.len()).unwrap_or_default() as i64;
        if missing.is_none() || size == 0 || size > self.limit {
            return Ok(());
        }
        let name = format!("{:032x}", getrandom::u64().map_err(|_| invalid())? as u128);
        std::fs::create_dir_all(&self.files)?;
        let target = self.files.join(&name);
        // A link costs no space. The user's own file must not be shared, so copy that one.
        let path = &path.canonicalize()?;
        let profile = self.files.ancestors().nth(2).unwrap_or(&self.files);
        let inside = path.starts_with(profile.canonicalize()?);
        if !(inside && std::fs::hard_link(path, &target).is_ok()) {
            std::fs::copy(path, &target)?;
        }
        sqlx::query("INSERT INTO files(chat,mid,name) VALUES(?,?,?)")
            .bind(chat)
            .bind(id)
            .bind(name)
            .execute(&mut self.conn)
            .await?;
        Ok(())
    }
    async fn load(&mut self, chat: i64, from: i64, to: i64) -> DbResult<Vec<KeptRow>> {
        let rows = sqlx::query(
            "SELECT m.mid,m.deleted,v.sealed,f.name,m.sent FROM messages m
            JOIN versions v ON v.seq=m.last_version
            LEFT JOIN files f ON f.chat=m.chat AND f.mid=m.mid
            WHERE m.chat=? AND m.deleted IS NOT NULL AND m.mid BETWEEN ? AND ?
            ORDER BY m.mid DESC LIMIT 500",
        )
        .bind(chat)
        .bind(from)
        .bind(to)
        .fetch_all(&mut self.conn)
        .await?;
        let mut result = vec![];
        for row in rows {
            let Ok(content) = open_content(row.try_get(2)?) else {
                continue;
            };
            let id = row.try_get(0)?;
            let raw = if content.raw.is_null() {
                // Saved by the first version of the archive, which kept only the text.
                json!({"id":id,"chat_id":chat,"date":row.try_get::<i64, _>(4)?,"is_outgoing":content.sender==OWN,
                    "content":{"@type":"messageText","text":{"text":content.text}}})
            } else {
                content.raw
            };
            result.push(KeptRow {
                id,
                deleted: row.try_get(1)?,
                raw,
                file: row
                    .try_get::<Option<String>, _>(3)?
                    .map(|n| self.files.join(n)),
            });
        }
        Ok(result)
    }
    async fn apply(&mut self, job: Job) -> DbResult<()> {
        match job {
            Job::Forget(chat, id) => self.erase(Some(chat), id).await?,
            Job::Keep { chat, id, path } if self.enabled => self.keep(chat, id, &path).await?,
            Job::Compare {
                chat,
                from,
                to,
                present,
                time,
            } if self.enabled => {
                let known: Vec<i64> = sqlx::query_scalar(
                    "SELECT mid FROM messages WHERE chat=? AND deleted IS NULL AND mid BETWEEN ? AND ?",
                )
                .bind(chat)
                .bind(from)
                .bind(to)
                .fetch_all(&mut self.conn)
                .await?;
                for id in known.into_iter().filter(|id| !present.contains(id)) {
                    sqlx::query("UPDATE messages SET deleted=? WHERE chat=? AND mid=?")
                        .bind(time)
                        .bind(chat)
                        .bind(id)
                        .execute(&mut self.conn)
                        .await?;
                }
            }
            Job::Delete {
                chat,
                ids,
                time,
                permanent,
            } => {
                if !self.enabled && permanent {
                    return Ok(());
                }
                let mut tx = self.conn.begin().await?;
                for id in ids {
                    if permanent {
                        sqlx::query("UPDATE messages SET deleted=COALESCE(deleted,?) WHERE chat=? AND mid=?").bind(time).bind(chat).bind(id).execute(&mut *tx).await?;
                    } else {
                        sqlx::query(
                            "DELETE FROM messages WHERE chat=? AND mid=? AND deleted IS NULL",
                        )
                        .bind(chat)
                        .bind(id)
                        .execute(&mut *tx)
                        .await?;
                    }
                }
                tx.commit().await?;
            }
            Job::Record {
                chat,
                id,
                sent,
                time,
                content,
            } if self.enabled => self.save(chat, id, time, Some(sent), content).await?,
            Job::Change {
                chat,
                id,
                time,
                text,
                content,
            } if self.enabled => {
                self.save(
                    chat,
                    id,
                    time,
                    None,
                    Content {
                        text,
                        raw: json!({"content":content}),
                        ..Default::default()
                    },
                )
                .await?
            }
            _ => {}
        }
        Ok(())
    }
    async fn save(
        &mut self,
        chat: i64,
        id: i64,
        time: i64,
        sent: Option<i64>,
        mut content: Content,
    ) -> DbResult<()> {
        let prior=sqlx::query("SELECT m.deleted,v.sealed FROM messages m JOIN versions v ON m.last_version=v.seq WHERE m.chat=? AND m.mid=?").bind(chat).bind(id).fetch_optional(&mut self.conn).await?;
        if let Some(row) = prior {
            if row.try_get::<Option<i64>, _>(0)?.is_some() {
                return Ok(());
            }
            let previous = open_content(row.try_get(1)?)?;
            // A bare content update has no privacy flags from the enclosing message.
            // A one-time message can only ever have the original, empty marker.
            if expired(kind(&previous.raw["content"])) {
                return Ok(());
            }
            if expired(kind(&content.raw["content"])) {
                self.erase(Some(chat), Some(id)).await?;
            } else if sent.is_some()
                && content.raw["edit_date"].as_i64().is_some_and(|date| {
                    let known = num(&previous.raw["edit_date"]);
                    date < known || (date == known && previous.raw["edited"] == true)
                })
            {
                // History can arrive after a newer edit.
                return Ok(());
            } else if same(&previous, &content) {
                return Ok(());
            }
            if sent.is_none() {
                content.sender = previous.sender;
                content.title = previous.title;
                let fresh = content.raw["content"].take();
                content.raw = previous.raw;
                if content.raw.is_null() {
                    // The first schema had only a label. Keep the actual new content.
                    let date: i64 =
                        sqlx::query_scalar("SELECT sent FROM messages WHERE chat=? AND mid=?")
                            .bind(chat)
                            .bind(id)
                            .fetch_one(&mut self.conn)
                            .await?;
                    content.raw = json!({"id":id,"chat_id":chat,"date":date,"is_outgoing":content.sender==OWN});
                }
                content.raw["content"] = fresh;
                // No server timestamp comes with updateMessageContent. Keep the last
                // known server date as a lower bound, never compare against our clock.
                content.raw["edited"] = json!(true);
            }
        } else if sent.is_none() {
            return Ok(());
        }
        let bytes = seal(&content)?;
        let mut tx = self.conn.begin().await?;
        if let Some(sent) = sent {
            sqlx::query("INSERT OR IGNORE INTO messages(chat,mid,sent,received) VALUES(?,?,?,?)")
                .bind(chat)
                .bind(id)
                .bind(sent)
                .bind(time)
                .execute(&mut *tx)
                .await?;
        }
        let seq = sqlx::query("INSERT INTO versions(chat,mid,captured,sealed) VALUES(?,?,?,?)")
            .bind(chat)
            .bind(id)
            .bind(time)
            .bind(bytes)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();
        sqlx::query("UPDATE messages SET last_version=? WHERE chat=? AND mid=?")
            .bind(seq)
            .bind(chat)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await
    }
    async fn request(&mut self, req: Request) -> DbResult<Page> {
        let mut page = Page {
            enabled: self.enabled,
            failed: self.failed,
            limit: self.limit,
            ..Default::default()
        };
        match req {
            Request::Toggle { enabled } => {
                sqlx::query("UPDATE settings SET enabled=? WHERE id=1")
                    .bind(enabled)
                    .execute(&mut self.conn)
                    .await?;
                self.enabled = enabled;
                page.enabled = enabled;
                return Ok(page);
            }
            Request::Media { limit } => {
                let limit = limit.clamp(0, 2_000_000_000);
                sqlx::query("UPDATE settings SET media=? WHERE id=1")
                    .bind(limit)
                    .execute(&mut self.conn)
                    .await?;
                self.limit = limit;
                page.limit = limit;
                return Ok(page);
            }
            Request::Info => {
                page.count =
                    sqlx::query_scalar("SELECT count(*) FROM messages WHERE deleted IS NOT NULL")
                        .fetch_one(&mut self.conn)
                        .await?;
                page.bytes = std::fs::read_dir(&self.files)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .filter_map(|f| f.metadata().ok())
                    .map(|m| m.len())
                    .sum();
                return Ok(page);
            }
            Request::Clear { chat } => {
                self.erase(chat, None).await?;
                return Ok(page);
            }
            Request::Forget { chat, id } => {
                self.erase(Some(chat), Some(id)).await?;
                return Ok(page);
            }
            Request::List { chat, before, view } => {
                page.rows = self.records(chat, before, view).await?;
                return Ok(page);
            }
            Request::History { chat, id, before } => {
                page.rows = self.versions(chat, id, before, false).await?.0;
                return Ok(page);
            }
        }
    }
    // Newest first, 30 at a time. Whether a message was really edited is known only after
    // its versions are opened, so the rows are read until there are enough of them.
    async fn records(
        &mut self,
        chat: Option<i64>,
        before: Option<i64>,
        view: View,
    ) -> DbResult<Vec<Entry>> {
        let mut before = before.unwrap_or(i64::MAX);
        let mut found = vec![];
        loop {
            let rows = self.rows(chat, before, view).await?;
            let last = rows.len() < PAGE;
            for mut row in rows {
                before = row.seq;
                if row.count > 1 {
                    let (versions, count) = self.versions(row.chat, row.id, None, true).await?;
                    row.count = count;
                    if view == View::Edited && row.deleted.is_some() {
                        if let Some(previous) = versions.into_iter().nth(1) {
                            // Keep the list cursor on last_version, even when showing the previous text.
                            row.content = previous.content;
                            row.captured = previous.captured;
                        }
                    }
                }
                if view != View::Edited || row.count > 1 {
                    found.push(row);
                }
                if found.len() == PAGE {
                    return Ok(found);
                }
            }
            if last {
                return Ok(found);
            }
        }
    }
    // The versions of a message that differ from each other, newest first.
    async fn versions(
        &mut self,
        chat: i64,
        id: i64,
        before: Option<i64>,
        summary: bool,
    ) -> DbResult<(Vec<Entry>, i64)> {
        // Bound the memory even for very long histories. Lists need an exact count
        // but only the first two distinct entries. History needs just one page.
        let mut cursor = before.unwrap_or(i64::MAX);
        let mut kept = vec![];
        let mut pending: Option<Entry> = None;
        let mut count = 0;
        loop {
            let rows = sqlx::query(
                "SELECT m.chat,m.mid,v.seq,m.sent,m.received,m.deleted,v.captured,v.sealed,1 AS n
                FROM versions v JOIN messages m ON m.chat=v.chat AND m.mid=v.mid
                WHERE v.chat=? AND v.mid=? AND v.seq<? ORDER BY v.seq DESC LIMIT 64",
            )
            .bind(chat)
            .bind(id)
            .bind(cursor)
            .fetch_all(&mut self.conn)
            .await?;
            let end = rows.len() < 64;
            for row in entries(rows)? {
                cursor = row.seq;
                if let Some(last) = pending.as_mut() {
                    if same(&last.content, &row.content) {
                        // Legacy duplicates: retain the richest payload, but page
                        // from the oldest duplicate so it cannot reappear.
                        last.captured = row.captured;
                        last.seq = row.seq;
                        continue;
                    }
                }
                if let Some(last) = pending.replace(row) {
                    count += 1;
                    if !summary || kept.len() < 2 {
                        kept.push(last);
                    }
                    if !summary && kept.len() == PAGE {
                        return Ok((kept, count));
                    }
                }
            }
            if end {
                if let Some(last) = pending {
                    count += 1;
                    if !summary || kept.len() < 2 {
                        kept.push(last);
                    }
                }
                return Ok((kept, count));
            }
        }
    }
    async fn rows(&mut self, chat: Option<i64>, before: i64, view: View) -> DbResult<Vec<Entry>> {
        let rows = sqlx::query(
            "SELECT m.chat,m.mid,v.seq,m.sent,m.received,m.deleted,v.captured,v.sealed,
        (SELECT count(*) FROM versions x WHERE x.chat=m.chat AND x.mid=m.mid) AS n
        FROM versions v JOIN messages m ON m.chat=v.chat AND m.mid=v.mid
        WHERE (?1 IS NULL OR m.chat=?1) AND m.last_version=v.seq AND v.seq<?2
        AND (?3=0 OR (?3=1 AND m.deleted IS NOT NULL) OR (?3=2 AND n>1))
        ORDER BY v.seq DESC LIMIT 30",
        )
        .bind(chat)
        .bind(before)
        .bind(match view {
            View::All => 0,
            View::Deleted => 1,
            View::Edited => 2,
        })
        .fetch_all(&mut self.conn)
        .await?;
        entries(rows)
    }
}
const PAGE: usize = 30;
fn entries(rows: Vec<sqlx::sqlite::SqliteRow>) -> DbResult<Vec<Entry>> {
    rows.into_iter()
        .map(|row| {
            Ok(Entry {
                chat: row.try_get(0)?,
                id: row.try_get(1)?,
                seq: row.try_get(2)?,
                sent: row.try_get(3)?,
                received: row.try_get(4)?,
                deleted: row.try_get(5)?,
                captured: row.try_get(6)?,
                content: {
                    let mut content = open_content(row.try_get(7)?)?;
                    if kind(&content.raw["content"]) == "messageAudio" {
                        content.text = archive_text(&content.raw["content"]);
                    }
                    content
                },
                count: row.try_get(8)?,
            })
        })
        .collect()
}
#[tauri::command]
pub async fn archive(service: Mine, request: Request) -> Result<Page, &'static str> {
    let (answer, result) = oneshot::channel();
    let (tx, rx) = oneshot::channel();
    service
        .commands
        .send((Command::Archive { request, answer }, tx))
        .await
        .map_err(|_| "closed")?;
    crate::telegram::nudge();
    rx.await.map_err(|_| "closed")??;
    result.await.map_err(|_| "storage")?
}
