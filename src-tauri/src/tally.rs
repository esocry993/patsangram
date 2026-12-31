// A random installation number and the package version. Until the notice is
// visible the default is on, but no number exists and nothing can be sent.
use crate::web;
use serde::{Deserialize, Serialize};
use std::{
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const FILE: &str = "tally.json";
const OFF: &str = "tally.off";
const START: Duration = Duration::from_secs(120);
const TICK: Duration = Duration::from_secs(15 * 60);
const LATER: Duration = Duration::from_secs(6 * 3600);
pub const SHORT: Duration = Duration::from_secs(5);

pub fn host() -> Option<&'static str> {
    option_env!("STATS_HOST").filter(|h| !h.is_empty())
}
fn today() -> u64 {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    now.map_or(0, |t| t.as_secs() / 86400)
}

#[derive(Serialize, Deserialize, Debug)]
struct Tally {
    host: String,
    id: String,
    sent: u64,
}
fn remove(file: &Path) -> Result<(), ()> {
    match std::fs::remove_file(file) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(()),
        _ => Ok(()),
    }
}
impl Tally {
    fn new(host: &str) -> Result<Self, ()> {
        let mut raw = [0u8; 16];
        getrandom::fill(&mut raw).map_err(|_| ())?;
        Ok(Self {
            host: host.into(),
            id: raw.iter().map(|b| format!("{b:02x}")).collect(),
            sent: 0,
        })
    }
    fn save(&self, file: &Path) -> Result<(), ()> {
        let new = file.with_extension("tmp");
        let text = serde_json::to_vec(self).map_err(|_| ())?;
        let result = std::fs::write(&new, text).and_then(|_| std::fs::rename(&new, file));
        if result.is_err() {
            let _ = remove(&new);
        }
        result.map_err(|_| ())
    }
}

enum Choice {
    Off,
    Pending,
    Ready(Tally),
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Status {
    enabled: bool,
    pending: bool,
    failed: bool,
}
pub struct Counter {
    dir: PathBuf,
    host: &'static str,
    // The first read runs on a blocking worker, never in window setup.
    now: OnceLock<Mutex<(Choice, bool)>>,
    stopped: AtomicBool,
}
impl Counter {
    fn new(dir: &Path, host: &'static str) -> Self {
        Self {
            dir: dir.into(),
            host,
            now: OnceLock::new(),
            stopped: AtomicBool::new(false),
        }
    }
    fn clear(&self) -> Result<(), ()> {
        let file = self.dir.join(FILE);
        remove(&file).and(remove(&file.with_extension("tmp")))
    }
    fn load(&self) -> Result<Choice, ()> {
        if self.dir.join(OFF).try_exists().map_err(|_| ())? {
            self.clear()?;
            return Ok(Choice::Off);
        }
        let file = self.dir.join(FILE);
        remove(&file.with_extension("tmp"))?;
        let input = match std::fs::File::open(&file) {
            Ok(f) => f,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Choice::Pending),
            Err(_) => return Err(()),
        };
        let mut bytes = vec![];
        input.take(1025).read_to_end(&mut bytes).map_err(|_| ())?;
        if bytes.len() > 1024 {
            return Err(());
        }
        let tally: Tally = serde_json::from_slice(&bytes).map_err(|_| ())?;
        if tally.host != self.host {
            self.clear()?;
            return Ok(Choice::Pending);
        }
        if tally.id.len() != 32
            || !tally
                .id
                .bytes()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        {
            return Err(());
        }
        Ok(Choice::Ready(tally))
    }
    fn state(&self) -> &Mutex<(Choice, bool)> {
        self.now.get_or_init(|| {
            Mutex::new(match self.load() {
                Ok(choice) => (choice, false),
                Err(_) => (Choice::Off, true),
            })
        })
    }
    fn stop(&self) {
        self.stopped.store(true, Ordering::Release);
    }
    fn change(&self, enabled: Option<bool>, shown: bool) -> Result<Status, ()> {
        let mut guard = self.state().lock().map_err(|_| ())?;
        let (choice, failed) = &mut *guard;
        let off = self.dir.join(OFF);
        if enabled == Some(false) {
            // Stop even if the disk is full. A separate flag survives updates,
            // a different host and a failure to remove the old number.
            self.stop();
            *choice = Choice::Off;
            let saved = std::fs::write(&off, []).map_err(|_| ());
            *failed = saved.and(self.clear()).is_err();
        } else if enabled == Some(true) && matches!(choice, Choice::Off) {
            // Re-enabling before any notice was visible must not bypass the gate.
            *failed = self.clear().and_then(|_| remove(&off)).is_err();
            if !*failed {
                *choice = Choice::Pending;
                self.stopped.store(false, Ordering::Release);
            }
        } else if shown && matches!(choice, Choice::Pending) {
            let created = Tally::new(self.host).and_then(|t| {
                t.save(&self.dir.join(FILE))?;
                remove(&off)?;
                Ok(t)
            });
            *failed = created.is_err();
            *choice = created.map_or(Choice::Off, Choice::Ready);
        }
        Ok(Status {
            enabled: !matches!(choice, Choice::Off),
            pending: matches!(choice, Choice::Pending),
            failed: *failed,
        })
    }
    fn due(&self, day: u64) -> Option<String> {
        let state = self.state().lock().ok()?;
        if self.stopped.load(Ordering::Acquire) {
            return None;
        }
        match &state.0 {
            Choice::Ready(t) if t.sent != day => Some(t.id.clone()),
            _ => None,
        }
    }
    fn sent(&self, id: &str, day: u64) {
        let Ok(mut state) = self.state().lock() else {
            return;
        };
        if let Choice::Ready(tally) = &mut state.0 {
            if tally.id == id {
                tally.sent = day;
                state.1 = tally.save(&self.dir.join(FILE)).is_err();
            }
        }
    }
    fn send_due(&self, day: u64, send: impl FnOnce(&str, &dyn Fn() -> bool) -> bool) -> Duration {
        // No IDs queued across spawn_blocking or retries. Recheck again inside
        // WinHTTP just before sending, including a quick off/on with a new ID.
        let Some(id) = self.due(day) else { return TICK };
        let current = || self.due(day).as_ref() == Some(&id);
        if send(&id, &current) {
            self.sent(&id, day);
            TICK
        } else if current() {
            LATER
        } else {
            TICK
        }
    }
}
fn message(id: &str) -> Vec<u8> {
    let version = env!("CARGO_PKG_VERSION");
    serde_json::json!({ "id": id, "version": version })
        .to_string()
        .into_bytes()
}
fn send(host: &str, id: &str, current: &dyn Fn() -> bool) -> bool {
    let ask = web::Ask {
        method: "POST",
        host,
        path: "/v1/ping",
        headers: "Content-Type: application/json\r\n",
        body: &message(id),
        follow: false,
    };
    web::send_within(&ask, SHORT, current, &mut |_| false) == Some(204)
}

