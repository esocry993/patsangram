use super::*;
use serde_json::json;
fn dialogs() -> Dialogs {
    let mut d = Dialogs::default();
    for id in [42, 43] {
        d.update(&json!({"@type":"updateNewChat","chat":{"id":id,"title":"Test","has_protected_content":false,"type":{"@type":"chatTypePrivate"}}}));
    }
    d
}
fn message(chat: i64) -> Value {
    json!({"chat_id":chat,"id":7,"date":80,"can_be_saved":true,"content":{"@type":"messageText","text":{"text":"first version"}}})
}

#[test]
fn eligibility() {
    let mut d = dialogs();
    for (field, value) in [
        ("can_be_saved", json!(false)),
        ("self_destruct_type", json!({})),
        ("self_destruct_in", json!(0.25)),
        ("auto_delete_in", json!(50)),
        ("ephemeral_content", json!({})),
        ("restriction_info", json!({})),
    ] {
        let mut m = message(42);
        m[field] = value;
        assert!(matches!(capture(&m, &d, 90), Some(Job::Forget(..))));
    }
    d.update(&json!({"@type":"updateNewChat","chat":{"id":44,"type":{"@type":"chatTypeSecret"}}}));
    assert!(capture(&message(44), &d, 90).is_none());
    d.items.get_mut(&42).unwrap().protected = true;
    assert!(matches!(
        capture(&message(42), &d, 90),
        Some(Job::Forget(..))
    ));
}

#[test]
fn a_picture_shown_once_leaves_only_its_name() {
    let d = dialogs();
    let mut m = message(42);
    m["can_be_saved"] = json!(false);
    m["self_destruct_type"] = json!({"@type":"messageSelfDestructTypeImmediately"});
    m["content"] = json!({"@type":"messagePhoto","is_secret":true,"caption":{"text":"private words"},
        "photo":{"minithumbnail":{"data":"AAAA"},"sizes":[{"photo":{"id":5}}]}});
    let Some(Job::Record { content, .. }) = capture(&m, &d, 90) else {
        panic!()
    };
    assert_eq!(content.text, "Одноразовое фото");
    assert_eq!(
        content.raw["content"],
        json!({"@type":"messageExpiredPhoto"})
    );
    let all = serde_json::to_string(&content).unwrap();
    assert!(!all.contains("private") && !all.contains("AAAA"));
    // Protected chats leave nothing at all, and nothing is ever downloaded.
    let mut closed = dialogs();
    closed.items.get_mut(&42).unwrap().protected = true;
    assert!(matches!(capture(&m, &closed, 90), Some(Job::Forget(..))));
    let root = tempfile::tempdir().unwrap();
    let worker = Archive::start(root.path().to_owned(), 1);
    settle(&worker);
    assert!(worker.wanted(&m, &d).is_none());
    worker.observe(&json!({"@type":"updateNewMessage","message":m}), &d);
    // A late content update must never turn a placeholder into a real copy.
    worker.observe(
        &json!({"@type":"updateMessageContent","chat_id":42,"message_id":7,"new_content":m["content"]}),
        &d,
    );
    // The user has looked at it on the phone, later it was deleted.
    worker.observe(
        &json!({"@type":"updateMessageContent","chat_id":42,"message_id":7,"new_content":{"@type":"messageExpiredPhoto"}}),
        &d,
    );
    worker.observe(
        &json!({"@type":"updateDeleteMessages","chat_id":42,"message_ids":[7],"from_cache":false,"is_permanent":true}),
        &d,
    );
    worker.load(42, 1, i64::MAX);
    let kept = wait(&worker);
    assert_eq!(kept.rows[0].raw["content"]["@type"], "messageExpiredPhoto");
    assert!(kept.rows[0].file.is_none());
}

