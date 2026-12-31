use super::*;

// What the subscription gives to this account, as Telegram itself tells it. The page shows only
// what is allowed: a button that could answer with an offer to pay is not there.
#[derive(Clone, Serialize, Default)]
pub struct Perks {
    pub(super) premium: bool,
    // The longest voice, in seconds, that can be turned into words now.
    speech: i64,
    // How long the words under a photo may be.
    pub(super) caption: i64,
    // The same for a story.
    tale: i64,
    // Who may write first can be chosen.
    door: bool,
    // For how many stars at most a stranger may write, 0 when that is not allowed.
    toll: i64,
    #[serde(skip)]
    tolls: bool,
    // New chats of strangers can go to the archive by themselves.
    hush: bool,
    // The ways of the AI to put a text, by their names.
    styles: Vec<Value>,
    // Effects of a message, the usual ones and those of the subscription.
    effects: Vec<String>,
    // Stories are looked at unseen: until when, and when it is possible again.
    stealth: [i64; 2],
    // Marks in the saved messages.
    tags: Vec<Value>,
    // Among the folders all chats have a place of their own, usually the first one.
    home: i64,
    // The names of folders are shown beside the chats.
    labels: bool,
}
// A voice is never longer than this.
const LONGEST: i64 = 24 * 3600;

// Telegram writes a long number as a text.
fn whole(v: &Value) -> i64 {
    v.as_str()
        .and_then(|s| s.parse().ok())
        .unwrap_or_else(|| num(v))
}

// Telegram tells that they have changed only after somebody has asked for them, see
// MessageSearch.tsx.
pub(super) fn tags(v: &Value) -> Vec<Value> {
    list(&v["tags"])
        .iter()
        .filter_map(|t| {
            let mut one = actions::emote(&t["tag"])?;
            one["label"] = t["label"].clone();
            one["count"] = t["count"].clone();
            Some(one)
        })
        .collect()
}

