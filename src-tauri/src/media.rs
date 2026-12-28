use crate::{
    accounts::{Mine, Service},
    dialogs::{kind, num, string},
    film::{self, Film},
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
    pub pasted: Option<tempfile::NamedTempFile>,
    // The video of the phone before it was made smaller, for sending it as a file.
    whole: Option<Whole>,
}
// Its place stays known after the file has gone to TDLib: the message may be sent once more.
struct Whole {
    file: SelectedFile,
    own: Option<tempfile::NamedTempFile>,
}
#[derive(Clone)]
pub struct SelectedFile {
    path: PathBuf,
    modified: std::time::SystemTime,
    size: u64,
}
impl SelectedFile {
    pub fn recording(f: &tempfile::NamedTempFile) -> Option<Self> {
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
                let s = imagesize::size(&path).map_err(|_| "photo")?;
                if meta.len() > 10 * 1024 * 1024
                    || s.width.saturating_add(s.height) > 10000
                    || s.width.min(s.height) == 0
                    || s.width.max(s.height) > 20 * s.width.min(s.height)
                {
                    return Err("photo");
                }
                json!({"@type":"inputMessagePhoto","photo":{"@type":"inputPhoto","photo":local,"width":s.width,"height":s.height}})
            }
            Format::Video => {
                let film = film::read(&path).filter(Film::h264).ok_or("video")?;
                json!({"@type":"inputMessageVideo","video":{"@type":"inputVideo","video":local,"width":film.size.0,"height":film.size.1,"duration":film.seconds.ceil() as i32}})
            }
            Format::File => document(local),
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
            whole: None,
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
            let path = match &self.whole {
                Some(w) if w.file.matches(&w.file.path) => &w.file.path,
                Some(_) => return None,
                None => &self.path,
            };
            let local = json!({"@type":"inputFileLocal","path":path.to_str()?});
            return Some(document(local));
        }
        Some(m.clone())
    }
}
fn document(local: Value) -> Value {
    json!({"@type":"inputMessageDocument","document":{"@type":"inputDocument","document":local,"disable_content_type_detection":true}})
}
async fn enqueue(service: &Service, cmd: Command) -> Result<(), &'static str> {
    let (tx, rx) = oneshot::channel();
    service
        .commands
        .send((cmd, tx))
        .await
        .map_err(|_| "closed")?;
    rx.await.map_err(|_| "closed")?
}
#[cfg(desktop)]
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
            Format::File => dialog,
        };
        let paths = dialog.pick_files().unwrap_or_default();
        paths
            .into_iter()
            .take(50)
            .map(|path| {
                // Photos and videos are chosen in one window.
                let film = path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("mp4"));
                let format = match format {
                    Format::Photo if film => Format::Video,
                    format => format,
                };
                let mut upload = Upload::prepare(path, format)?;
                if matches!(format, Format::Photo) {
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

// A file from the clipboard or dropped on the window.
#[tauri::command]
pub async fn paste_file(
    service: Mine,
    chat: i64,
    name: String,
    data: String,
    // As it is, even when it is a photo.
    plain: Option<bool>,
) -> Result<Selection, &'static str> {
    let plain = plain == Some(true);
    let upload = tauri::async_runtime::spawn_blocking(move || pasted(&name, &data, plain))
        .await
        .map_err(|_| "file")??;
    let info = upload.info.clone();
    enqueue(&service, Command::Stage { chat, upload }).await?;
    Ok(info)
}
// A large file comes from the page piece by piece, in their order.
struct Coming {
    file: tempfile::NamedTempFile,
    name: String,
    size: u64,
    last: std::time::Instant,
}
impl Coming {
    fn ready(self, plain: bool) -> Result<Upload, &'static str> {
        self.file.as_file().sync_all().map_err(|_| "file")?;
        staged_file(self.file, self.name, plain)
    }
}
#[derive(Default)]
pub struct Arrivals(std::sync::Mutex<HashMap<String, Coming>>);
const LARGEST: u64 = 2000 * 1024 * 1024;
impl Arrivals {
    fn begin(&self, name: &str) -> Result<String, &'static str> {
        let mut all = self.0.lock().map_err(|_| "file")?;
        // The page may have been closed in the middle of one.
        all.retain(|_, c| c.last.elapsed().as_secs() < 600);
        if all.len() >= 8 {
            return Err("busy");
        }
        let (file, name) = own_file(name)?;
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes).map_err(|_| "file")?;
        let token = STANDARD.encode(bytes);
        let last = std::time::Instant::now();
        all.insert(
            token.clone(),
            Coming {
                file,
                name,
                size: 0,
                last,
            },
        );
        Ok(token)
    }
    fn part(&self, token: &str, at: u64, data: &str) -> Result<(), &'static str> {
        use std::io::Write;
        if data.len() > 4_000_000 {
            return Err("file");
        }
        let bytes = STANDARD.decode(data).map_err(|_| "file")?;
        let mut all = self.0.lock().map_err(|_| "file")?;
        let c = all.get_mut(token).ok_or("file")?;
        if at != c.size || c.size + bytes.len() as u64 > LARGEST {
            return Err("file");
        }
        c.file.write_all(&bytes).map_err(|_| "file")?;
        c.size += bytes.len() as u64;
        c.last = std::time::Instant::now();
        Ok(())
    }
    fn end(&self, token: &str) -> Result<Coming, &'static str> {
        let mut all = self.0.lock().map_err(|_| "file")?;
        all.remove(token).ok_or("file")
    }
}
#[tauri::command]
pub fn file_begin(all: tauri::State<'_, Arrivals>, name: String) -> Result<String, &'static str> {
    all.begin(&name)
}
#[tauri::command(async)]
pub fn file_part(
    all: tauri::State<'_, Arrivals>,
    token: String,
    at: u64,
    data: String,
) -> Result<(), &'static str> {
    all.part(&token, at, &data)
}
#[tauri::command]
pub async fn file_end(
    service: Mine,
    all: tauri::State<'_, Arrivals>,
    chat: i64,
    token: String,
    plain: bool,
) -> Result<Selection, &'static str> {
    let coming = all.end(&token)?;
    // A video of the phone may be made smaller here, that is not a matter of a moment.
    let upload = tauri::async_runtime::spawn_blocking(move || coming.ready(plain))
        .await
        .map_err(|_| "file")??;
    let info = upload.info.clone();
    enqueue(&service, Command::Stage { chat, upload }).await?;
    Ok(info)
}
#[tauri::command]
pub fn file_drop(all: tauri::State<'_, Arrivals>, token: String) {
    if let Ok(mut all) = all.0.lock() {
        all.remove(&token);
    }
}

