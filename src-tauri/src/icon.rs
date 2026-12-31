// The picture of the program for exactly as many pixels as the screen needs. Windows would
// otherwise stretch one picture for every place, and the small ones would be blurred.
// The pictures themselves are drawn by scripts/icon.cjs.
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU8, Ordering};
use tauri::{image::Image, AppHandle, Manager, Window, WindowEvent};
use windows::Win32::{
    Foundation::{COLORREF, HWND},
    Graphics::Gdi::{
        CreateBitmap, CreateCompatibleDC, CreateDIBSection, CreateFontIndirectW, DeleteDC,
        DeleteObject, GdiFlush, SelectObject, SetBkMode, SetTextColor, TextOutW,
        ANTIALIASED_QUALITY, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, LOGFONTW, TRANSPARENT,
    },
    System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
    UI::{
        Shell::{
            ITaskbarList3, SHChangeNotify, TaskbarList, SHCNE_ASSOCCHANGED, SHCNE_UPDATEITEM,
            SHCNF_FLUSH, SHCNF_IDLIST, SHCNF_PATHW,
        },
        WindowsAndMessaging::{CreateIconIndirect, DestroyIcon, HICON, ICONINFO},
    },
};
use windows_sys::Win32::{
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::{
        LoadImageW, SendMessageW, ICON_BIG, ICON_SMALL, IMAGE_ICON, WM_SETICON,
    },
};

