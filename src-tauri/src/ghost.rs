// Nobody sees that the account is online. This is the own privacy setting of Telegram, "last seen
// and online", and nothing besides it: what the program says about itself is always the truth.
// The answer is asked from Telegram, so another device that has changed it is noticed too.
use crate::accounts::{Hub, Mine, Service};
use crate::messages::{actions::Inspect, Command};
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path, sync::Mutex};
use tokio::sync::oneshot;

// The rules as they were before, to come back to them. They lie beside the account and name
// its user: another person may enter in the same place later.
const BEFORE: &str = "status-before.json";
const RULE: &str = "userPrivacySettingRule";
// What was known last, by the user. The menu near the clock has no time to ask.
static KNOWN: Mutex<Option<HashMap<i64, bool>>> = Mutex::new(None);

pub fn known(user: i64) -> Option<bool> {
    KNOWN.lock().unwrap().as_ref()?.get(&user).copied()
}
fn learn(user: i64, on: bool) {
    let mut known = KNOWN.lock().unwrap();
    known.get_or_insert_default().insert(user, on);
}
fn setting() -> Value {
    json!({"@type":"userPrivacySettingShowStatus"})
}
// Nobody at all is let through. One exception, and somebody still sees.
fn hidden(rules: &Value) -> Option<bool> {
    let open = |r: &Value| {
        let kind = r["@type"].as_str().unwrap_or_default();
        kind.starts_with("userPrivacySettingRuleAllow")
    };
    Some(!rules["rules"].as_array()?.iter().any(open))
}
fn nobody() -> Value {
    json!({"@type":"userPrivacySettingRules","rules":[{"@type":format!("{RULE}RestrictAll")}]})
}
fn keep(dir: &Path, user: i64, rules: &Value) -> std::io::Result<()> {
    let tmp = dir.join("status-before.tmp");
    std::fs::write(&tmp, json!({"user":user,"rules":rules}).to_string())?;
    std::fs::rename(tmp, dir.join(BEFORE))
}
// Who has hidden everything by hand earlier has nothing to come back to: then the contacts see
// it, and not everybody at once.
fn before(dir: &Path, user: i64) -> Value {
    std::fs::read(dir.join(BEFORE))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(|v| v["user"] == user && hidden(&v["rules"]) == Some(false))
        .map(|mut v| v["rules"].take())
        .unwrap_or_else(|| {
            json!({"@type":"userPrivacySettingRules","rules":[{"@type":format!("{RULE}AllowContacts")}]})
        })
}

async fn rules(service: &Service) -> Result<Value, &'static str> {
    let (answer, result) = oneshot::channel();
    let request = Inspect::Get {
        name: "getUserPrivacySettingRules".into(),
        args: json!({ "setting": setting() }),
    };
    crate::media::enqueue(service, Command::Inspect { request, answer }).await?;
    result.await.map_err(|_| "closed")?.ok_or("failed")
}
pub async fn state(service: &Service, user: i64) -> Result<bool, &'static str> {
    let on = hidden(&rules(service).await?).ok_or("failed")?;
    learn(user, on);
    Ok(on)
}
pub async fn set(service: &Service, user: i64, on: bool) -> Result<bool, &'static str> {
    let now = rules(service).await?;
    if hidden(&now).ok_or("failed")? != on {
        if on {
            // Without the way back it is not done at all.
            keep(&service.dir, user, &now).map_err(|_| "failed")?;
        }
        let next = if on {
            nobody()
        } else {
            before(&service.dir, user)
        };
        let args = json!({"setting":setting(),"rules":next});
        let name = "setUserPrivacySettingRules".into();
        crate::media::enqueue(service, Command::Set { name, args }).await?;
    }
    learn(user, on);
    Ok(on)
}

// The switch in the settings. Without a word it only answers how it is now.
#[tauri::command]
pub async fn ghost(
    hub: tauri::State<'_, Hub>,
    service: Mine,
    on: Option<bool>,
) -> Result<bool, &'static str> {
    let user = {
        let roster = hub.roster.borrow();
        let row = roster.list.iter().find(|r| r.slot == service.slot);
        row.map(|r| r.id).filter(|id| *id != 0).ok_or("closed")?
    };
    match on {
        Some(on) => set(&service, user, on).await,
        None => state(&service, user).await,
    }
}

#[test]
fn the_rules_come_back_as_they_were() {
    let rule = |name: &str| json!({"@type":format!("{RULE}{name}")});
    let rules = |list: Vec<Value>| json!({"@type":"userPrivacySettingRules","rules":list});
    let friend = json!({"@type":format!("{RULE}AllowUsers"),"user_ids":[31]});
    assert_eq!(hidden(&nobody()), Some(true));
    assert_eq!(
        hidden(&rules(vec![rule("RestrictUsers"), rule("RestrictAll")])),
        Some(true)
    );
    assert_eq!(
        hidden(&rules(vec![friend.clone(), rule("RestrictAll")])),
        Some(false)
    );
    assert_eq!(hidden(&rules(vec![rule("AllowAll")])), Some(false));
    // Telegram answers so when nobody was ever let through.
    assert_eq!(hidden(&rules(vec![])), Some(true));
    assert_eq!(hidden(&json!({"@type":"error"})), None);

    let dir = tempfile::tempdir().unwrap();
    let contacts = rules(vec![rule("AllowContacts")]);
    assert_eq!(before(dir.path(), 7), contacts);
    let old = rules(vec![friend, rule("AllowContacts")]);
    keep(dir.path(), 7, &old).unwrap();
    assert_eq!(before(dir.path(), 7), old);
    // What another person had chosen here is not theirs.
    assert_eq!(before(dir.path(), 8), contacts);
    std::fs::write(dir.path().join(BEFORE), "{").unwrap();
    assert_eq!(before(dir.path(), 7), contacts);

    assert_eq!(known(-5), None);
    learn(-5, true);
    assert_eq!((known(-5), known(-6)), (Some(true), None));
}
