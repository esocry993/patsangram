// What a chat forbids to copy stays out of screenshots, of recordings and of what is shown
// to others in a call. Windows can hide only a whole window from them, never a part of one,
// so each window is hidden just while it has something of the kind on the screen. This is
// not a lock: a camera, a capture card or a program inside this process still sees it.
#![cfg_attr(mobile, allow(dead_code))]
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::WebviewWindow;

// Why a window is hidden. While one of the reasons holds, it stays so.
#[derive(Clone, Copy)]
pub enum Reason {
    // The open chat.
    Chat = 1,
    // A chat that is looked at without opening it.
    Peek = 2,
    // A photo or a video in its own window.
    Picture = 4,
    // The text of a notification.
    Notice = 8,
}
// The old content must have gone from the screen before the window is seen again.
const LINGER: Duration = Duration::from_millis(800);

#[derive(Default)]
struct Cover {
    reasons: u8,
    // Only the current reader may change its reason, even after a reload or a new window.
    serial: u64,
    chat: Option<u64>,
    peek: Option<u64>,
    public: Option<u64>,
    pending_picture: Option<String>,
    // Grows with every change, so that a late uncovering knows that it is out of date.
    turn: u64,
    // The window for the system, once it was needed.
    handle: Option<isize>,
}
impl Cover {
    fn watch(&mut self, peek: bool) -> u64 {
        self.serial += 1;
        if peek {
            self.peek = Some(self.serial);
        } else {
            self.chat = Some(self.serial);
            self.public = None;
            self.peek = None;
        }
        self.serial
    }
    fn close(&mut self, ticket: u64) -> Option<(Reason, bool)> {
        if self.peek == Some(ticket) {
            self.peek = None;
            Some((Reason::Peek, false))
        } else if self.chat == Some(ticket) {
            self.chat = None;
            Some((Reason::Chat, false))
        } else {
            None
        }
    }
    fn received(&self, ticket: u64, after: Option<u64>) -> bool {
        self.chat == Some(ticket) && after.is_some() && self.public == after
    }
    fn forget(&mut self) {
        *self = Self {
            turn: self.turn + 1,
            serial: self.serial,
            ..Self::default()
        };
    }
    // Whether the window has to be hidden or shown now, nothing if all stays as it is.
    fn change(&mut self, reason: Reason, on: bool) -> Option<bool> {
        let before = self.reasons != 0;
        if on {
            self.reasons |= reason as u8;
        } else {
            self.reasons &= !(reason as u8);
        }
        let now = self.reasons != 0;
        (now != before).then(|| {
            self.turn += 1;
            now
        })
    }
}
static COVERS: Mutex<Option<HashMap<String, Cover>>> = Mutex::new(None);
fn with<T>(label: &str, f: impl FnOnce(&mut Cover) -> T) -> T {
    let mut all = COVERS.lock().unwrap();
    let all = all.get_or_insert_default();
    if !all.contains_key(label) {
        all.insert(label.to_owned(), Cover::default());
    }
    f(all.get_mut(label).unwrap())
}

// Hides at once: nothing secret may be handed to the page before this returns.
pub fn keep(window: &WebviewWindow, reason: Reason, on: bool) {
    update(window, on, |_| Some((reason, on)));
}

fn update(
    window: &WebviewWindow,
    may_hide: bool,
    action: impl FnOnce(&mut Cover) -> Option<(Reason, bool)>,
) -> bool {
    // Never ask the main thread for a handle while holding the lock. A destroyed
    // window may have been replaced by the time it answers.
    let label = window.label();
    let (turn, cached) = if may_hide {
        with(label, |c| (c.turn, c.handle))
    } else {
        (0, None)
    };
    let acquired = if may_hide && cached.is_none() {
        handle(window)
    } else {
        cached
    };
    let result = with(label, |c| {
        if may_hide && c.handle.is_none() && (turn != c.turn || acquired.is_none()) {
            return None;
        }
        let (reason, on) = action(c)?;
        if on && c.handle.is_none() {
            c.handle = acquired;
        }
        let next = c.change(reason, on);
        if next == Some(true) {
            apply(window, c.handle, true);
        }
        Some((next == Some(false)).then_some(c.turn))
    });
    let Some(turn) = result else { return false };
    let Some(turn) = turn else { return true };
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LINGER).await;
        with(window.label(), |c| {
            if c.turn == turn {
                apply(&window, c.handle, false);
            }
        })
    });
    true
}

// The page starts one reader per mounted chat list or preview.
#[tauri::command]
pub fn watch(window: WebviewWindow, peek: bool) -> u64 {
    let mut ticket = 0;
    update(&window, false, |c| {
        ticket = c.watch(peek);
        Some((Reason::Peek, false))
    });
    ticket
}

