use crate::words::say;
use crate::{
    accounts::{Hub, Mine, Service},
    guard, handed,
};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU32, Ordering},
        OnceLock,
    },
};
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
    let window = WebviewWindowBuilder::from_config(app, &config)?
        .title(NAME)
        .data_directory(profile(app)?)
        .initialization_script(crate::words::script())
        .enable_clipboard_access()
        .on_navigation(stays)
        .on_new_window(elsewhere)
        // It goes to its place first.
        .visible(false)
        .build()?;
    dress(&window);
    crate::seat::restore(&window, &profile(app)?);
    handed::listen(&window);
    Ok(())
}

// A link leaves for the browser of the system. Without an answer of ours the window drops
// it in silence, so every window that shows the page has both of these.
pub fn elsewhere(
    url: tauri::Url,
    _: tauri::webview::NewWindowFeatures,
) -> tauri::webview::NewWindowResponse<tauri::Wry> {
    browse(&url);
    tauri::webview::NewWindowResponse::Deny
}
// The page itself never goes anywhere: a link without a window of its own would put a site
// in the place of the program.
pub fn stays(url: &tauri::Url) -> bool {
    let own = !outside(url);
    if !own {
        browse(url);
    }
    own
}
fn outside(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && !url
            .host_str()
            .is_some_and(|h| h == "localhost" || h.ends_with(".localhost") || h == "127.0.0.1")
}
#[cfg(windows)]
fn browse(url: &tauri::Url) {
    // Only addresses of sites: the system would start a program for anything else.
    if !outside(url) {
        return;
    }
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain([0]).collect() };
    let url = wide(url.as_str());
    // The browser may take seconds to start, the window does not wait for it.
    std::thread::spawn(move || {
        use windows::Win32::System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
        };
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let done = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                wide("open").as_ptr(),
                url.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if done as usize <= 32 {
            tracing::warn!("Could not open a link in the browser");
        }
        if com.is_ok() {
            unsafe { CoUninitialize() };
        }
    });
}
#[cfg(not(windows))]
fn browse(_: &tauri::Url) {}

// Where everything of the user lies, the browser of the window included. A profile from
// before 0.8.0 stays in its folder: TDLib remembers whole paths of what was downloaded, in
// another place all of it would be lost.
const FORMER: &str = "dev.rustgram.desktop";
pub fn profile(app: &AppHandle) -> tauri::Result<PathBuf> {
    static PLACE: OnceLock<PathBuf> = OnceLock::new();
    if let Some(place) = PLACE.get() {
        return Ok(place.clone());
    }
    let own = app.path().app_local_data_dir()?;
    let place = match option_env!("APP_COPY") {
        None if cfg!(windows) => settled(own),
        _ => own,
    };
    Ok(PLACE.get_or_init(|| place).clone())
}
fn settled(own: PathBuf) -> PathBuf {
    let former = own.with_file_name(FORMER);
    // Whoever has begun with the new folder does not leave it when the old one appears.
    if !own.join("session.dpapi").is_file() && former.is_dir() {
        former
    } else {
        own
    }
}

fn dress(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        crate::icon::dress(
            &window.as_ref().window(),
            window.scale_factor().unwrap_or(1.0),
        );
        let own = window.clone();
        // Only the thread of a window may listen to what Windows tells it.
        let _ = window.run_on_main_thread(move || {
            if let Ok(hwnd) = own.hwnd() {
                unsafe {
                    windows_sys::Win32::UI::Shell::SetWindowSubclass(hwnd.0 as _, Some(hush), 1, 0)
                };
            }
        });
    }
    #[cfg(not(windows))]
    let _ = window;
}
// Alt alone asks a window for its menu. There is none here, but Windows then waits for one of
// its letters, and the next one that was typed made the sound of an error. It happened after
// Alt+Shift, with which many change the language.
#[cfg(windows)]
unsafe extern "system" fn hush(
    hwnd: windows_sys::Win32::Foundation::HWND,
    message: u32,
    what: usize,
    more: isize,
    _: usize,
    _: usize,
) -> isize {
    use windows_sys::Win32::UI::{Shell::DefSubclassProc, WindowsAndMessaging as w};
    // Alt with the space opens the menu with which a window is moved and closed, that one stays.
    const SPACE: isize = 0x20;
    match message {
        w::WM_SYSCOMMAND if what as u32 & 0xfff0 == w::SC_KEYMENU && more != SPACE => 0,
        w::WM_MENUCHAR => (w::MNC_CLOSE as isize) << 16,
        _ => DefSubclassProc(hwnd, message, what, more),
    }
}

