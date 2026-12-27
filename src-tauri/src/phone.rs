// What the iPhone version needs from the system. The window, its icon and the viewer of the
// computer are in desktop.rs; here there is one screen, and photos open inside the page.
use base64::{engine::general_purpose::STANDARD, Engine};
use objc2::{msg_send, rc::Retained, MainThreadMarker, MainThreadOnly};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString, NSURL};
use objc2_ui_kit::{
    UIActivityViewController, UIApplication, UIImpactFeedbackGenerator, UIImpactFeedbackStyle,
    UIStatusBarStyle, UIView, UIViewController,
};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

pub fn main_window(app: &AppHandle) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or(tauri::Error::WindowNotFound)?;
    let window = WebviewWindowBuilder::from_config(app, &config)?
        // No bar with arrows above the keyboard.
        .with_input_accessory_view_builder(|_| None);
    // Only in the simulator: a script walks through the invented chats, see tests/ios.
    #[cfg(target_abi = "sim")]
    let window = window.initialization_script(
        std::env::var("WALK")
            .and_then(|path| {
                std::fs::read_to_string(path).map_err(|_| std::env::VarError::NotPresent)
            })
            .unwrap_or_default(),
    );
    let window = window.build()?;
    window.with_webview(|view| unsafe {
        let page = &*view.inner().cast::<UIView>();
        let scroll: Retained<objc2::runtime::AnyObject> = msg_send![page, scrollView];
        // The page has its own lists and keeps away from the notch by itself.
        const NEVER: isize = 2;
        let _: () = msg_send![&scroll, setScrollEnabled: false];
        let _: () = msg_send![&scroll, setContentInsetAdjustmentBehavior: NEVER];
    })
}
// The session must not leave the phone in a backup, it is useless without the key anyway.
pub fn stay_here(dir: &Path) {
    let _ = std::fs::create_dir_all(dir);
    let Some(path) = dir.to_str() else { return };
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let key = NSString::from_str("NSURLIsExcludedFromBackupKey");
    let yes = NSNumber::new_bool(true);
    let _ = unsafe { url.setResourceValue_forKey_error(Some(&yes), &key) };
}

fn on_main(app: &AppHandle, run: impl FnOnce(MainThreadMarker) + Send + 'static) {
    let _ = app.run_on_main_thread(move || {
        if let Some(mtm) = MainThreadMarker::new() {
            run(mtm)
        }
    });
}
// The sheet of the system: save to photos or files, send to another program.
pub fn share(app: &AppHandle, path: PathBuf) -> Result<(), ()> {
    let window = app.get_webview_window("main").ok_or(())?;
    window
        .with_webview(move |view| unsafe {
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            let Some(path) = path.to_str() else { return };
            let url = NSURL::fileURLWithPath(&NSString::from_str(path));
            let items = NSArray::from_slice(&[url.as_ref()]);
            let sheet = UIActivityViewController::initWithActivityItems_applicationActivities(
                UIActivityViewController::alloc(mtm),
                &items,
                None,
            );
            let page = &*view.inner().cast::<UIView>();
            let owner = &*view.view_controller().cast::<UIViewController>();
            // The iPad shows it as a balloon that has to point at something.
            let balloon: Option<Retained<objc2::runtime::AnyObject>> =
                msg_send![&sheet, popoverPresentationController];
            if let Some(balloon) = balloon {
                let _: () = msg_send![&balloon, setSourceView: page];
            }
            owner.presentViewController_animated_completion(&sheet, true, None);
        })
        .map_err(|_| ())
}
// Links of messages, and of AltStore for an update.
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> Result<(), ()> {
    let known = [
        "https://",
        "http://",
        "mailto:",
        "tel:",
        "altstore://",
        "sidestore://",
    ];
    if !known.iter().any(|k| url.starts_with(k)) {
        return Err(());
    }
    on_main(&app, move |mtm| {
        if let Some(url) = NSURL::URLWithString(&NSString::from_str(&url)) {
            unsafe {
                UIApplication::sharedApplication(mtm).openURL_options_completionHandler(
                    &url,
                    &NSDictionary::new(),
                    None,
                )
            }
        }
    });
    Ok(())
}
// A light tap under the finger, as everywhere on the iPhone.
#[tauri::command]
pub async fn tap(app: AppHandle) {
    on_main(&app, |mtm| {
        #[allow(deprecated)]
        let motor = UIImpactFeedbackGenerator::initWithStyle(
            UIImpactFeedbackGenerator::alloc(mtm),
            UIImpactFeedbackStyle::Light,
        );
        motor.impactOccurred();
    });
}
// The clock and the battery are dark on a light theme.
#[tauri::command]
pub async fn status_bar(app: AppHandle, light: bool) {
    on_main(&app, move |mtm| {
        let style = if light {
            UIStatusBarStyle::DarkContent
        } else {
            UIStatusBarStyle::LightContent
        };
        #[allow(deprecated)]
        UIApplication::sharedApplication(mtm).setStatusBarStyle_animated(style, true);
    });
}
#[tauri::command]
pub async fn summon() {}

fn wallpaper_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_local_data_dir().ok()?.join("wallpaper"))
}
pub fn wallpaper_path(app: &AppHandle) -> Option<PathBuf> {
    wallpaper_file(app).filter(|p| p.is_file())
}
// The picture comes from the page: the system itself shows the photos there.
#[tauri::command]
pub async fn wallpaper(window: WebviewWindow, data: String) -> Result<bool, ()> {
    let target = wallpaper_file(window.app_handle()).ok_or(())?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = STANDARD.decode(data).map_err(|_| ())?;
        let size = imagesize::blob_size(&bytes).map_err(|_| ())?;
        if bytes.len() > 15 * 1024 * 1024 || size.width == 0 || size.height == 0 {
            return Err(());
        }
        std::fs::write(target, bytes).map_err(|_| ())?;
        Ok(true)
    })
    .await
    .map_err(|_| ())?
}