#[test]
fn a_new_label_is_not_an_edited_message() {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let mut db = Store::open(
            SqliteConnectOptions::new()
                .in_memory(true)
                .foreign_keys(true),
            std::env::temp_dir().join("potsangram-none"),
        )
        .await
        .unwrap();
        let track = |caption: &str| {
            json!({"@type":"messageAudio","audio":{"performer":"A","title":"B"},"caption":{"text":caption}})
        };
        let poll = json!({"@type":"messagePoll","poll":{"question":{"text":"Q"},"options":[{"text":{"text":"1"},"voter_count":0}]}});
        // Earlier versions of the program wrote other labels, and the oldest only a label.
        let rows = [
            (7, vec![("Аудио", track("")), ("A – B", track(""))]),
            (8, vec![("Опрос", Value::Null), ("Опрос · Q", poll)]),
            (9, vec![("A – B", track("")), ("A – B", track("new words"))]),
            (10, vec![("old", Value::Null), ("new", json!({"@type":"messageText","text":{"text":"new"}}))]),
        ];
        for (id, versions) in rows {
            for (text, content) in versions {
                let raw = if content.is_null() { Value::Null } else { json!({ "content": content }) };
                let content = Content { text: text.into(), raw, ..Default::default() };
                // As the versions before this one saved it.
                let sealed = seal(&content).unwrap();
                sqlx::query("INSERT OR IGNORE INTO messages(chat,mid,sent,received) VALUES(42,?,80,90)")
                    .bind(id).execute(&mut db.conn).await.unwrap();
                let seq = sqlx::query("INSERT INTO versions(chat,mid,captured,sealed) VALUES(42,?,90,?)")
                    .bind(id).bind(sealed).execute(&mut db.conn).await.unwrap().last_insert_rowid();
                sqlx::query("UPDATE messages SET last_version=? WHERE mid=?")
                    .bind(seq).bind(id).execute(&mut db.conn).await.unwrap();
            }
        }
        let list = |view| Request::List { chat: None, before: None, view };
        let ids = |p: Page| p.rows.iter().map(|r| (r.id, r.count)).collect::<Vec<_>>();
        assert!(db.request(list(View::Deleted)).await.unwrap().rows.is_empty());
        assert_eq!(ids(db.request(list(View::Edited)).await.unwrap()), [(10, 2), (9, 2)]);
        assert_eq!(ids(db.request(list(View::All)).await.unwrap()), [(10, 2), (9, 2), (8, 1), (7, 1)]);
        // The same track with a new label is not saved a second time.
        let label = Content { text: "Музыка".into(), raw: json!({"content":track("")}), ..Default::default() };
        db.save(42, 7, 95, Some(80), label).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM versions WHERE mid=7").fetch_one(&mut db.conn).await.unwrap(), 2);
        db.request(Request::Forget { chat: 42, id: 9 }).await.unwrap();
        assert_eq!(ids(db.request(list(View::Edited)).await.unwrap()), [(10, 2)]);
    })
}

