use super::*;

// What bots offer to press: the keyboard under the message line and the buttons under
// their own messages.

// The place of a button: its row and its number in the row.
pub(super) type Spot = (usize, usize);

fn style(b: &Value) -> &'static str {
    match kind(&b["style"]) {
        "buttonStylePrimary" => "primary",
        "buttonStyleDanger" => "danger",
        "buttonStyleSuccess" => "success",
        _ => "",
    }
}
fn icon(b: &Value) -> &str {
    match string(&b["icon_custom_emoji_id"]) {
        "0" => "",
        id => id,
    }
}
fn rows(markup: &Value, one: impl Fn(&Value) -> Value) -> Vec<Vec<Value>> {
    let line = |row: &Value| list(row).iter().map(&one).collect();
    list(&markup["rows"]).iter().map(line).collect()
}

// The keyboard of a chat. It belongs to the message that has brought it.
pub(super) fn keyboard(m: &Value) -> Option<Value> {
    let markup = &m["reply_markup"];
    let (keys, force) = match kind(markup) {
        "replyMarkupShowKeyboard" => {
            let keys = rows(markup, |b| {
                let act = match kind(&b["type"]) {
                    "keyboardButtonTypeText" => "text",
                    "keyboardButtonTypeRequestPhoneNumber" => "phone",
                    "keyboardButtonTypeRequestPoll" => "poll",
                    _ => "other",
                };
                json!({"text":b["text"],"act":act,"style":style(b),"icon":icon(b)})
            });
            (keys, markup["force_reply"] == true)
        }
        "replyMarkupForceReply" => (vec![], true),
        _ => return None,
    };
    Some(
        json!({"id":m["id"],"rows":keys,"once":force && list(&markup["rows"]).is_empty() || markup["one_time"] == true,
        "force":force,"hint":string(&markup["input_field_placeholder"])}),
    )
}

// The buttons under a message. What a pressed one tells the bot stays on this side.
pub(super) fn buttons(markup: &Value) -> Vec<Vec<Value>> {
    if kind(markup) != "replyMarkupInlineKeyboard" {
        return vec![];
    }
    rows(markup, |b| {
        let t = &b["type"];
        let (act, value) = match kind(t) {
            "inlineKeyboardButtonTypeUrl" | "inlineKeyboardButtonTypeLoginUrl" => {
                ("url", string(&t["url"]))
            }
            "inlineKeyboardButtonTypeCallback" => ("call", ""),
            "inlineKeyboardButtonTypeCopyText" => ("copy", string(&t["text"])),
            "inlineKeyboardButtonTypeUser" => {
                return json!({"text":b["text"],"act":"user","user":t["user_id"],"style":style(b),"icon":icon(b)})
            }
            _ => ("other", ""),
        };
        // Only usual addresses are opened.
        let web = value.starts_with("https://") || value.starts_with("http://");
        let act = if act == "url" && !web { "other" } else { act };
        json!({"text":b["text"],"act":act,"value":value,"style":style(b),"icon":icon(b)})
    })
}
// What the bot gets when a button is pressed, in the same order as the buttons.
pub(super) fn payloads(markup: &Value) -> HashMap<Spot, String> {
    let mut all = HashMap::new();
    for (y, row) in list(&markup["rows"]).iter().enumerate() {
        for (x, b) in list(row).iter().enumerate() {
            if kind(&b["type"]) == "inlineKeyboardButtonTypeCallback" {
                all.insert((y, x), string(&b["type"]["data"]).to_owned());
            }
        }
    }
    all
}

