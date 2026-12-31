use super::*;

struct Span<'a> {
    start: usize,
    end: usize,
    name: &'a str,
    data: &'a Value,
}

struct Text<'a> {
    source: &'a str,
    spans: Vec<Span<'a>>,
}

// Map UTF-16 offsets once. A position inside a surrogate pair isn't a boundary.
fn spans<'a>(text: &str, entities: &'a [Value]) -> Vec<Span<'a>> {
    if entities.is_empty() {
        return vec![];
    }
    let mut bytes = vec![Some(0)];
    for (i, ch) in text.char_indices() {
        if ch.len_utf16() == 2 {
            bytes.push(None);
        }
        bytes.push(Some(i + ch.len_utf8()));
    }
    let mut spans: Vec<_> = entities
        .iter()
        .filter_map(|e| {
            let start = usize::try_from(e["offset"].as_u64()?).ok()?;
            let end = start.checked_add(usize::try_from(e["length"].as_u64()?).ok()?)?;
            let data = &e["type"];
            let name = kind(data).strip_prefix("textEntityType")?;
            match name {
                "Bold" | "Italic" | "Underline" | "Strikethrough" | "Spoiler" | "Code" | "Pre"
                | "PreCode" => {}
                "TextUrl" if !string(&data["url"]).is_empty() => {}
                "MentionName" if num(&data["user_id"]) > 0 => {}
                "CustomEmoji" => {
                    let id = &data["custom_emoji_id"];
                    if id.as_i64().or_else(|| string(id).parse().ok())? == 0 {
                        return None;
                    }
                }
                _ => return None,
            }
            let start = (*bytes.get(start)?)?;
            let end = (*bytes.get(end)?)?;
            (start < end).then_some(Span {
                start,
                end,
                name,
                data,
            })
        })
        .collect();
    spans.sort_by_key(|s| (s.start, std::cmp::Reverse(s.end)));
    spans
}

fn plain(text: &str) -> Value {
    json!({"@type":"richTextPlain","text":text})
}

fn joined(mut parts: Vec<Value>) -> Value {
    match parts.len() {
        0 => plain(""),
        1 => parts.remove(0),
        _ => json!({"@type":"richTexts","texts":parts}),
    }
}

fn paragraph(text: Value) -> Value {
    json!({"@type":"inputPageBlockParagraph","text":text})
}

fn code(text: &str, language: &str) -> Value {
    json!({"@type":"inputPageBlockPreformatted","text":plain(text),"language":language})
}

impl Text<'_> {
    fn lines(&self, lines: &[&str]) -> &str {
        let range = |s: &&str| self.source.substr_range(s);
        match (lines.first().and_then(range), lines.last().and_then(range)) {
            (Some(first), Some(last)) => &self.source[first.start..last.end],
            _ => "",
        }
    }

    fn words(&self, part: &str) -> Value {
        if part.is_empty() || self.spans.is_empty() {
            return plain(part);
        }
        let Some(range) = self.source.substr_range(part) else {
            return plain(part);
        };
        let (mut pos, end) = (range.start, range.end);
        let mut parts = vec![];
        // Split crossing ranges at each boundary. Apply each kind at most once,
        // so duplicate entities cannot build an arbitrarily deep tree.
        while pos < end {
            let mut next = end;
            let mut styles: Vec<&Span> = vec![];
            let mut emoji = None;
            for s in &self.spans {
                if s.end <= pos {
                    continue;
                }
                if s.start >= next {
                    break;
                }
                if s.start > pos {
                    next = s.start;
                    break;
                }
                if s.name == "CustomEmoji" {
                    if s.start == pos && s.end <= end {
                        emoji = Some((s.end, &s.data["custom_emoji_id"]));
                    }
                } else if !styles.iter().any(|other| other.name == s.name) {
                    styles.push(s);
                    next = next.min(s.end);
                }
            }
            let mut node = if let Some((stop, id)) = emoji {
                next = stop;
                json!({"@type":"richTextCustomEmoji","custom_emoji_id":id,
                    "alternative_text":&self.source[pos..next]})
            } else {
                plain(&self.source[pos..next])
            };
            for s in styles.into_iter().rev() {
                node = match s.name {
                    "Code" => json!({"@type":"richTextFixed","text":node}),
                    "TextUrl" => {
                        json!({"@type":"richTextUrl","text":node,"url":s.data["url"],"is_cached":false})
                    }
                    "MentionName" => {
                        json!({"@type":"richTextMentionName","text":node,"user_id":s.data["user_id"]})
                    }
                    name => json!({"@type":format!("richText{name}"),"text":node}),
                };
            }
            parts.push(node);
            pos = next;
        }
        joined(parts)
    }
}