// A build for a check may have another name, together with another identifier in TAURI_CONFIG.
// Then it runs beside the real program and never stands in its place. The copies of the
// program find each other by this name, those from before 0.8.0 as well, so it stays.
#[cfg(windows)]
const COPY: &str = match option_env!("APP_COPY") {
    Some(name) => name,
    None => "dev.rustgram.desktop",
};
// "Potsangram.exe --exit" ends the program that is running, as its own menu would.
// It is for the build and for tests: nothing has to be killed half-way.
const EXIT: &str = "--exit";
#[cfg(windows)]
pub fn asked_to_exit() -> bool {
    use windows_sys::Win32::System::Threading::{OpenEventW, SetEvent, EVENT_MODIFY_STATE};
    if std::env::args().nth(1).as_deref() != Some(EXIT) {
        return false;
    }
    unsafe {
        let event = OpenEventW(
            EVENT_MODIFY_STATE,
            0,
            wide(&format!("Local\\{COPY}.exit")).as_ptr(),
        );
        if !event.is_null() {
            SetEvent(event);
        }
    }
    true
}
#[cfg(windows)]
pub fn listen_for_exit(app: AppHandle) {
    use windows_sys::Win32::{
        Foundation::WAIT_OBJECT_0,
        System::Threading::{CreateEventW, WaitForSingleObject, INFINITE},
    };
    std::thread::spawn(move || unsafe {
        let event = CreateEventW(
            std::ptr::null(),
            0,
            0,
            wide(&format!("Local\\{COPY}.exit")).as_ptr(),
        );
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
        let name = wide(&format!("Local\\{COPY}"));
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
            // An earlier version may be the one that is running.
            let window = ["PotsangramMain", "RustgramMain"]
                .map(|class| FindWindowW(wide(class).as_ptr(), std::ptr::null()))
                .into_iter()
                .find(|w| !w.is_null())
                .unwrap_or(std::ptr::null_mut());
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
// A page with nothing behind it, known before the first drawing, so that nothing dark flashes.
// It runs before the page has its first element, and must not stumble over that.
pub const CLEAR: &str = "new MutationObserver((_,o)=>{const r=document.documentElement;\
    if(r){r.dataset.view='';o.disconnect()}}).observe(document,{childList:true});\
    if(document.documentElement)document.documentElement.dataset.view='';";
// The window of a photo takes half a second to start, so it is built beforehand and waits
// unseen. What it has to show is kept here for a page that is still starting, only in memory.
#[derive(Clone, serde::Serialize)]
pub struct Given {
    key: String,
    album: serde_json::Value,
    turn: u32,
    full: bool,
}
static GIVEN: std::sync::Mutex<Option<Given>> = std::sync::Mutex::new(None);
static TURN: AtomicU32 = AtomicU32::new(0);
static OWNER: AtomicU32 = AtomicU32::new(u32::MAX);
// Showing and hiding do not mix, whichever comes first.
static SHOWING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static BUILDING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

// The page comes and goes by itself: Windows would move an empty frame on top of that.
fn still(window: &WebviewWindow) {
    #[cfg(windows)]
    if let Ok(to) = window.hwnd() {
        use windows::Win32::{Foundation::HWND, Graphics::Dwm};
        let on = 1i32;
        unsafe {
            let _ = Dwm::DwmSetWindowAttribute(
                HWND(to.0 as _),
                Dwm::DWMWA_TRANSITIONS_FORCEDISABLED,
                &on as *const i32 as _,
                4,
            );
        }
    }
    #[cfg(not(windows))]
    let _ = window;
}
async fn viewer_window(app: &AppHandle, slot: u32) -> Result<WebviewWindow, ()> {
    let _one = BUILDING.lock().await;
    if let Some(w) = app.get_webview_window("viewer") {
        // The window asks for more of the same account, whichever is shown in the main one.
        if OWNER.load(Ordering::Relaxed) == slot {
            return Ok(w);
        }
        let _ = w.destroy();
    }
    for _ in 0..50 {
        if app.get_webview_window("viewer").is_none() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    DOCKED.lock().unwrap().take();
    // What the last one was given may be of another account, this one would open it unseen.
    GIVEN.lock().unwrap().take();
    let page = format!("index.html#view={}&account={slot}", "0".repeat(32));
    let window = WebviewWindowBuilder::new(app, "viewer", WebviewUrl::App(page.into()))
        .data_directory(profile(app).map_err(|_| ())?)
        // Only the taskbar shows it: the window has no frame, everything is drawn by the page.
        .title(NAME)
        .decorations(false)
        .shadow(false)
        .transparent(true)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .initialization_script(crate::words::script() + CLEAR)
        .inner_size(1000.0, 720.0)
        .min_inner_size(SMALLEST.width, SMALLEST.height)
        .theme(Some(tauri::Theme::Dark))
        .on_navigation(stays)
        .on_new_window(elsewhere)
        .enable_clipboard_access()
        .focused(false)
        .visible(false)
        .build()
        .map_err(|_| ())?;
    dress(&window);
    still(&window);
    OWNER.store(slot, Ordering::Relaxed);
    Ok(window)
}
// Whether it really covers its screen. The window only remembers what it was told last.
fn fills(window: &WebviewWindow) -> tauri::Result<bool> {
    let (at, size) = (window.outer_position()?, window.outer_size()?);
    Ok(window
        .current_monitor()?
        .is_some_and(|m| *m.position() == at && *m.size() == size))
}
fn cover(window: &WebviewWindow, full: bool) -> tauri::Result<()> {
    if full && window.is_fullscreen()? && !fills(window)? {
        window.set_fullscreen(false)?;
    }
    window.set_fullscreen(full)
}
// Over the whole screen where the program is, or large in the middle of it, as was chosen.
fn seat(app: &AppHandle, window: &WebviewWindow, full: bool) -> tauri::Result<()> {
    let screen = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten());
    // The window is not closed between two photos, so it may still cover the screen. Given
    // another size then it would be small and believe that it is not.
    if window.is_fullscreen()? {
        let here = window.current_monitor()?.map(|m| *m.position());
        let same = screen.as_ref().is_none_or(|m| Some(*m.position()) == here);
        if full && same && fills(window)? {
            return Ok(());
        }
        window.set_fullscreen(false)?;
    }
    if let Some(m) = screen {
        let (size, at) = (m.size(), m.position());
        let (w, h) = (size.width * 4 / 5, size.height * 41 / 50);
        window.set_position(tauri::PhysicalPosition::new(
            at.x + (size.width - w) as i32 / 2,
            at.y + (size.height - h) as i32 / 2,
        ))?;
        window.set_size(tauri::PhysicalSize::new(w, h))?;
    }
    if full {
        window.set_fullscreen(true)?;
    }
    Ok(())
}
#[tauri::command]
pub async fn ready_viewer(app: AppHandle, service: Mine) -> Result<(), ()> {
    viewer_window(&app, service.slot).await.map(|_| ())
}
// What is to be shown, for a page that was not there when it was told.
#[tauri::command]
pub fn viewer_album(window: WebviewWindow) -> Option<Given> {
    (window.label() == "viewer")
        .then(|| GIVEN.lock().unwrap().clone())
        .flatten()
}
// Shows a photo or a video of the open chat in its own window.
#[tauri::command]
pub async fn viewer(
    app: AppHandle,
    service: Mine,
    key: String,
    // What the page shows beside it. It only passes through: nothing of it is written down.
    album: serde_json::Value,
    full: bool,
    secret: bool,
) -> Result<(), ()> {
    if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(());
    }
    let w = viewer_window(&app, service.slot).await?;
    let _one = SHOWING.lock().await;
    // What its author does not let others save is not seen on screenshots either.
    guard::picture(&w, &key, secret)?;
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    let text = album.to_string();
    let _ = undock(&w);
    // A window that is on the screen keeps its size, and its button has to know which one.
    let seen = w.is_visible().unwrap_or(false);
    let full = if seen {
        w.is_fullscreen().unwrap_or(full)
    } else {
        full
    };
    *GIVEN.lock().unwrap() = Some(Given {
        key: key.clone(),
        album,
        turn,
        full,
    });
    w.eval(format!(
        "window.album={text};window.turn={turn};window.full={full};window.dispatchEvent(new CustomEvent('view',{{detail:'{key}'}}))"
    ))
    .map_err(|_| ())?;
    if seen {
        let _ = w.unminimize();
    } else {
        let _ = seat(&app, &w, full);
        w.show().map_err(|_| ())?;
    }
    w.set_focus().map_err(|_| ())
}
fn put_away(window: &WebviewWindow) {
    let here = window.is_focused().unwrap_or(false);
    let _ = window.hide();
    let _ = undock(window);
    GIVEN.lock().unwrap().take();
    // Whoever has closed a photo is back in the chat, not in the program behind it.
    let main = window.app_handle().get_webview_window("main");
    if let Some(main) = main.filter(|m| here && m.is_visible().unwrap_or(false)) {
        if !main.is_minimized().unwrap_or(true) {
            let _ = main.set_focus();
        }
    }
}
// Alt+F4 and the like: the window stays for the next photo, what it plays does not.
pub fn viewer_closes(window: &tauri::Window) {
    let Some(w) = window.app_handle().get_webview_window("viewer") else {
        return;
    };
    let turn = TURN.load(Ordering::Relaxed);
    tauri::async_runtime::spawn(async move {
        let _one = SHOWING.lock().await;
        if turn == TURN.load(Ordering::Relaxed) {
            let _ = w.eval("window.dispatchEvent(new Event('viewend'))");
            put_away(&w)
        }
    });
}
// The page says which size it wants, so that one press is always enough.
#[tauri::command]
pub async fn expand_viewer(window: WebviewWindow, full: bool) -> Result<(), ()> {
    if window.label() != "viewer" {
        return Err(());
    }
    cover(&window, full).map_err(|_| ())
}
// Whose photos the window shows.
pub fn shows(slot: u32) -> bool {
    OWNER.load(Ordering::Relaxed) == slot
}
// The page draws the bar of the main window itself, see Frame.tsx. The button has to know
// what it would do now.
#[tauri::command]
pub async fn whole(window: WebviewWindow) -> bool {
    window.is_maximized().unwrap_or(false)
}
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
pub async fn close_viewer(window: WebviewWindow, turn: Option<u32>) -> Result<bool, ()> {
    if window.label() != "viewer" {
        return Err(());
    }
    let _one = SHOWING.lock().await;
    // Another photo was opened while the last one was going away.
    if turn.is_some_and(|t| t != TURN.load(Ordering::Relaxed)) {
        return Ok(false);
    }
    put_away(&window);
    Ok(true)
}

// An incoming call brings the window to the front. So do files that were let go over it:
// Windows leaves the folder they came from in front, and the hand is here already, so the
// button in the taskbar has nothing to call for.
#[tauri::command]
pub async fn summon(app: AppHandle, here: Option<bool>) -> Result<(), ()> {
    let w = app.get_webview_window("main").ok_or(())?;
    let _ = w.unminimize();
    let _ = w.show();
    if here != Some(true) {
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
    w.set_focus().map_err(|_| ())
}

// "Potsangram", or the name in local/name.txt, see build.rs.
pub const NAME: &str = env!("APP_NAME");

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
// Tells the page about something that was done past it. Only fixed words come here.
#[cfg(windows)]
pub fn tell(app: &AppHandle, what: &'static str, word: &'static str) {
    if let Some(w) = app.get_webview_window("main") {
        let detail = serde_json::json!(word);
        let _ = w.eval(format!(
            "window.dispatchEvent(new CustomEvent('{what}',{{detail:{detail}}}))"
        ));
    }
}
// The icon near the clock is there while the program works. Closing the window only hides
// it, as in Telegram, and messages keep coming.
pub fn tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let mut icon = TrayIconBuilder::with_id("main")
        .tooltip(NAME)
        .on_tray_icon_event(|tray, event| {
            #[cfg(windows)]
            if let TrayIconEvent::Enter { .. } = event {
                crate::traymenu::near(tray.app_handle());
            }
            let TrayIconEvent::Click {
                button,
                button_state: MouseButtonState::Up,
                rect: _place,
                ..
            } = event
            else {
                return;
            };
            match button {
                MouseButton::Left => show(tray.app_handle()),
                #[cfg(windows)]
                MouseButton::Right => {
                    let at = _place.position.to_physical::<i32>(1.0);
                    let size = _place.size.to_physical::<i32>(1.0);
                    crate::traymenu::open(
                        tray.app_handle(),
                        windows::Win32::Foundation::RECT {
                            left: at.x,
                            top: at.y,
                            right: at.x + size.width,
                            bottom: at.y + size.height,
                        },
                    )
                }
                _ => {}
            }
        });
    // On Windows the program draws the menu itself, see traymenu.rs.
    #[cfg(not(windows))]
    {
        use tauri::menu::{Menu, MenuItem};
        let open = MenuItem::with_id(app, "open", say("Открыть Поцанграмм"), true, None::<&str>)?;
        let exit = MenuItem::with_id(app, "exit", say("Выйти из Поцанграмма"), true, None::<&str>)?;
        icon = icon
            .menu(&Menu::with_items(app, &[&open, &exit])?)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => show(app),
                "exit" => app.exit(0),
                _ => {}
            });
    }
    #[cfg(windows)]
    let sharp = crate::icon::tray(app);
    #[cfg(not(windows))]
    let sharp = None;
    if let Some(image) = sharp.or_else(|| app.default_window_icon().cloned()) {
        icon = icon.icon(image);
    }
    icon.build(app).map(|_| ())
}

