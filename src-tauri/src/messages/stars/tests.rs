use super::*;

fn inspect(m: &mut Model, v: Value) -> (Vec<Value>, oneshot::Receiver<Option<Value>>) {
    let (answer, result) = oneshot::channel();
    let mut sent = vec![];
    let request = serde_json::from_value(v).unwrap();
    m.command(
        (Command::Inspect { request, answer }, oneshot::channel().0),
        |q| sent.push(q),
    );
    (sent, result)
}
fn reply(m: &mut Model, q: &Value, mut v: Value) -> Vec<Value> {
    v["@extra"] = q["@extra"].clone();
    let mut sent = vec![];
    m.event(&v, |q| sent.push(q));
    sent
}
fn answer(mut rx: oneshot::Receiver<Option<Value>>) -> Value {
    rx.try_recv().unwrap().unwrap()
}
fn form(provider: Value) -> Value {
    json!({"@type":"paymentForm","id":"77","type":{"@type":"paymentFormTypeRegular","payment_provider_user_id":3,
        "invoice":{"currency":"EUR","price_parts":[{"label":"500","amount":1099}],"is_test":false,"terms_of_service_url":"https://telegram.org/tos"},
        "payment_provider":provider,"additional_payment_options":[{"title":"Другой способ","url":"https://pay.example/"},{"title":"x","url":"http://bad/"}],
        "saved_credentials":[{"id":"c1","title":"Visa *4242"}],"can_save_credentials":true,"need_password":false}})
}
const OFFER: &str =
    r#"{"@type":"starPaymentOption","currency":"EUR","amount":1099,"star_count":500}"#;
fn opened() -> Model {
    let mut m = Model::default();
    let ask = json!({"kind":"checkout","stars":500,"currency":"EUR","amount":1099});
    // Nothing can be bought before Telegram has offered it, and not for another price.
    assert!(inspect(&mut m, ask.clone()).0.is_empty());
    let (sent, rx) = inspect(&mut m, json!({"kind":"offers"}));
    assert_eq!(sent[0]["@type"], "getStarPaymentOptions");
    let offer: Value = serde_json::from_str(OFFER).unwrap();
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"starPaymentOptions","options":[offer]}),
    );
    assert_eq!(answer(rx)[0]["stars"], 500);
    let cheap = json!({"kind":"checkout","stars":500,"currency":"EUR","amount":1});
    assert!(inspect(&mut m, cheap).0.is_empty());
    let (sent, rx) = inspect(&mut m, ask);
    let purpose = &sent[0]["input_invoice"]["purpose"];
    assert_eq!(sent[0]["@type"], "getPaymentForm");
    assert_eq!(
        (
            &purpose["star_count"],
            &purpose["amount"],
            &purpose["currency"]
        ),
        (&json!(500), &json!(1099), &json!("EUR"))
    );
    reply(
        &mut m,
        &sent[0],
        form(
            json!({"@type":"paymentProviderSmartGlocal","public_token":"pub","tokenize_url":"https://tgb.smart-glocal.com/cds/v1/tokenize/card"}),
        ),
    );
    let shown = answer(rx);
    assert_eq!(shown["total"], 1099);
    assert_eq!(shown["provider"]["kind"], "smart");
    assert_eq!(shown["pages"].as_array().unwrap().len(), 1);
    assert_eq!(shown["cards"][0]["title"], "Visa *4242");
    m
}
fn pay(more: Value) -> Value {
    let mut v = json!({"kind":"pay","form":"77","credentials":null,"saved":null,"save":false,"password":null});
    for (k, x) in more.as_object().unwrap() {
        v[k] = x.clone();
    }
    v
}