#[test]
fn encrypted_versions_and_cleanup() {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let d = dialogs();
        let mut db = Store::open(
            SqliteConnectOptions::new()
                .in_memory(true)
                .foreign_keys(true),
            std::env::temp_dir().join("potsangram-none"),
        )
        .await
        .unwrap();
        let list = || Request::List {
            chat: None,
            before: None,
            view: View::All,
        };
        db.apply(capture(&message(42), &d, 90).unwrap())
            .await
            .unwrap();
        // Saving is on from the start, but can be switched off.
        assert_eq!(db.request(list()).await.unwrap().rows.len(), 1);
        db.request(Request::Clear { chat: None }).await.unwrap();
        db.request(Request::Toggle { enabled: false })
            .await
            .unwrap();
        db.apply(capture(&message(42), &d, 90).unwrap())
            .await
            .unwrap();
        assert!(db.request(list()).await.unwrap().rows.is_empty());
        db.request(Request::Toggle { enabled: true }).await.unwrap();
        for id in [42, 42, 43] {
            db.apply(capture(&message(id), &d, 90).unwrap())
                .await
                .unwrap();
        }
        let bytes: Vec<u8> = sqlx::query_scalar("SELECT sealed FROM versions LIMIT 1")
            .fetch_one(&mut db.conn)
            .await
            .unwrap();
        assert!(!bytes.windows(5).any(|b| b == b"first"));
        db.apply(Job::Change {
            chat: 42,
            id: 7,
            time: 91,
            text: "second version".into(),
            content: json!({"@type":"messageText","text":{"text":"second version"}}),
        })
        .await
        .unwrap();
        db.apply(Job::Delete {
            chat: 42,
            ids: vec![7, 8],
            time: 92,
            permanent: true,
        })
        .await
        .unwrap();
        db.apply(capture(&message(42), &d, 93).unwrap())
            .await
            .unwrap();
        let page = db
            .request(Request::List {
                chat: None,
                before: None,
                view: View::Deleted,
            })
            .await
            .unwrap();
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].count, 2);
        assert_eq!(page.rows[0].deleted, Some(92));
        assert_eq!(page.rows[0].received, 90);
        let history = db
            .request(Request::History {
                chat: 42,
                id: 7,
                before: None,
            })
            .await
            .unwrap();
        assert_eq!(history.rows[0].content.text, "second version");
        assert_eq!(history.rows[1].content.text, "first version");
        // Deleting a message must not hide its earlier versions.
        let edited = || Request::List {
            chat: None,
            before: None,
            view: View::Edited,
        };
        let edits = db.request(edited()).await.unwrap();
        assert_eq!(edits.rows.len(), 1);
        assert_eq!(edits.rows[0].count, 2);
        assert_eq!(edits.rows[0].content.text, "first version");
        db.request(Request::Clear { chat: Some(42) }).await.unwrap();
        assert_eq!(db.request(list()).await.unwrap().rows.len(), 1);
        db.request(Request::Clear { chat: None }).await.unwrap();
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM versions")
                .fetch_one(&mut db.conn)
                .await
                .unwrap(),
            0
        );
    })
}

fn query(worker: &Archive, req: Request) -> Page {
    let (tx, rx) = oneshot::channel();
    worker.query(req, tx);
    rx.blocking_recv().unwrap().unwrap()
}

#[test]
fn captions_survive_edits_restart_and_deletion() {
    let root = tempfile::tempdir().unwrap();
    let worker = Archive::start(root.path().to_owned(), 1);
    let d = dialogs();
    let media =
        |s: &str| json!({"@type":"messageAudio","audio":{"title":"Track"},"caption":{"text":s}});
    let mut original = message(42);
    original["sender_id"] = json!({"chat_id":43});
    original["media_album_id"] = json!("123");
    original["content"] = media("one");
    original["edit_date"] = json!(0);
    worker.observe(&json!({"@type":"updateNewMessage","message":original}), &d);
    for caption in ["two", "two", "three"] {
        worker.observe(
            &json!({"@type":"updateMessageContent","chat_id":42,"message_id":7,
            "new_content":media(caption)}),
            &d,
        );
    }
    worker.observe(
        &json!({"@type":"updateMessageEdited","chat_id":42,"message_id":7,
        "reply_markup":{"rows":[]}}),
        &d,
    );
    worker.observe(
        &json!({"@type":"updateMessageInteractionInfo","chat_id":42,"message_id":7,
        "interaction_info":{"view_count":3,"reactions":{}}}),
        &d,
    );
    // A slow history answer must not roll the edit back to the original.
    worker.observe(
        &json!({"@type":"messages","@extra":{"warm":42},"messages":[original]}),
        &d,
    );
    drop(worker);
    let worker = Archive::start(root.path().to_owned(), 1);
    worker.observe(
        &json!({"@type":"updateDeleteMessages","chat_id":42,"message_ids":[7],
        "from_cache":false,"is_permanent":true}),
        &d,
    );
    let list = |view| Request::List {
        chat: None,
        before: None,
        view,
    };
    let history = || Request::History {
        chat: 42,
        id: 7,
        before: None,
    };
    let rows = query(&worker, list(View::Deleted)).rows;
    assert_eq!(rows[0].content.text, "Track · three");
    assert_eq!(rows[0].count, 3);
    assert_eq!(rows[0].content.raw["media_album_id"], "123");
    assert_eq!(rows[0].content.raw["sender_id"]["chat_id"], 43);
    assert_eq!(
        query(&worker, list(View::Edited)).rows[0].content.text,
        "Track · two"
    );
    let versions = query(&worker, history()).rows;
    assert_eq!(
        versions
            .iter()
            .map(|x| x.content.text.as_str())
            .collect::<Vec<_>>(),
        ["Track · three", "Track · two", "Track · one"]
    );
    let other = Archive::start(root.path().to_owned(), 2);
    assert!(query(&other, history()).rows.is_empty());
    query(&worker, Request::Forget { chat: 42, id: 7 });
    assert!(query(&worker, history()).rows.is_empty());
    assert!(query(&worker, list(View::Edited)).rows.is_empty());
    assert!(query(&worker, list(View::Deleted)).rows.is_empty());
}

