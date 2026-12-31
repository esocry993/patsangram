//! Messages made of blocks: headings, lists, tables, several pictures. The rest of the program
//! knows a text and one attachment, so they are told in these words as soon as they come.
use crate::words::say;
use serde_json::{json, Value};

const KIND: &str = "messageRichMessage";

/// A look at the letters first: such messages are rare, and everything else is left alone.
/// The second part names the messages that came only with their beginning, with chat and id.
pub fn read(answer: &[u8]) -> Option<(Value, Vec<(i64, i64)>)> {
    let mut v = serde_json::from_slice(answer)
        .or_else(|_| serde_json::from_slice(&shallow(answer)))
        .ok()?;
    let mut cut = vec![];
    if answer.windows(KIND.len()).any(|w| w == KIND.as_bytes()) {
        cut = short(&v);
        search(&mut v);
    }
    Some((v, cut))
}
/// The whole of such a message, told as if it had been changed.
pub fn whole(answer: &Value, chat: i64, id: i64) -> Value {
    json!({"@type":"updateMessageContent","@client_id":answer["@client_id"],
        "chat_id":chat,"message_id":id,"new_content":tell(answer)})
}
fn short(v: &Value) -> Vec<(i64, i64)> {
    let half = |c: &Value| c["@type"] == KIND && c["message"]["is_full"] == false;
    let number = |v: &Value| v.as_i64().unwrap_or_default();
    let one = |m: &Value| half(&m["content"]).then(|| (number(&m["chat_id"]), number(&m["id"])));
    match text(&v["@type"]) {
        "message" => one(v).into_iter().collect(),
        "messages" => list(&v["messages"]).iter().filter_map(one).collect(),
        "updateNewMessage" => one(&v["message"]).into_iter().collect(),
        "updateMessageContent" if half(&v["new_content"]) => {
            vec![(number(&v["chat_id"]), number(&v["message_id"]))]
        }
        _ => vec![],
    }
}
/// The reader refuses an answer that is deeper than 128 boxes in each other. One strange
/// message must not take away the others: what lies too deep is left out.
fn shallow(answer: &[u8]) -> Vec<u8> {
    const DEEP: usize = 120;
    let mut out = Vec::with_capacity(answer.len());
    let (mut depth, mut quoted, mut escaped) = (0usize, false, false);
    for &b in answer {
        if quoted {
            if depth <= DEEP {
                out.push(b)
            }
            quoted = escaped || b != b'"';
            escaped = !escaped && b == b'\\';
            continue;
        }
        let opens = matches!(b, b'{' | b'[');
        if opens {
            depth += 1;
            if depth == DEEP + 1 {
                out.extend_from_slice(b"null")
            }
        }
        if depth <= DEEP {
            out.push(b)
        }
        if matches!(b, b'}' | b']') {
            depth = depth.saturating_sub(1)
        }
        quoted = b == b'"';
    }
    out
}
fn search(v: &mut Value) {
    match v {
        Value::Object(o) if o.get("@type").is_some_and(|t| t == KIND) => {
            *v = tell(o.get("message").unwrap_or(&Value::Null));
        }
        Value::Object(o) => o.values_mut().for_each(search),
        Value::Array(a) => a.iter_mut().for_each(search),
        _ => {}
    }
}

#[derive(Default)]
struct Page {
    text: String,
    // Telegram counts in UTF-16.
    length: usize,
    marks: Vec<Value>,
    // The first picture, film or file goes with the message, the others are only named.
    media: Option<Value>,
    quoted: bool,
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

fn tell(message: &Value) -> Value {
    let mut page = Page::default();
    page.blocks(list(&message["blocks"]), "\n\n");
    if message["is_full"] == false {
        page.put("…");
    }
    let end = page.text.trim_end().encode_utf16().count();
    page.text.truncate(page.text.trim_end().len());
    for mark in &mut page.marks {
        let at = mark["offset"].as_u64().unwrap_or(0) as usize;
        let length = mark["length"].as_u64().unwrap_or(0) as usize;
        mark["length"] = json!(length.min(end.saturating_sub(at)));
    }
    page.marks.retain(|m| m["length"] != 0);
    let said = json!({"@type":"formattedText","text":page.text,"entities":page.marks});
    let mut content = match page.media {
        Some(mut media) => {
            media["caption"] = said;
            media
        }
        None => json!({"@type":"messageText","text":said}),
    };
    // An edit here would throw away what the text could not tell.
    content["rich"] = json!(true);
    content
}

impl Page {
    fn put(&mut self, s: &str) {
        self.text.push_str(s);
        self.length += s.encode_utf16().count();
    }
    fn mark(&mut self, kind: Value, inside: impl FnOnce(&mut Self)) {
        let (from, place) = (self.length, self.marks.len());
        inside(self);
        if self.length > from {
            self.marks.insert(
                place,
                json!({"@type":"textEntity","offset":from,"length":self.length-from,"type":kind}),
            );
        }
    }
    fn named(&mut self, name: &str, inside: impl FnOnce(&mut Self)) {
        self.mark(json!({"@type":format!("textEntityType{name}")}), inside)
    }
    fn link(&mut self, url: &str, inside: impl FnOnce(&mut Self)) {
        if url.is_empty() {
            return inside(self);
        }
        self.mark(json!({"@type":"textEntityTypeTextUrl","url":url}), inside)
    }

