// The picture of the program for exactly as many pixels as the screen needs. Windows would
// otherwise stretch one picture for every place, and the small ones would be blurred.
// The pictures themselves are drawn by scripts/icon.cjs.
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
pub fn tray(app: &AppHandle) -> Option<Image<'static>> {
    let scale = app
        .get_webview_window("main")
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0);
    picture(scaled(16.0, scale))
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
    let WindowEvent::ScaleFactorChanged { scale_factor, .. } = event else {
        return;
    };
    dress(window, *scale_factor);
    if window.label() == "main" {
        if let (Some(tray), Some(image)) = (
            window.app_handle().tray_by_id("main"),
            picture(scaled(16.0, *scale_factor)),
        ) {
            let _ = tray.set_icon(Some(image));
        }
    }
}
