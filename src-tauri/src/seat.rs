// The main window comes back where it was left: as large as it was, and over the whole screen
// when it was. Only numbers are kept, in the folder of the profile.
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
struct Seat {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    // Over the whole screen. The numbers above are those it goes back to then.
    whole: bool,
}
// A part of the desktop that is free of the taskbar.
#[derive(Clone, Copy)]
struct Screen {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}
impl Seat {
    // A screen may be gone since then, or have become smaller. So much of the upper edge has to
    // be seen that the window can be taken by it.
    fn on(self, screens: &[Screen]) -> Option<Self> {
        screens.iter().find_map(|s| {
            let (w, h) = (self.w.min(s.w), self.h.min(s.h));
            let seen = (self.x + w as i32).min(s.x + s.w as i32) - self.x.max(s.x);
            let within = self.y >= s.y - 8 && self.y + 40 <= s.y + s.h as i32;
            (w > 0 && h > 0 && seen >= 160.min(w as i32) && within).then_some(Self { w, h, ..self })
        })
    }
}
impl Seat {
    // Over the whole screen it keeps the place it goes back to. That one is on the same screen:
    // the keys of Windows carry a window to another one as large as it is.
    fn next(self, now: Seat, screen: Screen) -> Self {
        if !now.whole {
            return now;
        }
        let (x, y) = (self.x + self.w as i32 / 2, self.y + self.h as i32 / 2);
        let (right, lower) = (screen.x + screen.w as i32, screen.y + screen.h as i32);
        if x >= screen.x && x < right && y >= screen.y && y < lower {
            return Seat {
                whole: true,
                ..self
            };
        }
        let (w, h) = (self.w.min(screen.w), self.h.min(screen.h));
        Seat {
            x: screen.x + (screen.w - w) as i32 / 2,
            y: screen.y + (screen.h - h) as i32 / 2,
            w,
            h,
            whole: true,
        }
    }
}
struct Place {
    dir: PathBuf,
    window: isize,
    seat: Seat,
    // What is written down already.
    kept: Seat,
}
static PLACE: Mutex<Option<Place>> = Mutex::new(None);

fn file(dir: &Path) -> PathBuf {
    dir.join("window.json")
}
fn read(dir: &Path) -> Option<Seat> {
    serde_json::from_slice(&std::fs::read(file(dir)).ok()?).ok()
}
fn write(dir: &Path, seat: Seat) -> bool {
    // A half written file would only be another beginning, but it costs nothing to avoid it.
    let next = dir.join("window.json.new");
    let done = serde_json::to_vec(&seat)
        .map_err(|_| ())
        .and_then(|data| std::fs::write(&next, data).map_err(|_| ()))
        .and_then(|()| std::fs::rename(&next, file(dir)).map_err(|_| ()));
    if done.is_err() {
        tracing::warn!("Could not remember the place of the window");
    }
    done.is_ok()
}
// What did not get into the file is tried again with the next movement and at the exit.
pub fn keep() {
    if let Some(p) = PLACE.lock().unwrap().as_mut() {
        if p.seat != p.kept && write(&p.dir, p.seat) {
            p.kept = p.seat
        }
    }
}
// Windows itself is asked: Tauri learns that the window covers the screen one message after it has
// learned the new place, and would take that place for the usual one.
#[cfg(windows)]
fn now(window: isize) -> Option<(Seat, Screen)> {
    use windows_sys::Win32::{Foundation::RECT, Graphics::Gdi, UI::WindowsAndMessaging::*};
    unsafe {
        let window = window as _;
        let (mut outer, mut inner): (RECT, RECT) = std::mem::zeroed();
        let mut screen: Gdi::MONITORINFO = std::mem::zeroed();
        screen.cbSize = std::mem::size_of_val(&screen) as u32;
        let on = Gdi::MonitorFromWindow(window, Gdi::MONITOR_DEFAULTTONEAREST);
        if GetWindowRect(window, &mut outer) == 0
            || GetClientRect(window, &mut inner) == 0
            || Gdi::GetMonitorInfoW(on, &mut screen) == 0
        {
            return None;
        }
        let work = screen.rcWork;
        Some((
            Seat {
                x: outer.left,
                y: outer.top,
                w: inner.right as u32,
                h: inner.bottom as u32,
                whole: IsZoomed(window) != 0,
            },
            Screen {
                x: work.left,
                y: work.top,
                w: (work.right - work.left) as u32,
                h: (work.bottom - work.top) as u32,
            },
        ))
    }
}
#[cfg(windows)]
fn seen(window: isize) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindowVisible};
    unsafe { IsWindowVisible(window as _) != 0 && IsIconic(window as _) == 0 }
}
#[cfg(windows)]
fn handle(window: &WebviewWindow) -> Option<isize> {
    window.hwnd().ok().map(|h| h.0 as isize)
}
#[cfg(not(windows))]
fn now(_: isize) -> Option<(Seat, Screen)> {
    None
}
#[cfg(not(windows))]
fn seen(_: isize) -> bool {
    false
}
#[cfg(not(windows))]
fn handle(_: &WebviewWindow) -> Option<isize> {
    None
}

