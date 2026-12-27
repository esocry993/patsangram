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
        .title(NAME)
        .enable_clipboard_access()
        .build()?;
    Ok(())
}

// "Rustgram.exe --exit" ends the program that is running, as its own menu would.
// It is for the build and for tests: nothing has to be killed half-way.
const EXIT: &str = "--exit";
#[cfg(windows)]
pub fn asked_to_exit() -> bool {
    use windows_sys::Win32::System::Threading::{OpenEventW, SetEvent, EVENT_MODIFY_STATE};
    if std::env::args().nth(1).as_deref() != Some(EXIT) {
        return false;
    }
    unsafe {
        let event = OpenEventW(EVENT_MODIFY_STATE, 0, wide(EXIT_EVENT).as_ptr());
        if !event.is_null() {
            SetEvent(event);
        }
    }
    true
}
#[cfg(windows)]
const EXIT_EVENT: &str = "Local\\dev.rustgram.desktop.exit";
#[cfg(windows)]
pub fn listen_for_exit(app: AppHandle) {
    use windows_sys::Win32::{
        Foundation::WAIT_OBJECT_0,
        System::Threading::{CreateEventW, WaitForSingleObject, INFINITE},
    };
    std::thread::spawn(move || unsafe {
        let event = CreateEventW(std::ptr::null(), 0, 0, wide(EXIT_EVENT).as_ptr());
        if !event.is_null() && WaitForSingleObject(event, INFINITE) == WAIT_OBJECT_0 {
            app.exit(0)
        }
    });
}
#[cfg(not(windows))]
pub fn asked_to_exit() -> bool {
    std::env::args().nth(1).as_deref() == Some(EXIT)
}
#[cfg(not(windows))]
pub fn listen_for_exit(_: AppHandle) {}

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
pub async fn viewer(app: AppHandle, key: String, full: bool, secret: bool) -> Result<(), ()> {
    if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(());
    }
    if let Some(w) = app.get_webview_window("viewer") {
        let _ = w.set_content_protected(secret);
        let _ = undock(&w);
        w.eval(format!(
            "window.dispatchEvent(new CustomEvent('view',{{detail:'{key}'}}))"
        ))
        .map_err(|_| ())?;
        let _ = w.unminimize();
        return w.set_focus().map_err(|_| ());
    }
    DOCKED.lock().unwrap().take();
    let window = WebviewWindowBuilder::new(
        &app,
        "viewer",
        WebviewUrl::App(format!("index.html#view={key}").into()),
    )
    // Only the taskbar shows it: the window has no frame, everything is drawn by the page.
    .title(NAME)
    .decorations(false)
    .shadow(false)
    .transparent(true)
    .background_color(tauri::window::Color(0, 0, 0, 0))
    // Known before the first drawing, so that nothing dark flashes.
    .initialization_script("document.documentElement.dataset.view = ''")
    .min_inner_size(SMALLEST.width, SMALLEST.height)
    .theme(Some(tauri::Theme::Dark))
    .enable_clipboard_access();
    // Large, in the middle of the screen where the program is.
    let screen = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten());
    match screen {
        Some(m) => {
            let size = m.size().to_logical::<f64>(m.scale_factor());
            let at = m.position().to_logical::<f64>(m.scale_factor());
            let (w, h) = (size.width * 0.8, size.height * 0.82);
            window.inner_size(w, h).position(
                at.x + (size.width - w) / 2.0,
                at.y + (size.height - h) / 2.0,
            )
        }
        None => window.inner_size(1000.0, 720.0).center(),
    }
    // As the last photo was left, see settings.ts.
    .fullscreen(full)
    // What its author does not let others save is not seen on screenshots either.
    .content_protected(secret)
    .build()
    .map(|_| ())
    .map_err(|_| ())
}
// Returns whether the window takes the whole screen now.
#[tauri::command]
pub async fn expand_viewer(window: WebviewWindow) -> Result<bool, ()> {
    if window.label() != "viewer" {
        return Err(());
    }
    let full = !window.is_fullscreen().map_err(|_| ())?;
    window.set_fullscreen(full).map_err(|_| ())?;
    Ok(full)
}
// The page draws the bar of the main window itself, see Frame.tsx.
#[tauri::command]
pub async fn frame(window: WebviewWindow, act: String) -> Result<(), ()> {
    if window.label() != "main" {
        return Err(());
    }
    match act.as_str() {
        "drag" => window.start_dragging(),
        "hide" => window.minimize(),
        "close" => window.close(),
        "size" if window.is_maximized().unwrap_or(false) => window.unmaximize(),
        "size" => window.maximize(),
        _ => return Err(()),
    }
    .map_err(|_| ())
}
// Without a frame the window is moved by the place around the picture.
#[tauri::command]
pub async fn drag_viewer(window: WebviewWindow) -> Result<(), ()> {
    if window.label() != "viewer" || window.is_fullscreen().unwrap_or(true) {
        return Err(());
    }
    window.start_dragging().map_err(|_| ())
}
// Where the window was before its video went into the corner.
struct Place {
    at: tauri::PhysicalPosition<i32>,
    size: tauri::PhysicalSize<u32>,
    full: bool,
}
static DOCKED: std::sync::Mutex<Option<Place>> = std::sync::Mutex::new(None);
const SMALLEST: tauri::LogicalSize<f64> = tauri::LogicalSize::new(360.0, 300.0);

