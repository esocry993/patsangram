use crate::{
    accounts::{Mine, Service},
    dialogs::{kind, num, string},
    messages::Command,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};
use tokio::sync::oneshot;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Format {
    Photo,
    Video,
    File,
    // Whatever it turns out to be, only a question and never an answer.
    Any,
}
#[derive(Clone, Serialize)]
pub struct Selection {
    pub token: String,
    name: String,
    size: u64,
    format: Format,
    // A chosen photo as a data address, to look at it before sending.
    preview: Option<String>,
}
pub struct Upload {
    pub info: Selection,
    path: PathBuf,
    modified: std::time::SystemTime,
    media: Value,
    // Pasted from the clipboard, the file belongs to the program.
    pub pasted: Option<Kept>,
}
// A file of the program that has to live while Telegram reads it. The one who gets it sees
// the name it has here, so a file with a name of its own lies alone in a folder.
pub struct Kept {
    pub file: tempfile::NamedTempFile,
    _folder: Option<tempfile::TempDir>,
}
impl From<tempfile::NamedTempFile> for Kept {
    fn from(file: tempfile::NamedTempFile) -> Self {
        Self {
            file,
            _folder: None,
        }
    }
}
#[derive(Clone)]
pub struct SelectedFile {
    path: PathBuf,
    modified: std::time::SystemTime,
    size: u64,
}
impl SelectedFile {
    pub fn recording(kept: &Kept) -> Option<Self> {
        let f = &kept.file;
        let meta = f.as_file().metadata().ok()?;
        Some(Self {
            path: f.path().canonicalize().ok()?,
            size: meta.len(),
            modified: meta.modified().ok()?,
        })
    }
    pub fn matches(&self, path: &Path) -> bool {
        path == self.path
            && path
                .metadata()
                .is_ok_and(|m| m.len() == self.size && m.modified().ok() == Some(self.modified))
    }
}