impl Perks {
    pub(super) fn update(&mut self, v: &Value) -> bool {
        match kind(v) {
            "updateSpeechRecognitionTrial" => {
                self.speech = if num(&v["left_count"]) > 0 {
                    num(&v["max_media_duration"])
                } else {
                    0
                }
            }
            "updateOption" => match string(&v["name"]) {
                "message_caption_length_max" => self.caption = whole(&v["value"]["value"]),
                "story_caption_length_max" => self.tale = whole(&v["value"]["value"]),
                "can_set_new_chat_privacy_settings" => self.door = v["value"]["value"] == true,
                "can_enable_paid_messages" => self.tolls = v["value"]["value"] == true,
                "paid_message_star_count_max" => self.toll = whole(&v["value"]["value"]),
                "can_archive_and_mute_new_chats_from_unknown_users" => {
                    self.hush = v["value"]["value"] == true
                }
                _ => return false,
            },
            "updateTextCompositionStyles" => self.styles = list(&v["styles"])
                .iter()
                .map(|s| json!({"name":s["name"],"title":s["title"],"custom":actions::custom(s)}))
                .collect(),
            "updateAvailableMessageEffects" => {
                self.effects = ["reaction_effect_ids", "sticker_effect_ids"]
                    .iter()
                    .flat_map(|name| list(&v[*name]))
                    .filter_map(|id| Some(id.as_str()?.to_owned()))
                    .collect()
            }
            "updateChatFolders" => {
                self.home = num(&v["main_chat_list_position"]);
                self.labels = v["are_tags_enabled"] == true
            }
            "updateStoryStealthMode" => {
                self.stealth = [num(&v["active_until_date"]), num(&v["cooldown_until_date"])]
            }
            "updateSavedMessagesTags" if num(&v["saved_messages_topic_id"]) == 0 => {
                self.tags = tags(&v["tags"])
            }
            _ => return false,
        }
        true
    }
}
impl Model {
    pub(super) fn premium(&self) -> bool {
        self.dialogs
            .users
            .get(&self.dialogs.me())
            .is_some_and(|u| u.premium)
    }
    pub(super) fn allowed(&self) -> Perks {
        let mut p = self.perks.clone();
        p.premium = self.premium();
        if p.premium {
            p.speech = LONGEST
        }
        p.caption = p.caption.max(1024);
        p.tale = p.tale.max(200);
        p.labels &= p.premium;
        if !p.tolls {
            p.toll = 0
        }
        p
    }
}
// What a voice says: Telegram listens to it, and the words come in parts.
pub(crate) fn words(media: &Value) -> Option<Value> {
    let r = &media["speech_recognition_result"];
    Some(match kind(r) {
        "speechRecognitionResultPending" => json!({"state":"wait","text":r["partial_text"]}),
        "speechRecognitionResultText" => json!({"state":"done","text":r["text"]}),
        "speechRecognitionResultError" => {
            json!({"state":"fail","text":if string(&r["error"]["message"]).contains("TOO_LONG") {"long"} else {""}})
        }
        _ => return None,
    })
}
// A language as Telegram names it.
fn language(code: &str) -> bool {
    (2..=8).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-')
}
pub(super) fn translation(chat: i64, id: i64, to: &str) -> Option<Query> {
    language(to).then(|| {
        Query::Ask(
            json!({"@type":"translateMessageText","chat_id":chat,"message_id":id,"to_language_code":to,"tone":""}),
            Step::Reworded,
        )
    })
}
// The own text before it is sent: in another language, in another tone, with emoji.
pub(super) fn reworded(
    text: &str,
    entities: Vec<Value>,
    to: &str,
    style: &str,
    emoji: bool,
) -> Option<Query> {
    if text.trim().is_empty() || !(to.is_empty() || language(to)) || style.len() > 128 {
        return None;
    }
    let text = format::formatted(text, entities)?;
    Some(Query::Ask(
        if style.is_empty() && !emoji {
            json!({"@type":"translateText","text":text,"to_language_code":to,"tone":""})
        } else {
            json!({"@type":"composeTextWithAi","text":text,"translate_to_language_code":to,"style_name":style,"add_emojis":emoji})
        },
        Step::Reworded,
    ))
}
pub(super) fn answer(v: &Value) -> Option<Value> {
    if kind(v) == "error" {
        let said = string(&v["message"]);
        return Some(json!({"error":if said.contains("PREMIUM") {
            "premium"
        } else if num(&v["code"]) == 429 || said.contains("FLOOD") {
            "wait"
        } else {
            "failed"
        }}));
    }
    (kind(v) == "formattedText").then(|| json!({"text":v["text"],"entities":v["entities"]}))
}

// An effect that a message comes with: its small sign and what flies over the chat.
impl Model {
    pub(super) fn effect(&mut self, v: &Value) -> Option<Value> {
        if kind(v) != "messageEffect" {
            return None;
        }
        let t = &v["type"];
        let mut one = json!({"id":v["id"],"emoji":v["emoji"],"premium":v["is_premium"]==true});
        one["icon"] = self.sticker(&v["static_icon"]).unwrap_or(Value::Null);
        if kind(t) == "messageEffectTypePremiumSticker" {
            let s = &t["sticker"];
            one["art"] = self.sticker(s).unwrap_or(Value::Null);
            one["play"] = self.burst(&s["full_type"]["premium_animation"]);
        } else {
            one["art"] = self.sticker(&t["select_animation"]).unwrap_or(Value::Null);
            one["play"] = self
                .sticker(&t["effect_animation"])
                .map_or(Value::Null, |s| s["file"].clone());
        }
        Some(one)
    }
    // What a sticker of the subscription throws around itself.
    fn burst(&mut self, file: &Value) -> Value {
        let whole = json!({"sticker":file,"format":{"@type":"stickerFormatTgs"}});
        self.sticker(&whole)
            .map_or(Value::Null, |s| s["file"].clone())
    }
}