fn pasted(name: &str, data: &str, plain: bool) -> Result<Upload, &'static str> {
    use std::io::Write;
    if data.len() > 70_000_000 {
        return Err("file");
    }
    let bytes = STANDARD.decode(data).map_err(|_| "file")?;
    let (mut f, name) = own_file(name)?;
    f.write_all(&bytes).map_err(|_| "file")?;
    f.as_file().sync_all().map_err(|_| "file")?;
    staged_file(f, name, plain)
}
// Belongs to the program and goes away with it. Only the name is taken from the page.
fn own_file(name: &str) -> Result<(tempfile::NamedTempFile, String), &'static str> {
    let name: String = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .chars()
        .filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c))
        .take(120)
        .collect();
    let f = tempfile::Builder::new()
        .suffix(&format!("-{name}"))
        .tempfile()
        .map_err(|_| "file")?;
    Ok((f, name))
}
fn staged_file(
    f: tempfile::NamedTempFile,
    name: String,
    plain: bool,
) -> Result<Upload, &'static str> {
    let path = f.path().to_owned();
    #[cfg(mobile)]
    if let Some(small) = if plain { None } else { lighter(&path)? } {
        let mut upload = Upload::prepare(small.path().to_owned(), Format::Video)?;
        let stem = Path::new(&name).file_stem().and_then(|s| s.to_str());
        upload.info.name = format!("{}.mp4", stem.unwrap_or("video"));
        upload.pasted = Some(small);
        upload.whole = Some(Whole {
            file: SelectedFile::recording(&f).ok_or("file")?,
            own: Some(f),
        });
        return Ok(upload);
    }
    let as_kind = |format| Upload::prepare(path.clone(), format);
    let mut upload = if plain {
        as_kind(Format::File)?
    } else {
        as_kind(Format::Photo)
            .or_else(|_| as_kind(Format::Video))
            .or_else(|_| as_kind(Format::File))?
    };
    upload.info.name = name;
    upload.pasted = Some(f);
    Ok(upload)
}
// Nothing when it is no video, or when Telegram can have it as it is. The system may break off,
// for example when the program is hidden meanwhile, and the user hears of it.
#[cfg(mobile)]
fn lighter(path: &Path) -> Result<Option<tempfile::NamedTempFile>, &'static str> {
    let size = path.metadata().map_err(|_| "file")?.len();
    let Some(recipe) = film::read(path).and_then(|f| f.recipe(size)) else {
        return Ok(None);
    };
    let small = tempfile::Builder::new().suffix("-video.mp4").tempfile();
    let small = small.map_err(|_| "file")?;
    if !crate::desktop::make_video(path, small.path(), recipe) {
        return Err("video");
    }
    Ok(Some(small))
}
// A round message has to be a square H.264 video.
pub fn round(path: &Path, length: u32) -> bool {
    film::read(path).is_some_and(|f| f.h264() && f.coded == (length, length))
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
    #[allow(clippy::type_complexity)]
    pub fn take(
        &mut self,
        chat: i64,
        tokens: &[String],
        raw: bool,
    ) -> Option<Vec<(Value, Option<tempfile::NamedTempFile>)>> {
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
            let (file, own) = match &mut u.whole {
                Some(w) if raw => (Some(w.file.clone()), w.own.take()),
                _ => (
                    u.path.canonicalize().ok().map(|path| SelectedFile {
                        path,
                        modified: u.modified,
                        size: u.info.size,
                    }),
                    u.pasted.take(),
                ),
            };
            if let Some(file) = file {
                if self.recent.len() >= 64 {
                    self.recent.pop_front();
                }
                self.recent.push_back((chat, file));
            }
            result.push((content, own));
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
    let p = path.canonicalize().ok()?;
    // TDLib places profile thumbnails under the database directory on Windows.
    let root = root.canonicalize().ok()?;
    if !(p.starts_with(root.join("td/profile_photos"))
        || p.starts_with(root.join("files/profile_photos")))
        || p.metadata().ok()?.len() > 1024 * 1024
    {
        return None;
    }
    image_data(p)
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
#[tauri::command]
pub async fn avatar(service: Mine, id: i64) -> Result<Option<String>, &'static str> {
    let (answer, rx) = oneshot::channel();
    enqueue(&service, Command::Avatar { id, answer }).await?;
    let Some(path) = rx.await.map_err(|_| "closed")? else {
        return Ok(None);
    };
    let dir = service.dir.clone();
    tauri::async_runtime::spawn_blocking(move || image(Path::new(&path), &dir))
        .await
        .map_err(|_| "file")
}

#[test]
fn photo_and_video_metadata() {
    let path = std::env::temp_dir().join(format!("rustgram-media-{}", getrandom::u64().unwrap()));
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
    let photo = pasted("test.png", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", false).unwrap();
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
fn a_video_without_compression_can_be_sent_again() {
    use std::io::Write;
    let file = |size| {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&vec![7; size]).unwrap();
        f
    };
    let small = film::tests::made(b"isom", b"avc1", (1280, 720), false);
    let (mut made, taken) = (file(0), file(90_000));
    made.write_all(&small).unwrap();
    let mut upload = Upload::prepare(made.path().to_owned(), Format::Video).unwrap();
    let whole = SelectedFile::recording(&taken).unwrap();
    let place = whole.path.clone();
    upload.pasted = Some(made);
    upload.whole = Some(Whole {
        file: whole,
        own: Some(taken),
    });
    let tokens = vec![upload.info.token.clone()];
    let mut media = Media::default();
    media.uploads.entry(1).or_default().push(upload);
    let path = |v: &Value| PathBuf::from(string(&v["document"]["document"]["path"]));
    // TDLib has the file already, the second time only its place is needed.
    let held = media.take(1, &tokens, true).unwrap();
    assert_eq!(
        (path(&held[0].0), held[0].1.is_some()),
        (place.clone(), true)
    );
    let again = media.take(1, &tokens, true).unwrap();
    assert_eq!(
        (path(&again[0].0), again[0].1.is_some()),
        (place.clone(), false)
    );
    assert!(media.selected(1, place.to_str().unwrap()).is_some());
    let light = media.take(1, &tokens, false).unwrap();
    assert_eq!(kind(&light[0].0), "inputMessageVideo");
    drop(held);
    assert!(media.take(1, &tokens, true).is_none());
}

#[test]
fn a_large_file_comes_in_pieces() {
    let all = Arrivals::default();
    let token = all.begin("../../заметки?.txt").unwrap();
    let piece = |s: &str| STANDARD.encode(s);
    all.part(&token, 0, &piece("раз ")).unwrap();
    // Twice the same piece, or one that is missing, is a damaged file.
    assert!(all.part(&token, 0, &piece("раз ")).is_err());
    assert!(all.part(&token, 100, &piece("пять")).is_err());
    assert!(all.part("other", 0, &piece("раз")).is_err());
    all.part(&token, 7, &piece("два")).unwrap();
    let upload = all.end(&token).unwrap().ready(true).unwrap();
    assert_eq!(upload.info.name, "заметки.txt");
    assert_eq!(fs::read_to_string(&upload.path).unwrap(), "раз два");
    assert!(all.end(&token).is_err());
    // An empty file is not sent by Telegram either.
    let empty = all.begin("a.txt").unwrap();
    assert!(all.end(&empty).unwrap().ready(false).is_err());
    // A phone films lying on its side, and Telegram is told how it is watched.
    let film = film::tests::made(b"isom", b"avc1", (1280, 720), true);
    let token = all.begin("IMG_1.MP4").unwrap();
    all.part(&token, 0, &STANDARD.encode(&film)).unwrap();
    let upload = all.end(&token).unwrap().ready(false).unwrap();
    let video = &upload.content(false).unwrap()["video"];
    assert_eq!(
        (&video["width"], &video["height"]),
        (&json!(720), &json!(1280))
    );
    assert_eq!(video["duration"], 10);
    assert_eq!(kind(&upload.content(true).unwrap()), "inputMessageDocument");
    let full: Vec<_> = (0..8).map(|_| all.begin("a").unwrap()).collect();
    assert_eq!(all.begin("a").unwrap_err(), "busy");
    drop(full);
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