impl Model {
    // Asks for the message with the keyboard of the chat that is being opened.
    pub(super) fn keys(&self) -> Option<Value> {
        let chat = self.thread.chat;
        let id = self.dialogs.items.get(&chat)?.keys;
        (id != 0).then(|| {
            json!({"@type":"getMessage","chat_id":chat,"message_id":id,"@extra":{"keys":self.generation}})
        })
    }
    pub(super) fn show_keys(&mut self, m: &Value) {
        self.thread.keyboard = keyboard(m).filter(|_| self.dialogs.writable(self.thread.chat));
        self.dirty = true;
    }
    // A press on the keyboard sends a message, as if it had been written.
    pub(super) fn press(
        &mut self,
        (y, x): Spot,
    ) -> Option<(Value, Option<sending::Answer>, bool)> {
        let k = self.thread.keyboard.as_ref()?;
        let b = k["rows"].get(y)?.get(x)?;
        let content = match string(&b["act"]) {
            "text" => json!({"@type":"inputMessageText","clear_draft":false,
                "text":{"@type":"formattedText","text":b["text"],"entities":[]}}),
            "phone" => {
                let me = self.dialogs.me();
                let mut contact = self.dialogs.contact(me)?;
                contact["@type"] = json!("contact");
                json!({"@type":"inputMessageContact","contact":contact})
            }
            _ => return None,
        };
        // In a group the bot has to know which of its messages is answered.
        let id = num(&k["id"]);
        let answer = (self.thread.chat < 0 || k["force"] == true)
            .then_some(sending::Answer::Here(id))
            .filter(|a| self.answerable(Some(*a)));
        Some((content, answer, k["once"] == true))
    }
    // The keyboard has done its work, or the user does not want it.
    pub(super) fn drop_keys(&mut self) -> Option<Value> {
        let k = self.thread.keyboard.take()?;
        self.dirty = true;
        Some(
            json!({"@type":"deleteChatReplyMarkup","chat_id":self.thread.chat,"message_id":k["id"]}),
        )
    }
    pub(super) fn callback(&self, chat: i64, id: i64, spot: Spot) -> Option<Query> {
        let m = self.thread.rows.get(&id).filter(|m| m.deleted == 0)?;
        let data = (chat == self.thread.chat).then(|| m.payloads.get(&spot))??;
        Some(Query::Ask(
            json!({"@type":"getCallbackQueryAnswer","chat_id":chat,"message_id":id,
                "payload":{"@type":"callbackQueryPayloadData","data":data}}),
            Step::Callback,
        ))
    }
}

// What can be written to a bot after a slash.
pub(super) fn commands(full: &Value, dialogs: &crate::dialogs::Dialogs) -> Value {
    let info = &full["bot_info"];
    let one =
        |c: &Value, bot: &str| json!({"name":c["command"],"about":c["description"],"bot":bot});
    let own = list(&info["commands"]).iter().map(|c| one(c, ""));
    // In a group every bot has its own list, its name goes after the command.
    let others = list(&full["bot_commands"]).iter().flat_map(|b| {
        let bot = dialogs.person(num(&b["bot_user_id"])).unwrap_or_default();
        let commands = list(&b["commands"]).iter();
        commands
            .map(|c| one(c, string(&bot["username"])))
            .collect::<Vec<_>>()
    });
    let all: Vec<_> = own.chain(others).collect();
    json!({"commands":all,"button":string(&info["menu_button"]["text"])})
}

