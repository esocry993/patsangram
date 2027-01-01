use crate::dialogs::{body, kind, list, num, Dialogs};
use crate::words::say;
use serde_json::{json, Value};
#[cfg(desktop)]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
#[cfg(desktop)]
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

// The program shows its notifications itself, in a small window in the corner of the
// screen, see Popups.tsx. The window is made for the first of them and goes away soon after
// the last one, so it costs nothing in between.
#[cfg(desktop)]
const LABEL: &str = "popups";
#[cfg(desktop)]
const WIDTH: f64 = 372.0;
#[cfg(desktop)]
const TUNE: &str = "sound.wav";
// Each account is silenced and has its own sound apart from the others.
const OFF: &str = "notifications.off";

#[cfg(desktop)]
pub struct Popups {
    // What the page has not taken yet.
    waiting: Mutex<Vec<Value>>,
    open: AtomicBool,
}
#[cfg(desktop)]
#[tauri::command]
pub fn alerts(service: crate::accounts::Mine, enabled: Option<bool>) -> Result<bool, ()> {
    let file = service.dir.join(OFF);
    match enabled {
        Some(true) => match std::fs::remove_file(&file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(()),
            _ => {}
        },
        Some(false) => std::fs::write(&file, b"off").map_err(|_| ())?,
        None => {}
    }
    Ok(!file.exists())
}
// The menu near the clock silences all accounts at once. It leaves its own mark, so that
// turning them on again does not touch what was silenced in the settings before.
#[cfg(windows)]
const BY_MENU: &[u8] = b"tray";
#[cfg(windows)]
pub fn silent(dirs: &[PathBuf]) -> bool {
    !dirs.is_empty() && dirs.iter().all(|d| d.join(OFF).exists())
}
#[cfg(windows)]
pub fn silence(dirs: &[PathBuf], off: bool) {
    let files: Vec<PathBuf> = dirs.iter().map(|d| d.join(OFF)).collect();
    if off {
        for f in files.iter().filter(|f| !f.exists()) {
            let _ = std::fs::write(f, BY_MENU);
        }
        return;
    }
    let own = |f: &&PathBuf| std::fs::read(f).is_ok_and(|b| b == BY_MENU);
    // Everything was silenced by hand: then the menu turns all of it on.
    let all = !files.iter().any(|f| own(&f));
    for f in files.iter().filter(|f| all || own(f)) {
        let _ = std::fs::remove_file(f);
    }
}
#[cfg(desktop)]
pub fn setup(app: &AppHandle) -> Listener {
    app.manage(Popups {
        waiting: Mutex::default(),
        open: AtomicBool::new(false),
    });
    let (tx, mut rx) = tokio::sync::mpsc::channel(LINE);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(news) = rx.recv().await {
            let state = app.state::<Popups>();
            match news {
                News::Came {
                    dir,
                    chat,
                    active,
                    list,
                } => {
                    let seen = looked_at(chat, active)
                        && app
                            .get_webview_window("main")
                            .is_some_and(|w| w.is_focused().unwrap_or(false));
                    if seen || dir.join(OFF).exists() || screen::busy() {
                        continue;
                    }
                    state.waiting.lock().unwrap().extend(list);
                }
                News::Gone(ids) => {
                    let mut waiting = state.waiting.lock().unwrap();
                    take_back(&mut waiting, &ids);
                    if !state.open.load(Ordering::Acquire) {
                        continue;
                    }
                    waiting.push(json!({"gone":ids}));
                }
            }
            raise(&app).await;
        }
    });
    Listener {
        tx,
        seen: VecDeque::new(),
    }
}
// What is over before the window has asked for it is neither shown nor heard.
fn take_back(waiting: &mut Vec<Value>, ids: &[String]) {
    waiting.retain(|n| !ids.iter().any(|id| n["id"] == id.as_str()))
}
// A call of another account comes without a chat, so it is never the open one.
fn looked_at(chat: i64, active: i64) -> bool {
    chat != 0 && chat == active
}
#[cfg(desktop)]
async fn raise(app: &AppHandle) {
    let state = app.state::<Popups>();
    if state.open.load(Ordering::Acquire) {
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.eval("window.dispatchEvent(new Event('popups'))");
            return;
        }
    }
    // The last window may still be on its way out.
    for _ in 0..20 {
        if build(app).is_ok() {
            state.open.store(true, Ordering::Release);
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    state.waiting.lock().unwrap().clear();
    tracing::warn!("Could not show a notification")
}
#[cfg(desktop)]
fn build(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html#popups".into()))
        .data_directory(crate::desktop::profile(app)?)
        .title(crate::desktop::NAME)
        .inner_size(WIDTH, 100.0)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .transparent(true)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .initialization_script(crate::words::script() + crate::desktop::CLEAR)
        .on_navigation(crate::desktop::stays)
        .on_new_window(crate::desktop::elsewhere)
        .always_on_top(true)
        .skip_taskbar(true)
        // What the user is typing elsewhere is not interrupted.
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .map(|_| ())
}
#[cfg(desktop)]
fn own(window: &WebviewWindow) -> Result<(), ()> {
    (window.label() == LABEL).then_some(()).ok_or(())
}
#[cfg(desktop)]
#[tauri::command]
pub fn popups(window: WebviewWindow, state: tauri::State<'_, Popups>) -> Result<Vec<Value>, ()> {
    own(&window)?;
    let news = std::mem::take(&mut *state.waiting.lock().unwrap());
    // The window lives only as long as its notifications, so it is not shown again.
    if news.iter().any(|n| n["secret"] == true) {
        crate::guard::keep(&window, crate::guard::Reason::Notice, true);
    }
    Ok(news)
}
// The page knows how high its notifications are. Without a height the window is hidden.
#[cfg(desktop)]
#[tauri::command]
pub async fn place_popups(window: WebviewWindow, height: f64) -> Result<(), ()> {
    own(&window)?;
    let screen = window
        .primary_monitor()
        .ok()
        .flatten()
        .or(window.current_monitor().ok().flatten())
        .ok_or(())?;
    let k = screen.scale_factor();
    let work = screen.work_area();
    let (w, h) = (
        (WIDTH * k) as i32,
        ((height.clamp(0.0, 900.0) * k) as i32).min(work.size.height as i32),
    );
    let at = (
        work.position.x + work.size.width as i32 - w,
        work.position.y + work.size.height as i32 - h,
    );
    screen::place(&window, at, (w, h))
}
// True when the window is gone, false when something new has come meanwhile.
#[cfg(desktop)]
#[tauri::command]
pub async fn close_popups(
    window: WebviewWindow,
    state: tauri::State<'_, Popups>,
) -> Result<bool, ()> {
    own(&window)?;
    if !state.waiting.lock().unwrap().is_empty() {
        return Ok(false);
    }
    state.open.store(false, Ordering::Release);
    window.destroy().map_err(|_| ())?;
    Ok(true)
}
// The sound of a new message: the own one, or the one that is chosen in Windows.
#[cfg(desktop)]
#[tauri::command]
pub fn chime(service: crate::accounts::Mine) {
    let own = service.dir.join(TUNE);
    screen::chime(own.is_file().then_some(own.as_path()))
}
// The page makes a short WAV of any sound, see tune.ts. Without data the own one is dropped.
#[cfg(desktop)]
#[tauri::command]
pub async fn own_chime(service: crate::accounts::Mine, data: Option<String>) -> Result<(), ()> {
    use base64::Engine;
    let file = service.dir.join(TUNE);
    let Some(data) = data else {
        return match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(()),
            _ => Ok(()),
        };
    };
    if data.len() > 4 << 20 {
        return Err(());
    }
    let sound = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| ())?;
    if !is_wav(&sound) {
        return Err(());
    }
    std::fs::write(file, sound).map_err(|_| ())
}
#[cfg(desktop)]
fn is_wav(data: &[u8]) -> bool {
    data.len() > 44 && data.starts_with(b"RIFF") && &data[8..12] == b"WAVE"
}
// How many seconds nobody has touched the mouse or the keyboard.
#[cfg(desktop)]
#[tauri::command]
pub fn rest() -> u32 {
    screen::rest()
}
#[cfg(desktop)]
#[tauri::command]
pub async fn front(app: AppHandle) {
    crate::desktop::show(&app)
}
// Shows how a notification looks, from the settings.
#[cfg(desktop)]
#[tauri::command]
pub async fn sample_popup(app: AppHandle, service: crate::accounts::Mine) {
    let state = app.state::<Popups>();
    state.waiting.lock().unwrap().push(
        json!({"id":"sample","account":service.slot,"chat":0,"title":crate::desktop::NAME,"avatar":0,"sender":"",
        "text":say("Так выглядят новые сообщения. Нажатие открывает чат.")}),
    );
    raise(&app).await
}