impl Upload {
    // A photo or a video when Telegram would take it as one, otherwise a file. An animation
    // or a drawing of another program would lose something as a photo.
    fn guess(path: PathBuf) -> Result<Self, &'static str> {
        let is = |all: &[&str]| {
            let end = path.extension().and_then(|e| e.to_str());
            end.is_some_and(|e| all.contains(&e.to_ascii_lowercase().as_str()))
        };
        let format = if is(&["jpg", "jpeg", "png", "webp"]) {
            Format::Photo
        } else if is(&["mp4"]) {
            Format::Video
        } else {
            Format::File
        };
        Self::prepare(path.clone(), format).or_else(|_| Self::prepare(path, Format::File))
    }
    fn prepare(path: PathBuf, format: Format) -> Result<Self, &'static str> {
        let meta = fs::metadata(&path).map_err(|_| "file")?;
        if !meta.is_file() || meta.len() == 0 {
            return Err("file");
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("file")?
            .to_owned();
        let local = json!({"@type":"inputFileLocal","path":path.to_str().ok_or("file")?});
        let media = match format {
            Format::Photo => {
                if meta.len() > 10 * 1024 * 1024 {
                    return Err("photo");
                }
                let s = imagesize::size(&path).map_err(|_| "photo")?;
                if s.width.saturating_add(s.height) > 10000
                    || s.width.min(s.height) == 0
                    || s.width.max(s.height) > 20 * s.width.min(s.height)
                {
                    return Err("photo");
                }
                json!({"@type":"inputMessagePhoto","photo":{"@type":"inputPhoto","photo":local,"width":s.width,"height":s.height}})
            }
            Format::Video => {
                let mp = mp4::read_mp4(fs::File::open(&path).map_err(|_| "file")?)
                    .map_err(|_| "video")?;
                let track = mp
                    .tracks()
                    .values()
                    .find(|t| matches!(t.media_type(), Ok(mp4::MediaType::H264)))
                    .ok_or("video")?;
                if track.width() == 0 || track.height() == 0 {
                    return Err("video");
                }
                json!({"@type":"inputMessageVideo","video":{"@type":"inputVideo","video":local,"width":track.width(),"height":track.height(),"duration":mp.duration().as_secs_f64().ceil() as u32}})
            }
            Format::File | Format::Any => document(local),
        };
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes).map_err(|_| "file")?;
        let info = Selection {
            token: STANDARD.encode(bytes),
            name,
            size: meta.len(),
            format,
            preview: None,
        };
        Ok(Self {
            info,
            path,
            modified: meta.modified().map_err(|_| "file")?,
            media,
            pasted: None,
        })
    }
    #[cfg(test)]
    pub fn of_file(path: &str) -> Self {
        Self::prepare(path.into(), Format::File).unwrap()
    }
    // Keep the checked file open: the path can be replaced before the worker reads it.
    pub fn photo(&self) -> Option<StagedPhoto> {
        if !matches!(self.info.format, Format::Photo) {
            return None;
        }
        let file = fs::File::open(&self.path).ok()?;
        let meta = file.metadata().ok()?;
        if !meta.is_file() || meta.len() != self.info.size || meta.modified().ok()? != self.modified
        {
            return None;
        }
        Some(StagedPhoto {
            file,
            size: self.info.size,
            modified: self.modified,
        })
    }
    // Raw: a photo or a video as a file, without compression.
    pub fn content(&self, raw: bool) -> Option<Value> {
        let meta = fs::metadata(&self.path).ok()?;
        if meta.len() != self.info.size || meta.modified().ok()? != self.modified {
            return None;
        }
        let m = &self.media;
        if raw && kind(m) != "inputMessageDocument" {
            let local = json!({"@type":"inputFileLocal","path":self.path.to_str()?});
            return Some(document(local));
        }
        Some(m.clone())
    }
}
fn document(local: Value) -> Value {
    json!({"@type":"inputMessageDocument","document":{"@type":"inputDocument","document":local,"disable_content_type_detection":true}})
}
pub async fn enqueue(service: &Service, cmd: Command) -> Result<(), &'static str> {
    let (tx, rx) = oneshot::channel();
    service
        .commands
        .send((cmd, tx))
        .await
        .map_err(|_| "closed")?;
    rx.await.map_err(|_| "closed")?
}
#[tauri::command]
pub async fn choose_file(
    service: Mine,
    chat: i64,
    format: Format,
) -> Result<Vec<Selection>, &'static str> {
    let uploads = tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new();
        let dialog = match format {
            Format::Photo => dialog.add_filter("Фото и видео", &["jpg", "jpeg", "png", "mp4"]),
            Format::Video => dialog.add_filter("Видео MP4 (H.264)", &["mp4"]),
            Format::File | Format::Any => dialog,
        };
        let paths = dialog.pick_files().unwrap_or_default();
        paths
            .into_iter()
            // One more than a message can have: then the window tells about the limit.
            .take(51)
            .map(|path| {
                // Photos and videos are chosen in one window.
                let film = path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("mp4"));
                let format = match format {
                    Format::Photo if film => Format::Video,
                    format => format,
                };
                let mut upload = match format {
                    Format::Any => Upload::guess(path)?,
                    format => Upload::prepare(path, format)?,
                };
                if matches!(upload.info.format, Format::Photo) {
                    upload.info.preview = image_data(upload.path.clone());
                }
                Ok(upload)
            })
            .collect::<Result<Vec<_>, &str>>()
    })
    .await
    .map_err(|_| "file")??;
    let mut all = vec![];
    for mut upload in uploads {
        // The picture is only for the window, not for the queue.
        let info = upload.info.clone();
        upload.info.preview = None;
        enqueue(&service, Command::Stage { chat, upload }).await?;
        all.push(info);
    }
    Ok(all)
}