#[cfg(test)]
mod tests {
    use super::*;
    fn opened() -> Model {
        let mut m = Model::default();
        m.dialogs.own(9);
        for (id, bot) in [(9, false), (7, true)] {
            let t = if bot {
                "userTypeBot"
            } else {
                "userTypeRegular"
            };
            m.event(&json!({"@type":"updateUser","user":{"id":id,"first_name":"Имя","last_name":"","phone_number":"7900","type":{"@type":t}}}), |_| {});
        }
        m.event(&json!({"@type":"updateNewChat","chat":{"id":7,"title":"Бот","type":{"@type":"chatTypePrivate","user_id":7},"has_protected_content":false,
            "reply_markup_message_id":50,"positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}), |_| {});
        m
    }
    fn open(m: &mut Model) -> Vec<Value> {
        let mut sent = vec![];
        let (tx, _rx) = oneshot::channel();
        m.command((Command::Open { chat: 7 }, tx), |q| sent.push(q));
        sent
    }
    fn press(m: &mut Model, row: usize, column: usize) -> (Vec<Value>, Result<(), &'static str>) {
        let mut sent = vec![];
        let (tx, mut rx) = oneshot::channel();
        m.command(
            (
                Command::Press {
                    chat: 7,
                    row,
                    column,
                },
                tx,
            ),
            |q| sent.push(q),
        );
        (sent, rx.try_recv().unwrap_or(Ok(())))
    }
    fn keys(once: bool) -> Value {
        let b = |text: &str, t: &str| json!({"text":text,"icon_custom_emoji_id":"0","style":{"@type":"buttonStyleDefault"},"type":{"@type":t}});
        json!({"@type":"message","id":50,"chat_id":7,"reply_markup":{"@type":"replyMarkupShowKeyboard","one_time":once,"input_field_placeholder":"Выбери",
            "rows":[[b("❤️","keyboardButtonTypeText"),b("👎","keyboardButtonTypeText")],[b("Номер","keyboardButtonTypeRequestPhoneNumber"),b("Игра","keyboardButtonTypeWebApp")]]}})
    }
    #[test]
    fn the_keyboard_of_a_bot_writes_messages() {
        let mut m = opened();
        let asked = open(&mut m);
        let q = asked.iter().find(|q| q["@type"] == "getMessage").unwrap();
        assert_eq!(q["message_id"], 50);
        let mut answer = keys(false);
        answer["@extra"] = q["@extra"].clone();
        m.event(&answer, |_| {});
        let k = m.snapshot(1).keyboard.unwrap();
        assert_eq!(k["hint"], "Выбери");
        assert_eq!(k["rows"][0][1]["text"], "👎");
        assert_eq!(k["rows"][1][1]["act"], "other");
        let (sent, ok) = press(&mut m, 0, 0);
        assert_eq!((sent.len(), ok), (1, Ok(())));
        assert_eq!(sent[0]["input_message_content"]["text"]["text"], "❤️");
        assert!(sent[0]["reply_to"].is_null());
        // The own number goes only with its own button.
        let (sent, _) = press(&mut m, 1, 0);
        let c = &sent[0]["input_message_content"]["contact"];
        assert_eq!(
            (&c["phone_number"], &c["user_id"]),
            (&json!("7900"), &json!(9))
        );
        assert_eq!(press(&mut m, 1, 1), (vec![], Err("invalid")));
        assert_eq!(press(&mut m, 5, 0), (vec![], Err("invalid")));
        // A new keyboard for one use is gone after it.
        m.event(
            &json!({"@type":"updateChatReplyMarkup","chat_id":7,"reply_markup_message":keys(true)}),
            |_| {},
        );
        let (sent, _) = press(&mut m, 0, 1);
        assert_eq!(sent[1]["@type"], "deleteChatReplyMarkup");
        assert!(m.snapshot(1).keyboard.is_none());
        m.event(&json!({"@type":"updateChatReplyMarkup","chat_id":7,"reply_markup_message":keys(false)}), |_| {});
        assert!(m.snapshot(1).keyboard.is_some());
        m.event(
            &json!({"@type":"updateChatReplyMarkup","chat_id":7,"reply_markup_message":null}),
            |_| {},
        );
        assert!(m.snapshot(1).keyboard.is_none());
    }
    #[test]
    fn buttons_under_a_message_ask_the_bot() {
        let mut m = opened();
        open(&mut m);
        let b = |text: &str, t: Value| json!({"text":text,"type":t});
        let markup = |text: &str| {
            json!({"@type":"replyMarkupInlineKeyboard","rows":[[b(text,json!({"@type":"inlineKeyboardButtonTypeCallback","data":"AAA="})),
                b("Сайт",json!({"@type":"inlineKeyboardButtonTypeUrl","url":"https://example.org"})),b("Опасно",json!({"@type":"inlineKeyboardButtonTypeUrl","url":"file:///c:/"}))]]})
        };
        m.event(&json!({"@type":"updateNewMessage","message":{"id":60,"chat_id":7,"date":5,"sender_id":{"@type":"messageSenderUser","user_id":7},
            "content":{"@type":"messageText","text":{"text":"Меню","entities":[]}},"reply_markup":markup("Один")}}), |_| {});
        let shown = |m: &Model| m.snapshot(1).messages[0].buttons.clone();
        let row = &shown(&m)[0];
        assert_eq!(
            (&row[0]["act"], &row[1]["act"], &row[2]["act"]),
            (&json!("call"), &json!("url"), &json!("other"))
        );
        assert!(!row[0].to_string().contains("AAA="));
        let ask = |m: &mut Model, x| {
            m.inspect_query(Inspect::Press {
                chat: 7,
                id: 60,
                row: 0,
                column: x,
            })
        };
        let Some(Query::Ask(q, _)) = ask(&mut m, 0) else {
            panic!()
        };
        assert_eq!(q["payload"]["data"], "AAA=");
        assert!(ask(&mut m, 1).is_none());
        m.event(&json!({"@type":"updateMessageEdited","chat_id":7,"message_id":60,"edit_date":0,"reply_markup":markup("Два")}), |_| {});
        assert_eq!(shown(&m)[0][0]["text"], "Два");
        m.event(&json!({"@type":"updateMessageEdited","chat_id":7,"message_id":60,"edit_date":0,"reply_markup":null}), |_| {});
        assert!(shown(&m).is_empty());
    }
}