// The window is still unseen, so nobody sees it going to its place.
pub fn restore(window: &WebviewWindow, dir: &Path) {
    let screens: Vec<_> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let work = m.work_area();
            Screen {
                x: work.position.x,
                y: work.position.y,
                w: work.size.width,
                h: work.size.height,
            }
        })
        .collect();
    let seat = read(dir).and_then(|s| s.on(&screens));
    if let Some(s) = seat {
        // First the place: on another screen the same size may be another number of pixels.
        let _ = window.set_position(PhysicalPosition::new(s.x, s.y));
        let _ = window.set_size(PhysicalSize::new(s.w, s.h));
    }
    *PLACE.lock().unwrap() = handle(window).and_then(|own| {
        let whole = seat.is_some_and(|s| s.whole);
        let seat = Seat {
            whole,
            ..now(own)?.0
        };
        Some(Place {
            dir: dir.to_owned(),
            window: own,
            seat,
            kept: seat,
        })
    });
    if seat.is_some_and(|s| s.whole) {
        let _ = window.maximize();
    }
    let _ = window.show();
}
pub fn follow(window: &tauri::Window, event: &WindowEvent) {
    static TURN: AtomicU32 = AtomicU32::new(0);
    if window.label() != "main" || !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_))
    {
        return;
    }
    {
        let mut place = PLACE.lock().unwrap();
        let Some(p) = place.as_mut().filter(|p| seen(p.window)) else {
            return;
        };
        let Some((own, screen)) = now(p.window) else {
            return;
        };
        p.seat = p.seat.next(own, screen);
        if p.seat == p.kept {
            return;
        }
    }
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    // While it is dragged this comes with every step, and the disk is asked once.
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(400)).await;
        if TURN.load(Ordering::Relaxed) == turn {
            keep()
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    const ONE: Screen = Screen {
        x: 0,
        y: 0,
        w: 1920,
        h: 1032,
    };
    const LEFT: Screen = Screen {
        x: -2560,
        y: -200,
        w: 2560,
        h: 1400,
    };
    fn seat(x: i32, y: i32, w: u32, h: u32) -> Seat {
        Seat {
            x,
            y,
            w,
            h,
            whole: false,
        }
    }
    #[test]
    fn it_comes_back_only_to_a_screen_that_is_there() {
        let usual = seat(300, 120, 1080, 740);
        assert_eq!(usual.on(&[ONE]), Some(usual));
        let other = seat(-2000, 0, 1400, 900);
        assert_eq!(other.on(&[ONE, LEFT]), Some(other));
        // Its screen is gone.
        assert_eq!(other.on(&[ONE]), None);
        assert_eq!(usual.on(&[]), None);
        // It may hang over an edge, but something has to be left to take it by.
        let edge = seat(1700, 400, 1080, 740);
        assert_eq!(edge.on(&[ONE]), Some(edge));
        assert_eq!(seat(1900, 400, 1080, 740).on(&[ONE]), None);
        assert_eq!(seat(300, 1020, 1080, 740).on(&[ONE]), None);
        assert_eq!(seat(300, -600, 1080, 740).on(&[ONE]), None);
        // The screen has become smaller.
        assert_eq!(
            seat(0, 0, 2400, 1300).on(&[ONE]),
            Some(seat(0, 0, 1920, 1032))
        );
    }
    #[test]
    fn the_whole_screen_keeps_the_place_it_goes_back_to() {
        let usual = seat(300, 120, 1080, 740);
        let whole = Seat {
            whole: true,
            ..seat(-8, -8, 1920, 1032)
        };
        let kept = usual.next(whole, ONE);
        assert_eq!(
            kept,
            Seat {
                whole: true,
                ..usual
            }
        );
        // Out of it again.
        assert_eq!(kept.next(usual, ONE), usual);
        // Carried to the other screen: the next start opens it there.
        let moved = kept.next(whole, LEFT);
        assert!(moved.whole && (moved.w, moved.h) == (usual.w, usual.h));
        assert_eq!(moved.on(&[LEFT]), Some(moved));
        assert_eq!(moved.on(&[ONE]), None);
        // And stays there.
        assert_eq!(moved.next(whole, LEFT), moved);
    }
    #[test]
    fn a_broken_record_is_no_record() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()), None);
        let own = Seat {
            whole: true,
            ..seat(5, 6, 700, 800)
        };
        assert!(write(dir.path(), own));
        assert_eq!(read(dir.path()), Some(own));
        std::fs::write(file(dir.path()), b"{\"x\":1").unwrap();
        assert_eq!(read(dir.path()), None);
        assert!(!write(&dir.path().join("nowhere"), own));
    }
}
