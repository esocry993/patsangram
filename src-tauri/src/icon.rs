// The picture of the program for exactly as many pixels as the screen needs. Windows would
// otherwise stretch one picture for every place, and the small ones would be blurred.
// The pictures themselves are drawn by scripts/icon.cjs.
use std::sync::atomic::{AtomicU16, AtomicU8, Ordering};
use tauri::{image::Image, AppHandle, Manager, Window, WindowEvent};
use windows_sys::Win32::{
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::{
        LoadImageW, SendMessageW, HICON, ICON_BIG, ICON_SMALL, IMAGE_ICON, WM_SETICON,
    },
};

// The number under which tauri_build puts the icon into the program.
const ID: *const u16 = 32512 as *const u16;
fn load(size: i32) -> Option<HICON> {
    let icon = unsafe {
        LoadImageW(
            GetModuleHandleW(std::ptr::null()),
            ID,
            IMAGE_ICON,
            size,
            size,
            0,
        )
    };
    (!icon.is_null()).then_some(icon)
}
const fn scaled(size: f64, scale: f64) -> i32 {
    (size * scale + 0.5) as i32
}

// The face of the icon without its background: a flat cap, a warm face, a wide grin. It takes
// the whole place near the clock, and the ink rim keeps it apart from a light taskbar.
fn face(size: i32) -> Vec<u8> {
    const INK: [u32; 3] = [26, 20, 19];
    const SKIN: [u32; 3] = [250, 196, 152];
    const CAP: [u32; 3] = [138, 129, 120];
    const GRIN: [u32; 3] = [255; 3];
    let round = |dx: f32, dy: f32, w: f32, h: f32| (dx / w).powi(2) + (dy / h).powi(2) <= 1.0;
    let paint = |u: f32, v: f32| {
        let cap = v + u * 0.13;
        let head = round(u, v - 9.1, 6.7, 6.7);
        let ear = round(u.abs() - 6.5, v - 9.4, 1.4, 1.8);
        if round(u - 0.55, cap - 6.35, 7.45, 1.35) {
            Some(INK)
        } else if round(u, cap - 5.6, 7.3, 5.2) && cap < 6.1 {
            Some(if round(u, cap - 5.6, 6.35, 4.2) {
                CAP
            } else {
                INK
            })
        } else if !head && !ear {
            None
        } else if round(u.abs() - 2.45, v - 9.5, 0.95, 1.25) {
            Some(INK)
        } else if round(u, v - 11.7, 3.1, 2.6) && v > 11.75 {
            Some(GRIN)
        } else if round(u, v - 9.1, 5.7, 5.75) || round(u.abs() - 6.3, v - 9.4, 0.7, 1.0) {
            Some(SKIN)
        } else {
            Some(INK)
        }
    };
    let mut data = vec![0; (size * size * 4) as usize];
    let step = 16.0 / size as f32;
    for (i, p) in data.chunks_exact_mut(4).enumerate() {
        let (x, y) = ((i as i32 % size) as f32, (i as i32 / size) as f32);
        let (mut sum, mut hits) = ([0u32; 3], 0u32);
        for j in 0..64 {
            let u = (x + ((j % 8) as f32 + 0.5) / 8.0) * step - 8.0;
            let v = (y + ((j / 8) as f32 + 0.5) / 8.0) * step;
            if let Some(colour) = paint(u, v) {
                sum.iter_mut().zip(colour).for_each(|(s, c)| *s += c);
                hits += 1;
            }
        }
        if hits > 0 {
            for (to, s) in p.iter_mut().zip(sum) {
                *to = (s / hits) as u8;
            }
            p[3] = (hits * 255 / 64) as u8;
        }
    }
    data
}