#[cfg(all(desktop, windows))]
mod screen {
    use tauri::WebviewWindow;
    use windows_sys::Win32::{
        Media::Audio::{PlaySoundW, SND_ALIAS, SND_ASYNC, SND_FILENAME, SND_NODEFAULT, SND_SYSTEM},
        System::SystemInformation::GetTickCount,
        UI::{
            Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
            Shell::{
                SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE,
                QUNS_RUNNING_D3D_FULL_SCREEN,
            },
            WindowsAndMessaging::{
                SetWindowPos, HWND_TOPMOST, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                SWP_SHOWWINDOW,
            },
        },
    };
    // A game, a film or a presentation over the whole screen is left in peace.
    pub fn busy() -> bool {
        let mut state = 0;
        let known = unsafe { SHQueryUserNotificationState(&mut state) } == 0;
        known
            && matches!(
                state,
                QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE
            )
    }
    // At once and without activation: moved and resized apart the window would flicker.
    pub fn place(window: &WebviewWindow, at: (i32, i32), size: (i32, i32)) -> Result<(), ()> {
        let handle = window.hwnd().map_err(|_| ())?.0;
        let how = if size.1 > 0 {
            SWP_NOACTIVATE | SWP_SHOWWINDOW
        } else {
            SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOMOVE | SWP_NOSIZE
        };
        let done = unsafe { SetWindowPos(handle, HWND_TOPMOST, at.0, at.1, size.0, size.1, how) };
        (done != 0).then_some(()).ok_or(())
    }
    pub fn chime(own: Option<&std::path::Path>) {
        use std::os::windows::ffi::OsStrExt;
        let (name, from): (Vec<u16>, _) = match own {
            Some(file) => (
                file.as_os_str().encode_wide().chain([0]).collect(),
                SND_FILENAME,
            ),
            None => ("Notification.Default\0".encode_utf16().collect(), SND_ALIAS),
        };
        unsafe {
            PlaySoundW(
                name.as_ptr(),
                std::ptr::null_mut(),
                from | SND_ASYNC | SND_NODEFAULT | SND_SYSTEM,
            );
        }
    }
    pub fn rest() -> u32 {
        let mut last = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        unsafe {
            if GetLastInputInfo(&mut last) == 0 {
                return 0;
            }
            GetTickCount().wrapping_sub(last.dwTime) / 1000
        }
    }
}
#[cfg(all(desktop, not(windows)))]
mod screen {
    use tauri::WebviewWindow;
    pub fn busy() -> bool {
        false
    }
    pub fn place(window: &WebviewWindow, at: (i32, i32), size: (i32, i32)) -> Result<(), ()> {
        if size.1 == 0 {
            return window.hide().map_err(|_| ());
        }
        window
            .set_size(tauri::PhysicalSize::new(size.0, size.1))
            .and_then(|_| window.set_position(tauri::PhysicalPosition::new(at.0, at.1)))
            .and_then(|_| window.show())
            .map_err(|_| ())
    }
    pub fn chime(_: Option<&std::path::Path>) {}
    pub fn rest() -> u32 {
        0
    }
}