pub fn start(app: &AppHandle, dir: &Path) {
    let Some(host) = host() else { return };
    let counter = Arc::new(Counter::new(dir, host));
    app.manage(counter.clone());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(START).await;
        loop {
            let counter = counter.clone();
            let wait = tauri::async_runtime::spawn_blocking(move || {
                counter.send_due(today(), |id, current| send(host, id, current))
            })
            .await
            .unwrap_or(LATER);
            tokio::time::sleep(wait).await;
        }
    });
}

#[tauri::command]
pub async fn tally(
    app: AppHandle,
    enabled: Option<bool>,
    shown: Option<bool>,
) -> Result<Option<Status>, ()> {
    let Some(counter) = app.try_state::<Arc<Counter>>() else {
        return Ok(None);
    };
    // Revoke queued work before waiting for a worker or any disk I/O.
    if enabled == Some(false) {
        counter.stop();
    }
    let counter = counter.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        counter.change(enabled, shown == Some(true)).map(Some)
    })
    .await
    .map_err(|_| ())?
}

#[cfg(test)]
mod tests {
    use super::*;
    const HOST: &str = "stats.example";
    #[test]
    fn first_send_waits_for_the_visible_notice() {
        let dir = tempfile::tempdir().unwrap();
        let c = Counter::new(dir.path(), HOST);
        assert!(c.now.get().is_none());
        assert_eq!(
            c.change(None, false).unwrap(),
            Status {
                enabled: true,
                pending: true,
                failed: false
            }
        );
        assert!(c.change(Some(true), false).unwrap().pending);
        assert_eq!(c.send_due(5, |_, _| panic!()), TICK);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(!c.change(None, true).unwrap().pending);
        let id = c.due(5).unwrap();
        let sent: serde_json::Value = serde_json::from_slice(&message(&id)).unwrap();
        assert_eq!(
            sent,
            serde_json::json!({"id":id,"version":env!("CARGO_PKG_VERSION")})
        );
        assert_eq!(c.send_due(5, |_, _| false), LATER);
        assert_eq!(c.send_due(5, |_, current| current()), TICK);
        let again = Counter::new(dir.path(), HOST);
        assert!(again.due(5).is_none());
        assert_eq!(again.due(6).unwrap(), id);
        let moved = Counter::new(dir.path(), "other.example");
        assert!(moved.due(6).is_none());
        assert!(moved.change(None, false).unwrap().pending);
        moved.change(None, true).unwrap();
        assert_ne!(moved.due(6).unwrap(), id);
    }
    #[test]
    fn off_cancels_prepared_work_and_survives_updates_and_host_changes() {
        let dir = tempfile::tempdir().unwrap();
        let c = Counter::new(dir.path(), HOST);
        c.change(None, true).unwrap();
        let old = c.due(5).unwrap();
        let file = dir.path().join(FILE);
        std::fs::copy(&file, file.with_extension("tmp")).unwrap();
        c.send_due(5, |_, current| {
            assert!(current());
            c.stop();
            assert!(!current());
            assert!(!c.change(Some(false), false).unwrap().failed);
            assert!(!current());
            assert!(!file.exists() && !file.with_extension("tmp").exists());
            assert!(!c.change(None, true).unwrap().enabled);
            let moved = Counter::new(dir.path(), "other.example");
            assert!(!moved.change(None, true).unwrap().enabled);
            assert!(c.change(Some(true), false).unwrap().pending);
            assert!(c.due(5).is_none());
            c.change(None, true).unwrap();
            assert!(!current());
            true
        });
        assert_ne!(c.due(5).unwrap(), old);
    }
    #[test]
    fn disk_failure_stops_the_sender_too() {
        let dir = tempfile::tempdir().unwrap();
        let c = Counter::new(dir.path(), HOST);
        c.change(None, true).unwrap();
        std::fs::create_dir(dir.path().join(OFF)).unwrap();
        assert_eq!(
            c.change(Some(false), false).unwrap(),
            Status {
                enabled: false,
                pending: false,
                failed: true
            }
        );
        c.send_due(5, |_, _| panic!());
        assert!(!dir.path().join(FILE).exists());
    }
    #[test]
    fn broken_and_large_files_fail_closed() {
        let dir = tempfile::tempdir().unwrap();
        for text in ["{}".to_owned(), " ".repeat(2050)] {
            std::fs::write(dir.path().join(FILE), text).unwrap();
            let c = Counter::new(dir.path(), HOST);
            assert!(c.change(None, false).unwrap().failed);
            assert!(c.due(5).is_none());
        }
    }
}
