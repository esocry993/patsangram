// A new version waits in the folder "update" beside the program until the user presses the
// button or starts the program again. build.cmd or releases.rs puts it there. Windows does not let a running file be replaced,
// but lets it be renamed.
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const PROGRAM: &str = "Rustgram.exe";
// This file is written last, when the others are complete.
const READY: &str = "ready";
const FILES: [&str; 3] = [PROGRAM, "tdjson.dll", "WebView2Loader.dll"];

fn home() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.to_owned())
}
fn waiting(home: &Path) -> bool {
    let new = home.join("update");
    new.join(READY).is_file() && FILES.iter().all(|f| new.join(f).is_file())
}
// Takes the files of a release. Whatever was left there half-done is replaced.
pub fn put(files: &[(String, Vec<u8>)]) -> Result<(), ()> {
    put_in(&home().ok_or(())?, files)
}
fn put_in(home: &Path, files: &[(String, Vec<u8>)]) -> Result<(), ()> {
    let new = home.join("update");
    let _ = std::fs::remove_file(new.join(READY));
    std::fs::create_dir_all(&new).map_err(|_| ())?;
    for name in FILES {
        let (_, bytes) = files.iter().find(|(n, _)| n == name).ok_or(())?;
        std::fs::write(new.join(name), bytes).map_err(|_| ())?;
    }
    std::fs::write(new.join(READY), "").map_err(|_| ())
}
// Puts the new files in place of the old ones, or leaves everything as it was.
fn swap(home: &Path) -> bool {
    if !waiting(home) || !home.join(PROGRAM).is_file() {
        return false;
    }
    let new = home.join("update");
    let mut done: Vec<&str> = vec![];
    for name in FILES {
        let (current, old) = (home.join(name), home.join(name.to_owned() + ".old"));
        let _ = std::fs::remove_file(&old);
        let moved = !current.exists() || std::fs::rename(&current, &old).is_ok();
        if moved && std::fs::rename(new.join(name), &current).is_ok() {
            done.push(name);
            continue;
        }
        if moved {
            let _ = std::fs::rename(&old, &current);
        }
        for name in done {
            let current = home.join(name);
            let _ = std::fs::rename(&current, new.join(name));
            let _ = std::fs::rename(home.join(name.to_owned() + ".old"), &current);
        }
        return false;
    }
    let _ = std::fs::remove_file(new.join(READY));
    let _ = std::fs::remove_dir(new);
    true
}
fn restart(home: &Path) -> bool {
    std::process::Command::new(home.join(PROGRAM))
        .arg(AGAIN)
        .spawn()
        .is_ok()
}
// The new version is started while the old one is still closing.
const AGAIN: &str = "--updated";
pub fn again() -> bool {
    std::env::args().nth(1).as_deref() == Some(AGAIN)
}
// At the start: true when the new version has been started instead of this one.
pub fn at_start() -> bool {
    let Some(home) = home() else { return false };
    if !again() && swap(&home) && restart(&home) {
        return true;
    }
    for name in FILES {
        let _ = std::fs::remove_file(home.join(name.to_owned() + ".old"));
    }
    false
}

#[tauri::command]
pub fn update_ready() -> bool {
    home().is_some_and(|h| waiting(&h))
}
#[tauri::command]
pub async fn update(app: AppHandle) -> Result<(), ()> {
    let home = home().ok_or(())?;
    if !swap(&home) || !restart(&home) {
        return Err(());
    }
    app.exit(0);
    Ok(())
}

#[test]
fn an_update_replaces_everything_or_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let new = home.join("update");
    let put = |p: &Path, text: &str| std::fs::write(p, text).unwrap();
    let read = |name: &str| std::fs::read_to_string(home.join(name)).unwrap();
    std::fs::create_dir(&new).unwrap();
    for f in FILES {
        put(&home.join(f), "old");
        put(&new.join(f), "new");
    }
    // Not finished yet.
    assert!(!waiting(home) && !swap(home));
    put(&new.join(READY), "");
    assert!(waiting(home));
    // A folder in the way of the last file: the first ones have to come back.
    std::fs::remove_file(new.join(FILES[2])).unwrap();
    assert!(!swap(home));
    put(&new.join(FILES[2]), "new");
    let blocked = home.join(FILES[2].to_owned() + ".old");
    std::fs::create_dir(&blocked).unwrap();
    put(&blocked.join("x"), "");
    assert!(!swap(home));
    assert!(FILES.iter().all(|f| read(f) == "old") && waiting(home));
    std::fs::remove_dir_all(blocked).unwrap();
    assert!(swap(home));
    assert!(FILES.iter().all(|f| read(f) == "new") && !waiting(home) && !new.exists());
    // The files of a release: all of them, or the program does not see an update.
    let mut files: Vec<_> = FILES
        .map(|f| (f.to_owned(), b"newer".to_vec()))
        .into_iter()
        .collect();
    assert!(put_in(home, &files[..2]).is_err() && !waiting(home));
    files.push(("../stranger.exe".into(), vec![]));
    assert!(put_in(home, &files).is_ok() && waiting(home) && swap(home));
    assert!(FILES.iter().all(|f| read(f) == "newer") && !home.join("stranger.exe").exists());
}