// A chosen photo in its full size, to draw on it before it is sent. The window has only a
// small copy, and knows nothing about the path.
#[tauri::command]
pub async fn staged_photo(
    service: Mine,
    chat: i64,
    token: String,
) -> Result<Option<String>, &'static str> {
    let (answer, rx) = oneshot::channel();
    enqueue(
        &service,
        Command::Staged {
            chat,
            token,
            answer,
        },
    )
    .await?;
    let Some(photo) = rx.await.map_err(|_| "closed")? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || photo.read())
        .await
        .map_err(|_| "file")
}

// Up to this size the program keeps a file of its own, the original may go away at once.
pub const OWNED: usize = 50 * 1024 * 1024;
impl Upload {
    pub fn pasted(name: &str, bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.is_empty() || bytes.len() > OWNED {
            return Err("file");
        }
        Self::keep(name, |f| std::io::Write::write_all(f, bytes))
    }
    // A big one is sent from its place, like a file that was chosen.
    pub fn copied(path: &Path, name: &str) -> Result<Self, &'static str> {
        use std::io::{copy, BufReader, Read};
        let file = fs::File::open(path).map_err(|_| "file")?;
        if file.metadata().map_err(|_| "file")?.len() > OWNED as u64 {
            return Self::guess(path.to_owned());
        }
        let mut from = BufReader::with_capacity(1024 * 1024, file.take(OWNED as u64));
        Self::keep(name, |to| copy(&mut from, to).map(|_| ()))
    }
    fn keep(
        name: &str,
        fill: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
    ) -> Result<Self, &'static str> {
        let folder = tempfile::tempdir().map_err(|_| "file")?;
        let mut file = tempfile::Builder::new()
            .prefix(&fitting(name))
            .rand_bytes(0)
            .tempfile_in(&folder)
            .map_err(|_| "file")?;
        fill(file.as_file_mut()).map_err(|_| "file")?;
        let mut upload = Self::guess(file.path().to_owned())?;
        upload.pasted = Some(Kept {
            file,
            _folder: Some(folder),
        });
        Ok(upload)
    }
}
// A name that Windows takes, short enough for the whole path. The end stays: it tells what
// the file is.
fn fitting(name: &str) -> String {
    const MOST: usize = 150;
    let name: String = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c))
        .collect();
    let name = name.trim().trim_end_matches(['.', ' ']);
    let end = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| e.chars().count() <= 20)
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    let stem = name.strip_suffix(end.as_str()).unwrap_or(name);
    let short: String = stem.chars().take(MOST - end.chars().count()).collect();
    let taken = short
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL"].contains(&taken.as_str())
        || (taken.len() == 4
            && (taken.starts_with("COM") || taken.starts_with("LPT"))
            && taken.ends_with(|c: char| c.is_ascii_digit()));
    match (short.is_empty(), device) {
        (true, _) => format!("file{end}"),
        (_, true) => format!("_{short}{end}"),
        _ => short + &end,
    }
}
// A round message has to be a square H.264 video.
pub fn round(path: &Path, length: u32) -> bool {
    let Some(mp) = fs::File::open(path)
        .ok()
        .and_then(|f| mp4::read_mp4(f).ok())
    else {
        return false;
    };
    let ok = mp.tracks().values().any(|t| {
        matches!(t.media_type(), Ok(mp4::MediaType::H264))
            && u32::from(t.width()) == length
            && u32::from(t.height()) == length
    });
    ok
}

