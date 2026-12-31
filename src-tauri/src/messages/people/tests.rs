use super::*;

type Sent = Vec<Value>;
fn event(m: &mut Model, v: Value) -> Sent {
    let mut sent = vec![];
    m.event(&v, |q| sent.push(q));
    sent
}
fn command(m: &mut Model, v: Value) -> (Sent, oneshot::Receiver<Result<(), &'static str>>) {
    let (tx, rx) = oneshot::channel();
    let mut sent = vec![];
    m.command((serde_json::from_value(v).unwrap(), tx), |q| sent.push(q));
    (sent, rx)
}
fn inspect(m: &mut Model, v: Value) -> (Sent, oneshot::Receiver<Option<Value>>) {
    let (answer, result) = oneshot::channel();
    let mut sent = vec![];
    let request = serde_json::from_value(v).unwrap();
    m.command(
        (Command::Inspect { request, answer }, oneshot::channel().0),
        |q| sent.push(q),
    );
    (sent, result)
}
fn reply(m: &mut Model, q: &Value, mut v: Value) -> Sent {
    v["@extra"] = q["@extra"].clone();
    event(m, v)
}
fn user(id: i64) -> Value {
    json!({"@type":"updateUser","user":{"id":id,"first_name":"Анна","last_name":"","type":{"@type":"userTypeRegular"},
        "emoji_status":{"type":{"@type":"emojiStatusTypeCustomEmoji","custom_emoji_id":"77"}},"is_premium":true}})
}
fn chat(id: i64, kind: Value) -> Value {
    json!({"@type":"updateNewChat","chat":{"id":id,"title":"Чат","type":kind,"has_protected_content":false,
        "positions":[{"list":{"@type":"chatListMain"},"order":"5"}],
        "notification_settings":{"@type":"chatNotificationSettings","use_default_mute_for":true,"mute_for":0}}})
}
fn private(id: i64) -> Value {
    chat(id, json!({"@type":"chatTypePrivate","user_id":id}))
}
fn model() -> Model {
    let mut m = Model::default();
    event(&mut m, user(5));
    event(&mut m, private(5));
    m.dialogs.own(9);
    m
}
fn group(m: &mut Model, id: i64, channel: bool, status: Value) -> i64 {
    let chat_id = -1_000_000_000_000 - id;
    event(
        m,
        json!({"@type":"updateSupergroup","supergroup":{"id":id,"is_channel":channel,"status":status}}),
    );
    event(
        m,
        chat(
            chat_id,
            json!({"@type":"chatTypeSupergroup","supergroup_id":id,"is_channel":channel}),
        ),
    );
    chat_id
}

#[test]
fn administrators_write_to_their_channels() {
    let mut m = model();
    let admin = |post: bool| json!({"@type":"chatMemberStatusAdministrator","rights":{"can_post_messages":post}});
    let mine = group(&mut m, 1, true, json!({"@type":"chatMemberStatusCreator"}));
    let post = group(&mut m, 2, true, admin(true));
    let helper = group(&mut m, 3, true, admin(false));
    let reader = group(&mut m, 4, true, json!({"@type":"chatMemberStatusMember"}));
    let talk = group(&mut m, 5, false, json!({"@type":"chatMemberStatusMember"}));
    let left = group(&mut m, 6, false, json!({"@type":"chatMemberStatusLeft"}));
    let allowed: Vec<_> = [mine, post, helper, reader, talk, left]
        .iter()
        .map(|id| m.dialogs.writable(*id))
        .collect();
    assert_eq!(allowed, [true, true, false, false, true, false]);
    // A group can be closed for everybody but administrators.
    event(
        &mut m,
        json!({"@type":"updateChatPermissions","chat_id":talk,"permissions":{"can_send_basic_messages":false}}),
    );
    assert!(!m.dialogs.writable(talk));
    for (id, sends) in [(mine, true), (reader, false)] {
        command(&mut m, json!({"kind":"open","chat":id}));
        let (sent, _) = command(
            &mut m,
            json!({"kind":"send","chat":id,"text":"Пост","answer":null,}),
        );
        assert_eq!(!sent.is_empty(), sends);
    }
}

