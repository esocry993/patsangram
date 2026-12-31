use super::*;
use crate::words::say;

// Who is in a group or a channel, what they may do and what was done lately.
const LISTS: &[&str] = &["Recent", "Administrators", "Banned", "Restricted", "Bots"];

impl Model {
    pub(super) fn crowd_query(&self, request: Inspect) -> Option<Query> {
        match request {
            Inspect::Members {
                chat,
                list,
                query,
                offset,
            } if LISTS.contains(&list.as_str())
                && query.len() <= 256
                && (0..=10_000).contains(&offset) =>
            {
                let d = self.dialogs.items.get(&chat)?;
                let small = chat > -1_000_000_000_000;
                let q = if small {
                    json!({"@type":"getBasicGroupFullInfo","basic_group_id":d.peer})
                } else {
                    let list = if list == "Recent" && !query.is_empty() {
                        "Search"
                    } else {
                        &list
                    };
                    json!({"@type":"getSupergroupMembers","supergroup_id":d.peer,"offset":offset,"limit":100,
                        "filter":{"@type":format!("supergroupMembersFilter{list}"),"query":query}})
                };
                Some(Query::Ask(q, Step::Crowd(chat, list, query)))
            }
            Inspect::Events { chat, from } if self.dialogs.items.contains_key(&chat) => {
                Some(Query::Ask(
                    json!({"@type":"getChatEventLog","chat_id":chat,"query":"","from_event_id":from.parse::<i64>().ok()?.to_string(),"limit":50}),
                    Step::Events,
                ))
            }
            _ => None,
        }
    }
    fn member(&self, chat: i64, m: &Value) -> Option<Value> {
        let from = &m["member_id"];
        let id = num(&from["user_id"]) + num(&from["chat_id"]);
        let mut p = self.names(&[id])[0].clone();
        if !p.is_object() {
            return None;
        }
        let s = &m["status"];
        let by = num(&m["inviter_user_id"]);
        p["role"] = match kind(s) {
            "chatMemberStatusCreator" => "owner",
            "chatMemberStatusAdministrator" => "admin",
            "chatMemberStatusRestricted" => "restricted",
            "chatMemberStatusBanned" => "banned",
            _ => "member",
        }
        .into();
        p["tag"] = m["tag"].clone();
        p["since"] = m["joined_chat_date"].clone();
        p["by"] = self.dialogs.name(&json!({ "user_id": by })).into();
        p["editable"] = s["can_be_edited"].clone();
        p["kick"] = self.dialogs.may_remove(chat, m).into();
        p["rights"] = s["rights"].clone();
        p["permissions"] = s["permissions"].clone();
        p["until"] = (num(&s["restricted_until_date"]).max(num(&s["banned_until_date"]))).into();
        Some(p)
    }
    pub(super) fn crowd_result(&self, step: Step, v: &Value) -> Option<Query> {
        let value = match step {
            Step::Crowd(chat, list_name, query) => {
                let word = query.to_lowercase();
                let small = kind(v) == "basicGroupFullInfo";
                if !small && kind(v) != "chatMembers" {
                    return None;
                }
                let rows: Vec<Value> = list(&v["members"])
                    .iter()
                    .filter_map(|m| self.member(chat, m))
                    // Telegram gives the whole of a small group at once.
                    .filter(|p| {
                        let role = string(&p["role"]);
                        !small
                            || string(&p["title"]).to_lowercase().contains(&word)
                                && match list_name.as_str() {
                                    "Administrators" => matches!(role, "owner" | "admin"),
                                    "Recent" => true,
                                    _ => false,
                                }
                    })
                    .collect();
                let total = if small {
                    rows.len() as i64
                } else {
                    num(&v["total_count"])
                };
                json!({"total":total,"rows":rows})
            }
            Step::Events if kind(v) == "chatEvents" => list(&v["events"])
                .iter()
                .map(|e| {
                    let (what, text) = self.happened(&e["action"]);
                    let from = &e["member_id"];
                    json!({"id":e["id"],"date":e["date"],"who":self.dialogs.name(from),"from":num(&from["user_id"]) + num(&from["chat_id"]),
                        "what":what,"text":text})
                })
                .collect(),
            _ => return None,
        };
        Some(Query::Ready(value))
    }
    // An entry of the log in words, and the message or the name it is about.
    fn happened(&self, a: &Value) -> (String, String) {
        let user = || self.dialogs.name(&json!({"user_id":a["user_id"]}));
        let on = |name: &str, yes: &str, no: &str| {
            let word = if a[name] == true { yes } else { no };
            (word.to_owned(), String::new())
        };
        let plain = |s: &str| (s.to_owned(), String::new());
        match kind(a).trim_start_matches("chatEvent") {
            "MessageDeleted" => (
                say("Убрано сообщение").into(),
                body(&a["message"]["content"]),
            ),
            "MessageEdited" => (
                say("Изменено сообщение").into(),
                format!(
                    "{}\n→ {}",
                    body(&a["old_message"]["content"]),
                    body(&a["new_message"]["content"])
                ),
            ),
            "MessagePinned" => (
                say("Закреплено сообщение").into(),
                body(&a["message"]["content"]),
            ),
            "MessageUnpinned" => (
                say("Откреплено сообщение").into(),
                body(&a["message"]["content"]),
            ),
            "PollStopped" => (
                say("Остановлен опрос").into(),
                body(&a["message"]["content"]),
            ),
            "MemberJoined" => plain(say("Теперь здесь")),
            "MemberJoinedByInviteLink" => (
                say("Теперь здесь по ссылке").into(),
                string(&a["invite_link"]["name"]).into(),
            ),
            "MemberJoinedByRequest" => plain(say("Заявка принята")),
            "MemberInvited" => (say("Добавлен участник").into(), user()),
            "MemberLeft" => plain(say("Больше не участник")),
            "MemberPromoted" => {
                let up = kind(&a["new_status"]) == "chatMemberStatusAdministrator";
                let word = if up {
                    say("Права администратора")
                } else {
                    say("Больше не администратор")
                };
                (word.into(), user())
            }
            "MemberRestricted" => {
                let word = match kind(&a["new_status"]) {
                    "chatMemberStatusBanned" => say("Заблокирован"),
                    "chatMemberStatusRestricted" => say("Ограничен"),
                    "chatMemberStatusLeft" => say("Удалён из участников"),
                    _ => say("Ограничения сняты"),
                };
                (word.into(), self.dialogs.name(&a["member_id"]))
            }
            "TitleChanged" => (say("Новое название").into(), string(&a["new_title"]).into()),
            "DescriptionChanged" => (
                say("Новое описание").into(),
                string(&a["new_description"]).into(),
            ),
            "UsernameChanged" => (
                say("Новая публичная ссылка").into(),
                string(&a["new_username"]).into(),
            ),
            "PhotoChanged" => plain(say("Новое фото")),
            "PermissionsChanged" => plain(say("Изменены разрешения участников")),
            "SlowModeDelayChanged" => plain(say("Изменён медленный режим")),
            "LinkedChatChanged" => plain(say("Изменена связанная группа")),
            "AvailableReactionsChanged" => plain(say("Изменены доступные реакции")),
            "InviteLinkEdited" => plain(say("Изменена ссылка-приглашение")),
            "InviteLinkRevoked" => plain(say("Отозвана ссылка-приглашение")),
            "InviteLinkDeleted" => plain(say("Убрана ссылка-приглашение")),
            "SignMessagesToggled" => on(
                "sign_messages",
                say("Подписи авторов включены"),
                say("Подписи авторов выключены"),
            ),
            "HasProtectedContentToggled" => on(
                "has_protected_content",
                say("Копирование запрещено"),
                say("Копирование разрешено"),
            ),
            "IsAllHistoryAvailableToggled" => on(
                "is_all_history_available",
                say("История видна новым участникам"),
                say("История скрыта от новых участников"),
            ),
            "InvitesToggled" => on(
                "can_invite_users",
                say("Приглашать могут все"),
                say("Приглашают администраторы"),
            ),
            "VideoChatCreated" => plain(say("Начат видеочат")),
            "VideoChatEnded" => plain(say("Видеочат закончен")),
            _ => plain(say("Изменены настройки")),
        }
    }
}