#[test]
fn old_duplicates_do_not_split_pages_or_hide_recent_edits() {
    let root = tempfile::tempdir().unwrap();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let opts = SqliteConnectOptions::new().filename(root.path().join("archive-1.sqlite")).create_if_missing(true);
        let mut db = SqliteConnection::connect_with(&opts).await.unwrap();
        for migration in [include_str!("../../migrations/001_archive.sql"), include_str!("../../migrations/002_kept.sql")] {
            sqlx::raw_sql(migration).execute(&mut db).await.unwrap();
        }
        sqlx::query("INSERT INTO messages VALUES(42,7,80,81,600,504)").execute(&mut db).await.unwrap();
        let label = |text:&str| seal(&Content {text:text.into(),..Default::default()}).unwrap();
        // The latest 30 distinct versions end with two adjacent identical copies.
        sqlx::query("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<504)
            INSERT INTO versions SELECT i,42,7,i,CASE WHEN i>=474 AND i<=475 THEN ?1 WHEN i%2=0 THEN ?2 ELSE ?3 END FROM n")
            .bind(label("duplicate")).bind(label("even")).bind(label("odd")).execute(&mut db).await.unwrap();
        db.close().await.unwrap();
    });
    let worker = Archive::start(root.path().to_owned(), 1);
    let page = |before| {
        query(
            &worker,
            Request::History {
                chat: 42,
                id: 7,
                before,
            },
        )
        .rows
    };
    let first = page(None);
    assert_eq!(first.len(), PAGE);
    assert_eq!(first[0].seq, 504);
    assert_eq!(first.last().unwrap().captured, 474);
    assert_eq!(page(Some(first.last().unwrap().seq))[0].seq, 473);
    let edits = query(
        &worker,
        Request::List {
            chat: None,
            before: None,
            view: View::Edited,
        },
    )
    .rows;
    assert_eq!(edits[0].count, 503);
    assert_eq!(edits[0].content.text, "odd");
    assert_eq!(edits[0].seq, 504);
}

#[test]
fn restricted_messages_never_acquire_versions_from_content_updates() {
    let root = tempfile::tempdir().unwrap();
    let worker = Archive::start(root.path().to_owned(), 1);
    let mut d = dialogs();
    for (field, value) in [
        ("can_be_saved", json!(false)),
        ("auto_delete_in", json!(9)),
        ("self_destruct_type", json!({})),
    ] {
        let mut m = message(42);
        m[field] = value;
        worker.observe(&json!({"@type":"updateNewMessage","message":m}), &d);
        worker.observe(
            &json!({"@type":"updateMessageContent","chat_id":42,"message_id":7,
            "new_content":{"@type":"messageText","text":{"text":"later"}}}),
            &d,
        );
        assert!(query(
            &worker,
            Request::History {
                chat: 42,
                id: 7,
                before: None
            }
        )
        .rows
        .is_empty());
    }
    worker.observe(
        &json!({"@type":"updateNewMessage","message":message(42)}),
        &d,
    );
    let timer = json!({"@type":"updateChatMessageAutoDeleteTime","chat_id":42,"message_auto_delete_time":30});
    d.update(&timer);
    worker.observe(&timer, &d);
    worker.observe(
        &json!({"@type":"updateNewMessage","message":message(42)}),
        &d,
    );
    assert!(query(
        &worker,
        Request::History {
            chat: 42,
            id: 7,
            before: None
        }
    )
    .rows
    .is_empty());
}

