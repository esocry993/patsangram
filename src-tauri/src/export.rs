// The history of a chat as a page that opens in any browser. The interface makes the text,
// here it is only written into the folder that the user has chosen.
use crate::downloads::{copy_to, filename, resolve};
use std::{
    collections::HashMap,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Default)]
pub struct Exports(Mutex<HashMap<String, PathBuf>>);
impl Exports {
    fn folder(&self, token: &str) -> Result<PathBuf, ()> {
        self.0.lock().map_err(|_| ())?.get(token).cloned().ok_or(())
    }
}
// A new folder, nothing that is already there is touched.
fn create(parent: &Path, name: &str) -> Option<PathBuf> {
    let name = filename(name, "Чат");
    (1..100).find_map(|n| {
        let title = match n {
            1 => name.clone(),
            n => format!("{name} ({n})"),
        };
        let path = parent.join(title);
        std::fs::create_dir(&path).ok()?;
        std::fs::create_dir(path.join("files")).ok()?;
        Some(path)
    })
}
fn page(name: &str) -> bool {
    let number = name
        .strip_prefix("messages")
        .and_then(|n| n.strip_suffix(".html"));
    number.is_some_and(|n| n.len() <= 6 && n.bytes().all(|b| b.is_ascii_digit()))
}

#[derive(serde::Serialize)]
pub struct Started {
    token: String,
    path: String,
}
#[tauri::command]
pub async fn export_start(
    app: tauri::AppHandle,
    exports: tauri::State<'_, Exports>,
    name: String,
) -> Result<Option<Started>, ()> {
    // The program Files shows this folder under "On My iPhone".
    #[cfg(mobile)]
    let path = {
        use tauri::Manager;
        let parent = app.path().document_dir().map_err(|_| ())?;
        std::fs::create_dir_all(&parent).map_err(|_| ())?;
        Some(create(&parent, &name).ok_or(())?)
    };
    #[cfg(desktop)]
    drop(app);
    #[cfg(desktop)]
    let path = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title("Куда сохранить историю")
            .pick_folder()
            .map(|parent| create(&parent, &name).ok_or(()))
            .transpose()
    })
    .await
    .map_err(|_| ())??;
    let Some(path) = path else { return Ok(None) };
    let mut random = [0u8; 16];
    getrandom::fill(&mut random).map_err(|_| ())?;
    let token = format!("{:032x}", u128::from_ne_bytes(random));
    let shown = path.to_string_lossy().into_owned();
    let mut open = exports.0.lock().map_err(|_| ())?;
    open.insert(token.clone(), path);
    Ok(Some(Started { token, path: shown }))
}
#[tauri::command]
pub async fn export_text(
    exports: tauri::State<'_, Exports>,
    token: String,
    name: String,
    text: String,
) -> Result<(), ()> {
    let folder = exports.folder(&token)?;
    if !page(&name) {
        return Err(());
    }
    let mut file = std::fs::File::create(folder.join(name)).map_err(|_| ())?;
    file.write_all(text.as_bytes()).map_err(|_| ())
}
// Returns the address of the copy for the page.
#[tauri::command]
pub async fn export_file(
    app: tauri::AppHandle,
    exports: tauri::State<'_, Exports>,
    token: String,
    key: String,
    id: i64,
) -> Result<String, ()> {
    let folder = exports.folder(&token)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (a, source) = resolve(&app, &key).ok_or(())?;
        let name = format!("{id}-{}", filename(&a.name, "file"));
        copy_to(&source, &folder.join("files").join(&name)).map_err(|_| ())?;
        Ok(name)
    })
    .await
    .map_err(|_| ())?
}

#[test]
fn an_export_writes_only_into_its_new_folder() {
    let dir = tempfile::tempdir().unwrap();
    let first = create(dir.path(), "Чат: а/б").unwrap();
    let second = create(dir.path(), "Чат: а/б").unwrap();
    assert_ne!(first, second);
    assert_eq!(first.parent().unwrap(), dir.path());
    assert!(second.join("files").is_dir());
    for (name, ok) in [
        ("messages.html", true),
        ("messages12.html", true),
        ("../messages.html", false),
        ("messages.exe", false),
        ("messages1/2.html", false),
    ] {
        assert_eq!(page(name), ok, "{name}");
    }
}
