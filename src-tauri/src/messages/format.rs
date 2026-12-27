use super::*;

// TDLib reports a text of one emoji as messageAnimatedEmoji. The sticker of a custom
// emoji may be unknown yet, and without its ID an edit would replace the emoji.
fn custom_id(c: &Value) -> &str {
    string(&c["animated_emoji"]["sticker"]["full_type"]["custom_emoji_id"])
}
pub(super) fn plain(c: &Value) -> bool {
    match kind(c) {
        "messageText" => true,
        "messageAnimatedEmoji" => {
            c["animated_emoji"]["is_regular_emoji"] == true || !custom_id(c).is_empty()
        }
        _ => false,
    }
}
pub(super) fn entities(c: &Value) -> Vec<Value> {
    if kind(c) == "messageAnimatedEmoji" {
        let length = string(&c["emoji"]).encode_utf16().count();
        if c["animated_emoji"]["is_regular_emoji"] == true || custom_id(c).is_empty() {
            return vec![];
        }
        return vec![json!({"@type":"textEntity","offset":0,"length":length,
            "type":{"@type":"textEntityTypeCustomEmoji","custom_emoji_id":custom_id(c)}})];
    }
    let field = if kind(c) == "messageText" {
        "text"
    } else {
        "caption"
    };
    list(&c[field]["entities"]).to_vec()
}

// Telegram offsets and textarea selections both count UTF-16 code units.
pub(super) fn formatted(text: &str, mut entities: Vec<Value>) -> Option<Value> {
    if entities.len() > 512 || text.contains('\0') {
        return None;
    }
    let mut boundaries = vec![true];
    for ch in text.chars() {
        if ch.len_utf16() == 2 {
            boundaries.push(false)
        }
        boundaries.push(true);
    }
    for e in &mut entities {
        let start = usize::try_from(e["offset"].as_u64()?).ok()?;
        let length = usize::try_from(e["length"].as_u64()?).ok()?;
        if length == 0
            || !*boundaries.get(start)?
            || !*boundaries.get(start.checked_add(length)?)?
        {
            return None;
        }
        let t = &e["type"];
        match kind(t).strip_prefix("textEntityType")? {
            "Bold"
            | "Italic"
            | "Underline"
            | "Strikethrough"
            | "Spoiler"
            | "Code"
            | "Pre"
            | "PreCode"
            | "BlockQuote"
            | "ExpandableBlockQuote"
            | "MentionName"
            | "MediaTimestamp"
            | "DateTime"
            | "Mention"
            | "Hashtag"
            | "Cashtag"
            | "BotCommand"
            | "Url"
            | "EmailAddress"
            | "PhoneNumber"
            | "BankCardNumber"
            | "TonAddress" => {}
            "CustomEmoji" if string(&t["custom_emoji_id"]).parse::<i64>().ok()? != 0 => {}
            "TextUrl" if !string(&t["url"]).is_empty() && !string(&t["url"]).contains('\0') => {}
            _ => return None,
        }
        *e = json!({"@type":"textEntity","offset":start,"length":length,"type":t});
    }
    entities.sort_by_key(|e| (num(&e["offset"]), -num(&e["length"])));
    Some(json!({"@type":"formattedText","text":text,"entities":entities}))
}

#[test]
fn utf16_ranges_and_emoji_ids() {
    let e = json!({"offset":1,"length":2,"type":{"@type":"textEntityTypeCustomEmoji","custom_emoji_id":"7777777777777777777"}});
    let result = formatted("я🙂", vec![e.clone()]).unwrap();
    assert_eq!(result["entities"][0]["type"], e["type"]);
    let mut bad = e.clone();
    bad["length"] = json!(1);
    assert!(formatted("я🙂", vec![bad]).is_none());
    assert!(formatted("я", vec![e]).is_none());
}