#[test]
fn chat_menu_requests() {
    let mut m = model();
    let mut ask = |action: Value| {
        let (sent, _) = command(&mut m, json!({"kind":"dialog","chat":5,"action":action}));
        sent.into_iter().next().unwrap_or_default()
    };
    assert_eq!(ask(json!({"kind":"pin","on":true}))["is_pinned"], true);
    let q = ask(json!({"kind":"mute","seconds":3600}));
    assert_eq!(q["@type"], "setChatNotificationSettings");
    assert_eq!(q["notification_settings"]["mute_for"], 3600);
    assert_eq!(q["notification_settings"]["use_default_mute_for"], false);
    let q = ask(json!({"kind":"delete","revoke":true}));
    assert_eq!(
        (&q["remove_from_chat_list"], &q["revoke"]),
        (&json!(true), &json!(true))
    );
    assert!(ask(json!({"kind":"leave"})).is_null());
    let q = ask(json!({"kind":"read","on":false}));
    assert_eq!(q["is_marked_as_unread"], true);
    // The answer reaches the interface with a reason.
    let (sent, mut rx) = command(&mut m, json!({"kind":"block","user":5,"on":true}));
    assert_eq!(sent[0]["block_list"]["@type"], "blockListMain");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"error","code":429,"message":"Too Many Requests"}),
    );
    assert_eq!(rx.try_recv().unwrap(), Err("limit"));
}

#[test]
fn profile_media_goes_through_the_shelf() {
    let mut m = model();
    event(&mut m, user(6));
    // There is no chat with this person yet, so it is created first.
    let (sent, mut counts) = inspect(&mut m, json!({"kind":"counts","id":6}));
    assert_eq!(sent[0]["@type"], "createPrivateChat");
    let sent = reply(&mut m, &sent[0], json!({"@type":"chat","id":6}));
    assert_eq!(sent[0]["@type"], "getChatMessageCounts");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"chatMessageCounts","counts":[1,2,3,4,5,6,7]}),
    );
    m.published();
    assert_eq!(counts.try_recv().unwrap().unwrap()[3], 4);

    let photo = |id: i64, save: bool| json!({"id":id,"date":1,"can_be_saved":save,"content":{"@type":"messagePhoto","photo":{"sizes":[{"width":9,"height":9,"photo":{"id":40+id}}]}}});
    let link = json!({"id":3,"content":{"@type":"messageText","text":{"text":"🙂 ex.com тут","entities":[
        {"offset":3,"length":6,"type":{"@type":"textEntityTypeUrl"}},
        {"offset":10,"length":3,"type":{"@type":"textEntityTypeTextUrl","url":"tg://bad"}}]},"link_preview":{"title":"Пример"}}});
    let (sent, mut shared) = inspect(
        &mut m,
        json!({"kind":"shared","id":5,"filter":"photos","from":0}),
    );
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"foundChatMessages","total_count":3,"next_from_message_id":0,"messages":[photo(1,true),photo(2,false),link]}),
    );
    m.published();
    let page = shared.try_recv().unwrap().unwrap();
    let key = page["items"][0]["file"]["key"].as_str().unwrap().to_owned();
    assert!(page["items"][1]["file"].is_null());
    assert_eq!(
        page["items"][2]["links"],
        json!([{"url":"https://ex.com","title":"Пример"}])
    );
    // Bulk operations are tied to the source chat and a real shared photo.
    assert!(
        !inspect(&mut m, json!({"kind":"properties","chat":5,"id":1}))
            .0
            .is_empty()
    );
    let delete = |chat, id| json!({"kind":"many","chat":chat,"ids":[id],"action":{"kind":"delete","revoke":false}});
    assert!(command(&mut m, delete(6, 1)).0.is_empty());
    assert!(command(&mut m, delete(5, 2)).0.is_empty());
    let (sent, _) = command(&mut m, delete(5, 1));
    assert_eq!(sent[0]["chat_id"], 5);
    assert!(m.thread.own.is_empty());
    reply(&mut m, &sent[0], json!({"@type":"ok"}));
    assert!(command(&mut m, delete(5, 1)).0.is_empty());
    // The file is served only after it has been loaded.
    assert!(m.snapshot(1).resource(&key).is_none());
    let (sent, mut done) = inspect(&mut m, json!({"kind":"fetch","key":key}));
    assert_eq!(sent[0]["file_id"], 41);
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"file","id":41,"local":{"is_downloading_completed":true,"path":"p.jpg"}}),
    );
    assert!(done.try_recv().is_err());
    assert!(m.snapshot(2).resource(&key).is_some());
    m.published();
    assert_eq!(done.try_recv().unwrap(), Some(json!(true)));
    // The same file keeps its key, and a protected chat shows nothing.
    m.dialogs.items.get_mut(&5).unwrap().protected = true;
    let again = m.shared(5, &json!({"messages":[photo(1,true)]}));
    assert!(again["items"][0]["file"].is_null());
}