pub fn subscribe() -> Value {
    json!({"@type":"setOption","name":"notification_group_count_max","value":{"@type":"optionValueInteger","value":"25"},"@extra":"notification-option"})
}
// A phone has no window for them.
#[cfg_attr(mobile, allow(dead_code))]
enum News {
    Came {
        dir: PathBuf,
        chat: i64,
        active: i64,
        list: Vec<Value>,
    },
    // Read or taken away meanwhile.
    Gone(Vec<String>),
}
// The account that something has come to.
#[derive(Clone, Copy)]
pub struct Origin<'a> {
    pub slot: u32,
    pub dir: &'a Path,
    // Its user, when there is more than one account.
    pub name: Option<&'a str>,
}
impl Origin<'_> {
    // Every account counts its notifications from the beginning.
    fn id(&self, id: i64) -> String {
        format!("{}:{id}", self.slot)
    }
}
// How many events may wait for the window. Half of it is for those that take a card away.
const LINE: usize = 128;
pub struct Listener {
    tx: tokio::sync::mpsc::Sender<News>,
    seen: VecDeque<(u32, i64)>,
}
impl Listener {
    pub fn event(&mut self, from: Origin, v: &Value, dialogs: &Dialogs, active: i64) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        let gone: Vec<_> = list(&v["removed_notification_ids"])
            .iter()
            .map(|id| from.id(num(id)))
            .collect();
        if !gone.is_empty() {
            let _ = self.tx.try_send(News::Gone(gone));
        }
        let new = candidates(from.slot, v, now, &mut self.seen);
        if new.is_empty() {
            return;
        }
        let chat = num(&v["chat_id"]);
        // After a long time offline many come at once, the last ones are enough.
        let list = new[new.len().saturating_sub(3)..]
            .iter()
            .map(|n| popup(from, n, chat, dialogs))
            .collect();
        self.came(from, chat, active, list)
    }
    // Only these accounts are still entered. What the others have told goes with them, a call too:
    // nobody will say that it is over.
    pub fn only(&mut self, here: &[u32]) {
        if self.seen.iter().all(|(s, _)| here.contains(s)) {
            return;
        }
        let gone = self.seen.iter().filter(|(s, _)| !here.contains(s));
        let gone = gone.map(|(s, id)| format!("{s}:{id}")).collect();
        self.seen.retain(|(s, _)| here.contains(s));
        let _ = self.tx.try_send(News::Gone(gone));
    }
    // The account is opened: its own window shows the call now.
    pub fn opened(&mut self, slot: u32) {
        let calls = self.seen.iter().filter(|(s, id)| *s == slot && *id < 0);
        let gone: Vec<_> = calls.map(|(s, id)| format!("{s}:{id}")).collect();
        if !gone.is_empty() {
            let _ = self.tx.try_send(News::Gone(gone));
        }
    }
    // Somebody calls an account that is not shown. It stays until the call is over.
    pub fn call(&mut self, from: Origin, v: &Value, dialogs: &Dialogs) {
        let c = &v["call"];
        let state = &c["state"];
        // Apart from the numbers of the notifications.
        let id = -num(&c["id"]);
        if kind(state) != "callStatePending" {
            let _ = self.tx.try_send(News::Gone(vec![from.id(id)]));
        } else if c["is_outgoing"] == false && !self.seen.contains(&(from.slot, id)) {
            self.remember(from.slot, id);
            let user = num(&c["user_id"]);
            let person = dialogs.users.get(&user);
            let one = json!({
                "id":from.id(id),"account":from.slot,"owner":from.name,"chat":user,"secret":false,"call":true,
                "title":person.map_or("", |u| u.name.as_str()),"avatar":person.map_or(0, |u| u.photo),"sender":"",
                "text":if c["is_video"] == true { say("Входящий видеозвонок") } else { say("Входящий звонок") },
            });
            self.came(from, 0, 0, vec![one])
        }
    }
    fn came(&self, from: Origin, chat: i64, active: i64, list: Vec<Value>) {
        // A lost card is only a card. What takes one away has to come through.
        if self.tx.capacity() <= self.tx.max_capacity() / 2 {
            return;
        }
        let dir = from.dir.to_owned();
        let _ = self.tx.try_send(News::Came {
            dir,
            chat,
            active,
            list,
        });
    }
    fn remember(&mut self, slot: u32, id: i64) {
        remember(&mut self.seen, slot, id)
    }
}
fn remember(seen: &mut VecDeque<(u32, i64)>, slot: u32, id: i64) {
    if seen.len() >= 512 {
        seen.pop_front();
    }
    seen.push_back((slot, id));
}
fn popup(from: Origin, n: &Value, chat: i64, dialogs: &Dialogs) -> Value {
    let (t, d) = (&n["type"], dialogs.dialog(chat));
    let m = &t["message"];
    let group = d.as_ref().is_some_and(|d| d.kind == "group");
    let text = if t["show_preview"] == false {
        say("Новое сообщение").into()
    } else {
        body(&m["content"])
    };
    json!({
        "id":from.id(num(&n["id"])),
        "account":from.slot,
        "owner":from.name,
        "chat":chat,
        "secret":t["show_preview"] != false && d.as_ref().is_some_and(|d| d.protected),
        "title":d.as_ref().map_or("", |d| d.title.as_str()),
        "avatar":d.as_ref().map_or(0, |d| d.avatar),
        "sender":if group && t["show_preview"] != false { dialogs.name(&m["sender_id"]) } else { String::new() },
        "text":text.chars().take(240).collect::<String>(),
    })
}
fn candidates<'a>(
    slot: u32,
    v: &'a Value,
    now: i64,
    seen: &mut VecDeque<(u32, i64)>,
) -> Vec<&'a Value> {
    if kind(v) != "updateNotificationGroup" {
        return vec![];
    }
    let mut new = vec![];
    for n in list(&v["added_notifications"]) {
        let id = num(&n["id"]);
        let t = &n["type"];
        if id == 0
            || seen.contains(&(slot, id))
            || n["is_silent"] != false
            || kind(t) != "notificationTypeNewMessage"
            || t["message"]["is_outgoing"] != false
            || num(&n["date"]) < now - 120
        {
            continue;
        }
        remember(seen, slot, id);
        new.push(n);
    }
    new
}