fn heading(line: &str) -> Option<(usize, &str)> {
    let (marks, text) = line.split_once(' ')?;
    ((1..=6).contains(&marks.len()) && marks.bytes().all(|b| b == b'#') && !text.trim().is_empty())
        .then_some((marks.len(), text))
}

fn item(line: &str) -> Option<(&str, i32, Option<bool>)> {
    let (body, value, checked) = if let Some(body) = line.strip_prefix("- [ ] ") {
        (body, 0, Some(false))
    } else if let Some(body) = line
        .strip_prefix("- [x] ")
        .or_else(|| line.strip_prefix("- [X] "))
    {
        (body, 0, Some(true))
    } else if let Some(body) = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .or_else(|| line.strip_prefix("• "))
    {
        (body, 0, None)
    } else {
        let (number, body) = line.split_once(". ")?;
        if !number.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let value = number.parse::<i32>().ok()?;
        if value == 0 {
            return None;
        }
        (body, value, None)
    };
    (!body.trim().is_empty()).then_some((body, value, checked))
}

fn cells(line: &str) -> Option<Vec<&str>> {
    let row = line.trim().strip_prefix('|')?.strip_suffix('|')?;
    Some(row.split('|').map(str::trim).collect())
}

fn alignment(cell: &str) -> Option<&'static str> {
    let marks = cell.strip_prefix(':').unwrap_or(cell);
    let marks = marks.strip_suffix(':').unwrap_or(marks);
    if marks.len() < 2 || !marks.bytes().all(|b| b == b'-') {
        return None;
    }
    Some(match (cell.starts_with(':'), cell.ends_with(':')) {
        (true, true) => "pageBlockHorizontalAlignmentCenter",
        (false, true) => "pageBlockHorizontalAlignmentRight",
        _ => "pageBlockHorizontalAlignmentLeft",
    })
}

impl Text<'_> {
    fn table(&self, lines: &[&str]) -> Option<(usize, Value)> {
        let header = cells(lines.first()?)?;
        let align: Vec<_> = cells(lines.get(1)?)?
            .into_iter()
            .map(alignment)
            .collect::<Option<_>>()?;
        if header.len() != align.len() {
            return None;
        }
        let row = |cells: Vec<&str>, head: bool| {
            let mut row = vec![];
            for (cell, a) in cells.into_iter().zip(&align) {
                row.push(json!({"@type":"pageBlockTableCell","text":self.words(cell),
                    "is_header":head,"colspan":1,"rowspan":1,"align":{"@type":a},
                    "valign":{"@type":"pageBlockVerticalAlignmentMiddle"}}));
            }
            row
        };
        let mut rows = vec![row(header, true)];
        for cells in lines[2..].iter().map_while(|s| cells(s)) {
            if cells.len() != align.len() {
                break;
            }
            rows.push(row(cells, false));
        }
        Some((
            rows.len() + 1,
            json!({"@type":"inputPageBlockTable","caption":plain(""),
            "cells":rows,"is_bordered":true,"is_striped":false,"is_compact":false}),
        ))
    }

    fn block(&self, lines: &[&str]) -> Option<(usize, Value)> {
        let line = *lines.first()?;
        if let Some((size, title)) = heading(line) {
            return Some((
                1,
                json!({"@type":"inputPageBlockSectionHeading","size":size,"text":self.words(title)}),
            ));
        }
        if line == "---" {
            return Some((1, json!({"@type":"inputPageBlockDivider"})));
        }
        if let Some(language) = line.strip_prefix("```") {
            let count = lines[1..].iter().position(|s| s.trim_end() == "```")?;
            let body = self.lines(&lines[1..1 + count]);
            return (!body.is_empty()).then(|| (count + 2, code(body, language.trim())));
        }
        if line.starts_with("> ") && line.trim_end() != ">" {
            let mut parts = vec![];
            let mut count = 0;
            for quoted in lines.iter().map_while(|s| s.strip_prefix("> ")) {
                if count > 0 {
                    parts.push(plain("\n"));
                }
                parts.push(self.words(quoted));
                count += 1;
            }
            return Some((
                count,
                json!({"@type":"inputPageBlockBlockQuote",
                "blocks":[paragraph(joined(parts))],"credit":null}),
            ));
        }
        let items: Vec<_> = lines
            .iter()
            .map_while(|s| item(s))
            .map(|(body, value, checked)| {
                json!({"@type":"inputPageBlockListItem","blocks":[paragraph(self.words(body))],
                "has_checkbox":checked.is_some(),"is_checked":checked.unwrap_or(false),
                "value":value,"type":if value == 0 { "" } else { "1" }})
            })
            .collect();
        if !items.is_empty() {
            return Some((
                items.len(),
                json!({"@type":"inputPageBlockList","items":items}),
            ));
        }
        self.table(lines)
    }

    fn parse(&self, text: &str, blocks: &mut Vec<Value>) {
        let lines: Vec<_> = text.lines().collect();
        let (mut start, mut i) = (0, 0);
        while i < lines.len() {
            let special = self.block(&lines[i..]);
            if special.is_none() && !lines[i].trim().is_empty() {
                i += 1;
                continue;
            }
            if start < i {
                blocks.push(paragraph(self.words(self.lines(&lines[start..i]))));
            }
            if let Some((count, block)) = special {
                blocks.push(block);
                i += count;
            } else {
                i += 1;
            }
            start = i;
        }
        if start < i {
            blocks.push(paragraph(self.words(self.lines(&lines[start..i]))));
        }
    }
}

