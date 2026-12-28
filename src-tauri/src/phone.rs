// What the iPhone version needs from the system. The window, its icon and the viewer of the
// computer are in desktop.rs; here there is one screen, and photos open inside the page.
use crate::accounts::{Mine, Service};
use base64::{engine::general_purpose::STANDARD, Engine};
use block2::RcBlock;
use objc2::{
    msg_send,
    rc::{autoreleasepool, Retained},
    runtime::{AnyClass, AnyObject},
    sel, MainThreadMarker, MainThreadOnly,
};
use objc2_foundation::{
    NSArray, NSDictionary, NSNotification, NSNotificationCenter, NSNumber, NSRect, NSString, NSURL,
};
use objc2_ui_kit::{
    UIActivityViewController, UIApplication, UIImpactFeedbackGenerator, UIImpactFeedbackStyle,
    UIScreen, UIStatusBarStyle, UIView, UIViewController,
};
use std::{
    path::{Path, PathBuf},
    ptr::NonNull,
    sync::atomic::{AtomicBool, Ordering},
};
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
    let told = window.clone();
    window.with_webview(move |view| unsafe {
        let page = &*view.inner().cast::<UIView>();
        let scroll: Retained<AnyObject> = msg_send![page, scrollView];
        // The page has its own lists and keeps away from the notch by itself.
        const NEVER: isize = 2;
        let _: () = msg_send![&scroll, setScrollEnabled: false];
        let _: () = msg_send![&scroll, setContentInsetAdjustmentBehavior: NEVER];
        full_rate(page);
        keyboard(page, told.clone());
        come_back(told);
    })
}
// The model and the version of iOS, for the list of devices in Telegram.
pub fn device() -> (String, String) {
    unsafe extern "C" {
        fn sysctlbyname(
            name: *const std::ffi::c_char,
            old: *mut u8,
            size: *mut usize,
            new: *const u8,
            length: usize,
        ) -> i32;
    }
    let ask = |name: &std::ffi::CStr| {
        let mut text = [0u8; 64];
        let mut size = text.len();
        let answer = unsafe {
            sysctlbyname(
                name.as_ptr(),
                text.as_mut_ptr(),
                &mut size,
                std::ptr::null(),
                0,
            )
        };
        (answer == 0)
            .then(|| std::ffi::CStr::from_bytes_until_nul(&text).ok())
            .flatten()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let model = match ask(c"hw.machine").as_str() {
        "iPhone15,4" => "iPhone 15",
        "iPhone15,5" => "iPhone 15 Plus",
        "iPhone16,1" => "iPhone 15 Pro",
        "iPhone16,2" => "iPhone 15 Pro Max",
        "iPhone17,1" => "iPhone 16 Pro",
        "iPhone17,2" => "iPhone 16 Pro Max",
        "iPhone17,3" => "iPhone 16",
        "iPhone17,4" => "iPhone 16 Plus",
        "iPhone17,5" => "iPhone 16e",
        "iPhone18,1" => "iPhone 17 Pro",
        "iPhone18,2" => "iPhone 17 Pro Max",
        "iPhone18,3" => "iPhone 17",
        "iPhone18,4" => "iPhone Air",
        name if name.starts_with("iPad") => "iPad",
        _ => "iPhone",
    };
    // Telegram does not take an empty version.
    let version = Some(ask(c"kern.osproductversion")).filter(|v| !v.is_empty());
    (model.into(), version.unwrap_or_else(|| "iOS".into()))
}
#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {}
// Makes an MP4 of a video of the phone: H.264, turned the right way, as large as the recipe
// says, see film.rs. Waits until it is ready, so it is not for the main thread.
pub fn make_video(from: &Path, to: &Path, recipe: &str) -> bool {
    const COMPLETED: isize = 3;
    let (Some(from), Some(place)) = (from.to_str(), to.to_str()) else {
        return false;
    };
    let (Some(asset), Some(export)) = (
        AnyClass::get(c"AVURLAsset"),
        AnyClass::get(c"AVAssetExportSession"),
    ) else {
        return false;
    };
    // The system does not write over a file.
    let _ = std::fs::remove_file(to);
    let (done, wait) = std::sync::mpsc::channel();
    // This thread is not one of the system, nobody would clean up after it.
    autoreleasepool(|_| unsafe {
        let from = NSURL::fileURLWithPath(&NSString::from_str(from));
        let place = NSURL::fileURLWithPath(&NSString::from_str(place));
        let asset: Option<Retained<AnyObject>> = msg_send![asset, assetWithURL: &*from];
        let Some(asset) = asset else { return false };
        let name = NSString::from_str(recipe);
        let session: Option<Retained<AnyObject>> =
            msg_send![export, exportSessionWithAsset: &*asset, presetName: &*name];
        let Some(session) = session else { return false };
        let kind = NSString::from_str("public.mpeg-4");
        let kinds: Retained<NSArray<NSString>> = msg_send![&session, supportedFileTypes];
        if !kinds.containsObject(&kind) {
            return false;
        }
        let _: () = msg_send![&session, setOutputURL: &*place];
        let _: () = msg_send![&session, setOutputFileType: &*kind];
        // The table first: it can be watched while it is loaded.
        let _: () = msg_send![&session, setShouldOptimizeForNetworkUse: true];
        let ready = RcBlock::new(move || {
            let _ = done.send(());
        });
        let _: () = msg_send![&session, exportAsynchronouslyWithCompletionHandler: &*ready];
        if wait
            .recv_timeout(std::time::Duration::from_secs(1200))
            .is_err()
        {
            let _: () = msg_send![&session, cancelExport];
            return false;
        }
        let status: isize = msg_send![&session, status];
        status == COMPLETED && to.metadata().is_ok_and(|m| m.len() > 0)
    })
}
// While the program is hidden, iOS may take the memory of its page away and leave a blank one.
// It is loaded again at once, and when that has not worked in the background, on coming back.
static BLANK: AtomicBool = AtomicBool::new(false);
pub fn page_lost(page: &tauri::Webview) {
    BLANK.store(true, Ordering::Relaxed);
    let _ = page.reload();
}
unsafe fn come_back(window: WebviewWindow) {
    let back = RcBlock::new(move |_: NonNull<NSNotification>| {
        if BLANK.load(Ordering::Relaxed) {
            let _ = window.reload();
        }
    });
    watch("UIApplicationDidBecomeActiveNotification", &back);
}
// Needed as long as the program works, so nobody takes it back.
unsafe fn watch(name: &str, block: &block2::Block<dyn Fn(NonNull<NSNotification>)>) {
    let none: Option<&AnyObject> = None;
    let watcher: Retained<AnyObject> = msg_send![
        &NSNotificationCenter::defaultCenter(),
        addObserverForName: &*NSString::from_str(name),
        object: none,
        queue: none,
        usingBlock: block
    ];
    std::mem::forget(watcher);
}
// The page moves together with the keyboard, see keys.ts. WebKit would first cover the page
// and then jump, so it does not hear of the keyboard any more.
unsafe fn keyboard(page: &UIView, window: WebviewWindow) {
    let center = NSNotificationCenter::defaultCenter();
    for name in [
        "UIKeyboardWillShowNotification",
        "UIKeyboardDidShowNotification",
        "UIKeyboardWillHideNotification",
        "UIKeyboardDidHideNotification",
        "UIKeyboardWillChangeFrameNotification",
        "UIKeyboardDidChangeFrameNotification",
    ] {
        let name = NSString::from_str(name);
        let none: Option<&AnyObject> = None;
        let _: () = msg_send![&center, removeObserver: page, name: &*name, object: none];
    }
    let tell = RcBlock::new(move |note: NonNull<NSNotification>| {
        let note = note.as_ref();
        let info: Option<Retained<AnyObject>> = msg_send![note, userInfo];
        let Some(info) = info else { return };
        let value = |key: &str| -> Option<Retained<AnyObject>> {
            msg_send![&info, objectForKey: &*NSString::from_str(key)]
        };
        let (Some(frame), Some(time)) = (
            value("UIKeyboardFrameEndUserInfoKey"),
            value("UIKeyboardAnimationDurationUserInfoKey"),
        ) else {
            return;
        };
        let frame: NSRect = msg_send![&frame, CGRectValue];
        let seconds: f64 = msg_send![&time, doubleValue];
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        #[allow(deprecated)]
        let screen: NSRect = UIScreen::mainScreen(mtm).bounds();
        // The small one of the iPad lies over the page and moves nothing.
        let height = if frame.size.width < screen.size.width {
            0.0
        } else {
            (screen.size.height - frame.origin.y).max(0.0)
        };
        let _ = window.eval(format!(
            "dispatchEvent(new CustomEvent('keyboard',{{detail:{{height:{height},seconds:{seconds}}}}}))"
        ));
    });
    watch("UIKeyboardWillChangeFrameNotification", &tell);
}

// WebKit draws pages sixty times a second even on a screen that can do more. The switch is
// not public, so without it everything stays as it was.
unsafe fn full_rate(page: &UIView) {
    let config: Retained<AnyObject> = msg_send![page, configuration];
    let wishes: Retained<AnyObject> = msg_send![&config, preferences];
    let class = wishes.class();
    let (list, set) = (sel!(_features), sel!(_setEnabled:forFeature:));
    let knows: bool = msg_send![class, respondsToSelector: list];
    let sets: bool = msg_send![&wishes, respondsToSelector: set];
    if !knows || !sets {
        return;
    }
    let all: Option<Retained<NSArray<AnyObject>>> = msg_send![class, _features];
    for one in all.iter().flat_map(|a| a.iter()) {
        let key: Option<Retained<NSString>> = msg_send![&one, key];
        if key.is_some_and(|k| k.to_string() == "PreferPageRenderingUpdatesNear60FPSEnabled") {
            let _: () = msg_send![&wishes, _setEnabled: false, forFeature: &*one];
        }
    }
}
// The session must not leave the phone in a backup, it is useless without the key anyway.
pub fn stay_here(dir: &Path) {
    let _ = std::fs::create_dir_all(dir);
    // iOS ends the program without a word, so what was being sent is left behind. The folder
    // belongs to this program alone, and nothing of it is needed at the start.
    for old in std::fs::read_dir(std::env::temp_dir())
        .into_iter()
        .flatten()
        .flatten()
    {
        let path = old.path();
        let _ = if old.file_type().is_ok_and(|t| t.is_dir()) {
            std::fs::remove_dir_all(path)
        } else {
            std::fs::remove_file(path)
        };
    }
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
            let balloon: Option<Retained<AnyObject>> =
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
    // The page says this first of all, so it is there.
    BLANK.store(false, Ordering::Relaxed);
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

pub fn wallpaper_path(account: &Service) -> Option<PathBuf> {
    Some(account.dir.join("wallpaper")).filter(|p| p.is_file())
}
// The picture comes from the page: the system itself shows the photos there.
#[tauri::command]
pub async fn wallpaper(service: Mine, data: String) -> Result<bool, ()> {
    let target = service.dir.join("wallpaper");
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