    fn words(&mut self, v: &Value) {
        let inner = &v["text"];
        let kind = text(&v["@type"]);
        match kind {
            "richTextPlain" => self.put(text(inner)),
            "richTexts" => list(&v["texts"]).iter().for_each(|t| self.words(t)),
            "richTextBold"
            | "richTextItalic"
            | "richTextUnderline"
            | "richTextStrikethrough"
            | "richTextSpoiler"
            | "richTextHashtag"
            | "richTextCashtag"
            | "richTextBotCommand" => self.named(&kind["richText".len()..], |p| p.words(inner)),
            "richTextMarked" => self.named("Bold", |p| p.words(inner)),
            "richTextFixed" => self.named("Code", |p| p.words(inner)),
            "richTextMathematicalExpression" => {
                self.named("Code", |p| p.put(text(&v["expression"])))
            }
            "richTextUrl" => self.link(text(&v["url"]), |p| p.words(inner)),
            "richTextMention" => {
                let url = format!("https://t.me/{}", text(&v["username"]));
                self.link(&url, |p| p.words(inner))
            }
            "richTextEmailAddress" => {
                let url = format!("mailto:{}", text(&v["email_address"]));
                self.link(&url, |p| p.words(inner))
            }
            "richTextMentionName" => self.mark(
                json!({"@type":"textEntityTypeMentionName","user_id":v["user_id"]}),
                |p| p.words(inner),
            ),
            "richTextCustomEmoji" => self.mark(
                json!({"@type":"textEntityTypeCustomEmoji","custom_emoji_id":v["custom_emoji_id"]}),
                |p| p.put(text(&v["alternative_text"])),
            ),
            "richTextButton" => self.button(&v["button"]),
            // A place on the page or a small picture: nothing to read.
            "richTextAnchor" | "richTextIcon" => {}
            _ if inner.is_object() => self.words(inner),
            _ => {}
        }
    }
    fn button(&mut self, b: &Value) {
        let url = text(&b["type"]["url"]).to_owned();
        self.link(&url, |p| match &b["text"] {
            Value::String(s) => p.put(s),
            words => p.words(words),
        })
    }