#[test]
fn stars_are_paid_once_for_the_shown_price() {
    let mut m = opened();
    let card = pay(json!({"credentials":"{\"type\":\"card\",\"token\":\"t\"}"}));
    assert!(inspect(&mut m, pay(json!({"credentials":"no"})))
        .0
        .is_empty());
    assert!(inspect(&mut m, pay(json!({}))).0.is_empty());
    let (sent, rx) = inspect(&mut m, card.clone());
    let q = &sent[0];
    assert_eq!(q["@type"], "sendPaymentForm");
    assert_eq!(q["payment_form_id"], "77");
    assert_eq!(q["input_invoice"]["purpose"]["star_count"], 500);
    assert_eq!(q["credentials"]["@type"], "inputCredentialsNew");
    // A second press while the first payment is on its way does nothing.
    assert!(inspect(&mut m, card.clone()).0.is_empty());
    reply(
        &mut m,
        q,
        json!({"@type":"error","code":400,"message":"PAYMENT_FAILED"}),
    );
    assert_eq!(answer(rx)["error"], "card");
    // Another card may be tried with the same form.
    let (sent, rx) = inspect(&mut m, card.clone());
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"paymentResult","success":false,"verification_url":"https://bank.example/3ds"}),
    );
    assert_eq!(answer(rx)["verify"], "https://bank.example/3ds");
    // The form is used up.
    assert!(inspect(&mut m, card).0.is_empty());
}

#[test]
fn a_saved_card_needs_the_password() {
    let mut m = opened();
    let (sent, rx) = inspect(&mut m, pay(json!({"saved":"c1"})));
    assert_eq!(sent[0]["credentials"]["saved_credentials_id"], "c1");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"error","code":400,"message":"Temporary password required to use saved credentials"}),
    );
    assert_eq!(answer(rx)["error"], "password");
    let with = pay(json!({"saved":"c1","password":"secret"}));
    let (sent, rx) = inspect(&mut m, with.clone());
    assert_eq!(sent[0]["@type"], "createTemporaryPassword");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"error","code":400,"message":"PASSWORD_HASH_INVALID"}),
    );
    assert_eq!(answer(rx)["error"], "wrong");
    let (sent, rx) = inspect(&mut m, with);
    let sent = reply(
        &mut m,
        &sent[0],
        json!({"@type":"temporaryPasswordState","has_password":true,"valid_for":600}),
    );
    assert_eq!(sent[0]["@type"], "sendPaymentForm");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"paymentResult","success":true,"verification_url":""}),
    );
    assert_eq!(answer(rx)["done"], true);
}

#[test]
fn forms_that_cannot_be_filled_are_refused() {
    let mut m = opened();
    let ask = json!({"kind":"checkout","stars":500,"currency":"EUR","amount":1099});
    let (sent, rx) = inspect(&mut m, ask.clone());
    let mut other = form(json!({"@type":"paymentProviderOther","url":"https://pay.example/form"}));
    other["type"]["invoice"]["need_shipping_address"] = json!(true);
    reply(&mut m, &sent[0], other);
    assert_eq!(answer(rx)["error"], "rejected");
    let (sent, rx) = inspect(&mut m, ask);
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"error","code":400,"message":"STARS_BLOCKED <b>"}),
    );
    assert_eq!(
        answer(rx),
        json!({"error":"rejected","code":"STARS_BLOCKED b"})
    );
}