#[cfg(windows)]
#[test]
fn the_menu_turns_on_only_what_it_turned_off() {
    let root = tempfile::tempdir().unwrap();
    let dirs = ["a", "b"].map(|n| root.path().join(n));
    dirs.iter().for_each(|d| std::fs::create_dir(d).unwrap());
    let off = |i: usize| dirs[i].join(OFF).exists();
    std::fs::write(dirs[1].join(OFF), b"off").unwrap();
    assert!(!silent(&dirs));
    silence(&dirs, true);
    assert!(silent(&dirs));
    silence(&dirs, false);
    assert!(!off(0) && off(1));
    // Both by hand in the settings: the line says "turn on", and it does.
    std::fs::write(dirs[0].join(OFF), b"off").unwrap();
    assert!(silent(&dirs));
    silence(&dirs, false);
    assert!(!off(0) && !off(1));
    assert!(!silent(&[]));
}
#[test]
fn only_a_wav_becomes_the_sound() {
    let mut data = b"RIFF\0\0\0\0WAVEfmt ".to_vec();
    assert!(!is_wav(&data));
    data.resize(100, 0);
    assert!(is_wav(&data));
    data[0] = b'X';
    assert!(!is_wav(&data));
}
#[test]
fn only_new_audible_incoming_once() {
    let mut seen = VecDeque::new();
    let mut v = json!({"@type":"updateNotificationGroup","chat_id":42,"added_notifications":[{"id":7,"date":200,"is_silent":false,"type":{"@type":"notificationTypeNewMessage","show_preview":true,"message":{"is_outgoing":false,"content":{"@type":"messageText","text":{"text":"Привет"}}}}}]});
    assert!(candidates(0, &v, 400, &mut seen).is_empty());
    assert_eq!(candidates(0, &v, 201, &mut seen).len(), 1);
    assert!(candidates(0, &v, 202, &mut seen).is_empty());
    // The same number in another account is another message.
    assert_eq!(candidates(1, &v, 202, &mut seen).len(), 1);
    seen.clear();
    v["added_notifications"][0]["is_silent"] = json!(true);
    assert!(candidates(0, &v, 201, &mut seen).is_empty());
    v["added_notifications"][0]["is_silent"] = json!(false);
    v["added_notifications"][0]["type"]["message"]["is_outgoing"] = json!(true);
    assert!(candidates(0, &v, 201, &mut seen).is_empty());
}
#[test]
fn a_call_of_another_account_is_told_and_taken_back() {
    assert!(looked_at(42, 42) && !looked_at(42, 0) && !looked_at(0, 0));
    let (tx, mut rx) = tokio::sync::mpsc::channel(8);
    let mut listener = Listener {
        tx,
        seen: VecDeque::new(),
    };
    let from = Origin {
        slot: 1,
        dir: Path::new("."),
        name: None,
    };
    let call = json!({"call":{"id":5,"user_id":9,"is_outgoing":false,"state":{"@type":"callStatePending"}}});
    listener.call(from, &call, &Dialogs::default());
    assert!(matches!(rx.try_recv(), Ok(News::Came { chat: 0, .. })));
    // Another account is opened: nothing of it was told. This one is: its window shows the call.
    listener.opened(0);
    assert!(rx.try_recv().is_err());
    listener.opened(1);
    assert!(matches!(rx.try_recv(), Ok(News::Gone(ids)) if ids == ["1:-5"]));
}
#[test]
fn a_popup_shows_no_more_than_is_allowed() {
    let dialogs = Dialogs::default();
    let from = Origin {
        slot: 2,
        dir: Path::new("."),
        name: Some("Олег"),
    };
    let mut n = json!({"id":7,"type":{"@type":"notificationTypeNewMessage","show_preview":true,"message":{"content":{"@type":"messageText","text":{"text":"я".repeat(900)}}}}});
    let p = popup(from, &n, 42, &dialogs);
    assert_eq!((&p["id"], num(&p["chat"])), (&json!("2:7"), 42));
    assert_eq!((&p["account"], &p["owner"]), (&json!(2), &json!("Олег")));
    assert_eq!(p["text"].as_str().unwrap().chars().count(), 240);
    assert_eq!(p["secret"], false);
    // The text of a protected chat hides the window with it, the bare fact does not.
    let mut dialogs = dialogs;
    dialogs.update(
        &json!({"@type":"updateNewChat","chat":{"id":42,"title":"А","has_protected_content":true}}),
    );
    assert_eq!(popup(from, &n, 42, &dialogs)["secret"], true);
    n["type"]["show_preview"] = json!(false);
    let p = popup(from, &n, 42, &dialogs);
    assert_eq!(p["text"], "Новое сообщение");
    assert_eq!(p["secret"], false);
}
#[test]
fn nothing_is_left_of_an_account_that_is_gone() {
    let (tx, mut rx) = tokio::sync::mpsc::channel(4);
    let mut listener = Listener {
        tx,
        seen: VecDeque::from([(0, 7), (1, -5), (1, 8)]),
    };
    listener.only(&[0, 1]);
    assert!(rx.try_recv().is_err());
    listener.only(&[0]);
    assert!(matches!(rx.try_recv(), Ok(News::Gone(ids)) if ids == ["1:-5", "1:8"]));
    listener.only(&[0]);
    assert!(rx.try_recv().is_err() && listener.seen == [(0, 7)]);
    // The line is half full: a card is left out, an end is not.
    let from = Origin {
        slot: 0,
        dir: Path::new("."),
        name: None,
    };
    listener.came(from, 1, 0, vec![]);
    listener.came(from, 2, 0, vec![]);
    listener.came(from, 3, 0, vec![]);
    listener.opened(0);
    listener.only(&[]);
    let mut all = vec![];
    while let Ok(n) = rx.try_recv() {
        all.push(matches!(n, News::Gone(_)))
    }
    assert_eq!(all, [false, false, true]);
    let mut waiting = vec![
        json!({"id":"1:-5"}),
        json!({"id":"0:7"}),
        json!({"gone":["0:1"]}),
    ];
    take_back(&mut waiting, &["1:-5".into()]);
    assert_eq!(waiting, [json!({"id":"0:7"}), json!({"gone":["0:1"]})]);
}