#[test]
fn gifts_cost_what_was_shown() {
    let mut m = model();
    let gift = |stars: i64| json!({"kind":"gift","user":5,"gift":"8","stars":stars,"text":"С праздником","private":false});
    assert!(command(&mut m, gift(50)).0.is_empty());
    let (sent, _) = inspect(&mut m, json!({"kind":"gifts"}));
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"availableGifts","gifts":[{"gift":{"id":"8","star_count":50,"sticker":{"sticker":{"id":3}}}}]}),
    );
    assert!(command(&mut m, gift(15)).0.is_empty());
    let (sent, _) = command(&mut m, gift(50));
    assert_eq!(sent[0]["@type"], "sendGift");
    assert_eq!(sent[0]["owner_id"]["user_id"], 5);
    event(
        &mut m,
        json!({"@type":"updateOwnedStarCount","star_amount":{"star_count":120}}),
    );
    assert_eq!(serde_json::to_value(m.snapshot(1)).unwrap()["stars"], 120);
}

#[test]
fn birthday_is_checked() {
    let mut m = model();
    let mut set = |day: i64, month: i64, year: i64| {
        let c = json!({"kind":"account","edit":{"kind":"birthday","day":day,"month":month,"year":year}});
        command(&mut m, c).0.into_iter().next().unwrap_or_default()
    };
    assert_eq!(set(3, 4, 0)["birthdate"]["day"], 3);
    assert!(set(32, 4, 0).is_null() && set(1, 13, 0).is_null() && set(1, 1, 99).is_null());
    assert_eq!(set(0, 0, 0)["@type"], "setBirthdate");
}

#[test]
fn own_account_and_backgrounds() {
    let mut m = model();
    let mut edit = |edit: Value| {
        let (sent, _) = command(&mut m, json!({"kind":"account","edit":edit}));
        sent.into_iter().next().unwrap_or_default()
    };
    assert!(edit(json!({"kind":"name","first":" ","last":""})).is_null());
    assert_eq!(
        edit(json!({"kind":"name","first":"Ян ","last":""}))["first_name"],
        "Ян"
    );
    assert_eq!(edit(json!({"kind":"bio","text":"Привет"}))["bio"], "Привет");
    assert!(edit(json!({"kind":"bio","text":"а".repeat(141)})).is_null());
    assert!(edit(json!({"kind":"photo","image":STANDARD.encode(b"not a picture")})).is_null());
    assert_eq!(
        reason(&json!({"message":"USERNAME_OCCUPIED","code":400})),
        "occupied"
    );

    command(&mut m, json!({"kind":"open","chat":5}));
    let sent = event(
        &mut m,
        json!({"@type":"updateChatBackground","chat_id":5,"background":{"dark_theme_dimming":30,"background":{
            "document":{"document":{"id":70}},"type":{"@type":"backgroundTypeWallpaper","is_blurred":true}}}}),
    );
    assert_eq!(sent[0]["file_id"], 70);
    let wall = |m: &Model| serde_json::to_value(m.snapshot(1)).unwrap()["wall"].clone();
    assert_eq!(wall(&m)["ready"], false);
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"file","id":70,"local":{"is_downloading_completed":true,"path":"w.jpg"}}),
    );
    let w = wall(&m);
    assert_eq!(
        (&w["kind"], &w["ready"], &w["dim"]),
        (&json!("image"), &json!(true), &json!(30))
    );
    assert!(m.snapshot(1).resource(string(&w["key"])).is_some());
    event(
        &mut m,
        json!({"@type":"updateChatBackground","chat_id":5,"background":null}),
    );
    assert!(wall(&m).is_null());
    // A theme brings its own background.
    event(
        &mut m,
        json!({"@type":"updateEmojiChatThemes","chat_themes":[{"name":"🎄","dark_settings":{"background":{
            "type":{"@type":"backgroundTypeFill","fill":{"@type":"backgroundFillSolid","color":255}}}}}]}),
    );
    event(
        &mut m,
        json!({"@type":"updateChatTheme","chat_id":5,"theme":{"@type":"chatThemeEmoji","name":"🎄"}}),
    );
    assert_eq!(wall(&m)["colors"], json!(["#0000ff"]));
}