// A new poll acknowledges that React has committed the previous snapshot.
pub fn received(window: &WebviewWindow, ticket: u64, after: Option<u64>) {
    update(window, false, |c| {
        c.received(ticket, after).then_some((Reason::Chat, false))
    });
}

pub fn snapshot(
    window: &WebviewWindow,
    ticket: u64,
    revision: u64,
    secret: bool,
) -> Result<(), ()> {
    if secret {
        update(window, true, |c| {
            if c.chat != Some(ticket) {
                return None;
            }
            c.public = None;
            Some((Reason::Chat, true))
        })
        .then_some(())
        .ok_or(())
    } else {
        with(window.label(), |c| {
            if c.chat == Some(ticket) {
                c.public = Some(revision);
            }
        });
        Ok(())
    }
}

pub fn preview(window: &WebviewWindow, ticket: u64) -> bool {
    update(window, true, |c| {
        (c.peek == Some(ticket)).then_some((Reason::Peek, true))
    })
}

// A request to replace a picture is not proof that the old one is gone:
// the viewer may not have installed its listener yet, or the handover may fail.
pub fn picture(window: &WebviewWindow, key: &str, secret: bool) -> Result<(), ()> {
    if secret {
        update(window, true, |c| {
            c.pending_picture = None;
            Some((Reason::Picture, true))
        })
        .then_some(())
        .ok_or(())
    } else {
        with(window.label(), |c| c.pending_picture = Some(key.to_owned()));
        Ok(())
    }
}

#[tauri::command]
pub fn picture_shown(window: WebviewWindow, key: String) {
    update(&window, false, |c| {
        if c.pending_picture.as_deref() != Some(key.as_str()) {
            return None;
        }
        c.pending_picture = None;
        Some((Reason::Picture, false))
    });
}

// A new window with the same name starts with nothing.
pub fn forget(label: &str) {
    with(label, Cover::forget)
}
#[cfg(windows)]
fn handle(window: &WebviewWindow) -> Option<isize> {
    window.hwnd().ok().map(|h| h.0 as isize)
}
#[cfg(not(windows))]
fn handle(_: &WebviewWindow) -> Option<isize> {
    Some(0)
}
#[cfg(windows)]
fn apply(_: &WebviewWindow, handle: Option<isize>, on: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_MONITOR, WDA_NONE,
    };
    // Directly and not through Tauri: there it would wait in the queue of the main thread.
    let Some(handle) = handle else { return };
    let set = |how| unsafe { SetWindowDisplayAffinity(handle as _, how) != 0 };
    let done = if on {
        // Before Windows 10 2004 a window can only be black there.
        set(WDA_EXCLUDEFROMCAPTURE) || set(WDA_MONITOR)
    } else {
        set(WDA_NONE)
    };
    if !done {
        tracing::warn!("Could not change how a window is captured")
    }
}
#[cfg(all(desktop, not(windows)))]
fn apply(window: &WebviewWindow, _: Option<isize>, on: bool) {
    let _ = window.set_content_protected(on);
}
#[cfg(not(desktop))]
fn apply(_: &WebviewWindow, _: Option<isize>, _: bool) {}

// Closing an old preview must not uncover a newer one.
#[tauri::command]
pub fn unveil(window: WebviewWindow, ticket: u64) {
    update(&window, false, |c| c.close(ticket));
}

#[test]
fn only_the_current_reader_can_uncover_a_window() {
    let mut c = Cover::default();
    let chat = c.watch(false);
    c.change(Reason::Chat, true);
    let old = c.watch(true);
    let current = c.watch(true);
    assert!(c.close(old).is_none());
    assert_eq!(c.peek, Some(current));
    c.public = Some(11);
    assert!(!c.received(chat, None));
    assert!(!c.received(chat, Some(10)));
    assert!(c.received(chat, Some(11)));
    let reload = c.watch(false);
    assert_eq!(c.peek, None);
    assert!(!c.received(chat, Some(11)));
    assert!(!c.received(reload, Some(11)));
    assert!(c.close(current).is_none());
    c.forget();
    let next = c.watch(false);
    assert_ne!(reload, next);
    assert!(c.close(reload).is_none());
    assert_eq!(c.change(Reason::Chat, true), Some(true));
}

#[test]
fn a_window_stays_hidden_while_there_is_a_reason() {
    let mut c = Cover::default();
    assert_eq!(c.change(Reason::Chat, false), None);
    assert_eq!(c.change(Reason::Chat, true), Some(true));
    assert_eq!(c.change(Reason::Peek, true), None);
    assert_eq!(c.change(Reason::Chat, false), None);
    let turn = c.turn;
    assert_eq!(c.change(Reason::Peek, false), Some(false));
    // Hidden again before the delay is over: the late uncovering is out of date.
    let late = c.turn;
    assert_eq!(c.change(Reason::Chat, true), Some(true));
    assert!(turn < late && late < c.turn);
}
