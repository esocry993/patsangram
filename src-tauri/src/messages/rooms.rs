// A call of several people that anybody can enter by a link. It belongs to no chat. The page
// speaks WebRTC with the server of Telegram, and TDLib encrypts every piece of sound from end
// to end: the key never comes to the page.
use super::actions::{Inspect, Query, Step};
use super::*;
use crate::telegram::Telegram;
use crate::words::say;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex,
};

#[derive(Clone, Serialize, Default)]
pub struct Room {
    // Every entry has a number of its own, given by the page: a late answer to an entry that
    // was given up must not touch the next one.
    attempt: u64,
    // Nothing until Telegram has let the user in.
    id: i64,
    link: String,
    state: &'static str,
    // The user has made it and may finish it for everybody.
    owned: bool,
    count: i64,
    // The same for everybody when nobody listens in between.
    emojis: Vec<String>,
    people: Vec<Guest>,
    // What was told before the answer that names the call.
    #[serde(skip)]
    early: Vec<Value>,
    // Calls that let the user in after he had given them up, while this one was opening.
    #[serde(skip)]
    strays: Vec<i64>,
}
const EARLY: usize = 500;
#[derive(Clone, Serialize)]
struct Guest {
    id: i64,
    title: String,
    avatar: i64,
    source: i64,
    muted: bool,
    me: bool,
    #[serde(skip)]
    order: String,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum RoomAction {
    Mute { attempt: u64, on: bool },
    // For the user alone, or for everybody in the call.
    Leave { attempt: u64, whole: bool },
    // What is left of a call that is over.
    Clear { attempt: u64 },
}
fn leave(id: i64) -> Value {
    json!({"@type":"leaveGroupCall","group_call_id":id})
}

impl Model {
    // The call that is open for sound, and the number of the entry.
    pub fn room(&self) -> Option<(i64, u64)> {
        let room = self.room.as_ref().filter(|r| r.state == "joined");
        room.map(|r| (r.id, r.attempt))
    }
    pub(super) fn room_query(&mut self, request: Inspect) -> Option<Query> {
        let Inspect::Room {
            attempt,
            link,
            payload,
            source,
            muted,
        } = request
        else {
            return None;
        };
        if payload.len() > 16_384 || link.len() > 1024 {
            return None;
        }
        if payload.is_empty() {
            // Only a link for the time being, nobody is in the call.
            return Some(Query::Ask(
                json!({"@type":"createGroupCall","join_parameters":null}),
                Step::Room,
            ));
        }
        if link.is_empty() {
            return None;
        }
        // The microphone never goes to two conversations.
        if self.call.as_ref().is_some_and(|c| c.state != "ended") {
            return Some(Query::Ready(json!({"refused":"busy"})));
        }
        self.room = Some(Room {
            attempt,
            link: link.clone(),
            state: "joining",
            ..Default::default()
        });
        self.dirty = true;
        Some(Query::Ask(
            json!({"@type":"joinGroupCall","input_group_call":{"@type":"inputGroupCallLink","link":link},
                "join_parameters":{"@type":"groupCallJoinParameters","audio_source_id":source,"payload":payload,
                    "is_muted":muted,"is_my_video_enabled":false}}),
            Step::Joined(attempt),
        ))
    }
    pub(super) fn room_result(&mut self, step: Step, v: &Value) -> Option<Query> {
        // The words of Telegram are for looking into a refusal, they are not shown.
        let refused = |v: &Value| {
            Some(Query::Ready(
                json!({"refused":people::reason(v),"why":string(&v["message"])}),
            ))
        };
        match step {
            Step::Room if kind(v) == "groupCallInfo" => Some(Query::Ask(
                json!({"@type":"getGroupCall","group_call_id":v["group_call_id"]}),
                Step::Room,
            )),
            Step::Room if kind(v) == "groupCall" && !string(&v["invite_link"]).is_empty() => {
                Some(Query::Ready(json!({"link":v["invite_link"]})))
            }
            Step::Joined(attempt) if kind(v) == "groupCallInfo" => {
                let id = num(&v["group_call_id"]);
                let gone = Some(Query::Ready(json!({"refused":"invalid"})));
                let Some(room) = self.room.as_mut().filter(|r| r.attempt == attempt) else {
                    // The user has gone out before he was let in.
                    return match &mut self.room {
                        Some(next) if next.id == id => gone,
                        Some(next) if next.id == 0 => {
                            next.strays.push(id);
                            gone
                        }
                        _ => Some(Query::Ask(leave(id), Step::Left)),
                    };
                };
                room.id = id;
                room.state = "joined";
                self.dirty = true;
                Some(Query::Ready(
                    json!({"id":v["group_call_id"],"payload":v["join_payload"]}),
                ))
            }
            Step::Joined(attempt) => {
                if self.room.as_ref().is_some_and(|r| r.attempt == attempt) {
                    self.room = None;
                    self.dirty = true;
                }
                refused(v)
            }
            _ => refused(v),
        }
    }
    // The answer has named the call: what was told about it before is read now.
    pub(super) fn room_named(&mut self, send: &mut impl FnMut(Value)) {
        let Some(room) = self.room.as_mut().filter(|r| r.id != 0) else {
            return;
        };
        let id = room.id;
        for stray in std::mem::take(&mut room.strays) {
            if stray != id {
                send(leave(stray));
            }
        }
        for told in std::mem::take(&mut room.early) {
            self.room_event(&told, send);
        }
    }
    pub(super) fn room_command(
        &mut self,
        action: RoomAction,
        reply: Reply,
        mut send: impl FnMut(Value),
    ) {
        let (RoomAction::Mute { attempt, .. }
        | RoomAction::Leave { attempt, .. }
        | RoomAction::Clear { attempt }) = action;
        let Some(room) = self.room.as_ref().filter(|r| r.attempt == attempt) else {
            let _ = reply.send(Err("invalid"));
            return;
        };
        let id = room.id;
        let q = match action {
            RoomAction::Mute { on, .. } if id != 0 => {
                let Some(me) = room.people.iter().find(|p| p.me).map(|p| p.id) else {
                    let _ = reply.send(Err("invalid"));
                    return;
                };
                json!({"@type":"toggleGroupCallParticipantIsMuted","group_call_id":id,
                    "participant_id":{"@type":"messageSenderUser","user_id":me},"is_muted":on})
            }
            RoomAction::Leave { whole, .. } if id != 0 => {
                let whole = whole && room.owned;
                self.room = None;
                self.dirty = true;
                if whole {
                    json!({"@type":"endGroupCall","group_call_id":id})
                } else {
                    leave(id)
                }
            }
            // An entry that is not finished yet is left by its answer, see room_result.
            RoomAction::Leave { .. } | RoomAction::Clear { .. } => {
                self.room = None;
                self.dirty = true;
                let _ = reply.send(Ok(()));
                return;
            }
            RoomAction::Mute { .. } => {
                let _ = reply.send(Err("invalid"));
                return;
            }
        };
        self.ask(q, reply, &mut send)
    }
    pub(super) fn room_event(&mut self, v: &Value, send: &mut impl FnMut(Value)) {
        if !kind(v).starts_with("updateGroupCall") {
            return;
        }
        let Some(room) = self.room.as_mut() else {
            return;
        };
        // Telegram tells about the call before it answers which one it is.
        if room.id == 0 {
            if room.early.len() < EARLY {
                room.early.push(v.clone());
            }
            return;
        }
        let call = &v["group_call"];
        let id = num(if call.is_object() {
            &call["id"]
        } else {
            &v["group_call_id"]
        });
        if room.id != id {
            return;
        }
        match kind(v) {
            "updateGroupCall" => {
                room.owned = call["is_owned"] == true;
                room.count = num(&call["participant_count"]);
                if call["is_active"] == false {
                    room.state = "ended";
                } else if call["need_rejoin"] == true {
                    room.state = "again";
                }
                if call["is_joined"] == true && call["loaded_all_participants"] == false {
                    send(
                        json!({"@type":"loadGroupCallParticipants","group_call_id":id,"limit":100}),
                    );
                }
            }
            "updateGroupCallParticipant" => {
                let p = &v["participant"];
                let who =
                    num(&p["participant_id"]["user_id"]) + num(&p["participant_id"]["chat_id"]);
                room.people.retain(|g| g.id != who);
                let order = string(&p["order"]);
                if !order.is_empty() {
                    let known = self
                        .dialogs
                        .someone(&p["participant_id"])
                        .unwrap_or_default();
                    room.people.push(Guest {
                        id: who,
                        title: match string(&known["title"]) {
                            "" => say("Участник").into(),
                            name => name.into(),
                        },
                        avatar: num(&known["avatar"]),
                        source: num(&p["audio_source_id"]),
                        muted: p["is_muted_for_all_users"] == true
                            || p["is_muted_for_current_user"] == true,
                        me: p["is_current_user"] == true,
                        order: order.into(),
                    });
                    room.people.sort_by(|a, b| b.order.cmp(&a.order));
                }
            }
            "updateGroupCallVerificationState" => {
                room.emojis = list(&v["emojis"])
                    .iter()
                    .map(|e| string(e).to_owned())
                    .collect();
            }
            _ => return,
        }
        self.dirty = true;
    }
}

// Sound comes fifty times a second from every side, so it does not wait in the common queue.
// The door is open while the user is in a call.
struct Door {
    lib: Telegram,
    slot: u32,
    client: i32,
    call: i64,
    attempt: u64,
}
static DOOR: Mutex<Option<Door>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);
static WAITING: Mutex<Vec<(u64, oneshot::Sender<Vec<u8>>)>> = Mutex::new(vec![]);
// A piece of sound is much smaller, and nobody waits for more than a second of it.
const PIECE: usize = 16_384;
const QUEUE: usize = 400;