pub type AvatarReply = oneshot::Sender<Option<String>>;
pub type PhotoReply = oneshot::Sender<Option<StagedPhoto>>;
pub struct StagedPhoto {
    file: fs::File,
    size: u64,
    modified: std::time::SystemTime,
}
impl StagedPhoto {
    fn read(mut self) -> Option<String> {
        use std::io::Read;
        let mut bytes = Vec::with_capacity(self.size as usize);
        (&mut self.file)
            .take(self.size + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        if bytes.len() as u64 != self.size
            || self.file.metadata().ok()?.modified().ok()? != self.modified
        {
            return None;
        }
        image_bytes(&bytes)
    }
}
#[derive(Default)]
pub struct Media {
    recent: std::collections::VecDeque<(i64, SelectedFile)>,
    pub uploads: HashMap<i64, Vec<Upload>>,
    pub avatars: HashMap<i64, Vec<AvatarReply>>,
}
impl Media {
    // What the chosen files look like for Telegram, without captions. Nothing is taken
    // when one of them has changed since then.
    pub fn take(
        &mut self,
        chat: i64,
        tokens: &[String],
        raw: bool,
    ) -> Option<Vec<(Value, Option<Kept>)>> {
        let all = self.uploads.get_mut(&chat)?;
        let place = |t: &String| all.iter().position(|u| u.info.token == *t);
        let places: Vec<usize> = tokens.iter().map(place).collect::<Option<_>>()?;
        let contents: Vec<Value> = places
            .iter()
            .map(|i| all[*i].content(raw))
            .collect::<Option<_>>()?;
        let mut result = vec![];
        for (i, content) in places.into_iter().zip(contents) {
            let u = &mut all[i];
            if let Ok(path) = u.path.canonicalize() {
                if self.recent.len() >= 64 {
                    self.recent.pop_front();
                }
                self.recent.push_back((
                    chat,
                    SelectedFile {
                        path,
                        modified: u.modified,
                        size: u.info.size,
                    },
                ));
            }
            result.push((content, u.pasted.take()));
        }
        Some(result)
    }
    pub fn selected(&self, chat: i64, path: &str) -> Option<SelectedFile> {
        if self.recent.is_empty() || path.is_empty() {
            return None;
        }
        let path = Path::new(path).canonicalize().ok()?;
        self.recent
            .iter()
            .rev()
            .find(|(id, s)| *id == chat && s.matches(&path))
            .map(|(_, s)| s.clone())
    }
    pub fn receive(&mut self, event: &Value) {
        if let Some(id) = event["@extra"]["avatar"].as_i64() {
            if let Some(list) = self.avatars.remove(&id) {
                let local = &event["local"];
                let path = (num(&event["id"]) == id && local["is_downloading_completed"] == true)
                    .then(|| string(&local["path"]).to_owned());
                for answer in list {
                    let _ = answer.send(path.clone());
                }
            }
        }
    }
}

pub(crate) fn image(path: &Path, root: &Path) -> Option<String> {
    image_bytes(&face_bytes(path, root)?)
}
fn face_bytes(path: &Path, root: &Path) -> Option<Vec<u8>> {
    let p = path.canonicalize().ok()?;
    // TDLib places profile thumbnails under the database directory on Windows.
    let root = root.canonicalize().ok()?;
    if !(p.starts_with(root.join("td/profile_photos"))
        || p.starts_with(root.join("files/profile_photos")))
        || p.metadata().ok()?.len() > 1024 * 1024
    {
        return None;
    }
    fs::read(p).ok()
}
pub fn sticker_image(path: &Path, dir: &Path, base: &Path) -> Option<String> {
    let p = path.canonicalize().ok()?;
    let root = dir.canonicalize().ok()?;
    let saved = p.starts_with(base.canonicalize().ok()?.join("saved"));
    if !(saved
        || ["td", "files"].iter().any(|base| {
            [
                "thumbnails",
                "stickers",
                "animated_stickers",
                "video_stickers",
                "custom_emoji",
                "animations",
                "wallpapers",
            ]
            .iter()
            .any(|dir| p.starts_with(root.join(base).join(dir)))
        }))
        || p.metadata().ok()?.len() > 1024 * 1024
    {
        return None;
    }
    let bytes = fs::read(&p).ok()?;
    if bytes.starts_with(&[31, 139]) {
        return Some(format!("tgs:{}", STANDARD.encode(bytes)));
    }
    if bytes.starts_with(&[26, 69, 223, 163]) {
        return Some(format!("webm:{}", STANDARD.encode(bytes)));
    }
    image_data(p)
}
fn image_data(p: PathBuf) -> Option<String> {
    image_bytes(&fs::read(p).ok()?)
}
fn image_bytes(bytes: &[u8]) -> Option<String> {
    let mime = if bytes.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if bytes.starts_with(b"\x89PNG") {
        "png"
    } else if bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{mime};base64,{}",
        STANDARD.encode(bytes)
    ))
}
async fn avatar_file(service: &Service, id: i64) -> Result<Option<String>, &'static str> {
    let (answer, rx) = oneshot::channel();
    enqueue(service, Command::Avatar { id, answer }).await?;
    rx.await.map_err(|_| "closed")
}
#[tauri::command]
pub async fn avatar(service: Mine, id: i64) -> Result<Option<String>, &'static str> {
    let Some(path) = avatar_file(&service, id).await? else {
        return Ok(None);
    };
    let dir = service.dir.clone();
    tauri::async_runtime::spawn_blocking(move || image(Path::new(&path), &dir))
        .await
        .map_err(|_| "file")
}
// The same picture for the menu near the clock, see traymenu.rs.
#[cfg(windows)]
pub async fn face(service: &Service, photo: i64) -> Option<Vec<u8>> {
    if photo == 0 {
        return None;
    }
    let path = avatar_file(service, photo).await.ok()??;
    let dir = service.dir.clone();
    tauri::async_runtime::spawn_blocking(move || face_bytes(Path::new(&path), &dir))
        .await
        .ok()?
}

