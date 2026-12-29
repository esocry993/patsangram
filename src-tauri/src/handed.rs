// Files that the page hands over: pasted, or dropped on the conversation.
//
// The body of a request is read in the thread of the window by a kilobyte at a time, 45 MB
// held the window for two seconds. So a file from the disk is read here, by its path. The page
// neither learns the path nor can name one: it posts the file itself, and WebView2 tells the
// program where it lies. What has no place on the disk, like a picture of the screen, comes
// in small pieces.
use crate::{
    accounts::Mine,
    media::{enqueue, Selection, Upload, OWNED},
    messages::Command,
};
use std::{path::PathBuf, sync::Mutex, time::Duration};

// Without a path when the file is not from the disk.
static HANDED: Mutex<Vec<(String, Option<PathBuf>)>> = Mutex::new(Vec::new());
fn note(id: String, path: Option<PathBuf>) {
    let mut all = HANDED.lock().unwrap();
    // Every one is asked for at once. Those that never were do not pile up.
    if all.len() >= 100 {
        all.remove(0);
    }
    all.push((id, path));
}
fn asked(id: &str) -> Option<Option<PathBuf>> {
    let mut all = HANDED.lock().unwrap();
    let at = all.iter().position(|(i, _)| i == id)?;
    Some(all.remove(at).1)
}

#[cfg(windows)]
pub fn listen(window: &tauri::WebviewWindow) {
    use webview2_com::{
        take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2File, ICoreWebView2WebMessageReceivedEventArgs,
            ICoreWebView2WebMessageReceivedEventArgs2,
        },
        WebMessageReceivedEventHandler,
    };
    use windows_core::{Interface, PWSTR};
    unsafe fn read(args: &ICoreWebView2WebMessageReceivedEventArgs) -> windows_core::Result<()> {
        // The requests of the program are plain text without objects, they are not for here.
        let given = args
            .cast::<ICoreWebView2WebMessageReceivedEventArgs2>()?
            .AdditionalObjects()?;
        let mut json = PWSTR::null();
        args.WebMessageAsJson(&mut json)?;
        // It has to be a text. On anything else wry fails before this, and after a failure
        // WebView2 asks nobody further. Tauri does not know the text and says so in the console.
        let Ok(id) = serde_json::from_str::<String>(&take_pwstr(json)) else {
            return Ok(());
        };
        let path = given
            .GetValueAtIndex(0)
            .and_then(|o| o.cast::<ICoreWebView2File>())
            .and_then(|file| {
                let mut path = PWSTR::null();
                file.Path(&mut path)?;
                Ok(PathBuf::from(take_pwstr(path)))
            });
        note(id, path.ok().filter(|p| p.is_absolute()));
        Ok(())
    }
    let _ = window.with_webview(|view| unsafe {
        if let Ok(core) = view.controller().CoreWebView2() {
            let hear = WebMessageReceivedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let _ = read(&args);
                }
                Ok(())
            }));
            let _ = core.add_WebMessageReceived(&hear, &mut 0);
        }
    });
}
#[cfg(not(windows))]
pub fn listen(_: &tauri::WebviewWindow) {}

// Nothing when the place is not known: then the page sends the bytes.
#[tauri::command]
pub async fn take_file(
    service: Mine,
    chat: i64,
    id: String,
    name: String,
) -> Result<Option<Selection>, &'static str> {
    // The file and the question about it come by different ways.
    let mut path = asked(&id);
    for _ in 0..60 {
        if path.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
        path = asked(&id);
    }
    let Some(path) = path.flatten() else {
        return Ok(None);
    };
    let upload = tauri::async_runtime::spawn_blocking(move || Upload::copied(&path, &name))
        .await
        .map_err(|_| "file")??;
    let info = upload.info.clone();
    enqueue(&service, Command::Stage { chat, upload }).await?;
    Ok(Some(info))
}

static PIECES: Mutex<Vec<(String, Vec<u8>)>> = Mutex::new(Vec::new());
// The whole of it when this was the last piece.
fn piece(id: &str, at: usize, size: usize, bytes: &[u8]) -> Result<Option<Vec<u8>>, &'static str> {
    let mut all = PIECES.lock().unwrap();
    let found = all.iter().position(|(i, _)| i == id);
    let have = found.map_or(0, |n| all[n].1.len());
    if at != have || bytes.is_empty() || size > OWNED || at + bytes.len() > size {
        if let Some(n) = found {
            all.remove(n);
        }
        return Err("file");
    }
    let n = found.unwrap_or_else(|| {
        all.push((id.to_owned(), Vec::with_capacity(size)));
        all.len() - 1
    });
    all[n].1.extend_from_slice(bytes);
    Ok((all[n].1.len() == size).then(|| all.remove(n).1))
}

// Nothing until the last piece has come.
#[tauri::command]
pub async fn paste_file(
    service: Mine,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<Selection>, &'static str> {
    let header = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|h| h.to_str().ok())
            .ok_or("file")
    };
    let number = |key: &str| header(key)?.parse::<usize>().map_err(|_| "file");
    let chat = header("chat")?.parse::<i64>().map_err(|_| "file")?;
    let name = percent_encoding::percent_decode_str(header("name")?)
        .decode_utf8()
        .map_err(|_| "file")?
        .into_owned();
    let (id, at) = (header("id")?, number("at")?);
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("file");
    };
    let Some(whole) = piece(id, at, number("size")?, bytes)? else {
        // The page may give up half-way, then nobody comes for the rest.
        if at == 0 {
            let id = id.to_owned();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(120)).await;
                PIECES.lock().unwrap().retain(|(i, _)| *i != id);
            });
        }
        return Ok(None);
    };
    let upload = tauri::async_runtime::spawn_blocking(move || Upload::pasted(&name, &whole))
        .await
        .map_err(|_| "file")??;
    let info = upload.info.clone();
    enqueue(&service, Command::Stage { chat, upload }).await?;
    Ok(Some(info))
}

#[test]
fn a_handed_file_is_asked_for_once() {
    note("known".into(), Some("C:\\a.txt".into()));
    note("nowhere".into(), None);
    assert_eq!(asked("known"), Some(Some("C:\\a.txt".into())));
    assert_eq!(asked("known"), None);
    assert_eq!(asked("nowhere"), Some(None));
}
#[test]
fn pieces_come_together_in_order() {
    assert_eq!(piece("a", 0, 5, b"abc"), Ok(None));
    assert_eq!(piece("b", 0, 2, b"xy"), Ok(Some(b"xy".to_vec())));
    assert_eq!(piece("a", 3, 5, b"de"), Ok(Some(b"abcde".to_vec())));
    // One that is out of place spoils the whole, nothing of it stays.
    assert_eq!(piece("c", 0, 9, b"abc"), Ok(None));
    assert!(piece("c", 4, 9, b"abc").is_err());
    assert!(piece("c", 3, 9, b"abc").is_err());
    assert!(piece("d", 0, 2, b"abc").is_err());
    assert!(piece("e", 0, 0, b"").is_err());
    assert!(piece("f", 0, OWNED + 1, b"abc").is_err());
    assert!(PIECES.lock().unwrap().iter().all(|(i, _)| i != "c"));
}
