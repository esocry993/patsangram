// The picture of the program for exactly as many pixels as the screen needs. Windows would
// otherwise stretch one picture for every place, and the small ones would be blurred.
// The pictures themselves are drawn by scripts/icon.cjs.
use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{image::Image, AppHandle, Manager, Window, WindowEvent};
use windows_sys::Win32::{
    Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS,
    },
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::{
        DestroyIcon, GetIconInfo, LoadImageW, SendMessageW, HICON, ICONINFO, ICON_BIG, ICON_SMALL,
        IMAGE_ICON, WM_SETICON,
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

// The tray wants colours, not an icon that is ready.
fn picture(size: i32) -> Option<Image<'static>> {
    let icon = load(size)?;
    let mut data = vec![0u8; (size * size * 4) as usize];
    let rows = unsafe {
        let mut parts: ICONINFO = std::mem::zeroed();
        if GetIconInfo(icon, &mut parts) == 0 {
            DestroyIcon(icon);
            return None;
        }
        let mut head: BITMAPINFO = std::mem::zeroed();
        head.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            // From the top down.
            biHeight: -size,
            biPlanes: 1,
            biBitCount: 32,
            ..head.bmiHeader
        };
        let screen = GetDC(std::ptr::null_mut());
        let rows = GetDIBits(
            screen,
            parts.hbmColor,
            0,
            size as u32,
            data.as_mut_ptr().cast(),
            &mut head,
            DIB_RGB_COLORS,
        );
        ReleaseDC(std::ptr::null_mut(), screen);
        DeleteObject(parts.hbmColor);
        DeleteObject(parts.hbmMask);
        DestroyIcon(icon);
        rows
    };
    data.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
    (rows == size).then(|| Image::new_owned(data, size as u32, size as u32))
}
// What waits for the user: 2 in the chats, 1 only in the archive. See Dialogs::badge.
static MARK: AtomicU8 = AtomicU8::new(0);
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
    let image = picture(size)?;
    let Some(colour) = colour(MARK.load(Ordering::Acquire)) else {
        return Some(image);
    };
    let mut data = image.rgba().to_vec();
    let k = size as f32 / 16.0;
    dot(&mut data, size, 4.2 * k, 1.3 * k, colour);
    Some(Image::new_owned(data, size as u32, size as u32))
}
// Windows itself puts it over the corner of the button on the taskbar.
fn overlay(scale: f64) -> Option<Image<'static>> {
    let colour = colour(MARK.load(Ordering::Acquire))?;
    let size = scaled(16.0, scale);
    let mut data = vec![0u8; (size * size * 4) as usize];
    dot(&mut data, size, size as f32 * 0.32, 0.0, colour);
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
pub fn watch(
    app: &AppHandle,
    mut roster: tokio::sync::watch::Receiver<crate::accounts::Roster>,
) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let all = roster.borrow_and_update().list.iter().map(|r| r.badge).max();
            let now = all.unwrap_or(0);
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
        if let (Some(tray), Some(image)) = (
            window.app_handle().tray_by_id("main"),
            sign(*scale_factor),
        ) {
            let _ = tray.set_icon(Some(image));
        }
        let _ = window.set_overlay_icon(overlay(*scale_factor));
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