// While the window is minimized or hidden the page needs no caches of its own. The browser
// inside is told so, and told again when the window is back. The program goes on working.
pub fn thrift(window: &tauri::Window, event: &tauri::WindowEvent) {
    use std::sync::atomic::AtomicBool;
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
            .try_state::<Hub>()
            .is_none_or(|h| h.all().iter().any(|s| s.inbox.borrow().calling()));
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

pub fn wallpaper_path(account: &Service) -> Option<PathBuf> {
    Some(account.dir.join("wallpaper")).filter(|p| p.is_file())
}
// The picture is copied to the profile, Telegram never receives it.
#[tauri::command]
pub async fn wallpaper(service: Mine) -> Result<bool, ()> {
    let target = service.dir.join("wallpaper");
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter(say("Картинка"), &["jpg", "jpeg", "png", "webp"])
            .pick_file()
        else {
            return Ok(false);
        };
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
fn links_go_to_the_browser_and_the_page_stays() {
    let url = |s: &str| tauri::Url::parse(s).unwrap();
    for own in [
        "http://tauri.localhost/index.html",
        "https://tauri.localhost/",
        "tauri://localhost/",
        "http://localhost:1420/",
        "about:blank",
    ] {
        assert!(!outside(&url(own)), "{own}");
    }
    for site in [
        "https://example.org/a?b=c",
        "http://example.org",
        "https://localhost.example.org",
    ] {
        assert!(outside(&url(site)), "{site}");
    }
    // Nothing that the system would run instead of showing.
    for other in [
        "file:///C:/a.exe",
        "ms-settings:display",
        "mailto:a@example.org",
        "javascript:1",
    ] {
        assert!(!outside(&url(other)), "{other}");
    }
    // Every window says what happens to its links, a forgotten one loses them in silence.
    for (name, code) in [
        ("desktop", include_str!("desktop.rs")),
        ("alerts", include_str!("alerts.rs")),
        ("pay", include_str!("pay.rs")),
    ] {
        let code = code.split("#[test]").next().unwrap();
        let made = code.matches("WebviewWindowBuilder::new(").count()
            + code.matches("WebviewWindowBuilder::from_config(").count();
        assert!(made > 0, "{name}");
        assert_eq!(made, code.matches(".on_new_window(").count(), "{name}");
    }
}
#[test]
fn an_earlier_profile_stays_where_it_is() {
    let dir = tempfile::tempdir().unwrap();
    let own = dir.path().join("dev.potsangram.desktop");
    let former = dir.path().join(FORMER);
    let begin = |at: &PathBuf| {
        std::fs::create_dir_all(at).unwrap();
        std::fs::write(at.join("session.dpapi"), b"x").unwrap();
    };
    // Nobody has been here: the new name. Whoever was here before stays with the old one.
    assert_eq!(settled(own.clone()), own);
    begin(&former);
    assert_eq!(settled(own.clone()), former);
    // An empty folder is not a profile.
    std::fs::create_dir(&own).unwrap();
    assert_eq!(settled(own.clone()), former);
    begin(&own);
    assert_eq!(settled(own.clone()), own);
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