#[derive(serde::Deserialize, Clone, Copy, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Indicator {
    Number,
    Dot,
    Off,
}
static MODE: AtomicU8 = AtomicU8::new(Indicator::Number as u8);
pub fn indicator(app: &AppHandle, mode: Indicator) {
    if MODE.swap(mode as u8, Ordering::AcqRel) != mode as u8 {
        mark(app);
    }
}
// Colour priority in the high byte, number of messages (100 means 99+) in the low byte.
static MARK: AtomicU16 = AtomicU16::new(0);
fn combine(accounts: impl Iterator<Item = (u8, i64)>) -> u16 {
    let (rank, count) = accounts.fold((0, 0), |(rank, count), (r, n)| (rank.max(r), count + n));
    ((rank as u16) << 8) | count.clamp(0, 100) as u16
}
fn current() -> (u8, u8) {
    let [rank, n] = MARK.load(Ordering::Acquire).to_be_bytes();
    match MODE.load(Ordering::Acquire) {
        x if x == Indicator::Off as u8 => (0, 0),
        x if x == Indicator::Dot as u8 => (rank, 0),
        _ => (rank, n),
    }
}
const RED: [f32; 3] = [255.0, 59.0, 59.0];
const GREY: [f32; 3] = [142.0, 153.0, 164.0];
// A circle in the lower right corner. The gap around it lets it stand apart from any picture.
fn dot(data: &mut [u8], size: i32, radius: f32, gap: f32, colour: [f32; 3]) {
    let centre = size as f32 - radius;
    for (i, p) in data.chunks_exact_mut(4).enumerate() {
        let (x, y) = (i as i32 % size, i as i32 / size);
        let (dx, dy) = (x as f32 + 0.5 - centre, y as f32 + 0.5 - centre);
        let far = (dx * dx + dy * dy).sqrt();
        let inside = |r: f32| (r + 0.5 - far).clamp(0.0, 1.0);
        let under = p[3] as f32 / 255.0 * (1.0 - inside(radius + gap));
        let over = inside(radius);
        let whole = over + under * (1.0 - over);
        for (c, to) in p.iter_mut().zip(colour) {
            if whole > 0.0 {
                *c = ((to * over + *c as f32 * under * (1.0 - over)) / whole).round() as u8
            }
        }
        p[3] = (whole * 255.0).round() as u8
    }
}
fn colour(mark: u8) -> Option<[f32; 3]> {
    match mark {
        2 => Some(RED),
        1 => Some(GREY),
        _ => None,
    }
}
fn sign(scale: f64) -> Option<Image<'static>> {
    let size = scaled(16.0, scale);
    let mut data = face(size);
    let k = size as f32 / 16.0;
    if let Some(rgb) = colour(current().0) {
        dot(&mut data, size, 3.0 * k, 1.0 * k, rgb);
    }
    Some(Image::new_owned(data, size as u32, size as u32))
}
// Five pixel high digits stay sharp even when the entire overlay is just 16 px wide.
fn number(data: &mut [u8], size: i32, n: u8) {
    const GLYPHS: [[u8; 5]; 11] = [
        [7, 5, 5, 5, 7],
        [2, 6, 2, 2, 7],
        [7, 1, 7, 4, 7],
        [7, 1, 7, 1, 7],
        [5, 5, 7, 1, 1],
        [7, 4, 7, 1, 7],
        [7, 4, 7, 5, 7],
        [7, 1, 2, 2, 2],
        [7, 5, 7, 5, 7],
        [7, 5, 7, 1, 7],
        [0, 2, 7, 2, 0],
    ];
    let digits = if n > 99 {
        vec![9, 9, 10]
    } else if n >= 10 {
        vec![n / 10, n % 10]
    } else {
        vec![n]
    };
    let scale = size as f32 / 16.;
    let k = if n < 10 {
        1.8
    } else if n < 100 {
        1.5
    } else {
        1.0
    };
    let k = scale * k;
    let start = (size as f32 - (4 * digits.len() - 1) as f32 * k) * 0.5;
    let top = (size as f32 - 5. * k) * 0.5;
    for (i, d) in digits.into_iter().enumerate() {
        for (row, bits) in GLYPHS[d as usize].iter().enumerate() {
            for col in 0..3 {
                if bits & (4 >> col) == 0 {
                    continue;
                }
                let x = start + (4 * i + col) as f32 * k;
                let y = top + row as f32 * k;
                for a in y.round() as i32..(y + k).round() as i32 {
                    for b in x.round() as i32..(x + k).round() as i32 {
                        let at = ((a * size + b) * 4) as usize;
                        data[at..at + 4].fill(255);
                    }
                }
            }
        }
    }
}
fn overlay(scale: f64) -> Option<Image<'static>> {
    let (rank, n) = current();
    let colour = colour(rank)?;
    let size = scaled(16.0, scale);
    let mut data = vec![0u8; (size * size * 4) as usize];
    dot(&mut data, size, size as f32 * 0.5, 0.0, colour);
    if n > 0 {
        number(&mut data, size, n);
    }
    Some(Image::new_owned(data, size as u32, size as u32))
}
fn scale(app: &AppHandle) -> f64 {
    app.get_webview_window("main")
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0)
}
fn mark(app: &AppHandle) {
    let scale = scale(app);
    if let (Some(tray), Some(image)) = (app.tray_by_id("main"), sign(scale)) {
        let _ = tray.set_icon(Some(image));
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_overlay_icon(overlay(scale));
    }
}
// The circles change together with what the accounts tell of themselves.
pub fn watch(app: &AppHandle, mut roster: tokio::sync::watch::Receiver<crate::accounts::Roster>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown = roster.borrow().active;
        loop {
            // The account can go by itself, and its photo window goes with it.
            let active = roster.borrow().active;
            if std::mem::replace(&mut shown, active) != active {
                crate::accounts::close_viewer(&app)
            }
            let now = combine(
                roster
                    .borrow_and_update()
                    .list
                    .iter()
                    .map(|r| (r.badge, r.messages)),
            );
            if MARK.swap(now, Ordering::AcqRel) != now {
                mark(&app)
            }
            if roster.changed().await.is_err() {
                return;
            }
        }
    });
}
pub fn tray(app: &AppHandle) -> Option<Image<'static>> {
    sign(scale(app))
}

