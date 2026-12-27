use std::path::PathBuf;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

// Created here and not from the configuration: pasting from the menu needs the clipboard.
pub fn main_window(app: &AppHandle) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or(tauri::Error::WindowNotFound)?;
    WebviewWindowBuilder::from_config(app, &config)?
        .enable_clipboard_access()
        .build()?;
    Ok(())
}

// Two copies cannot share one session. The second one shows the window of the first.
// After an update the old version is known to be closing, so its window does not count.
#[cfg(windows)]
pub fn first_copy(closing: bool) -> bool {
    use windows_sys::Win32::{
        Foundation::{WAIT_ABANDONED, WAIT_OBJECT_0},
        System::Threading::{CreateMutexW, WaitForSingleObject},
        UI::WindowsAndMessaging::{
            FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
        },
    };
    unsafe {
        let name = wide("Local\\dev.rustgram.desktop");
        let mutex = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        if mutex.is_null() {
            return true;
        }
        // A copy that is closing has no window any more, it needs a few seconds.
        for _ in 0..80 {
            // The mutex is never released: it belongs to the program until its end.
            if matches!(
                WaitForSingleObject(mutex, 250),
                WAIT_OBJECT_0 | WAIT_ABANDONED
            ) {
                return true;
            }
            let window = FindWindowW(wide("RustgramMain").as_ptr(), std::ptr::null());
            if !closing && !window.is_null() {
                let how = if IsIconic(window) != 0 {
                    SW_RESTORE
                } else {
                    SW_SHOW
                };
                ShowWindow(window, how);
                SetForegroundWindow(window);
                return false;
            }
        }
    }
    false
}
#[cfg(not(windows))]
pub fn first_copy(_: bool) -> bool {
    true
}
#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
// Windows shows notifications only of the programs it knows by name.
#[cfg(windows)]
pub fn introduce(dir: &std::path::Path) {
    use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    let icon = dir.join("notification.png");
    let picture = include_bytes!("../icons/toast.png");
    if std::fs::read(&icon).ok().as_deref() != Some(picture) {
        let _ = std::fs::create_dir_all(dir);
        let _ = std::fs::write(&icon, picture);
    }
    let key = wide("Software\\Classes\\AppUserModelId\\dev.rustgram.desktop");
    for (name, value) in [("DisplayName", NAME), ("IconUri", &icon.to_string_lossy())] {
        let value = wide(value);
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                wide(name).as_ptr(),
                REG_SZ,
                value.as_ptr().cast(),
                (value.len() * 2) as u32,
            );
        }
    }
}
#[cfg(not(windows))]
pub fn introduce(_: &std::path::Path) {}

// Shows a photo or a video of the open chat in its own window.
#[tauri::command]
pub async fn viewer(app: AppHandle, key: String) -> Result<(), ()> {
    if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(());
    }
    if let Some(w) = app.get_webview_window("viewer") {
        w.eval(format!(
            "window.dispatchEvent(new CustomEvent('view',{{detail:'{key}'}}))"
        ))
        .map_err(|_| ())?;
        let _ = w.unminimize();
        return w.set_focus().map_err(|_| ());
    }
    WebviewWindowBuilder::new(
        &app,
        "viewer",
        WebviewUrl::App(format!("index.html#view={key}").into()),
    )
    .title("Просмотр")
    .inner_size(1000.0, 720.0)
    .min_inner_size(360.0, 300.0)
    // No white flash before the page is ready.
    .background_color(tauri::window::Color(11, 13, 16, 255))
    .theme(Some(tauri::Theme::Dark))
    .enable_clipboard_access()
    .center()
    .build()
    .map(|_| ())
    .map_err(|_| ())
}
#[tauri::command]
pub async fn close_viewer(window: WebviewWindow) -> Result<(), ()> {
    if window.label() != "viewer" {
        return Err(());
    }
    window.close().map_err(|_| ())
}

// An incoming call brings the window to the front.
#[tauri::command]
pub async fn summon(app: AppHandle) -> Result<(), ()> {
    let w = app.get_webview_window("main").ok_or(())?;
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
    w.set_focus().map_err(|_| ())
}

pub const NAME: &str = "Поцанский Телеграм";

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
// The icon near the clock is there while the program works. Closing the window only hides
// it, as in Telegram, and messages keep coming.
pub fn tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::{
        menu::{Menu, MenuItem},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    };
    let open = MenuItem::with_id(app, "open", "Открыть", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "exit", "Выйти", true, None::<&str>)?;
    let mut icon = TrayIconBuilder::with_id("main")
        .tooltip(NAME)
        .menu(&Menu::with_items(app, &[&open, &exit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "exit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle())
            }
        });
    if let Some(image) = app.default_window_icon() {
        icon = icon.icon(image.clone());
    }
    icon.build(app).map(|_| ())
}

fn wallpaper_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_local_data_dir().ok()?.join("wallpaper"))
}
pub fn wallpaper_path(app: &AppHandle) -> Option<PathBuf> {
    wallpaper_file(app).filter(|p| p.is_file())
}
// The picture is copied to the profile, Telegram never receives it.
#[tauri::command]
pub async fn wallpaper(app: AppHandle) -> Result<bool, ()> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Картинка", &["jpg", "jpeg", "png", "webp"])
            .pick_file()
        else {
            return Ok(false);
        };
        let target = wallpaper_file(&app).ok_or(())?;
        copy_picture(&path, &target)?;
        Ok(true)
    })
    .await
    .map_err(|_| ())?
}
fn copy_picture(path: &std::path::Path, target: &std::path::Path) -> Result<(), ()> {
    let size = path.metadata().map_err(|_| ())?.len();
    let head = imagesize::size(path).map_err(|_| ())?;
    if size > 15 * 1024 * 1024 || head.width == 0 || head.height == 0 {
        return Err(());
    }
    std::fs::copy(path, target).map(|_| ()).map_err(|_| ())
}

#[test]
fn wallpaper_accepts_only_pictures() {
    let dir = tempfile::tempdir().unwrap();
    let target = dir.path().join("wallpaper");
    let fake = dir.path().join("fake.png");
    std::fs::write(&fake, b"not a picture").unwrap();
    assert!(copy_picture(&fake, &target).is_err() && !target.exists());
    use base64::{engine::general_purpose::STANDARD, Engine};
    let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=").unwrap();
    std::fs::write(&fake, png).unwrap();
    assert!(copy_picture(&fake, &target).is_ok() && target.exists());
}