#[test]
fn one_call_at_a_time() {
    let mut m = model();
    let state = |id: i64, out: bool, state: Value| json!({"@type":"updateCall","call":{"id":id,"user_id":5,"is_outgoing":out,"state":state}});
    let view = |m: &Model| serde_json::to_value(m.snapshot(1)).unwrap()["call"].clone();
    let (sent, _) = command(
        &mut m,
        json!({"kind":"call","action":{"kind":"start","user":5,"video":false}}),
    );
    assert_eq!(sent[0]["protocol"]["library_versions"], json!(["13.0.0"]));
    event(
        &mut m,
        state(
            1,
            true,
            json!({"@type":"callStatePending","is_received":true}),
        ),
    );
    assert_eq!(view(&m)["state"], "ringing");
    // Somebody else calls meanwhile.
    let sent = event(&mut m, state(2, false, json!({"@type":"callStatePending"})));
    assert_eq!(
        (&sent[0]["@type"], &sent[0]["call_id"]),
        (&json!("discardCall"), &json!(2))
    );
    event(
        &mut m,
        state(2, false, json!({"@type":"callStateDiscarded","reason":{}})),
    );
    assert_eq!(view(&m)["id"], 1);
    assert!(m.line(1).is_none());
    event(
        &mut m,
        state(
            1,
            true,
            json!({"@type":"callStateReady","encryption_key":"a2V5","emojis":["🐱"],"servers":[],"allow_p2p":true,"protocol":{"library_versions":["13.0.0"]}}),
        ),
    );
    let v = view(&m);
    assert_eq!(
        (&v["state"], &v["emojis"][0]),
        (&json!("ready"), &json!("🐱"))
    );
    // The key is not in the state that goes to every window.
    assert!(!v.to_string().contains("a2V5"));
    assert_eq!(m.line(1).unwrap()["key"], "a2V5");
    let (sent, _) = command(
        &mut m,
        json!({"kind":"call","action":{"kind":"signal","call":1,"data":"AA=="}}),
    );
    assert_eq!(sent[0]["@type"], "sendCallSignalingData");
    event(
        &mut m,
        state(
            1,
            true,
            json!({"@type":"callStateDiscarded","reason":{"@type":"callDiscardReasonDeclined"}}),
        ),
    );
    assert_eq!(view(&m)["reason"], "declined");
    command(&mut m, json!({"kind":"call","action":{"kind":"clear"}}));
    assert!(view(&m).is_null());
    let past = calls::Past::parse(
        &json!({"@type":"messageCall","duration":61,"discard_reason":{"@type":"callDiscardReasonHungUp"}}),
    );
    assert_eq!(serde_json::to_value(past).unwrap()["duration"], 61);
}

#[test]
fn the_calls_are_listed_with_their_people() {
    let mut m = model();
    let (sent, mut answer) = inspect(&mut m, json!({"kind":"calls","offset":""}));
    assert_eq!(sent[0]["@type"], "searchCallMessages");
    assert_eq!(sent[0]["only_missed"], false);
    let made = |id: i64, chat: i64, content: Value| json!({"@type":"message","id":id,"chat_id":chat,"date":100 + id,"is_outgoing":false,"content":content});
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"foundMessages","next_offset":"n","messages":[
            made(4, 5, json!({"@type":"messageCall","is_video":true,"duration":0,"discard_reason":{"@type":"callDiscardReasonMissed"}})),
            made(3, 5, json!({"@type":"messageGroupCall","is_video":false,"was_missed":false,"duration":61})),
            // A stranger to this list and a person nothing is known about are left out.
            made(2, 5, json!({"@type":"messageText"})),
            made(1, 404, json!({"@type":"messageCall","duration":5,"discard_reason":{"@type":"callDiscardReasonHungUp"}})),
        ]}),
    );
    let got = answer.try_recv().unwrap().unwrap();
    assert_eq!(got["next"], "n");
    let calls = got["calls"].as_array().unwrap();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0]["who"]["id"], 5);
    assert_eq!(
        calls[0]["call"],
        json!({"video":true,"reason":"missed","duration":0})
    );
    assert_eq!(
        calls[1]["call"],
        json!({"video":false,"reason":"","duration":61,"group":true})
    );
}