#[test]
fn photo_and_video_metadata() {
    let path = std::env::temp_dir().join(format!("potsangram-media-{}", getrandom::u64().unwrap()));
    fs::create_dir(&path).unwrap();
    let png = path.join("tiny.png");
    let data=STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=").unwrap();
    fs::write(&png, data).unwrap();
    let photo = Upload::prepare(png.clone(), Format::Photo).unwrap();
    assert_eq!(photo.media["photo"]["width"], 1);
    assert_eq!(photo.media["photo"]["photo"]["@type"], "inputFileLocal");
    assert!(image(&png, &path).is_none());
    let opened = photo.photo().unwrap();
    let moved = path.join("moved.png");
    fs::rename(&png, &moved).unwrap();
    fs::write(&png, b"\x89PNGother").unwrap();
    assert_eq!(opened.read(), image_data(moved.clone()));
    fs::remove_file(moved).unwrap();
    assert!(photo.photo().is_none());
    let file = Upload::prepare(png.clone(), Format::File).unwrap();
    assert!(file.photo().is_none());
    fs::write(&png, b"changed").unwrap();
    assert!(photo.content(false).is_none());
    assert!(photo.photo().is_none());
    let video = path.join("sample.mp4");
    {
        let cfg = mp4::Mp4Config {
            major_brand: "isom".parse().unwrap(),
            minor_version: 0,
            compatible_brands: vec![],
            timescale: 1000,
        };
        let mut writer =
            mp4::Mp4Writer::write_start(fs::File::create(&video).unwrap(), &cfg).unwrap();
        let avc = mp4::AvcConfig {
            width: 640,
            height: 480,
            seq_param_set: vec![103, 66, 0, 30],
            pic_param_set: vec![104, 238],
        };
        writer.add_track(&avc.into()).unwrap();
        writer.write_end().unwrap();
    }
    let clip = Upload::prepare(video.clone(), Format::Video).unwrap();
    assert_eq!(clip.media["video"]["height"], 480);
    assert_eq!(clip.media["video"]["video"]["@type"], "inputFileLocal");
    fs::remove_file(png).unwrap();
    fs::remove_file(video).unwrap();
    fs::remove_dir(path).unwrap();
}
#[test]
fn pasted_bytes_are_owned_until_discarded() {
    assert!(Upload::pasted("a", b"").is_err());
    assert!(Upload::pasted("a", &vec![0; OWNED + 1]).is_err());
    let upload = Upload::pasted("dir/пример?*.pdf", b"example").unwrap();
    assert_eq!(upload.info.name, "пример.pdf");
    assert_eq!(fs::read(&upload.path).unwrap(), b"example");
    assert!(upload.content(false).is_some());
    // The receiver sees the name of the file as it was.
    let path = upload.path.clone();
    assert_eq!(path.file_name().unwrap(), "пример.pdf");
    drop(upload);
    assert!(!path.parent().unwrap().exists());
    let long = fitting(&("ф".repeat(300) + ".png"));
    assert_eq!(long.chars().count(), 150);
    assert!(long.ends_with("ф.png"));
    for (from, to) in [
        ("con.txt", "_con.txt"),
        ("COM1", "_COM1"),
        ("отчёт. ", "отчёт"),
        ("???.pdf", ".pdf"),
        ("..", "file"),
        ("архив.tar.gz", "архив.tar.gz"),
    ] {
        assert_eq!(fitting(from), to, "{from}");
    }
}

