// A new version waits in the folder "update" beside the program until the user presses the
// button or starts the program again. build.cmd or releases.rs puts it there. Windows does not let a running file be replaced,
// but lets it be renamed.
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const PROGRAM: &str = "Potsangram.exe";
// This file is written last, when the others are complete.
const READY: &str = "ready";
const FILES: [&str; 3] = [PROGRAM, "tdjson.dll", "WebView2Loader.dll"];

fn home() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.to_owned())
}
// The name of the file that is running. A copy that was installed before 0.8.0 and has been
// updating itself since then is still "Rustgram.exe": its shortcuts and its uninstaller know
// no other. A new installer gives it the right name.
fn running() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    Some(exe.file_name()?.to_str()?.to_owned())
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
fn swap(home: &Path, program: &str) -> bool {
    if !waiting(home) || !home.join(program).is_file() {
        return false;
    }
    let new = home.join("update");
    let places = |name: &str| {
        let own = if name == PROGRAM { program } else { name };
        (home.join(own), home.join(own.to_owned() + ".old"))
    };
    let mut done: Vec<&str> = vec![];
    for name in FILES {
        let (current, old) = places(name);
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
            let (current, old) = places(name);
            let _ = std::fs::rename(&current, new.join(name));
            let _ = std::fs::rename(old, &current);
        }
        return false;
    }
    let _ = std::fs::remove_file(new.join(READY));
    let _ = std::fs::remove_dir(new);
    true
}
fn restart(home: &Path, program: &str) -> bool {
    std::process::Command::new(home.join(program))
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
    let (Some(home), Some(program)) = (home(), running()) else {
        return false;
    };
    if !again() && swap(&home, &program) {
        crate::icon::renew(&home.join(&program));
        if restart(&home, &program) {
            return true;
        }
    }
    for name in [&program, FILES[1], FILES[2]] {
        let _ = std::fs::remove_file(home.join(name.to_owned() + ".old"));
    }
    false
}

// The same version from the beginning: another language.
pub fn anew(app: &AppHandle) -> Result<(), ()> {
    let (home, program) = (home().ok_or(())?, running().ok_or(())?);
    restart(&home, &program).then_some(()).ok_or(())?;
    app.exit(0);
    Ok(())
}
#[tauri::command]
pub fn update_ready() -> bool {
    home().is_some_and(|h| waiting(&h))
}
#[tauri::command]
pub async fn update(app: AppHandle) -> Result<(), ()> {
    let (home, program) = (home().ok_or(())?, running().ok_or(())?);
    if !swap(&home, &program) {
        return Err(());
    }
    crate::icon::renew(&home.join(&program));
    restart(&home, &program).then_some(()).ok_or(())?;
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
    assert!(!waiting(home) && !swap(home, PROGRAM));
    put(&new.join(READY), "");
    assert!(waiting(home));
    // A folder in the way of the last file: the first ones have to come back.
    std::fs::remove_file(new.join(FILES[2])).unwrap();
    assert!(!swap(home, PROGRAM));
    put(&new.join(FILES[2]), "new");
    let blocked = home.join(FILES[2].to_owned() + ".old");
    std::fs::create_dir(&blocked).unwrap();
    put(&blocked.join("x"), "");
    assert!(!swap(home, PROGRAM));
    assert!(FILES.iter().all(|f| read(f) == "old") && waiting(home));
    std::fs::remove_dir_all(blocked).unwrap();
    assert!(swap(home, PROGRAM));
    assert!(FILES.iter().all(|f| read(f) == "new") && !waiting(home) && !new.exists());
    // The files of a release: all of them, or the program does not see an update.
    let mut files: Vec<_> = FILES
        .map(|f| (f.to_owned(), b"newer".to_vec()))
        .into_iter()
        .collect();
    assert!(put_in(home, &files[..2]).is_err() && !waiting(home));
    files.push(("../stranger.exe".into(), vec![]));
    assert!(put_in(home, &files).is_ok() && waiting(home) && swap(home, PROGRAM));
    assert!(FILES.iter().all(|f| read(f) == "newer") && !home.join("stranger.exe").exists());

    // A copy from the time of the former name takes the same files and keeps its own name.
    std::fs::rename(home.join(PROGRAM), home.join("Rustgram.exe")).unwrap();
    let files = FILES.map(|f| (f.to_owned(), b"newest".to_vec()));
    assert!(put_in(home, &files).is_ok() && !swap(home, PROGRAM));
    assert!(swap(home, "Rustgram.exe") && !home.join(PROGRAM).exists());
    assert_eq!(
        (read("Rustgram.exe"), read("tdjson.dll")),
        ("newest".into(), "newest".into())
    );
    assert_eq!(read("Rustgram.exe.old"), "newer");
}