#[test]
fn packs_and_statuses() {
    let mut m = model();
    let (sent, mut packs) = inspect(&mut m, json!({"kind":"packs","custom":true}));
    assert_eq!(sent[0]["sticker_type"]["@type"], "stickerTypeCustomEmoji");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"stickerSets","sets":[{"id":"99","title":"Мои","size":2,"needs_repainting":true,
            "thumbnail":{"format":{"@type":"thumbnailFormatTgs"},"file":{"id":60}}}]}),
    );
    let sets = packs.try_recv().unwrap().unwrap();
    assert_eq!(
        (&sets[0]["title"], &sets[0]["cover"]),
        (&json!("Мои"), &json!(60))
    );
    let (sent, mut cover) = inspect(&mut m, json!({"kind":"preview","file":60}));
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"file","id":60,"local":{"is_downloading_completed":true,"path":"c.tgs"}}),
    );
    assert_eq!(
        cover.try_recv().unwrap().unwrap(),
        json!({"path":"c.tgs","tint":true})
    );
    // A pack without its own picture: the first sticker is known only when it is loaded.
    let (sent, mut late) = inspect(&mut m, json!({"kind":"cover","id":"98"}));
    assert_eq!(sent[0]["@type"], "getStickerSet");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"stickerSet","id":"98","stickers":[{"sticker":{"id":71},"format":{"@type":"stickerFormatWebm"},"full_type":{"custom_emoji_id":"5"}},{"sticker":{"id":72}}]}),
    );
    assert_eq!(late.try_recv().unwrap().unwrap(), json!(71));
    let list = serde_json::to_value(m.snapshot(1)).unwrap()["dialogs"].clone();
    assert_eq!(
        (&list[0]["emoji"], &list[0]["premium"]),
        (&json!("77"), &json!(true))
    );
}

#[test]
fn moods_for_the_search_of_emoji() {
    let mut m = model();
    let (sent, mut moods) = inspect(&mut m, json!({"kind":"moods"}));
    assert_eq!(sent[0]["type"]["@type"], "emojiCategoryTypeDefault");
    let icon = |id: i64| json!({"sticker":{"id":id},"format":{"@type":"stickerFormatTgs"},"full_type":{"custom_emoji_id":"5","needs_repainting":true}});
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"emojiCategories","categories":[
            {"name":"Любовь","icon":icon(61),"source":{"@type":"emojiCategorySourceSearch","emojis":["❤","😍"]}},
            {"name":"Premium","icon":icon(62),"source":{"@type":"emojiCategorySourcePremium"}}]}),
    );
    assert_eq!(
        moods.try_recv().unwrap().unwrap(),
        json!([{"name":"Любовь","file":61,"emojis":["❤","😍"]}])
    );
    // Its picture can be asked for like any other.
    let (sent, _) = inspect(&mut m, json!({"kind":"preview","file":61}));
    assert_eq!(sent[0]["file_id"], 61);
    // A few emoji at once, but not a whole book.
    let ask = |m: &mut Model, n: usize| {
        let emoji = vec!["😍"; n].join(" ");
        inspect(m, json!({"kind":"stickers","emoji":emoji,"custom":true})).0
    };
    assert_eq!(ask(&mut m, 8)[0]["@type"], "searchStickers");
    assert!(ask(&mut m, 90).is_empty());
}

#[test]
fn round_video_must_be_square() {
    let mut m = model();
    command(&mut m, json!({"kind":"open","chat":5}));
    let clip = |width: u16| {
        let cfg = mp4::Mp4Config {
            major_brand: "isom".parse().unwrap(),
            minor_version: 0,
            compatible_brands: vec![],
            timescale: 1000,
        };
        let mut w = mp4::Mp4Writer::write_start(std::io::Cursor::new(vec![]), &cfg).unwrap();
        let avc = mp4::AvcConfig {
            width,
            height: 384,
            seq_param_set: vec![103, 66, 0, 30],
            pic_param_set: vec![104, 238],
        };
        w.add_track(&avc.into()).unwrap();
        w.write_end().unwrap();
        STANDARD.encode(w.into_writer().into_inner())
    };
    for (width, sends) in [(384, true), (640, false)] {
        let (sent, _) = command(
            &mut m,
            json!({"kind":"round","chat":5,"video":clip(width),"duration":3,"length":384,"answer":null}),
        );
        assert_eq!(!sent.is_empty(), sends);
        if sends {
            let note = &sent[0]["input_message_content"]["video_note"];
            assert!(std::path::Path::new(string(&note["video_note"]["path"])).exists());
        }
    }
}