#[test]
fn members_and_what_they_did() {
    let mut m = Model::default();
    for (id, name) in [(5, "Аня"), (6, "Пётр")] {
        m.dialogs.update(&json!({"@type":"updateUser","user":{"id":id,"first_name":name,"last_name":"","type":{"@type":"userTypeRegular"}}}));
    }
    let big = -1_000_000_000_044i64;
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":big,"title":"Клуб","type":{"@type":"chatTypeSupergroup","supergroup_id":44},"positions":[]}}));
    m.dialogs.update(&json!({"@type":"updateNewChat","chat":{"id":-9,"title":"Дом","type":{"@type":"chatTypeBasicGroup","basic_group_id":9},"positions":[]}}));
    let ask = |chat, list: &str, query: &str| Inspect::Members {
        chat,
        list: list.into(),
        query: query.into(),
        offset: 0,
    };
    let Some(Query::Ask(q, step)) = m.crowd_query(ask(big, "Recent", "ан")) else {
        panic!()
    };
    assert_eq!(q["filter"]["@type"], "supergroupMembersFilterSearch");
    let one = |id: i64, status: &str| json!({"member_id":{"@type":"messageSenderUser","user_id":id},"status":{"@type":status}});
    let Some(Query::Ready(v)) = m.crowd_result(
        step,
        &json!({"@type":"chatMembers","total_count":70,"members":[one(5, "chatMemberStatusCreator")]}),
    ) else {
        panic!()
    };
    assert_eq!(
        (&v["total"], &v["rows"][0]["role"]),
        (&json!(70), &json!("owner"))
    );
    // A small group is looked through here.
    let Some(Query::Ask(q, step)) = m.crowd_query(ask(-9, "Administrators", "")) else {
        panic!()
    };
    assert_eq!(q["@type"], "getBasicGroupFullInfo");
    let full = json!({"@type":"basicGroupFullInfo","members":[one(5, "chatMemberStatusMember"), one(6, "chatMemberStatusAdministrator")]});
    let Some(Query::Ready(v)) = m.crowd_result(step, &full) else {
        panic!()
    };
    assert_eq!(
        (num(&v["total"]), string(&v["rows"][0]["title"])),
        (1, "Пётр")
    );
    // The own title comes along, and nobody is removed by a stranger.
    assert_eq!(v["rows"][0]["kick"], false);
    assert!(m.crowd_query(ask(big, "Everybody", "")).is_none());
    let log = json!({"@type":"chatEvents","events":[{"id":"7","date":1,"member_id":{"user_id":5},
        "action":{"@type":"chatEventMemberRestricted","member_id":{"user_id":6},"new_status":{"@type":"chatMemberStatusBanned"}}}]});
    let Some(Query::Ready(v)) = m.crowd_result(Step::Events, &log) else {
        panic!()
    };
    assert_eq!(
        (
            string(&v[0]["who"]),
            string(&v[0]["what"]),
            string(&v[0]["text"])
        ),
        ("Аня", "Заблокирован", "Пётр")
    );
}