#[test]
fn gifts_are_shown_with_their_picture() {
    let mut m = Model::default();
    let mut event = |v: Value| m.event(&v, |_| {});
    for (id, name) in [(5, "Анна"), (9, "Я")] {
        event(
            json!({"@type":"updateUser","user":{"id":id,"first_name":name,"last_name":"","type":{"@type":"userTypeRegular"}}}),
        );
    }
    event(
        json!({"@type":"updateNewChat","chat":{"id":5,"title":"Анна","type":{"@type":"chatTypePrivate","user_id":5},"positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}),
    );
    m.command((Command::Open { chat: 5 }, oneshot::channel().0), |_| {});
    let sticker = |id: i64| json!({"sticker":{"id":id},"format":{"@type":"stickerFormatTgs"}});
    let user = |id: i64| json!({"@type":"messageSenderUser","user_id":id});
    let regular = json!({"@type":"messageGift","gift":{"id":"8","sticker":sticker(3),"star_count":50},"sender_id":user(5),"receiver_id":user(9),
        "text":{"text":"С праздником","entities":[]}});
    let unique = json!({"@type":"messageUpgradedGift","gift":{"title":"Мишка","number":42,"model":{"sticker":sticker(4)},
        "symbol":{"sticker":{"id":"7","full_type":{"custom_emoji_id":"88"}}},"backdrop":{"colors":{"center_color":255,"edge_color":65280,"symbol_color":3,"text_color":16777215}}},"sender_id":user(9),"receiver_id":user(5)});
    let stars = json!({"@type":"messageGiftedStars","gifter_user_id":5,"receiver_user_id":0,"star_count":250});
    for (id, out, content) in [(1, false, regular), (2, true, unique), (3, false, stars)] {
        // Telegram does not let service messages be saved, the picture is shown anyway.
        m.event(
            &json!({"@type":"updateNewMessage","message":{"id":id,"chat_id":5,"is_outgoing":out,"can_be_saved":false,"content":content}}),
            |_| {},
        );
    }
    let state = serde_json::to_value(m.snapshot(1)).unwrap();
    let row = |i: usize| &state["messages"][i];
    assert_eq!(row(0)["attachment"]["kind"], "tgs");
    assert_eq!(
        (
            &row(0)["gift"]["from"],
            &row(0)["gift"]["stars"],
            &row(0)["gift"]["note"]
        ),
        (&json!("Анна"), &json!(50), &json!("С праздником"))
    );
    assert_eq!(row(1)["gift"]["title"], "Мишка #42");
    assert_eq!(row(1)["gift"]["to"], "Анна");
    assert_eq!(
        row(1)["gift"]["paint"],
        json!({"center":"#0000ff","edge":"#00ff00","linear":false,"ink":"#ffffff","symbol":"#000003","pattern":"88"})
    );
    assert_eq!(row(2)["gift"]["stars"], 250);
    assert!(row(2)["attachment"].is_null());
}

#[test]
fn sold_out_gifts_are_bought_from_their_owners() {
    let mut m = Model::default();
    m.event(
        &json!({"@type":"updateUser","user":{"id":5,"first_name":"Анна","type":{"@type":"userTypeRegular"}}}),
        |_| {},
    );
    let gift = |id: &str, left: Value, auction: Value, resale: i64| {
        json!({"gift":{"id":id,"star_count":50,"sticker":{"sticker":{"id":3}},"overall_limits":left,"auction_info":auction},
        "resale_count":resale,"min_resale_star_count":resale * 9,"title":"Мишка"})
    };
    let gone = json!({"total_count":100,"remaining_count":0});
    let (sent, rx) = inspect(&mut m, json!({"kind":"gifts"}));
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"availableGifts","gifts":[gift("1",Value::Null,Value::Null,0),gift("2",gone.clone(),Value::Null,30),
            gift("3",Value::Null,json!({"id":"a"}),0),gift("4",gone,json!({"id":"a"}),2)]}),
    );
    let list = answer(rx);
    let shown: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|g| (string(&g["id"]), g["direct"] == true, num(&g["floor"])))
        .collect();
    assert_eq!(shown, [("1", true, 0), ("2", false, 270), ("4", false, 18)]);

    let ask = json!({"kind":"market","gift":"2","query":"","order":"price","offset":""});
    let (sent, rx) = inspect(&mut m, ask);
    assert_eq!(sent[0]["@type"], "searchGiftsForResale");
    assert_eq!(sent[0]["for_stars"], true);
    let sale = |name: &str, more: Value| {
        let mut g = json!({"name":name,"title":"Мишка","number":7,"model":{"name":"Космос","sticker":{"sticker":{"id":4}}},
            "backdrop":{"name":"Чёрный","colors":{"center_color":1,"edge_color":2}},"symbol":{"name":"Звезда","sticker":{"id":"9"}},"resale_parameters":{"star_count":270}});
        for (k, x) in more.as_object().unwrap() {
            g[k] = x.clone();
        }
        json!({"gift":g,"received_gift_id":""})
    };
    let mut own = sale("own", json!({}));
    own["received_gift_id"] = json!("mine");
    let ton = json!({"resale_parameters":{"star_count":270,"gram_only":true}});
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"giftsForResale","total_count":4,"next_offset":"n","gifts":[sale("Bear-7",json!({})),own,sale("ton",ton),
            sale("chain",json!({"uses_on_chain_resale":true}))]}),
    );
    let page = answer(rx);
    assert_eq!(page["items"].as_array().unwrap().len(), 1);
    assert_eq!(page["items"][0]["model"], "Космос");
    assert_eq!(page["items"][0]["paint"]["pattern"], "9");
    assert_eq!(page["next"], "n");

    let mut buy = |name: &str, stars: i64| {
        let (tx, rx) = oneshot::channel();
        let mut sent = vec![];
        let c =
            json!({"kind":"resold","user":5,"name":name,"stars":stars,"text":"","private":false});
        m.command((serde_json::from_value(c).unwrap(), tx), |q| sent.push(q));
        (sent, rx)
    };
    // Only what was shown, and only for the price that was shown.
    assert!(buy("Bear-7", 1).0.is_empty());
    assert!(buy("ton", 270).0.is_empty());
    let (sent, mut rx) = buy("Bear-7", 270);
    assert_eq!(sent[0]["@type"], "sendResoldGift");
    assert_eq!(sent[0]["price"]["star_count"], 270);
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"giftResaleResultPriceIncreased","price":{"star_count":400}}),
    );
    assert_eq!(rx.try_recv().unwrap(), Err("price"));
}