#[test]
fn who_has_read_and_when() {
    let mut m = model();
    command(&mut m, json!({"kind":"open","chat":5}));
    for (id, out) in [(1, true), (2, false)] {
        event(
            &mut m,
            json!({"@type":"updateNewMessage","message":{"id":id,"chat_id":5,"is_outgoing":out,"content":{"@type":"messageText","text":{"text":"а"}}}}),
        );
    }
    // Only about own messages.
    assert!(inspect(&mut m, json!({"kind":"read","chat":5,"id":2}))
        .0
        .is_empty());
    let mut ask = |answer: Value| {
        let (sent, mut rx) = inspect(&mut m, json!({"kind":"read","chat":5,"id":1}));
        assert_eq!(sent[0]["@type"], "getMessageReadDate");
        reply(&mut m, &sent[0], answer);
        rx.try_recv().unwrap().unwrap()
    };
    assert_eq!(
        ask(json!({"@type":"messageReadDateRead","read_date":77})),
        json!({"at":77})
    );
    assert_eq!(
        ask(json!({"@type":"messageReadDateMyPrivacyRestricted"})),
        json!({"why":"mine"})
    );
    let id = group(&mut m, 44, false, json!({"@type":"chatMemberStatusMember"}));
    command(&mut m, json!({"kind":"open","chat":id}));
    event(
        &mut m,
        json!({"@type":"updateNewMessage","message":{"id":3,"chat_id":id,"is_outgoing":true,"content":{"@type":"messageText","text":{"text":"а"}}}}),
    );
    let (sent, mut rx) = inspect(&mut m, json!({"kind":"read","chat":id,"id":3}));
    assert_eq!(sent[0]["@type"], "getMessageViewers");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"messageViewers","viewers":[{"user_id":5,"view_date":9}]}),
    );
    let seen = rx.try_recv().unwrap().unwrap();
    assert_eq!(seen["viewers"][0]["at"], 9);
}

