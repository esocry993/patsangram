use super::*;

// The only protocol the interface speaks: WebRTC with the signaling of tgcalls.
fn protocol() -> Value {
    json!({"@type":"callProtocol","udp_p2p":true,"udp_reflector":true,"min_layer":65,"max_layer":92,"library_versions":["13.0.0"]})
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Start {
        user: i64,
        video: bool,
    },
    Accept {
        call: i64,
    },
    Signal {
        call: i64,
        data: String,
    },
    // Also declines an incoming call.
    End {
        call: i64,
        duration: u32,
        video: bool,
        lost: bool,
    },
    // The finished call has been seen.
    Clear,
}

#[derive(Clone, Serialize)]
pub struct Call {
    id: i64,
    user: i64,
    title: String,
    avatar: i64,
    out: bool,
    video: bool,
    pub(super) state: &'static str,
    reason: &'static str,
    emojis: Vec<String>,
    // Servers and the key, given out once by the request "line".
    #[serde(skip)]
    line: Value,
}

// A call that is over, as a message.
#[derive(Clone, Serialize)]
pub struct Past {
    video: bool,
    reason: &'static str,
    duration: i64,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    group: bool,
}
fn reason(v: &Value) -> &'static str {
    match kind(v) {
        "callDiscardReasonMissed" => "missed",
        "callDiscardReasonDeclined" => "declined",
        "callDiscardReasonDisconnected" => "lost",
        _ => "",
    }
}
impl Past {
    pub fn parse(c: &Value) -> Option<Self> {
        (kind(c) == "messageCall").then(|| Self {
            video: c["is_video"] == true,
            reason: reason(&c["discard_reason"]),
            duration: num(&c["duration"]),
            group: false,
        })
    }
    // In the list of calls those of several people stand among the others.
    pub fn any(c: &Value) -> Option<Self> {
        Self::parse(c).or_else(|| {
            (kind(c) == "messageGroupCall").then(|| Self {
                video: c["is_video"] == true,
                reason: if c["was_missed"] == true {
                    "missed"
                } else {
                    ""
                },
                duration: num(&c["duration"]),
                group: true,
            })
        })
    }
}

impl Model {
    pub(super) fn line(&self, call: i64) -> Option<Value> {
        self.call
            .as_ref()
            .filter(|c| c.id == call && c.state == "ready")
            .map(|c| c.line.clone())
    }
    pub(super) fn call_command(&mut self, action: Action, reply: Reply, send: impl FnMut(Value)) {
        let active = |id: i64| {
            self.call
                .as_ref()
                .is_some_and(|c| c.id == id && c.state != "ended")
        };
        // The microphone never goes to two conversations.
        if self.room.is_some() && matches!(action, Action::Start { .. } | Action::Accept { .. }) {
            let _ = reply.send(Err("busy"));
            return;
        }
        let q = match action {
            Action::Start { user, video }
                if self.call.as_ref().is_none_or(|c| c.state == "ended")
                    && self.dialogs.users.contains_key(&user) =>
            {
                json!({"@type":"createCall","user_id":user,"protocol":protocol(),"is_video":video})
            }
            Action::Accept { call } if active(call) => {
                json!({"@type":"acceptCall","call_id":call,"protocol":protocol()})
            }
            Action::Signal { call, data } if active(call) && data.len() < 400_000 => {
                json!({"@type":"sendCallSignalingData","call_id":call,"data":data})
            }
            Action::End {
                call,
                duration,
                video,
                lost,
            } if active(call) => {
                json!({"@type":"discardCall","call_id":call,"is_disconnected":lost,"invite_link":"",
                    "duration":duration,"is_video":video,"connection_id":"0"})
            }
            Action::Clear => {
                if self.call.as_ref().is_some_and(|c| c.state == "ended") {
                    self.call = None;
                    self.dirty = true;
                }
                let _ = reply.send(Ok(()));
                return;
            }
            _ => {
                let _ = reply.send(Err("invalid"));
                return;
            }
        };
        self.ask(q, reply, send)
    }
    pub(super) fn call_event(&mut self, v: &Value, send: &mut impl FnMut(Value)) {
        if kind(v) != "updateCall" {
            return;
        }
        let c = &v["call"];
        let id = num(&c["id"]);
        let state = &c["state"];
        let out = c["is_outgoing"] == true;
        let over = matches!(kind(state), "callStateDiscarded" | "callStateError");
        if let Some(old) = self.call.as_ref().filter(|old| old.id != id) {
            if over {
                return;
            }
            if old.state != "ended" {
                // Only one conversation at a time.
                send(
                    json!({"@type":"discardCall","call_id":id,"is_disconnected":false,"invite_link":"","duration":0,
                    "is_video":c["is_video"],"connection_id":"0"}),
                );
                return;
            }
        }
        if over && self.call.is_none() {
            return;
        }
        let user = num(&c["user_id"]);
        let person = self.dialogs.users.get(&user);
        let before = self.call.as_ref().filter(|old| old.id == id);
        self.call = Some(Call {
            id,
            user,
            title: person.map(|u| u.name.clone()).unwrap_or_default(),
            avatar: person.map_or(0, |u| u.big.max(u.photo)),
            out,
            video: c["is_video"] == true,
            state: match kind(state) {
                "callStatePending" if !out => "incoming",
                "callStatePending" if state["is_received"] == true => "ringing",
                "callStatePending" => "calling",
                "callStateExchangingKeys" => "exchanging",
                "callStateReady" => "ready",
                _ => "ended",
            },
            reason: match kind(state) {
                "callStateError" => people::reason(&state["error"]),
                _ => reason(&state["reason"]),
            },
            emojis: match kind(state) {
                "callStateReady" => list(&state["emojis"])
                    .iter()
                    .map(|e| string(e).to_owned())
                    .collect(),
                _ => before.map(|b| b.emojis.clone()).unwrap_or_default(),
            },
            line: if kind(state) == "callStateReady" {
                json!({"key":state["encryption_key"],"p2p":state["allow_p2p"],"servers":state["servers"],
                    "versions":state["protocol"]["library_versions"],"custom":state["custom_parameters"]})
            } else {
                Value::Null
            },
        });
        self.dirty = true;
    }
}