// A list of things to do, that others may tick off as well.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Todo {
    title: String,
    tasks: Vec<String>,
    add: bool,
    mark: bool,
}
impl Todo {
    pub(super) fn content(&self) -> Option<Value> {
        let fits = |s: &String, most| !s.trim().is_empty() && s.encode_utf16().count() <= most;
        if !fits(&self.title, 255)
            || !(1..=30).contains(&self.tasks.len())
            || !self.tasks.iter().all(|t| fits(t, 100))
        {
            return None;
        }
        Some(
            json!({"@type":"inputMessageChecklist","checklist":{"@type":"inputChecklist",
            "title":words_of(&self.title),"tasks":tasks(&self.tasks, 1),
            "others_can_add_tasks":self.add,"others_can_mark_tasks_as_done":self.mark}}),
        )
    }
}
fn words_of(s: &str) -> Value {
    json!({"@type":"formattedText","text":s.trim(),"entities":[]})
}
fn tasks(list: &[String], from: i64) -> Vec<Value> {
    list.iter()
        .zip(from..)
        .map(|(t, id)| json!({"@type":"inputChecklistTask","id":id,"text":words_of(t)}))
        .collect()
}
// The same list in a message, as the interface draws it.
pub(super) fn todo(c: &Value, dialogs: &Dialogs) -> Option<Value> {
    if kind(c) != "messageChecklist" {
        return None;
    }
    let l = &c["list"];
    let items: Vec<_> = list(&l["tasks"])
        .iter()
        .map(|t| {
            json!({"id":t["id"],"text":t["text"]["text"],"entities":t["text"]["entities"],
                "at":num(&t["completion_date"]),"by":dialogs.name(&t["completed_by"])})
        })
        .collect();
    Some(
        json!({"title":l["title"]["text"],"entities":l["title"]["entities"],"tasks":items,
        "add":l["can_add_tasks"]==true,"mark":l["can_mark_tasks_as_done"]==true}),
    )
}
impl Model {
    // Ticks and new lines of a list that is open.
    pub(super) fn list_change(
        &self,
        chat: i64,
        id: i64,
        done: &[i64],
        undone: &[i64],
        add: &[String],
    ) -> Option<Value> {
        let m = self
            .thread
            .rows
            .get(&id)
            .filter(|m| m.deleted == 0 && self.thread.chat == chat)?;
        let todo = m.todo.as_ref()?;
        if !add.is_empty() {
            let last = list(&todo["tasks"]).iter().map(|t| num(&t["id"])).max()?;
            let fits = add
                .iter()
                .all(|t| !t.trim().is_empty() && t.encode_utf16().count() <= 100);
            return (todo["add"] == true && fits && add.len() <= 30).then(|| {
                json!({"@type":"addChecklistTasks","chat_id":chat,"message_id":id,"tasks":tasks(add, last + 1)})
            });
        }
        (todo["mark"] == true && done.len() + undone.len() > 0).then(|| {
            json!({"@type":"markChecklistTasksAsDone","chat_id":chat,"message_id":id,
                "marked_as_done_task_ids":done,"marked_as_not_done_task_ids":undone})
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_voice_is_turned_into_words() {
        let mut note = json!({"@type":"messageVoiceNote","is_listened":true,"caption":{"text":""},
            "voice_note":{"duration":3,"voice":{"id":5}}});
        let seen = |v: &Value| Attachment::parse(v).unwrap();
        assert!(seen(&note).speech.is_none());
        note["voice_note"]["speech_recognition_result"] =
            json!({"@type":"speechRecognitionResultPending","partial_text":"При"});
        assert_eq!(
            seen(&note).speech.unwrap(),
            json!({"state":"wait","text":"При"})
        );
        note["voice_note"]["speech_recognition_result"] =
            json!({"@type":"speechRecognitionResultText","text":"Привет"});
        assert_eq!(seen(&note).speech.unwrap()["state"], "done");
        // The page goes on playing it: only what is said has come.
        let old = {
            let mut old = note.clone();
            old["voice_note"]["speech_recognition_result"] = Value::Null;
            seen(&old)
        };
        let (key, mut new) = (old.key.clone(), seen(&note));
        new.keep(old);
        assert_eq!(
            (new.key, new.speech.unwrap()["text"].clone()),
            (key, json!("Привет"))
        );
        note["voice_note"]["speech_recognition_result"] = json!({"@type":"speechRecognitionResultError",
            "error":{"code":400,"message":"MSG_VOICE_TOO_LONG"}});
        assert_eq!(
            seen(&note).speech.unwrap(),
            json!({"state":"fail","text":"long"})
        );
    }
    #[test]
    fn the_page_learns_what_is_allowed() {
        let mut p = Perks::default();
        assert!(p.update(
            &json!({"@type":"updateSpeechRecognitionTrial","max_media_duration":300,"left_count":2})
        ));
        assert_eq!(p.speech, 300);
        p.update(&json!({"@type":"updateSpeechRecognitionTrial","max_media_duration":300,"left_count":0}));
        assert_eq!(p.speech, 0);
        p.update(&json!({"@type":"updateOption","name":"message_caption_length_max","value":{"@type":"optionValueInteger","value":"4096"}}));
        assert_eq!(p.caption, 4096);
        p.update(
            &json!({"@type":"updateSavedMessagesTags","saved_messages_topic_id":0,"tags":{"tags":[
            {"tag":{"@type":"reactionTypeEmoji","emoji":"⭐"},"label":"дела","count":3}]}}),
        );
        assert_eq!(
            p.tags[0],
            json!({"emoji":"⭐","custom":null,"label":"дела","count":3})
        );
        assert!(!p.update(&json!({"@type":"updateOption","name":"version","value":{}})));
    }
    #[test]
    fn a_list_of_things_to_do() {
        let new = |title: &str, tasks: &[&str]| Todo {
            title: title.into(),
            tasks: tasks.iter().map(|t| t.to_string()).collect(),
            add: true,
            mark: true,
        };
        let c = new("Дела", &["Хлеб", "Молоко"]).content().unwrap();
        assert_eq!(c["checklist"]["tasks"][1]["id"], 2);
        assert!(new(" ", &["Хлеб"]).content().is_none());
        assert!(new("Дела", &[]).content().is_none());
        let seen = todo(
            &json!({"@type":"messageChecklist","list":{"title":{"text":"Дела","entities":[]},"can_add_tasks":true,"can_mark_tasks_as_done":false,
                "tasks":[{"id":4,"text":{"text":"Хлеб","entities":[]},"completion_date":170,"completed_by":null}]}}),
            &Dialogs::default(),
        )
        .unwrap();
        assert_eq!(
            (
                seen["add"].clone(),
                seen["mark"].clone(),
                seen["tasks"][0]["at"].clone()
            ),
            (json!(true), json!(false), json!(170))
        );
    }
    #[test]
    fn a_text_is_asked_for_in_another_language_or_tone() {
        let ask = |q: Option<Query>| match q {
            Some(Query::Ask(q, _)) => q,
            _ => panic!(),
        };
        let q = ask(reworded("Привет", vec![], "en", "", false));
        assert_eq!(
            (kind(&q), string(&q["to_language_code"])),
            ("translateText", "en")
        );
        let q = ask(reworded("Привет", vec![], "", "formal", true));
        assert_eq!(
            (kind(&q), q["add_emojis"].clone()),
            ("composeTextWithAi", json!(true))
        );
        assert!(reworded(" ", vec![], "en", "", false).is_none());
        assert!(reworded("Привет", vec![], "../en", "", false).is_none());
        assert_eq!(
            answer(&json!({"@type":"error","code":403,"message":"AICOMPOSE_FLOOD_PREMIUM"}))
                .unwrap()["error"],
            "premium"
        );
        assert_eq!(
            answer(&json!({"@type":"formattedText","text":"Hi","entities":[]})).unwrap()["text"],
            "Hi"
        );
    }
}