#[test]
fn the_list_shows_whether_a_message_is_read() {
    let mut m = model();
    let mut last = |message: Value, read: i64| {
        event(
            &mut m,
            json!({"@type":"updateChatLastMessage","chat_id":5,"last_message":message,"positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}),
        );
        event(
            &mut m,
            json!({"@type":"updateChatReadOutbox","chat_id":5,"last_read_outbox_message_id":read}),
        );
        serde_json::to_value(m.snapshot(1)).unwrap()["dialogs"][0]["tick"].clone()
    };
    let text = |id: i64, more: Value| {
        let mut v = json!({"id":id,"is_outgoing":true,"content":{"@type":"messageText","text":{"text":"а"}}});
        for (k, x) in more.as_object().unwrap() {
            v[k] = x.clone();
        }
        v
    };
    let pending = json!({"sending_state":{"@type":"messageSendingStatePending"}});
    assert_eq!(last(text(8, pending), 5), "clock");
    assert_eq!(last(text(8, json!({})), 5), "check");
    assert_eq!(last(text(8, json!({})), 8), "checks");
    assert_eq!(last(text(8, json!({"is_outgoing":false})), 8), "");
}

#[test]
fn the_cover_of_a_track_is_found_where_it_is() {
    let mut m = model();
    let track = |id: i64, more: Value| {
        let mut audio = json!({"title":"Песня","audio":{"id":id + 100,"size":9}});
        audio
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        json!({"@type":"messages","messages":[{"id":id,"chat_id":5,"can_be_saved":true,"content":{"@type":"messageAudio","audio":audio}}]})
    };
    let open = command(&mut m, json!({"kind":"open","chat":5})).0;
    let page = open
        .iter()
        .find(|q| q["@type"] == "getChatHistory")
        .unwrap()
        .clone();
    let mut both = track(1, json!({"album_cover_thumbnail":{"file":{"id":9}}}));
    let bare = track(2, json!({}))["messages"][0].clone();
    both["messages"].as_array_mut().unwrap().push(bare);
    reply(&mut m, &page, both);
    let key = |m: &Model, id: i64| m.thread.rows[&id].attachment.as_ref().unwrap().key.clone();
    let first = json!({"kind":"art","key":key(&m, 1)});
    let done = json!({"@type":"file","id":9,"local":{"is_downloading_completed":true,"path":"a"}});
    let (sent, mut got) = inspect(&mut m, first.clone());
    assert_eq!(sent[0]["file_id"], 9);
    reply(&mut m, &sent[0], done);
    assert_eq!(got.try_recv().unwrap().unwrap()["path"], "a");
    // Telegram gives nothing: the beginning of the track itself is looked through.
    let (sent, mut got) = inspect(&mut m, first);
    let next = reply(&mut m, &sent[0], json!({"@type":"error","code":400}));
    assert_eq!(
        (num(&next[0]["file_id"]), num(&next[0]["limit"])),
        (101, crate::cover::HEAD)
    );
    let part =
        json!({"@type":"file","id":101,"local":{"is_downloading_completed":false,"path":"part"}});
    reply(&mut m, &next[0], part);
    assert_eq!(got.try_recv().unwrap().unwrap()["tags"], "part");
    let second = json!({"kind":"art","key":key(&m, 2)});
    let (sent, mut got) = inspect(&mut m, second);
    assert_eq!(sent[0]["file_id"], 102);
    // Nothing came at all.
    reply(&mut m, &sent[0], json!({"@type":"error","code":400}));
    assert!(got.try_recv().is_err());
}

#[test]
fn a_sticker_of_a_chat_leads_to_its_set() {
    let mut m = model();
    let sticker = |id: i64, set: &str| {
        json!({"@type":"sticker","set_id":set,"sticker":{"id":id,"size":5},"format":{"@type":"stickerFormatWebp"},
            "width":512,"height":512,"emoji":"🙂","full_type":{"@type":"stickerFullTypeRegular"}})
    };
    let row = |id: i64, content: Value| json!({"id":id,"chat_id":5,"can_be_saved":true,"content":content});
    let open = command(&mut m, json!({"kind":"open","chat":5})).0;
    let page = open.iter().find(|q| q["@type"] == "getChatHistory");
    let page = page.unwrap().clone();
    reply(
        &mut m,
        &page,
        json!({"@type":"messages","messages":[
            row(1, json!({"@type":"messageSticker","sticker":sticker(60,"77")})),
            row(2, json!({"@type":"messageSticker","sticker":sticker(61,"0")})),
            row(3, json!({"@type":"messageAnimatedEmoji","animated_emoji":{"sticker":sticker(62,"5")}})),
        ]}),
    );
    let shown = |m: &Model, id: i64| m.thread.rows[&id].attachment.clone().unwrap();
    assert_eq!(
        [1, 2, 3].map(|id| shown(&m, id).pack),
        ["77", "0", ""].map(String::from)
    );
    // Before the set was looked at, its stickers cannot be kept or sent.
    let keep = |on: bool| json!({"kind":"favorite","file":60,"on":on});
    let (sent, mut answer) = command(&mut m, keep(true));
    assert!(sent.is_empty() && answer.try_recv() == Ok(Err("invalid")));
    let ask = json!({"kind":"set","key":shown(&m, 1).key});
    let (sent, mut set) = inspect(&mut m, ask);
    assert_eq!(
        (&sent[0]["@type"], &sent[0]["set_id"]),
        (&json!("getStickerSet"), &json!("77"))
    );
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"stickerSet","id":"77","title":"Коты","is_installed":true,"is_archived":false,
            "sticker_type":{"@type":"stickerTypeRegular"},"stickers":[sticker(60,"77"),sticker(63,"77")]}),
    );
    let set = set.try_recv().unwrap().unwrap();
    assert_eq!(list(&set["stickers"]).len(), 2);
    assert!(set["installed"] == true && set["custom"] == false);
    let sent = command(&mut m, keep(true)).0;
    assert_eq!(sent[0]["sticker"], json!({"@type":"inputFileId","id":60}));
    let sent = command(&mut m, keep(false)).0;
    assert_eq!(sent[0]["@type"], "removeFavoriteSticker");
    let sent = command(&mut m, json!({"kind":"pack","id":"77","on":false})).0;
    assert_eq!(
        (&sent[0]["@type"], &sent[0]["is_installed"]),
        (&json!("changeStickerSet"), &json!(false))
    );
    // A sticker of no set is shown alone, without a question to Telegram.
    let ask = json!({"kind":"set","key":shown(&m, 2).key});
    let (sent, mut alone) = inspect(&mut m, ask);
    assert!(sent.is_empty());
    assert_eq!(
        alone.try_recv().unwrap().unwrap()["stickers"][0]["file"],
        61
    );
    let (sent, _) = inspect(&mut m, json!({"kind":"set","id":"98"}));
    assert_eq!(sent[0]["set_id"], "98");
}