#[test]
fn the_gift_button_belongs_to_both_sides() {
    let mut m = Model::default();
    for id in [5, 9] {
        m.event(
            &json!({"@type":"updateUser","user":{"id":id,"first_name":"Анна","type":{"@type":"userTypeRegular"}}}),
            |_| {},
        );
    }
    m.dialogs.own(9);
    m.event(
        &json!({"@type":"updateNewChat","chat":{"id":5,"title":"Анна","type":{"@type":"chatTypePrivate","user_id":5},"positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}),
        |_| {},
    );
    let mut sent = vec![];
    m.command((Command::Open { chat: 5 }, oneshot::channel().0), |q| {
        sent.push(q)
    });
    let asked: Vec<_> = sent
        .into_iter()
        .filter(|q| kind(q) == "getUserFullInfo")
        .collect();
    assert_eq!(asked.len(), 2);
    let full = |on: bool, takes: bool| {
        json!({"@type":"userFullInfo","birthdate":{"day":3,"month":4},
        "gift_settings":{"show_gift_button":on,"accepted_gift_types":{"limited_gifts":takes}}})
    };
    let shown = |m: &Model| serde_json::to_value(m.snapshot(1)).unwrap()["giving"].clone();
    assert!(shown(&m).is_null());
    reply(&mut m, &asked[0], full(false, true));
    assert_eq!(shown(&m), json!({"button":false,"day":3,"month":4}));
    // The own setting is enough.
    reply(&mut m, &asked[1], full(true, true));
    assert_eq!(shown(&m)["button"], true);
    // A person who takes no gifts is not offered them.
    m.event(
        &json!({"@type":"updateUserFullInfo","user_id":5,"user_full_info":full(true, false)}),
        |_| {},
    );
    assert!(shown(&m).is_null());
}

#[test]
fn a_received_gift_tells_its_story() {
    let mut m = Model::default();
    for (id, name) in [(5, "Анна"), (9, "Пётр")] {
        m.event(
            &json!({"@type":"updateUser","user":{"id":id,"first_name":name,"type":{"@type":"userTypeRegular"}}}),
            |_| {},
        );
    }
    let user = |id: i64| json!({"@type":"messageSenderUser","user_id":id});
    let sticker = json!({"sticker":{"id":3}});
    let mille = |n: i64| json!({"@type":"upgradedGiftAttributeRarityPerMille","per_mille":n});
    let unique = json!({"name":"Bear-42","title":"Мишка","number":42,"owner_id":user(9),"total_upgraded_count":7,"max_upgraded_count":100,
        "model":{"name":"Космос","sticker":sticker,"rarity":mille(15)},"symbol":{"name":"Звезда","sticker":{"id":"9"},"rarity":mille(20)},
        "backdrop":{"name":"Чёрный","colors":{"center_color":1,"edge_color":2},"rarity":{"@type":"upgradedGiftAttributeRarityEpic"}},
        "original_details":{"sender_id":user(5),"receiver_id":user(9),"date":70,"text":{"text":"Держи"}}});
    let (sent, rx) = inspect(&mut m, json!({"kind":"received","id":9,"offset":""}));
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"receivedGifts","total_count":2,"next_offset":"","gifts":[
            {"date":80,"sender_id":user(5),"text":{"text":"Ура"},"is_private":true,"gift":{"@type":"sentGiftUpgraded","gift":unique}},
            {"date":90,"text":{"text":""},"gift":{"@type":"sentGiftRegular","gift":{"id":"1","star_count":50,"sticker":sticker,
                "overall_limits":{"total_count":1000,"remaining_count":3}}}}]}),
    );
    let list = answer(rx)["items"].clone();
    assert_eq!(list[0]["from"], json!({"id":5,"name":"Анна","avatar":0}));
    assert_eq!(list[0]["private"], true);
    let facts = &list[0]["facts"];
    assert_eq!(facts["owner"]["name"], "Пётр");
    let rare: Vec<_> = list_of(&facts["traits"], "rare");
    assert_eq!(rare, ["1,5%", "эпический", "2%"]);
    assert_eq!(
        (&facts["issued"], &facts["total"]),
        (&json!(7), &json!(100))
    );
    assert_eq!(
        facts["first"],
        json!({"from":{"id":5,"name":"Анна","avatar":0},"to":{"id":9,"name":"Пётр","avatar":0},"date":70,"text":"Держи"})
    );
    // The giver may stay unknown.
    assert!(list[1]["from"].is_null());
    assert_eq!(list[1]["facts"], json!({"total":1000,"left":3}));

    let (sent, rx) = inspect(&mut m, json!({"kind":"worth","name":"Bear-42"}));
    assert_eq!(sent[0]["@type"], "getUpgradedGiftValueInfo");
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"upgradedGiftValueInfo","currency":"USD","value":1250,"is_value_average":true,"initial_sale_date":60,
            "initial_sale_star_count":500,"last_sale_date":0,"last_sale_price":0}),
    );
    assert_eq!(answer(rx)["stars"], 500);
}
#[test]
fn hidden_gifts_are_seen_only_by_their_owner() {
    let mut m = Model::default();
    m.dialogs.own(9);
    let channel = |m: &mut Model, id: i64, post: bool| {
        let chat = -1_000_000_000_000 - id;
        m.event(
            &json!({"@type":"updateNewChat","chat":{"id":chat,"title":"Канал","positions":[],
                "type":{"@type":"chatTypeSupergroup","supergroup_id":id,"is_channel":true}}}),
            |_| {},
        );
        m.event(
            &json!({"@type":"updateSupergroup","supergroup":{"id":id,"is_channel":true,
                "status":{"@type":"chatMemberStatusAdministrator","rights":{"can_post_messages":post}}}}),
            |_| {},
        );
        chat
    };
    let (own, other) = (channel(&mut m, 44, true), channel(&mut m, 45, false));
    for (id, mine) in [(9, true), (5, false), (own, true), (other, false)] {
        let (sent, rx) = inspect(&mut m, json!({"kind":"received","id":id,"offset":""}));
        let q = &sent[0];
        let owner = &q["owner_id"];
        if id > 0 {
            assert_eq!(*owner, json!({"@type":"messageSenderUser","user_id":id}));
        } else {
            assert_eq!(*owner, json!({"@type":"messageSenderChat","chat_id":id}));
        }
        assert_eq!(q["exclude_unsaved"], !mine);
        let gift = json!({"@type":"sentGiftRegular","gift":{"id":"1","star_count":50,"sticker":{"sticker":{"id":3}}}});
        reply(
            &mut m,
            q,
            json!({"@type":"receivedGifts","total_count":3,"next_offset":"","gifts":[
                {"received_gift_id":"a","is_saved":false,"date":80,"gift":gift},
                {"received_gift_id":"b","is_saved":true,"is_pinned":true,"date":70,"gift":gift},
                {"received_gift_id":"c","is_saved":false,"was_refunded":true,"date":60,"gift":gift}]}),
        );
        let list = answer(rx)["items"].clone();
        let hidden: Vec<_> = (0..3).map(|i| list[i]["own"]["hidden"] == true).collect();
        // What was given back cannot be shown or hidden any more.
        assert_eq!(hidden, [mine, false, false]);
        assert_eq!(
            list[0]["own"]["id"],
            if mine { json!("a") } else { Value::Null }
        );
        assert_eq!(list[1]["pinned"], true);
        assert!(list[2]["own"].is_null());
    }
}
#[test]
fn a_gift_goes_only_for_the_price_that_was_shown() {
    let mut m = Model::default();
    let day = 86_400;
    m.event(
        &json!({"@type":"updateOption","name":"gift_sell_period","value":{"@type":"optionValueInteger","value":(90 * day).to_string()}}),
        |_| {},
    );
    m.event(
        &json!({"@type":"updateUser","user":{"id":9,"first_name":"Я","is_contact":false,"type":{"@type":"userTypeRegular"}}}),
        |_| {},
    );
    m.dialogs.own(9);
    let run = |m: &mut Model, cmd: Command| {
        let mut sent = vec![];
        m.command((cmd, oneshot::channel().0), |q| sent.push(q));
        sent.pop()
    };
    let sell = |id: &str, stars| Command::SellGift {
        id: id.into(),
        stars,
    };
    let drop = |id: &str| Command::DropGift { id: id.into() };
    // Nothing was shown yet.
    assert!(run(&mut m, sell("new", 13)).is_none());
    assert!(run(&mut m, drop("new")).is_none());
    let (sent, rx) = inspect(&mut m, json!({"kind":"received","id":9,"offset":""}));
    let now = crate::archive::now();
    let gift = |id: &str, age: i64, stars: i64, drop: bool| {
        json!({"received_gift_id":id,"is_saved":true,"date":now - age * day,"sell_star_count":stars,"can_be_deleted":drop,
            "gift":{"@type":"sentGiftRegular","gift":{"id":"1","star_count":15,"sticker":{"sticker":{"id":3}}}}})
    };
    let gifts = [
        gift("new", 3, 13, true),
        gift("old", 91, 13, true),
        gift("kept", 3, 0, false),
    ];
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"receivedGifts","total_count":3,"next_offset":"","gifts":gifts}),
    );
    let list = answer(rx)["items"].clone();
    let own = |i: usize| (num(&list[i]["own"]["sell"]), list[i]["own"]["drop"] == true);
    // After ninety days Telegram gives nothing for it, but it can still be deleted.
    assert_eq!(
        [own(0), own(1), own(2)],
        [(13, true), (0, true), (0, false)]
    );
    assert_eq!(num(&list[0]["own"]["until"]), now + 87 * day);
    assert!(run(&mut m, sell("new", 500)).is_none());
    assert!(run(&mut m, sell("old", 13)).is_none());
    assert!(run(&mut m, sell("kept", 0)).is_none());
    assert!(run(&mut m, drop("kept")).is_none());
    let q = run(&mut m, sell("new", 13)).unwrap();
    assert_eq!(
        (&q["@type"], &q["received_gift_id"]),
        (&json!("sellGift"), &json!("new"))
    );
    // Until Telegram has answered nothing else is asked about it.
    assert!(run(&mut m, sell("new", 13)).is_none());
    assert!(run(&mut m, drop("new")).is_none());
    let mut refusal = json!({"@type":"error","code":400,"message":"NO"});
    refusal["@extra"] = q["@extra"].clone();
    m.event(&refusal, |_| {});
    // It was refused, so it can be tried again.
    let q = run(&mut m, sell("new", 13)).unwrap();
    m.event(&json!({"@type":"ok","@extra":q["@extra"]}), |_| {});
    assert!(run(&mut m, sell("new", 13)).is_none());
    assert!(run(&mut m, drop("new")).is_none());
    let q = run(&mut m, drop("old")).unwrap();
    assert_eq!(
        (&q["@type"], &q["received_gift_id"]),
        (&json!("deleteGift"), &json!("old"))
    );
    // Telegram may send an old copy of the message about it: it is not offered again.
    let message = |id: &str| {
        json!({"@type":"messageGift","received_gift_id":id,"is_saved":true,"sell_star_count":13,"can_be_deleted":true,
            "gift":{"id":"1","star_count":15,"sticker":{}}})
    };
    let told = |m: &Model, id: &str| {
        serde_json::to_value(Present::parse(&message(id), false, now, &m.dialogs)).unwrap()
    };
    let sold = told(&m, "new");
    assert!(sold["own"].is_null() && sold["converted"] == true);
    // This one is only on its way.
    assert_eq!(told(&m, "old")["own"]["id"], "old");
}
#[test]
fn the_time_to_sell_a_gift_ends_in_an_open_window() {
    let own = |until: i64| Own {
        id: "a".into(),
        hidden: false,
        sell: 13,
        until,
        drop: true,
    };
    let now = crate::archive::now();
    assert_eq!(
        [own(0).price(), own(now + 60).price(), own(now - 1).price()],
        [13, 13, 0]
    );
}
fn list_of<'a>(v: &'a Value, key: &str) -> Vec<&'a str> {
    list(v).iter().map(|x| string(&x[key])).collect()
}

