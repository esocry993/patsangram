use crate::dialogs::{kind, list, num};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    time::{SystemTime, UNIX_EPOCH},
};
#[cfg(desktop)]
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
#[cfg(desktop)]
use tauri::{AppHandle, Manager};
#[cfg(desktop)]
use tauri_plugin_notification::NotificationExt;

#[cfg(desktop)]
pub struct Preferences {
    disabled: PathBuf,
    enabled: Arc<AtomicBool>,
}
#[cfg(desktop)]
#[tauri::command]
pub fn alerts(state: tauri::State<'_, Preferences>, enabled: Option<bool>) -> Result<bool, ()> {
    if let Some(value) = enabled {
        if value {
            if let Err(e) = std::fs::remove_file(&state.disabled) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err(());
                }
            }
        } else {
            std::fs::write(&state.disabled, b"off").map_err(|_| ())?;
        }
        state.enabled.store(value, Ordering::Release);
    }
    Ok(state.enabled.load(Ordering::Acquire))
}
#[cfg(desktop)]
pub fn setup(app: &AppHandle, dir: PathBuf) -> Listener {
    let disabled = dir.join("notifications.off");
    let enabled = Arc::new(AtomicBool::new(!disabled.exists()));
    app.manage(Preferences {
        disabled,
        enabled: enabled.clone(),
    });
    let handle = app.clone();
    let _ = app.notification().on_action(move |_| {
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    });
    let (tx, mut rx) = tokio::sync::mpsc::channel::<(i64, i64)>(32);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some((chat, active)) = rx.recv().await {
            if !enabled.load(Ordering::Acquire) {
                continue;
            }
            if chat == active
                && handle
                    .get_webview_window("main")
                    .is_some_and(|w| w.is_focused().unwrap_or(false))
            {
                continue;
            }
            if handle
                .notification()
                .builder()
                .title(crate::desktop::NAME)
                .body("Новое сообщение в Telegram")
                .show()
                .is_err()
            {
                tracing::warn!("Could not dispatch desktop notification")
            }
        }
    });
    Listener {
        tx,
        seen: VecDeque::new(),
    }
}
pub fn subscribe() -> Value {
    json!({"@type":"setOption","name":"notification_group_count_max","value":{"@type":"optionValueInteger","value":"25"},"@extra":"notification-option"})
}
pub struct Listener {
    tx: tokio::sync::mpsc::Sender<(i64, i64)>,
    seen: VecDeque<i64>,
}
impl Listener {
    pub fn event(&mut self, v: &Value, active: i64) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        if let Some(chat) = candidate(v, now, &mut self.seen) {
            let _ = self.tx.try_send((chat, active));
        }
    }
}
fn candidate(v: &Value, now: i64, seen: &mut VecDeque<i64>) -> Option<i64> {
    if kind(v) != "updateNotificationGroup" {
        return None;
    }
    let mut notify = false;
    for n in list(&v["added_notifications"]) {
        let id = num(&n["id"]);
        let t = &n["type"];
        if id == 0
            || seen.contains(&id)
            || n["is_silent"] != false
            || kind(t) != "notificationTypeNewMessage"
            || t["message"]["is_outgoing"] != false
            || num(&n["date"]) < now - 120
        {
            continue;
        }
        if seen.len() >= 512 {
            seen.pop_front();
        }
        seen.push_back(id);
        notify = true;
    }
    notify.then(|| num(&v["chat_id"]))
}

#[test]
fn only_new_audible_incoming_once() {
    let mut seen = VecDeque::new();
    let mut v = json!({"@type":"updateNotificationGroup","chat_id":42,"added_notifications":[{"id":7,"date":200,"is_silent":false,"type":{"@type":"notificationTypeNewMessage","message":{"is_outgoing":false}}}]});
    assert_eq!(candidate(&v, 400, &mut seen), None);
    assert_eq!(candidate(&v, 201, &mut seen), Some(42));
    assert_eq!(candidate(&v, 202, &mut seen), None);
    seen.clear();
    v["added_notifications"][0]["is_silent"] = json!(true);
    assert_eq!(candidate(&v, 201, &mut seen), None);
    v["added_notifications"][0]["is_silent"] = json!(false);
    v["added_notifications"][0]["type"]["message"]["is_outgoing"] = json!(true);
    assert_eq!(candidate(&v, 201, &mut seen), None);
}