// The number under which tauri_build puts the icon into the program.
const ID: *const u16 = 32512 as *const u16;
fn load(size: i32) -> Option<isize> {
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
    (!icon.is_null()).then_some(icon as isize)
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
    plaque(data, size, (centre, centre, centre), radius, gap, colour)
}
// The same, but drawn out from one place to another: three signs do not fit into a circle.
fn plaque(
    data: &mut [u8],
    size: i32,
    (from, to, line): (f32, f32, f32),
    radius: f32,
    gap: f32,
    colour: [f32; 3],
) {
    for (i, p) in data.chunks_exact_mut(4).enumerate() {
        let (x, y) = (i as i32 % size, i as i32 / size);
        let x = x as f32 + 0.5;
        let (dx, dy) = (x - x.clamp(from, to), y as f32 + 0.5 - line);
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
// How white every point of the badge is: the number by the letters of Windows.
fn written(size: i32, n: u8) -> Vec<u8> {
    let mut ink = vec![0u8; (size * size) as usize];
    // On an ordinary screen there are 16 points for "99+", no font has letters that small.
    if n > 99 && size < 20 {
        for (row, bits) in [
            0b11101110000,
            0b10101010010,
            0b11101110111,
            0b00100010010,
            0b11101110000,
        ]
        .into_iter()
        .enumerate()
        {
            for x in (0..11).filter(|x| bits & (1024 >> x) != 0) {
                ink[row * size as usize + x] = 255
            }
        }
        return ink;
    }
    let words: Vec<u16> = match n {
        100.. => "99+".into(),
        n => n.to_string(),
    }
    .encode_utf16()
    .collect();
    let em = size as f32 * [0.78, 0.64, 0.5][words.len() - 1];
    unsafe {
        let dc = CreateCompatibleDC(None);
        let mut bits = std::ptr::null_mut();
        let Ok(picture) =
            CreateDIBSection(Some(dc), &plate(size), DIB_RGB_COLORS, &mut bits, None, 0)
        else {
            let _ = DeleteDC(dc);
            return ink;
        };
        let mut look = LOGFONTW {
            lfHeight: -(em.round() as i32),
            lfWeight: 600,
            lfQuality: ANTIALIASED_QUALITY,
            ..Default::default()
        };
        for (to, from) in look
            .lfFaceName
            .iter_mut()
            .zip("Segoe UI Semibold".encode_utf16())
        {
            *to = from
        }
        let font = CreateFontIndirectW(&look);
        let old = (
            SelectObject(dc, picture.into()),
            SelectObject(dc, font.into()),
        );
        SetTextColor(dc, COLORREF(0xffffff));
        SetBkMode(dc, TRANSPARENT);
        // Away from the edges: where the ink really is, is known only when it is there.
        let _ = TextOutW(dc, 1, 0, &words);
        let _ = GdiFlush();
        let drawn = std::slice::from_raw_parts(bits as *const u8, ink.len() * 4);
        for (to, from) in ink.iter_mut().zip(drawn.chunks_exact(4)) {
            *to = from[1]
        }
        SelectObject(dc, old.0);
        SelectObject(dc, old.1);
        let _ = DeleteObject(font.into());
        let _ = DeleteObject(picture.into());
        let _ = DeleteDC(dc);
    }
    ink
}
// It stands exactly in the middle of the circle.
fn number(data: &mut [u8], size: i32, n: u8) {
    let ink = written(size, n);
    let seen = |x: i32, y: i32| ink[(y * size + x) as usize] > 70;
    let span = |on: &dyn Fn(i32) -> bool| {
        let first = (0..size).find(|&i| on(i)).unwrap_or(0);
        let last = (0..size).rfind(|&i| on(i)).unwrap_or(0);
        first - (size - (last - first + 1)) / 2
    };
    let left = span(&|x| (0..size).any(|y| seen(x, y)));
    let top = span(&|y| (0..size).any(|x| seen(x, y)));
    for (i, p) in data.chunks_exact_mut(4).enumerate() {
        let (x, y) = (i as i32 % size + left, i as i32 / size + top);
        if (0..size).contains(&x) && (0..size).contains(&y) {
            let k = ink[(y * size + x) as usize] as f32 / 255.0;
            for c in &mut p[..3] {
                *c = (*c as f32 + (255.0 - *c as f32) * k).round() as u8
            }
        }
    }
}
fn overlay(scale: f64) -> Option<(Vec<u8>, i32)> {
    let (rank, n) = current();
    let colour = colour(rank)?;
    let size = scaled(16.0, scale);
    let mut data = vec![0u8; (size * size * 4) as usize];
    badge(&mut data, size, n, colour);
    Some((data, size))
}
fn badge(data: &mut [u8], size: i32, n: u8, colour: [f32; 3]) {
    let (whole, half) = (size as f32, size as f32 * 0.5);
    let radius = if n > 99 { whole * 0.38 } else { half };
    let line = (radius, whole - radius, half);
    plaque(data, size, line, radius, 0.0, colour);
    if n > 0 {
        number(data, size, n);
    }
}
fn plate(size: i32) -> BITMAPINFO {
    BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            biHeight: -size,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    }
}
fn made((data, size): (Vec<u8>, i32)) -> windows::core::Result<HICON> {
    // Where nothing is seen, a bit is set. A row takes whole words.
    let row = (size as usize).div_ceil(16) * 2;
    let mut mask = vec![0u8; row * size as usize];
    let mut bgra = data;
    for (i, p) in bgra.chunks_exact_mut(4).enumerate() {
        p.swap(0, 2);
        let (x, y) = (i % size as usize, i / size as usize);
        if p[3] == 0 {
            mask[y * row + x / 8] |= 0x80 >> (x % 8)
        }
    }
    unsafe {
        let mut bits = std::ptr::null_mut();
        let colour = CreateDIBSection(None, &plate(size), DIB_RGB_COLORS, &mut bits, None, 0)?;
        std::ptr::copy_nonoverlapping(bgra.as_ptr(), bits as *mut u8, bgra.len());
        let mask = CreateBitmap(size, size, 1, 1, Some(mask.as_ptr() as _));
        let icon = CreateIconIndirect(&ICONINFO {
            fIcon: true.into(),
            hbmMask: mask,
            hbmColor: colour,
            ..Default::default()
        });
        let _ = DeleteObject(mask.into());
        let _ = DeleteObject(colour.into());
        icon
    }
}
// Windows 11 reads the picture some time after the call has returned. Tauri deletes it at once,
// and then the taskbar shows whatever lies in that memory. So the last ones are kept here.
static WORN: std::sync::Mutex<Vec<isize>> = std::sync::Mutex::new(vec![]);
fn wear(app: &AppHandle, scale: f64) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let Ok(to) = main.hwnd().map(|w| w.0 as isize) else {
        return;
    };
    let _ = main.run_on_main_thread(move || unsafe {
        let icon = overlay(scale).and_then(|o| made(o).ok());
        let done = CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
            .and_then(|bar| {
                bar.HrInit()?;
                bar.SetOverlayIcon(HWND(to as _), icon.unwrap_or_default(), None)
            });
        if done.is_err() {
            tracing::debug!("The taskbar has not taken the badge")
        }
        let mut worn = WORN.lock().unwrap();
        worn.extend(icon.map(|i| i.0 as isize));
        while worn.len() > 4 {
            let _ = DestroyIcon(HICON(worn.remove(0) as _));
        }
    });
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
    wear(app, scale)
}
// The circles change together with what the accounts tell of themselves.
pub fn watch(app: &AppHandle, mut roster: tokio::sync::watch::Receiver<crate::accounts::Roster>) {
    remind(app);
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

// The pictures of the main window, which is dressed again and again. The last ones stay, the
// taskbar may still be reading them.
static OWN: std::sync::Mutex<Vec<isize>> = std::sync::Mutex::new(vec![]);
pub fn dress(window: &Window, scale: f64) {
    let Ok(to) = window.hwnd() else { return };
    for (kind, size) in [(ICON_SMALL, 16.0), (ICON_BIG, 32.0)] {
        if let Some(icon) = load(scaled(size, scale)) {
            // The former icon is left to the library that made it, there are few of them.
            unsafe { SendMessageW(to.0 as _, WM_SETICON, kind as usize, icon) };
            if window.label() == "main" {
                let mut own = OWN.lock().unwrap();
                own.push(icon);
                while own.len() > 6 {
                    let _ = unsafe { DestroyIcon(HICON(own.remove(0) as _)) };
                }
            }
        }
    }
}
// A window that was hidden gets another button on the taskbar. Windows asks for the picture
// just when the program is busy with its start, and an answer that comes too late leaves an
// empty square there. So the picture is given once more when the window stands.
static HIDDEN: AtomicBool = AtomicBool::new(false);
pub fn hidden() {
    HIDDEN.store(true, Ordering::Release)
}
fn remind(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for wait in [400, 2600] {
            tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
            let Some(main) = app.get_webview_window("main") else {
                return;
            };
            dress(&main.as_ref().window(), scale(&app));
            // Another button has no circle either.
            if MARK.load(Ordering::Acquire) > 0 {
                wear(&app, scale(&app))
            }
        }
    });
}
// The file of the program was replaced. Explorer keeps what it has read of it, and when it
// looked between the old file and the new one, it keeps an empty sheet.
pub fn renew(program: &std::path::Path) {
    let path = windows::core::HSTRING::from(program);
    unsafe {
        SHChangeNotify(
            SHCNE_UPDATEITEM,
            SHCNF_PATHW | SHCNF_FLUSH,
            Some(path.as_ptr() as _),
            None,
        );
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST | SHCNF_FLUSH, None, None);
    }
}
// The window has come to a screen with another scale.
pub fn follow(window: &Window, event: &WindowEvent) {
    if matches!(event, WindowEvent::Focused(true)) && window.label() == "main" {
        let app = window.app_handle().clone();
        if HIDDEN.swap(false, Ordering::AcqRel) {
            remind(&app)
        } else if MARK.load(Ordering::Acquire) > 0 {
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                wear(&app, scale(&app))
            });
        }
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
        wear(window.app_handle(), *scale_factor)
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
            badge(&mut data, size, n, RED);
            let ink = |x: i32, y: i32| data[((y * size + x) * 4 + 1) as usize] > 150;
            // The number is there and does not touch the edge of the circle.
            assert!((0..size * size).any(|i| ink(i % size, i / size)), "{n}");
            for i in 0..size {
                let edge = [(0, i), (size - 1, i), (i, 0), (i, size - 1)];
                assert!(!edge.into_iter().any(|(x, y)| ink(x, y)), "{n} on {size}");
            }
            if let (Ok(to), 1 | 7 | 12 | 48 | 100) = (std::env::var("BADGES"), n) {
                std::fs::write(format!("{to}/{size}-{n}.raw"), &data).unwrap()
            }
            let icon = made((data, size)).unwrap();
            unsafe { DestroyIcon(icon).unwrap() };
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