#[test]
fn the_ledger_of_stars_names_people_and_gifts() {
    let mut m = Model::default();
    m.event(
        &json!({"@type":"updateUser","user":{"id":5,"first_name":"Анна","type":{"@type":"userTypeRegular"},"profile_photo":{"small":{"id":77}}}}),
        |_| {},
    );
    let (sent, rx) = inspect(&mut m, json!({"kind":"ledger","way":"out","offset":""}));
    assert_eq!(sent[0]["@type"], "getStarTransactions");
    assert_eq!(
        sent[0]["direction"]["@type"],
        "transactionDirectionOutgoing"
    );
    let user = json!({"@type":"messageSenderUser","user_id":5});
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"starTransactions","star_amount":{"star_count":63,"nanostar_count":600000000},"next_offset":"n","transactions":[
            {"id":"a","star_amount":{"star_count":-100},"date":80,"is_refund":false,"type":{"@type":"starTransactionTypeGiftPurchase","owner_id":user,"gift":{"sticker":{"sticker":{"id":3}}}}},
            {"id":"b","star_amount":{"star_count":100},"date":70,"is_refund":false,"type":{"@type":"starTransactionTypePremiumBotDeposit"}}]}),
    );
    let page = answer(rx);
    assert_eq!(page["balance"], 63.6);
    assert_eq!(
        page["items"][0]["who"],
        json!({"id":5,"name":"Анна","avatar":77})
    );
    assert_eq!(page["items"][0]["kind"], "GiftPurchase");
    assert_eq!(page["items"][0]["stars"], -100.0);
    assert_eq!(page["items"][0]["sticker"]["file"], 3);
    assert!(page["items"][1]["who"].is_null());
}