#[test]
fn the_photo_set_by_the_user_comes_first() {
    let photo = |id: i64| {
        json!({"@type":"chatPhoto","id":id.to_string(),"added_date":id,"sizes":[
        {"width":160,"height":160,"photo":{"id":id * 10}},{"width":640,"height":640,"photo":{"id":id * 10 + 1}}]})
    };
    let mut m = model();
    let (sent, answer) = inspect(&mut m, json!({"kind":"photos","id":5}));
    assert_eq!(sent[0]["@type"], "getUserFullInfo");
    let sent = reply(
        &mut m,
        &sent[0],
        json!({"@type":"userFullInfo","personal_photo":photo(3)}),
    );
    assert_eq!(sent[0]["@type"], "getUserProfilePhotos");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"chatPhotos","total_count":2,"photos":[photo(1),photo(2)]}),
    );
    let list = answer.blocking_recv().unwrap().unwrap();
    let ids: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].clone())
        .collect();
    assert_eq!(ids, [json!("3"), json!("1"), json!("2")]);
    assert_eq!(
        (&list[0]["personal"], &list[1]["personal"]),
        (&json!(true), &Value::Null)
    );
    assert!(list[0]["thumb"].is_string() && list[0]["thumb"] != list[0]["key"]);
}
#[test]
fn the_balance_is_unknown_until_telegram_tells_it() {
    let mut m = model();
    let shown = |m: &Model| serde_json::to_value(m.snapshot(1)).unwrap()["stars"].clone();
    // Nothing is known, and that is not zero.
    assert_eq!(shown(&m), Value::Null);
    let q = m.balance().unwrap();
    assert_eq!(q["@type"], "getStarTransactions");
    assert_eq!((num(&q["owner_id"]["user_id"]), num(&q["limit"])), (9, 1));
    // One question at a time. After a refusal it can be asked again.
    assert!(m.balance().is_none());
    reply(&mut m, &q, json!({"@type":"error","code":500}));
    assert!(shown(&m).is_null() && !m.counted());
    let q = m.balance().unwrap();
    m.dirty = false;
    let page = |stars: i64| json!({"@type":"starTransactions","star_amount":{"star_count":stars},"transactions":[],"next_offset":""});
    reply(&mut m, &q, page(63));
    assert!(m.dirty && m.counted());
    assert_eq!(shown(&m), 63);
    // Back to this account: the old number stays until the new one is there.
    let mut sent = vec![];
    m.wake(|q| sent.push(q));
    assert_eq!((sent.len(), shown(&m)), (1, json!(63)));
    reply(&mut m, &sent[0], page(0));
    assert_eq!(shown(&m), 0);
    // Before the account is known there is nobody to ask about.
    assert!(Model::default().balance().is_none());
}
#[test]
fn the_quick_reaction_is_that_of_the_account() {
    let mut m = model();
    let shown = |m: &Model| serde_json::to_value(m.snapshot(1)).unwrap()["quick"].clone();
    assert_eq!(shown(&m), Value::Null);
    let told = |t: Value| json!({"@type":"updateDefaultReactionType","reaction_type":t});
    let tree = json!({"@type":"reactionTypeCustomEmoji","custom_emoji_id":"5368324170671202286"});
    event(&mut m, told(tree.clone()));
    assert_eq!(
        shown(&m),
        json!({"emoji":"","custom":"5368324170671202286"})
    );
    event(
        &mut m,
        told(json!({"@type":"reactionTypeEmoji","emoji":"❤"})),
    );
    assert_eq!(shown(&m), json!({"emoji":"❤","custom":null}));
    // A choice made here goes to Telegram, which tells it to all devices.
    let (sent, _) = command(
        &mut m,
        json!({"kind":"quick","emoji":"","custom":"5368324170671202286"}),
    );
    assert_eq!(sent[0]["@type"], "setDefaultReactionType");
    assert_eq!(sent[0]["reaction_type"], tree);
    for wrong in [
        json!({"kind":"quick","emoji":"","custom":null}),
        json!({"kind":"quick","emoji":"","custom":"x"}),
        json!({"kind":"quick","emoji":"🔥","custom":"5"}),
    ] {
        assert!(command(&mut m, wrong).0.is_empty());
    }
}