pub fn dress(window: &Window, scale: f64) {
    let Ok(to) = window.hwnd() else { return };
    for (kind, size) in [(ICON_SMALL, 16.0), (ICON_BIG, 32.0)] {
        if let Some(icon) = load(scaled(size, scale)) {
            // The former icon is left to the library that made it, there are few of them.
            unsafe { SendMessageW(to.0 as _, WM_SETICON, kind as usize, icon as isize) };
        }
    }
}
// The window has come to a screen with another scale.
pub fn follow(window: &Window, event: &WindowEvent) {
    // A window that was hidden gets another button on the taskbar, without the circle.
    if matches!(event, WindowEvent::Focused(true))
        && window.label() == "main"
        && MARK.load(Ordering::Acquire) > 0
    {
        let app = window.app_handle().clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_overlay_icon(overlay(scale(&app)));
            }
        });
    }
    let WindowEvent::ScaleFactorChanged { scale_factor, .. } = event else {
        return;
    };
    dress(window, *scale_factor);
    if window.label() == "main" {
        if let (Some(tray), Some(image)) =
            (window.app_handle().tray_by_id("main"), sign(*scale_factor))
        {
            let _ = tray.set_icon(Some(image));
        }
        let _ = window.set_overlay_icon(overlay(*scale_factor));
    }
}

#[test]
fn a_count_covers_all_accounts_and_fits_a_small_taskbar() {
    assert_eq!(
        combine([(1, 8), (2, 13), (1, 5)].into_iter()).to_be_bytes(),
        [2, 26]
    );
    assert_eq!(
        combine([(1, 122), (1, 2)].into_iter()).to_be_bytes(),
        [1, 100]
    );
    for size in [16, 20, 24, 28, 32] {
        let face = face(size);
        assert_eq!(face[3], 0);
        // It reaches every side of its place, there is no empty rim around it.
        let seen = |x: i32, y: i32| face[((y * size + x) * 4 + 3) as usize] > 40;
        for side in [0, size - 1] {
            assert!((0..size).any(|y| seen(side, y)), "{size}");
            assert!((0..size).any(|x| seen(x, side)), "{size}");
        }
        for n in 1..=100 {
            let mut data = vec![0; (size * size * 4) as usize];
            dot(&mut data, size, size as f32 * 0.5, 0., RED);
            number(&mut data, size, n);
            assert!(data.chunks_exact(4).any(|p| p == [255, 255, 255, 255]));
        }
    }
}
#[test]
fn a_circle_stands_in_the_corner_at_every_scale() {
    for size in [16, 20, 24, 28, 32] {
        let mut data = [10u8, 20, 30, 255].repeat((size * size) as usize);
        let k = size as f32 / 16.0;
        dot(&mut data, size, 4.2 * k, 1.3 * k, RED);
        let at = |x: i32, y: i32| {
            let i = ((y * size + x) * 4) as usize;
            [data[i], data[i + 1], data[i + 2], data[i + 3]]
        };
        let middle = size - (4.2 * k) as i32 - 1;
        assert_eq!(at(middle, middle), [255, 59, 59, 255]);
        // The picture stays as it was, and between them there is a gap.
        assert_eq!(at(0, 0), [10, 20, 30, 255]);
        assert_eq!(at(size / 3, size / 3), [10, 20, 30, 255]);
        let row = (0..size).map(|x| at(x, middle)[3]).min().unwrap();
        assert!(row < 110, "{size}: {row}");
        assert!(at(size - 1, middle)[3] > 100);
    }
}