#[test]
fn stars_for_a_friend_are_another_purchase() {
    let mut m = opened();
    // The price for oneself is not a price for a friend.
    let ask = json!({"kind":"checkout","friend":5,"stars":500,"currency":"EUR","amount":1099});
    assert!(inspect(&mut m, ask.clone()).0.is_empty());
    let (sent, rx) = inspect(&mut m, json!({"kind":"offers","friend":5}));
    assert_eq!(sent[0]["@type"], "getStarGiftPaymentOptions");
    assert_eq!(sent[0]["user_id"], 5);
    let offer: Value = serde_json::from_str(OFFER).unwrap();
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"starPaymentOptions","options":[offer]}),
    );
    assert_eq!(answer(rx)[0]["stars"], 500);
    let (sent, _rx) = inspect(&mut m, ask);
    let purpose = &sent[0]["input_invoice"]["purpose"];
    assert_eq!(purpose["@type"], "telegramPaymentPurposeGiftedStars");
    assert_eq!(purpose["user_id"], 5);
    assert_eq!(purpose["star_count"], 500);
}
#[test]
fn premium_is_bought_with_an_invoice_that_was_offered() {
    let mut m = Model::default();
    let ask = json!({"kind":"subscribe","name":"slug"});
    assert!(inspect(&mut m, ask.clone()).0.is_empty());
    let (sent, rx) = inspect(&mut m, json!({"kind":"premium"}));
    assert_eq!(sent[0]["@type"], "getPremiumState");
    let option = |months: i64, link: Value| {
        json!({"@type":"premiumStatePaymentOption","is_current":months == 1,"is_upgrade":months == 12,
        "payment_option":{"currency":"EUR","amount":months * 399,"discount_percentage":0,"month_count":months,"payment_link":link}})
    };
    reply(
        &mut m,
        &sent[0],
        json!({"@type":"premiumState","state":{"text":"Подписка активна","entities":[]},"payment_options":[
            option(12, json!({"@type":"internalLinkTypeInvoice","invoice_name":"slug"})),
            option(6, json!({"@type":"internalLinkTypeBotStart","bot_username":"PremiumBot","start_parameter":"half"})),
            option(3, json!({"@type":"internalLinkTypeBotStart","bot_username":"stranger","start_parameter":"x"})),
            option(1, Value::Null)]}),
    );
    let shown = answer(rx);
    let ways: Vec<_> = list(&shown["options"])
        .iter()
        .map(|o| (string(&o["way"]), string(&o["name"]), o["now"] == true))
        .collect();
    assert_eq!(
        ways,
        [
            ("invoice", "slug", false),
            ("bot", "half", false),
            ("", "", false),
            ("", "", true)
        ]
    );
    assert_eq!(shown["options"][0]["change"], true);
    // An invoice that nobody has offered is not opened.
    let other = json!({"kind":"subscribe","name":"other"});
    assert!(inspect(&mut m, other).0.is_empty());
    let (sent, rx) = inspect(&mut m, ask);
    assert_eq!(
        sent[0]["input_invoice"],
        json!({"@type":"inputInvoiceName","name":"slug"})
    );
    let mut bill = form(
        json!({"@type":"paymentProviderSmartGlocal","public_token":"pub","tokenize_url":"https://tgb.smart-glocal.com/cds/v1/tokenize/card"}),
    );
    bill["type"]["invoice"]["recurring_payment_terms_of_service_url"] =
        json!("https://telegram.org/tos");
    reply(&mut m, &sent[0], bill);
    // The user is told that the subscription goes on by itself.
    assert_eq!(answer(rx)["renews"], "https://telegram.org/tos");
    let (sent, _rx) = inspect(&mut m, pay(json!({"credentials":"{}"})));
    assert_eq!(sent[0]["@type"], "sendPaymentForm");
    assert_eq!(sent[0]["input_invoice"]["name"], "slug");
}