fn dock(window: &WebviewWindow, size: (f64, f64)) -> tauri::Result<()> {
    let full = window.is_fullscreen()?;
    let screen = window
        .current_monitor()?
        .ok_or(tauri::Error::WindowNotFound)?;
    if full {
        window.set_fullscreen(false)?;
    }
    let place = Place {
        at: window.outer_position()?,
        size: window.inner_size()?,
        full,
    };
    DOCKED.lock().unwrap().get_or_insert(place);
    let k = screen.scale_factor();
    let work = screen.work_area();
    let (w, h) = ((size.0 * k) as u32, (size.1 * k) as u32);
    let gap = (18.0 * k) as i32;
    window.set_min_size(None::<tauri::LogicalSize<f64>>)?;
    window.set_size(tauri::PhysicalSize::new(w, h))?;
    window.set_position(tauri::PhysicalPosition::new(
        work.position.x + work.size.width as i32 - w as i32 - gap,
        work.position.y + work.size.height as i32 - h as i32 - gap,
    ))?;
    window.set_always_on_top(true)
}
fn undock(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(place) = DOCKED.lock().unwrap().take() else {
        return Ok(());
    };
    window.set_always_on_top(false)?;
    window.set_position(place.at)?;
    window.set_size(place.size)?;
    window.set_min_size(Some(SMALLEST))?;
    if place.full {
        window.set_fullscreen(true)?;
    }
    Ok(())
}
// A video goes on in the corner of the screen, over all programs, or comes back from there.
#[tauri::command]
pub async fn dock_viewer(window: WebviewWindow, size: Option<(f64, f64)>) -> Result<(), ()> {
    if window.label() != "viewer" {
        return Err(());
    }
    match size {
        Some((w, h)) if (100.0..=800.0).contains(&w) && (100.0..=800.0).contains(&h) => {
            dock(&window, (w, h))
        }
        Some(_) => return Err(()),
        None => undock(&window),
    }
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

// "Поцанграм", or the name in local/name.txt, see build.rs.
pub const NAME: &str = env!("APP_NAME");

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

// While the window is minimized or hidden the page needs no caches of its own. The browser
// inside is told so, and told again when the window is back. The program goes on working.
pub fn thrift(window: &tauri::Window, event: &tauri::WindowEvent) {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use tauri::WindowEvent::{CloseRequested, Focused, Resized};
    static LOW: AtomicBool = AtomicBool::new(false);
    static TURN: AtomicU32 = AtomicU32::new(0);
    if window.label() != "main" || !matches!(event, CloseRequested { .. } | Focused(_) | Resized(_))
    {
        return;
    }
    let unseen =
        |w: &WebviewWindow| w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true);
    let Some(main) = window.app_handle().get_webview_window("main") else {
        return;
    };
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    if !unseen(&main) {
        if LOW.swap(false, Ordering::Relaxed) {
            memory(&main, false);
        }
        if matches!(event, Resized(_) | Focused(true)) {
            return;
        }
    }
    // A window that is back in a moment should not have to load anything again.
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        let calling = main
            .try_state::<crate::dispatcher::Service>()
            .is_none_or(|s| s.inbox.borrow().calling());
        if TURN.load(Ordering::Relaxed) == turn
            && !calling
            && unseen(&main)
            && !LOW.swap(true, Ordering::Relaxed)
        {
            memory(&main, true);
        }
    });
}
#[cfg(windows)]
fn memory(window: &WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    // An older WebView2 does not know this, then everything stays as it was.
    let _ = window.with_webview(move |view| unsafe {
        let _ = view
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_19>())
            .and_then(|core| core.SetMemoryUsageTargetLevel(level));
    });
}
#[cfg(not(windows))]
fn memory(_: &WebviewWindow, _: bool) {}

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