#[test]
fn worker_reopens_and_ignores_cache_eviction() {
    let dir = std::env::temp_dir().join(format!("potsangram-test-{}", getrandom::u64().unwrap()));
    std::fs::create_dir(&dir).unwrap();
    let d = dialogs();
    let worker = Archive::start(dir.clone(), 1);
    query(&worker, Request::Toggle { enabled: true });
    worker.observe(
        &json!({"@type":"updateNewMessage","message":message(42)}),
        &d,
    );
    worker.observe(
        &json!({"@type":"updateDeleteMessages","chat_id":42,"message_ids":[7],"from_cache":true}),
        &d,
    );
    drop(worker);
    let worker = Archive::start(dir.clone(), 1);
    let list = || Request::List {
        chat: None,
        before: None,
        view: View::All,
    };
    let page = query(&worker, list());
    assert!(page.enabled);
    assert_eq!(page.rows[0].deleted, None);
    let other = Archive::start(dir.clone(), 2);
    assert!(query(&other, list()).rows.is_empty());
    drop(other);
    drop(worker);
    for id in [1, 2] {
        std::fs::remove_file(dir.join(format!("archive-{id}.sqlite"))).unwrap();
    }
    std::fs::remove_dir(dir).unwrap();
}

fn wait(worker: &Archive) -> Kept {
    // The computers of GitHub can be slow, a good one needs a few steps.
    for _ in 0..2000 {
        if let Some(k) = worker.next() {
            return k;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    panic!("no answer from the worker")
}
fn settle(worker: &Archive) -> Page {
    query(worker, Request::Info)
}

#[test]
fn deleted_message_keeps_its_file() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().to_owned();
    let cache = dir.join("files/voice");
    std::fs::create_dir_all(&cache).unwrap();
    let original = cache.join("voice.ogg");
    std::fs::write(&original, b"OggS voice").unwrap();
    let mut voice = message(42);
    voice["content"] = json!({"@type":"messageVoiceNote","voice_note":{"duration":4,"waveform":"AAAA","voice":{"id":3,"size":10}}});
    let file =
        json!({"@type":"file","id":3,"local":{"is_downloading_completed":true,"path":original}});
    let d = dialogs();
    let worker = Archive::start(dir.clone(), 1);
    settle(&worker);
    let q = worker.wanted(&voice, &d).unwrap();
    assert_eq!(q["file_id"], 3);
    assert_eq!(q["@extra"], json!({"keep":7,"chat":42}));
    worker.observe(&json!({"@type":"updateNewMessage","message":voice}), &d);
    worker.keep(42, 7, &file);
    settle(&worker);
    // This is what TDLib does with the files of a deleted message.
    std::fs::remove_file(&original).unwrap();
    worker.observe(
        &json!({"@type":"updateDeleteMessages","chat_id":42,"message_ids":[7],"from_cache":false,"is_permanent":true}),
        &d,
    );
    drop(worker);

    let worker = Archive::start(dir.clone(), 1);
    worker.load(42, 1, i64::MAX);
    let kept = wait(&worker);
    assert_eq!((kept.chat, kept.rows.len()), (42, 1));
    let row = &kept.rows[0];
    assert!(row.deleted > 0);
    assert_eq!(row.raw["content"]["voice_note"]["duration"], 4);
    let copy = row.file.clone().unwrap();
    assert_eq!(std::fs::read(&copy).unwrap(), b"OggS voice");
    assert_eq!(settle(&worker).count, 1);
    // Removing the record removes the copy.
    worker.forget(42, 7);
    assert_eq!(settle(&worker).count, 0);
    assert!(!copy.exists());
    // Large files are not fetched and nothing is fetched when media is off.
    voice["content"]["voice_note"]["voice"]["size"] = json!(30 << 20);
    assert!(worker.wanted(&voice, &d).is_none());
    voice["content"]["voice_note"]["voice"]["size"] = json!(10);
    let (tx, rx) = oneshot::channel();
    worker.query(Request::Media { limit: 0 }, tx);
    rx.blocking_recv().unwrap().unwrap();
    settle(&worker);
    assert!(worker.wanted(&voice, &d).is_none() && worker.enabled());
}

#[test]
fn saved_comments_keep_their_topic_after_an_edit() {
    let root = tempfile::tempdir().unwrap();
    let d = dialogs();
    let worker = Archive::start(root.path().to_owned(), 1);
    let mut m = message(42);
    m["topic_id"] = json!({"@type":"messageTopicThread","message_thread_id":3});
    worker.observe(&json!({"@type":"updateNewMessage","message":m}), &d);
    worker.observe(&json!({"@type":"updateMessageContent","chat_id":42,"message_id":7,"new_content":{"@type":"messageText","text":{"text":"edited"}}}),&d);
    worker.observe(&json!({"@type":"updateDeleteMessages","chat_id":42,"message_ids":[7],"from_cache":false,"is_permanent":true}),&d);
    worker.load(42, 1, i64::MAX);
    let kept = wait(&worker);
    assert_eq!(kept.rows[0].raw["topic_id"], m["topic_id"]);
    assert_eq!(kept.rows[0].raw["content"]["text"]["text"], "edited");
}

#[test]
fn deletions_missed_while_closed_are_found() {
    let root = tempfile::tempdir().unwrap();
    let d = dialogs();
    let worker = Archive::start(root.path().to_owned(), 1);
    for id in [5, 6, 7, 8] {
        let mut m = message(42);
        m["id"] = json!(id);
        worker.observe(&json!({"@type":"updateNewMessage","message":m}), &d);
    }
    worker.observe(
        &json!({"@type":"updateNewMessage","message":message(43)}),
        &d,
    );
    // The server returned 6 only for the range from 6. Nothing is known about 5 yet.
    worker.compare(42, 6, i64::MAX, vec![6]);
    worker.load(42, 1, i64::MAX);
    let ids: Vec<_> = wait(&worker).rows.iter().map(|r| r.id).collect();
    assert_eq!(ids, [8, 7]);
    // The other chat is untouched.
    assert_eq!(settle(&worker).count, 2);
}

#[test]
fn first_version_of_the_archive_is_upgraded() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("archive-1.sqlite");
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let opts = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true);
        let mut c = SqliteConnection::connect_with(&opts).await.unwrap();
        sqlx::raw_sql(include_str!("../../migrations/001_archive.sql"))
            .execute(&mut c)
            .await
            .unwrap();
        let mut old = br#"{"title":"Test","sender":"\u0412\u044b","text":"old text"}"#.to_vec();
        let sealed = dpapi(&mut old, true).unwrap().to_vec();
        sqlx::query("INSERT INTO messages VALUES(42,9,80,81,82,1)")
            .execute(&mut c)
            .await
            .unwrap();
        sqlx::query("INSERT INTO versions VALUES(1,42,9,81,?)")
            .bind(sealed)
            .execute(&mut c)
            .await
            .unwrap();
        c.close().await.unwrap();
    });
    let worker = Archive::start(root.path().to_owned(), 1);
    let page = settle(&worker);
    assert!(page.enabled && page.limit > 0);
    worker.load(42, 1, 100);
    let row = &wait(&worker).rows[0];
    assert_eq!(row.raw["content"]["text"]["text"], "old text");
    assert_eq!(row.raw["date"], 80);
    assert_eq!(row.raw["is_outgoing"], true);
}