pub(super) fn rich(text: &str, entities: &[Value]) -> Option<Value> {
    let input = Text {
        source: text,
        spans: spans(text, entities),
    };
    let mut blocks = vec![];
    let mut pos = 0;
    // Explicit code ranges can start mid-line and may themselves contain markup.
    for s in &input.spans {
        if !matches!(s.name, "Pre" | "PreCode") || s.end <= pos {
            continue;
        }
        let start = s.start.max(pos);
        input.parse(&text[pos..start], &mut blocks);
        let language = if s.name == "PreCode" {
            string(&s.data["language"])
        } else {
            ""
        };
        blocks.push(code(&text[start..s.end], language));
        pos = s.end;
    }
    input.parse(&text[pos..], &mut blocks);
    if blocks.iter().all(|b| kind(b) == "inputPageBlockParagraph") {
        return None;
    }
    Some(json!({"@type":"inputMessageRichMessage","clear_draft":true,
        "message":{"@type":"inputRichMessage","is_rtl":false,"detect_automatic_blocks":true,
            "source":{"@type":"richMessageSourceBlocks","blocks":blocks}}}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blocks(text: &str, entities: &[Value]) -> Value {
        rich(text, entities).unwrap()["message"]["source"]["blocks"].take()
    }

    fn entity(offset: usize, length: usize, name: &str) -> Value {
        json!({"@type":"textEntity","offset":offset,"length":length,
            "type":{"@type":format!("textEntityType{name}")}})
    }

    #[test]
    fn ordinary_messages_stay_plain() {
        for text in [
            "",
            "  \n\n",
            "#слово",
            "####### title",
            "a\nb\n\nc",
            "| a | b |\n| c | d |",
            "| a | b |\n|---|bad|",
            "999999999999. x",
            "```rs\ncode",
            "# ",
            "- ",
            "> ",
        ] {
            assert!(rich(text, &[]).is_none(), "{text}");
        }
        assert!(rich("hello", &[entity(0, 5, "Bold")]).is_none());
    }

    #[test]
    fn sections_and_paragraphs() {
        let msg = rich("# One\na\nb\n\nc\n---\n###### Six\n#tag", &[]).unwrap();
        assert_eq!(kind(&msg), "inputMessageRichMessage");
        assert_eq!(msg["clear_draft"], true);
        let m = &msg["message"];
        assert_eq!(kind(m), "inputRichMessage");
        assert_eq!(m["is_rtl"], false);
        assert_eq!(m["detect_automatic_blocks"], true);
        assert_eq!(kind(&m["source"]), "richMessageSourceBlocks");
        let b = &m["source"]["blocks"];
        assert_eq!(kind(&b[0]), "inputPageBlockSectionHeading");
        assert_eq!(b[0]["size"], 1);
        assert_eq!(b[0]["text"], plain("One"));
        assert_eq!(b[1], paragraph(plain("a\nb")));
        assert_eq!(b[2], paragraph(plain("c")));
        assert_eq!(kind(&b[3]), "inputPageBlockDivider");
        assert_eq!(b[4]["size"], 6);
        assert_eq!(b[5], paragraph(plain("#tag")));
    }

    #[test]
    fn list_and_quote() {
        let b = blocks("- a\n* b\n• c\n12. d\n- [ ] e\n- [x] f\n> g\n> h\ni", &[]);
        let items = list(&b[0]["items"]);
        assert_eq!(items.len(), 6);
        assert_eq!(items[2]["type"], "");
        assert_eq!(items[2]["has_checkbox"], false);
        assert_eq!(items[3]["value"], 12);
        assert_eq!(items[3]["type"], "1");
        assert_eq!(items[4]["has_checkbox"], true);
        assert_eq!(items[4]["is_checked"], false);
        assert_eq!(items[5]["is_checked"], true);
        assert_eq!(items[5]["blocks"][0], paragraph(plain("f")));
        assert_eq!(kind(&b[1]), "inputPageBlockBlockQuote");
        assert_eq!(
            b[1]["blocks"][0]["text"]["texts"],
            json!([plain("g"), plain("\n"), plain("h")])
        );
        assert_eq!(b[2], paragraph(plain("i")));
    }

    #[test]
    fn code_is_literal() {
        let b = blocks("```rust\n# x\n\n  ---\n```\nend", &[]);
        assert_eq!(b[0], code("# x\n\n  ---", "rust"));
        assert_eq!(b[1], paragraph(plain("end")));
        let mut pre = entity(2, 7, "PreCode");
        pre["type"]["language"] = json!("sql");
        let b = blocks("😀# a\n---z\n123", &[entity(11, 3, "Pre"), pre]);
        assert_eq!(b[0], paragraph(plain("😀")));
        assert_eq!(b[1], code("# a\n---", "sql"));
        assert_eq!(b[2], paragraph(plain("z")));
        assert_eq!(b[3], code("123", ""));
    }

    #[test]
    fn table_columns_and_trimmed_offsets() {
        let b = blocks(
            "| 🙂 | б | в |\r\n|---|:--:|---:|\r\n| 1 | 2 | 3 |\r\nend",
            &[entity(7, 1, "Bold")],
        );
        let rows = &b[0]["cells"];
        assert_eq!(kind(&b[0]), "inputPageBlockTable");
        assert_eq!(rows[0][1]["is_header"], true);
        assert_eq!(
            rows[0][1]["text"],
            json!({"@type":"richTextBold","text":plain("б")})
        );
        assert_eq!(rows[1][0]["is_header"], false);
        for (i, a) in ["Left", "Center", "Right"].iter().enumerate() {
            assert_eq!(
                kind(&rows[1][i]["align"]),
                format!("pageBlockHorizontalAlignment{a}")
            );
        }
        assert_eq!(b[1], paragraph(plain("end")));
    }

    #[test]
    fn crossing_and_nested_styles() {
        let b = blocks(
            "# abcde",
            &[
                entity(3, 3, "Italic"),
                entity(2, 3, "Bold"),
                entity(4, 1, "Code"),
            ],
        );
        let parts = &b[0]["text"]["texts"];
        assert_eq!(parts[0]["text"], plain("a"));
        assert_eq!(kind(&parts[1]), "richTextBold");
        assert_eq!(kind(&parts[1]["text"]), "richTextItalic");
        assert_eq!(kind(&parts[2]["text"]["text"]), "richTextFixed");
        assert_eq!(parts[2]["text"]["text"]["text"], plain("c"));
        assert_eq!(kind(&parts[3]), "richTextItalic");
        assert_eq!(parts[4], plain("e"));
    }

    #[test]
    fn emoji_links_and_mentions() {
        let mut emoji = entity(2, 2, "CustomEmoji");
        emoji["type"]["custom_emoji_id"] = json!("7777777777777777777");
        let mut link = entity(4, 1, "TextUrl");
        link["type"]["url"] = json!("https://example.org/");
        let mut user = entity(5, 1, "MentionName");
        user["type"]["user_id"] = json!(42);
        let b = blocks("- 😀xy", &[emoji, link, user, entity(0, 6, "Underline")]);
        let parts = &b[0]["items"][0]["blocks"][0]["text"]["texts"];
        assert_eq!(kind(&parts[0]), "richTextUnderline");
        assert_eq!(
            parts[0]["text"],
            json!({"@type":"richTextCustomEmoji",
            "custom_emoji_id":"7777777777777777777","alternative_text":"😀"})
        );
        assert_eq!(parts[1]["text"]["url"], "https://example.org/");
        assert_eq!(parts[2]["text"]["user_id"], 42);
    }

    #[test]
    fn duplicate_styles_across_blocks() {
        let mut marks = vec![entity(0, 10, "Spoiler"); 512];
        marks.push(entity(9, 1, "Strikethrough"));
        let b = blocks("# 😀\n> a\nb", &marks);
        assert_eq!(
            b[0]["text"],
            json!({"@type":"richTextSpoiler","text":plain("😀")})
        );
        assert_eq!(b[1]["blocks"][0]["text"]["text"], plain("a"));
        assert_eq!(kind(&b[2]["text"]["text"]), "richTextStrikethrough");
    }

    #[test]
    fn malformed_offsets_cannot_split_emoji() {
        let b = blocks(
            "# 😀я",
            &[
                entity(2, 1, "Bold"),
                entity(3, 1, "Pre"),
                entity(usize::MAX, 5, "Italic"),
                entity(4, usize::MAX, "PreCode"),
                entity(4, 1, "Unknown"),
                Value::Null,
            ],
        );
        assert_eq!(b[0]["text"], plain("😀я"));
    }
}