#[test]
fn a_file_from_the_disk_is_copied_and_a_big_one_is_not() {
    let dir = tempfile::tempdir().unwrap();
    let small = dir.path().join("a.txt");
    fs::write(&small, b"example").unwrap();
    let upload = Upload::copied(&small, "имя.txt").unwrap();
    // The original may be gone before it is sent.
    fs::remove_file(&small).unwrap();
    assert_eq!(upload.info.name, "имя.txt");
    assert_eq!(fs::read(&upload.path).unwrap(), b"example");
    assert!(upload.content(false).is_some());
    let big = dir.path().join("big.bin");
    let file = fs::File::create(&big).unwrap();
    file.set_len(OWNED as u64 + 1).unwrap();
    drop(file);
    let upload = Upload::copied(&big, "big.bin").unwrap();
    assert_eq!(upload.path, big);
    assert!(upload.pasted.is_none());
    // Nothing of the original is lost with the draft.
    drop(upload);
    assert!(big.exists());
    assert!(Upload::copied(dir.path(), "folder").is_err());
    assert!(Upload::copied(&small, "gone").is_err());
}

#[test]
fn staged_photo_requires_the_draft_and_its_open_chat() {
    let mut model = crate::messages::Model::default();
    model.event(
        &json!({"@type":"updateNewChat","chat":{"id":1,"title":"Test",
        "type":{"@type":"chatTypePrivate","user_id":1},"has_protected_content":false,
        "positions":[{"list":{"@type":"chatListMain"},"order":"5"}]}}),
        |_| {},
    );
    let run = |model: &mut crate::messages::Model, cmd| {
        model.command((cmd, oneshot::channel().0), |_| {});
    };
    let staged = |model: &mut crate::messages::Model, chat, token: &str| {
        let (answer, mut rx) = oneshot::channel();
        run(
            model,
            Command::Staged {
                chat,
                token: token.into(),
                answer,
            },
        );
        rx.try_recv().unwrap()
    };
    run(&mut model, Command::Open { chat: 1 });
    let photo = Upload::pasted("test.png", &STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=").unwrap()).unwrap();
    let token = photo.info.token.clone();
    run(
        &mut model,
        Command::Stage {
            chat: 1,
            upload: photo,
        },
    );
    assert!(staged(&mut model, 1, &token).unwrap().read().is_some());
    assert!(staged(&mut model, 2, &token).is_none());
    assert!(staged(&mut model, 1, "other.png").is_none());
    run(&mut model, Command::Back);
    assert!(staged(&mut model, 1, &token).is_none());
    run(&mut model, Command::Open { chat: 1 });
    run(
        &mut model,
        Command::Discard {
            chat: 1,
            token: Some(token.clone()),
        },
    );
    assert!(staged(&mut model, 1, &token).is_none());
}

#[test]
fn nested_media_inputs() {
    let icon = PathBuf::from("icons/icon.ico");
    let doc = Upload::prepare(icon, Format::File).unwrap();
    let data = doc.content(false).unwrap();
    assert_eq!(data["document"]["document"]["@type"], "inputFileLocal");
    assert!(Upload::prepare("Cargo.toml".into(), Format::Video).is_err());
    assert!(Upload::prepare("Cargo.toml".into(), Format::Photo).is_err());
}