pub fn door(lib: Telegram, slot: u32, client: i32, room: Option<(i64, u64)>) {
    let mut door = DOOR.lock().unwrap_or_else(|e| e.into_inner());
    let own = door.as_ref().filter(|d| d.slot == slot);
    if own.map(|d| (d.client, d.call, d.attempt)) == room.map(|(call, n)| (client, call, n)) {
        return;
    }
    *door = room.map(|(call, attempt)| Door {
        lib,
        slot,
        client,
        call,
        attempt,
    });
    WAITING.lock().unwrap_or_else(|e| e.into_inner()).clear();
}
// Whether this was an answer about a piece of sound.
pub fn heard(v: &Value) -> bool {
    let Some(id) = v["@extra"]["piece"].as_u64() else {
        return false;
    };
    let mut waiting = WAITING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(at) = waiting.iter().position(|(n, _)| *n == id) {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let data = STANDARD.decode(string(&v["data"])).unwrap_or_default();
        let _ = waiting.swap_remove(at).1.send(data);
    }
    true
}
// From nobody: the own sound is encrypted. From a person: his is decrypted.
#[tauri::command]
pub async fn room_piece(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, ()> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err(());
    };
    let named = |name| {
        let text = request.headers().get(name).and_then(|h| h.to_str().ok());
        text.and_then(|h| h.parse::<i64>().ok()).ok_or(())
    };
    let (from, attempt) = (named("from")?, named("attempt")?);
    let slot = named(crate::accounts::HEADER)?;
    if data.is_empty() || data.len() > PIECE {
        return Err(());
    }
    let (tx, rx) = oneshot::channel();
    {
        let door = DOOR.lock().map_err(|_| ())?;
        // A piece of the call that is over does not get into the next one.
        let same = |d: &&Door| i64::from(d.slot) == slot && d.attempt as i64 == attempt;
        let Door {
            lib, client, call, ..
        } = door.as_ref().filter(same).ok_or(())?;
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let mut waiting = WAITING.lock().map_err(|_| ())?;
        if waiting.len() >= QUEUE {
            return Err(());
        }
        waiting.push((id, tx));
        let mut q = json!({"@type":"encryptGroupCallData","group_call_id":call,"unencrypted_prefix_size":0,
            "data_channel":{"@type":"groupCallDataChannelMain"},"data":STANDARD.encode(data),"@extra":{"piece":id}});
        if from != 0 {
            q["@type"] = "decryptGroupCallData".into();
            q["participant_id"] = json!({"@type":"messageSenderUser","user_id":from});
            q.as_object_mut().unwrap().remove("unencrypted_prefix_size");
        }
        lib.send(*client, q);
    }
    Ok(tauri::ipc::Response::new(rx.await.map_err(|_| ())?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enter(m: &mut Model, link: &str, attempt: u64) -> Value {
        let request = Inspect::Room {
            attempt,
            link: link.into(),
            payload: "{}".into(),
            source: -7,
            muted: false,
        };
        match m.room_query(request) {
            Some(Query::Ask(q, Step::Joined(n))) if n == attempt => q,
            _ => panic!("no request"),
        }
    }
    fn hear(m: &mut Model, v: Value) -> Vec<Value> {
        let mut asked = vec![];
        m.room_event(&v, &mut |q| asked.push(q));
        asked
    }
    fn call(more: Value) -> Value {
        let mut call = json!({"id":5,"invite_link":"https://t.me/call/x","is_active":true,"is_joined":true,
            "is_owned":true,"participant_count":2,"loaded_all_participants":false});
        for (k, v) in more.as_object().unwrap() {
            call[k] = v.clone();
        }
        json!({"@type":"updateGroupCall","group_call":call})
    }
    #[test]
    fn a_link_is_made_without_entering() {
        let mut m = Model::default();
        let request = Inspect::Room {
            attempt: 0,
            link: String::new(),
            payload: String::new(),
            source: 0,
            muted: false,
        };
        let Some(Query::Ask(q, step)) = m.room_query(request) else {
            panic!()
        };
        assert_eq!(kind(&q), "createGroupCall");
        assert!(q["join_parameters"].is_null() && m.room.is_none());
        let Some(Query::Ask(q, step)) = m.room_result(
            step,
            &json!({"@type":"groupCallInfo","group_call_id":5,"join_payload":""}),
        ) else {
            panic!()
        };
        assert_eq!(q["group_call_id"], 5);
        let v = json!({"@type":"groupCall","id":5,"invite_link":"https://t.me/call/x"});
        let Some(Query::Ready(v)) = m.room_result(step, &v) else {
            panic!()
        };
        assert_eq!(v["link"], "https://t.me/call/x");
    }
    #[test]
    fn people_of_the_entered_call_are_followed_and_no_others() {
        let mut m = Model::default();
        let q = enter(&mut m, "https://t.me/call/x", 1);
        assert_eq!(q["join_parameters"]["audio_source_id"], -7);
        assert_eq!(m.room(), None);
        // Another call, then this one and who is in it, all before the answer.
        hear(&mut m, call(json!({"id":9,"is_owned":false})));
        hear(&mut m, call(json!({})));
        let first = json!({"@type":"updateGroupCallParticipant","group_call_id":5,"participant":{
            "participant_id":{"@type":"messageSenderUser","user_id":1},"is_current_user":true,"order":"1"}});
        assert!(hear(&mut m, first).is_empty());
        let info =
            json!({"@type":"groupCallInfo","group_call_id":5,"join_payload":"{\"transport\":{}}"});
        assert!(matches!(
            m.room_result(Step::Joined(1), &info),
            Some(Query::Ready(_))
        ));
        let mut asked = vec![];
        m.room_named(&mut |q| asked.push(q));
        assert_eq!(kind(&asked[0]), "loadGroupCallParticipants");
        let room = m.room.as_ref().unwrap();
        assert!(room.owned && room.people.len() == 1 && room.early.is_empty());
        assert_eq!(m.room(), Some((5, 1)));
        for (user, order, me) in [(1, "1", true), (2, "2", false), (2, "3", false)] {
            hear(
                &mut m,
                json!({"@type":"updateGroupCallParticipant","group_call_id":5,"participant":{
                    "participant_id":{"@type":"messageSenderUser","user_id":user},"audio_source_id":user*10,
                    "is_current_user":me,"order":order}}),
            );
        }
        let people = &m.room.as_ref().unwrap().people;
        assert_eq!(people.iter().map(|p| p.id).collect::<Vec<_>>(), [2, 1]);
        assert_eq!(people[0].title, "Участник");
        hear(
            &mut m,
            json!({"@type":"updateGroupCallParticipant","group_call_id":5,"participant":{
                "participant_id":{"@type":"messageSenderUser","user_id":2},"order":""}}),
        );
        assert_eq!(m.room.as_ref().unwrap().people.len(), 1);
        let mut asked = vec![];
        m.room_command(
            RoomAction::Mute {
                attempt: 1,
                on: true,
            },
            oneshot::channel().0,
            |q| asked.push(q),
        );
        assert_eq!(asked[0]["participant_id"]["user_id"], 1);
        hear(&mut m, call(json!({"need_rejoin":true})));
        assert_eq!(m.room.as_ref().unwrap().state, "again");
        assert_eq!(m.room(), None);
        // A late word about another entry changes nothing.
        let old = RoomAction::Leave {
            attempt: 9,
            whole: true,
        };
        m.room_command(old, oneshot::channel().0, |q| asked.push(q));
        assert!(asked.len() == 1 && m.room.is_some());
        m.room_command(
            RoomAction::Leave {
                attempt: 1,
                whole: true,
            },
            oneshot::channel().0,
            |q| asked.push(q),
        );
        assert_eq!(kind(&asked[1]), "endGroupCall");
        assert!(m.room.is_none());
    }
    #[test]
    fn an_entry_that_was_given_up_does_not_stay_open() {
        let mut m = Model::default();
        let info =
            |id: i64| json!({"@type":"groupCallInfo","group_call_id":id,"join_payload":"{}"});
        let quit = |m: &mut Model, attempt| {
            let action = RoomAction::Leave {
                attempt,
                whole: false,
            };
            m.room_command(action, oneshot::channel().0, |_| {
                panic!("nothing to leave yet")
            })
        };
        enter(&mut m, "a", 1);
        quit(&mut m, 1);
        let Some(Query::Ask(q, Step::Left)) = m.room_result(Step::Joined(1), &info(5)) else {
            panic!("nobody left the call")
        };
        assert!(kind(&q) == "leaveGroupCall" && q["group_call_id"] == 5 && m.room.is_none());
        // The next call is already opening: it is not touched, the first is left after it.
        enter(&mut m, "a", 2);
        quit(&mut m, 2);
        enter(&mut m, "b", 3);
        let late = m.room_result(Step::Joined(2), &info(5));
        assert!(matches!(late, Some(Query::Ready(_))) && m.room().is_none());
        let refusal = json!({"@type":"error","code":400,"message":"X"});
        m.room_result(Step::Joined(2), &refusal);
        assert!(m.room.is_some());
        m.room_result(Step::Joined(3), &info(6));
        let mut asked = vec![];
        m.room_named(&mut |q| asked.push(q));
        assert_eq!(m.room(), Some((6, 3)));
        assert_eq!(asked, [leave(5)]);
    }
    #[test]
    fn a_refusal_leaves_nothing_behind() {
        let mut m = Model::default();
        enter(&mut m, "https://t.me/call/x", 1);
        let v = json!({"@type":"error","code":400,"message":"GROUPCALL_INVALID"});
        let Some(Query::Ready(v)) = m.room_result(Step::Joined(1), &v) else {
            panic!()
        };
        assert!(v["refused"].is_string() && m.room.is_none());
    }
    #[test]
    fn an_answer_finds_the_one_who_waits() {
        let (tx, mut rx) = oneshot::channel();
        WAITING.lock().unwrap().push((900, tx));
        assert!(!heard(&json!({"@type":"ok","@extra":{"done":900}})));
        assert!(heard(
            &json!({"@type":"data","data":"AQI=","@extra":{"piece":900}})
        ));
        assert_eq!(rx.try_recv().unwrap(), [1, 2]);
    }
}