    fn blocks(&mut self, blocks: &[Value], between: &str) {
        for b in blocks {
            let from = self.length;
            if from > 0 && !self.text.ends_with('\n') {
                self.put(between);
            }
            let start = self.length;
            self.block(b);
            // A block without words leaves no empty place.
            if self.length == start && start > from {
                self.text.truncate(self.text.len() - between.len());
                self.length = from;
            }
        }
    }
    fn quote(&mut self, name: &str, inside: impl FnOnce(&mut Self)) {
        // A quote inside of another one is not known to Telegram's texts.
        if self.quoted {
            return inside(self);
        }
        self.quoted = true;
        self.named(name, inside);
        self.quoted = false;
    }
    fn credit(&mut self, v: &Value) {
        if v.is_object() {
            if !self.text.is_empty() && !self.text.ends_with('\n') {
                self.put("\n");
            }
            self.named("Italic", |p| p.words(v));
        }
    }
    fn attach(&mut self, name: &str, field: &str, b: &Value) {
        let what = &b[field];
        if self.media.is_none() && what.is_object() {
            self.media = Some(json!({"@type":format!("message{name}"),field:what,
                "has_spoiler":b["has_spoiler"]==true,"show_caption_above_media":false,
                "is_secret":false,"is_listened":true,
                "alternative_videos":[],"video_stickers":[],"start_timestamp":0}));
        } else if what.is_object() {
            let named = match name {
                "Photo" => say("Фото"),
                "Video" => say("Видео"),
                "Animation" => "GIF",
                "Audio" => say("Аудио"),
                "VoiceNote" => say("Голосовое сообщение"),
                _ => say("Файл"),
            };
            self.named("Italic", |p| p.put(&format!("[{named}]")));
        }
        self.caption(&b["caption"]);
    }
    // What is written under a picture, a map, several pictures, and by whom.
    fn caption(&mut self, caption: &Value) {
        if caption["text"].is_object() {
            let from = self.length;
            if from > 0 && !self.text.ends_with('\n') {
                self.put("\n");
            }
            let start = self.length;
            self.words(&caption["text"]);
            if self.length == start && start > from {
                self.text.pop();
                self.length = from;
            }
        }
        self.credit(&caption["credit"]);
    }
    fn block(&mut self, b: &Value) {
        let kind = text(&b["@type"]).trim_start_matches("pageBlock");
        match kind {
            "Title" => self.named("Bold", |p| p.words(&b["title"])),
            "Subtitle" => self.named("Bold", |p| p.words(&b["subtitle"])),
            "Header" => self.named("Bold", |p| p.words(&b["header"])),
            "Subheader" => self.named("Bold", |p| p.words(&b["subheader"])),
            "SectionHeading" => self.named("Bold", |p| p.words(&b["text"])),
            "Kicker" => self.named("Bold", |p| p.words(&b["kicker"])),
            "AuthorDate" => self.named("Italic", |p| p.words(&b["author"])),
            "Footer" => self.named("Italic", |p| p.words(&b["footer"])),
            "Preformatted" => {
                let language = text(&b["language"]);
                let kind = if language.is_empty() {
                    json!({"@type":"textEntityTypePre"})
                } else {
                    json!({"@type":"textEntityTypePreCode","language":language})
                };
                // Nothing is bold inside of a program.
                let from = self.marks.len();
                self.mark(kind, |p| p.words(&b["text"]));
                self.marks.truncate(from + 1);
            }
            "MathematicalExpression" => self.named("Code", |p| p.put(text(&b["expression"]))),
            "Divider" => self.put("———"),
            "List" => {
                for (i, item) in list(&b["items"]).iter().enumerate() {
                    if i > 0 && !self.text.ends_with('\n') {
                        self.put("\n");
                    }
                    let label = match (&item["has_checkbox"], &item["is_checked"]) {
                        (Value::Bool(true), Value::Bool(true)) => "☑",
                        (Value::Bool(true), _) => "☐",
                        _ if text(&item["label"]).is_empty() => "•",
                        _ => text(&item["label"]),
                    };
                    self.put(label);
                    self.put(" ");
                    let blocks = list(&item["blocks"]);
                    if let Some((first, others)) = blocks.split_first() {
                        self.block(first);
                        if !others.is_empty() {
                            self.put("\n");
                            self.blocks(others, "\n");
                        }
                    }
                }
            }
            "BlockQuote" | "ExpandableBlockQuote" => self.quote(kind, |p| {
                p.blocks(list(&b["blocks"]), "\n");
                p.credit(&b["credit"]);
            }),
            "PullQuote" => self.quote("BlockQuote", |p| {
                p.words(&b["text"]);
                p.credit(&b["credit"]);
            }),
            "Details" => {
                self.named("Bold", |p| p.words(&b["header"]));
                self.put("\n");
                self.quote("ExpandableBlockQuote", |p| {
                    p.blocks(list(&b["blocks"]), "\n")
                });
            }
            "Table" => {
                if b["caption"].is_object() {
                    self.named("Bold", |p| p.words(&b["caption"]));
                    self.put("\n");
                }
                for (i, row) in list(&b["cells"]).iter().enumerate() {
                    if i > 0 {
                        self.put("\n");
                    }
                    for (n, cell) in list(row).iter().enumerate() {
                        if n > 0 {
                            self.put(" | ");
                        }
                        if cell["is_header"] == true {
                            self.named("Bold", |p| p.words(&cell["text"]))
                        } else {
                            self.words(&cell["text"])
                        }
                    }
                }
            }
            "Photo" => self.attach("Photo", "photo", b),
            "Video" => self.attach("Video", "video", b),
            "Animation" => self.attach("Animation", "animation", b),
            "Audio" => self.attach("Audio", "audio", b),
            "Document" => self.attach("Document", "document", b),
            "VoiceNote" => self.attach("VoiceNote", "voice_note", b),
            "Cover" => self.block(&b["cover"]),
            "Collage" | "Slideshow" | "EmbeddedPost" => {
                self.blocks(list(&b["blocks"]), "\n");
                self.caption(&b["caption"]);
            }
            "Embedded" => {
                self.put(text(&b["url"]));
                self.caption(&b["caption"]);
            }
            "Map" => {
                self.named("Italic", |p| p.put(&format!("[{}]", say("Геопозиция"))));
                self.caption(&b["caption"]);
            }
            "ChatLink" => {
                let url = format!("https://t.me/{}", text(&b["username"]));
                self.link(&url, |p| p.put(text(&b["title"])))
            }
            "RelatedArticles" => {
                self.named("Bold", |p| p.words(&b["header"]));
                for a in list(&b["articles"]) {
                    self.put("\n");
                    let name = [text(&a["title"]), text(&a["url"])];
                    let name = name.into_iter().find(|n| !n.is_empty()).unwrap_or_default();
                    self.link(text(&a["url"]), |p| p.put(name));
                }
            }
            "ButtonRow" => {
                for (i, button) in list(&b["buttons"]).iter().enumerate() {
                    if i > 0 {
                        self.put(" · ");
                    }
                    self.button(button);
                }
            }
            // A paragraph, and what will be thought of later: its words, if it has any.
            _ if b["text"].is_object() => self.words(&b["text"]),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn plain(s: &str) -> Value {
        json!({"@type":"richTextPlain","text":s})
    }
    fn message(blocks: Value) -> Value {
        json!({"@type":"updateNewMessage","message":{"id":7,"content":{"@type":KIND,
            "message":{"@type":"richMessage","blocks":blocks,"is_rtl":false,"is_full":true}}}})
    }
    fn told(blocks: Value) -> Value {
        let v = read(&serde_json::to_vec(&message(blocks)).unwrap()).unwrap();
        v.0["message"]["content"].clone()
    }
    #[test]
    fn blocks_become_a_text_with_its_marks() {
        let c = told(json!([
            {"@type":"pageBlockSectionHeading","text":plain("🚀 Новое"),"size":2},
            {"@type":"pageBlockAnchor","name":"x"},
            {"@type":"pageBlockParagraph","text":{"@type":"richTexts","texts":[plain("Смотри "),
                {"@type":"richTextUrl","url":"https://example.org","text":{"@type":"richTextBold","text":plain("сюда")}}]}},
            {"@type":"pageBlockList","items":[
                {"label":"1.","blocks":[{"@type":"pageBlockParagraph","text":plain("раз")}]},
                {"label":"","has_checkbox":true,"is_checked":true,"blocks":[{"@type":"pageBlockParagraph","text":plain("два")}]}]},
            {"@type":"pageBlockBlockQuote","blocks":[{"@type":"pageBlockParagraph","text":plain("цитата")}],"credit":plain("кто-то")}
        ]));
        assert_eq!(c["@type"], "messageText");
        assert_eq!(
            c["text"]["text"],
            "🚀 Новое\n\nСмотри сюда\n\n1. раз\n☑ два\n\nцитата\nкто-то"
        );
        let marks: Vec<_> = list(&c["text"]["entities"])
            .iter()
            .map(|m| {
                let kind = text(&m["type"]["@type"]).trim_start_matches("textEntityType");
                (
                    kind,
                    m["offset"].as_u64().unwrap(),
                    m["length"].as_u64().unwrap(),
                )
            })
            .collect();
        assert_eq!(
            marks,
            [
                ("Bold", 0, 8),
                ("TextUrl", 17, 4),
                ("Bold", 17, 4),
                ("BlockQuote", 37, 13),
                ("Italic", 44, 6)
            ]
        );
        assert_eq!(c["rich"], true);
    }
    #[test]
    fn the_first_picture_goes_with_the_words() {
        let photo = |id: i64| json!({"@type":"pageBlockPhoto","photo":{"@type":"photo","id":id},"has_spoiler":false,"caption":{"text":plain("подпись")}});
        let c = told(json!([
            photo(1),
            {"@type":"pageBlockParagraph","text":plain("Слова")},
            photo(2)
        ]));
        assert_eq!(c["@type"], "messagePhoto");
        assert_eq!(c["photo"]["id"], 1);
        assert_eq!(c["caption"]["text"], "подпись\n\nСлова\n\n[Фото]\nподпись");
    }
    #[test]
    fn everything_else_is_left_alone_and_nothing_strange_breaks_it() {
        let other = json!({"@type":"updateNewMessage","message":{"content":{"@type":"messageText","text":{"text":"messageRichMessage"}}}});
        assert_eq!(read(&serde_json::to_vec(&other).unwrap()).unwrap().0, other);
        assert_eq!(told(json!([]))["text"]["text"], "");
        assert_eq!(
            told(
                json!([{"@type":"pageBlockNew"},{"@type":"pageBlockTable","cells":[[{"text":plain("а"),"is_header":true},{}],[{"text":plain("б")}]]}])
            )["text"]["text"],
            "а | \nб"
        );
        // Without the message itself.
        let empty = json!({"@type":"message","id":1,"content":{"@type":KIND}});
        let v = read(&serde_json::to_vec(&empty).unwrap()).unwrap().0;
        assert_eq!(v["content"]["text"]["text"], "");
    }
    #[test]
    fn buttons_and_captions_keep_their_words() {
        let caption = json!({"text":plain("подпись"),"credit":plain("автор")});
        let url = json!({"@type":"inlineKeyboardButtonTypeUrl","url":"https://example.org"});
        let c = told(json!([
            {"@type":"pageBlockButtonRow","buttons":[
                {"text":{"@type":"richTexts","texts":[plain("Да"),plain("льше")]},"type":url},
                {"text":plain("Назад"),"type":{"@type":"inlineKeyboardButtonTypeCallback"}}]},
            {"@type":"pageBlockParagraph","text":{"@type":"richTextButton","button":{"text":plain("Кнопка"),"type":url}}},
            {"@type":"pageBlockMap","caption":caption},
            {"@type":"pageBlockEmbedded","url":"https://example.org/a","caption":caption},
            {"@type":"pageBlockCollage","blocks":[{"@type":"pageBlockParagraph","text":plain("раз")}],"caption":caption},
            {"@type":"pageBlockSlideshow","blocks":[],"caption":{"text":plain(""),"credit":plain("автор")}},
            {"@type":"pageBlockEmbeddedPost","blocks":[],"caption":null}
        ]));
        assert_eq!(
            c["text"]["text"],
            "Дальше · Назад\n\nКнопка\n\n[Геопозиция]\nподпись\nавтор\n\nhttps://example.org/a\nподпись\nавтор\n\nраз\nподпись\nавтор\n\nавтор"
        );
        assert_eq!(c["text"]["entities"][0]["length"], 6);
        assert_eq!(
            c["text"]["entities"][1]["type"]["url"],
            "https://example.org"
        );
    }
    #[test]
    fn a_message_deeper_than_the_reader_does_not_take_its_neighbours() {
        let mut deep = plain("дно");
        for _ in 0..400 {
            deep = json!({"@type":"richTextBold","text":deep});
        }
        let part = |id: i64, words: Value| {
            json!({"@type":"message","id":id,"chat_id":1,"content":{"@type":KIND,
            "message":{"blocks":[{"@type":"pageBlockParagraph","text":plain("Верх \\ \"{[")},{"@type":"pageBlockParagraph","text":words}],"is_full":true}}})
        };
        let page = json!({"@type":"messages","messages":[part(1, deep), part(2, plain("сосед"))]});
        let (v, cut) = read(page.to_string().as_bytes()).unwrap();
        assert_eq!(v["messages"][0]["content"]["text"]["text"], "Верх \\ \"{[");
        assert_eq!(
            v["messages"][1]["content"]["text"]["text"],
            "Верх \\ \"{[\n\nсосед"
        );
        assert!(cut.is_empty());
    }
    #[test]
    fn the_beginning_of_a_message_asks_for_the_rest() {
        let part = json!({"@type":"message","id":7,"chat_id":-5,"content":{"@type":KIND,
            "message":{"blocks":[{"@type":"pageBlockParagraph","text":plain("Начало")}],"is_full":false}}});
        let page = json!({"@type":"messages","messages":[part, {"id":8,"content":{"@type":"messageText"}}]});
        let (v, cut) = read(page.to_string().as_bytes()).unwrap();
        assert_eq!(v["messages"][0]["content"]["text"]["text"], "Начало…");
        assert_eq!(cut, [(-5, 7)]);
        // The list of chats needs only the first words.
        let chat = json!({"@type":"updateChatLastMessage","chat_id":-5,"last_message":part});
        assert!(read(chat.to_string().as_bytes()).unwrap().1.is_empty());
        let full = json!({"@type":"richMessage","@client_id":3,"is_full":true,
            "blocks":[{"@type":"pageBlockParagraph","text":plain("Начало и конец")}]});
        let v = whole(&full, -5, 7);
        assert_eq!(v["new_content"]["text"]["text"], "Начало и конец");
        assert_eq!([&v["message_id"], &v["@client_id"]], [7, 3]);
        assert_eq!(v["new_content"]["rich"], true);
    }
}
