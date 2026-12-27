use crate::{
    dialogs::{kind, num, string},
    dispatcher::Service,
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
        })
    }
    #[cfg(test)]
    pub fn of_file(path: &str) -> Self {
        Self::prepare(path.into(), Format::File).unwrap()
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
async fn enqueue(service: &Service, cmd: Command) -> Result<(), &'static str> {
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
    service: tauri::State<'_, Service>,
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

// A file from the clipboard or dropped on the window.
#[tauri::command]
pub async fn paste_file(
    service: tauri::State<'_, Service>,
    chat: i64,
    name: String,
    data: String,
) -> Result<Selection, &'static str> {
    let upload = tauri::async_runtime::spawn_blocking(move || pasted(&name, &data))
        .await
        .map_err(|_| "file")??;
    let info = upload.info.clone();
    enqueue(&service, Command::Stage { chat, upload }).await?;
    Ok(info)
}
fn pasted(name: &str, data: &str) -> Result<Upload, &'static str> {
    use std::io::Write;
    if data.len() > 70_000_000 {
        return Err("file");
    }
    let bytes = STANDARD.decode(data).map_err(|_| "file")?;
    let name: String = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .chars()
        .filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c))
        .take(120)
        .collect();
    let mut f = tempfile::Builder::new()
        .suffix(&format!("-{name}"))
        .tempfile()
        .map_err(|_| "file")?;
    f.write_all(&bytes).map_err(|_| "file")?;
    f.as_file().sync_all().map_err(|_| "file")?;
    let path = f.path().to_owned();
    let mut upload = Upload::prepare(path.clone(), Format::Photo)
        .or_else(|_| Upload::prepare(path.clone(), Format::Video))
        .or_else(|_| Upload::prepare(path, Format::File))?;
    upload.info.name = name;
    upload.pasted = Some(f);
    Ok(upload)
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
pub fn sticker_image(path: &Path, root: &Path) -> Option<String> {
    let p = path.canonicalize().ok()?;
    let root = root.canonicalize().ok()?;
    let saved = p.starts_with(root.join("saved"));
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
    let bytes = fs::read(p).ok()?;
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
pub async fn avatar(
    app: tauri::AppHandle,
    service: tauri::State<'_, Service>,
    id: i64,
) -> Result<Option<String>, &'static str> {
    use tauri::Manager;
    let (answer, rx) = oneshot::channel();
    enqueue(&service, Command::Avatar { id, answer }).await?;
    let Some(path) = rx.await.map_err(|_| "closed")? else {
        return Ok(None);
    };
    let root = app.path().app_local_data_dir().map_err(|_| "file")?;
    tauri::async_runtime::spawn_blocking(move || image(Path::new(&path), &root))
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
    fs::write(&png, b"changed").unwrap();
    assert!(photo.content(false).is_none());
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
fn nested_media_inputs() {
    let icon = PathBuf::from("icons/icon.ico");
    let doc = Upload::prepare(icon, Format::File).unwrap();
    let data = doc.content(false).unwrap();
    assert_eq!(data["document"]["document"]["@type"], "inputFileLocal");
    assert!(Upload::prepare("Cargo.toml".into(), Format::Video).is_err());
    assert!(Upload::prepare("Cargo.toml".into(), Format::Photo).is_err());
}
