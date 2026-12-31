use crate::{
    accounts::{Hub, Service},
    dialogs::*,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{
    http::{Request, Response},
    Manager,
};

// What is known about a track.
#[derive(Clone, Serialize)]
pub struct Song {
    title: String,
    artist: String,
    // Whether it makes sense to ask for the cover: it can also be inside the file.
    cover: bool,
    #[serde(skip)]
    art: i64,
}
fn none(id: &i64) -> bool {
    *id == 0
}
#[derive(Clone, Serialize)]
pub struct Attachment {
    pub key: String,
    pub kind: &'static str,
    pub name: String,
    size: i64,
    // Seconds, pixels and the sound picture, for the interface to draw.
    duration: i64,
    width: i64,
    height: i64,
    waveform: String,
    // A voice or a round video that somebody has listened to has no dot any more.
    pub heard: bool,
    // What is said in it, once Telegram was asked to listen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speech: Option<Value>,
    // The file that a sticker of the subscription throws around itself.
    #[serde(skip_serializing_if = "none")]
    pub burst: i64,
    // A tiny blurred preview from the message itself.
    mini: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    song: Option<Song>,
    // The set of a sticker, by which the others from it are shown.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub pack: String,
    // The copy was not saved before the message had been deleted.
    lost: bool,
    spoiler: bool,
    // It may be seen, but not taken away.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    pub progress: Option<u8>,
    pub ready: bool,
    pub failed: bool,
    #[serde(skip)]
    pub file: i64,
    #[serde(skip)]
    path: PathBuf,
    #[serde(skip)]
    pub selected: Option<crate::media::SelectedFile>,
}

// What the page may do with the file of a message.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub enum Access {
    // The message is to disappear, or nothing is known of it.
    #[default]
    Hidden,
    // It is seen and heard as in any client, but never copied, saved or forwarded.
    Seen,
    Free,
}
pub fn eligible(m: &Value) -> bool {
    m["can_be_saved"] == true && lasting(m)
}
// Not meant to disappear by itself.
pub fn lasting(m: &Value) -> bool {
    m["self_destruct_type"].is_null()
        && m["self_destruct_in"].as_f64().unwrap_or_default() == 0.0
        && m["auto_delete_in"].as_f64().unwrap_or_default() == 0.0
        && m["restriction_info"].is_null()
        && m["ephemeral_content"].is_null()
        && num(&m["ephemeral_message_id"]) == 0
}

pub fn filename(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .chars()
        .filter(|c| {
            !c.is_control()
                && !r#"\/:*?"<>|"#.contains(*c)
                && !matches!(*c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
        .take(180)
        .collect();
    let name = clean.trim_matches([' ', '.']);
    if name.is_empty() {
        fallback.to_owned()
    } else {
        name.to_owned()
    }
}

fn sticker(c: &Value) -> &Value {
    match kind(c) {
        "messageAnimatedEmoji" => &c["animated_emoji"]["sticker"],
        "messageGift" | "messageRefundedUpgradedGift" => &c["gift"]["sticker"],
        "messageUpgradedGift" => &c["gift"]["model"]["sticker"],
        _ => &c["sticker"],
    }
}
// These messages show a sticker of Telegram itself.
fn present(c: &Value) -> bool {
    matches!(
        kind(c),
        "messageGift"
            | "messageUpgradedGift"
            | "messageRefundedUpgradedGift"
            | "messageGiftedPremium"
            | "messagePremiumGiftCode"
            | "messageGiftedStars"
    )
}
pub fn largest(sizes: &Value) -> Option<&Value> {
    list(sizes)
        .iter()
        .filter(|s| num(&s["photo"]["id"]) > 0)
        .max_by_key(|s| num(&s["width"]).saturating_mul(num(&s["height"])))
}
// The main file of a message.
pub fn file(c: &Value) -> Option<&Value> {
    Some(match kind(c) {
        "messagePhoto" => &largest(&c["photo"]["sizes"])?["photo"],
        "messageVideo" => &c["video"]["video"],
        "messageDocument" => &c["document"]["document"],
        "messageAudio" => &c["audio"]["audio"],
        "messageAnimation" => &c["animation"]["animation"],
        "messageVoiceNote" => &c["voice_note"]["voice"],
        "messageVideoNote" => &c["video_note"]["video"],
        k if matches!(k, "messageSticker" | "messageAnimatedEmoji") || present(c) => {
            let s = sticker(c);
            match kind(&s["format"]) {
                "stickerFormatTgs" | "stickerFormatWebp" | "stickerFormatWebm" => &s["sticker"],
                _ => &s["thumbnail"]["file"],
            }
        }
        _ => return None,
    })
}

impl Song {
    fn parse(a: &Value) -> Self {
        let own = num(&a["album_cover_thumbnail"]["file"]["id"]);
        // Telegram finds a cover for many tracks that have none inside.
        let found = || {
            list(&a["external_album_covers"])
                .iter()
                .filter(|t| num(&t["file"]["id"]) > 0)
                .min_by_key(|t| (num(&t["width"]) < 100, num(&t["width"])))
                .map_or(0, |t| num(&t["file"]["id"]))
        };
        let art = if own > 0 { own } else { found() };
        Self {
            title: string(&a["title"]).into(),
            artist: string(&a["performer"]).into(),
            cover: true,
            art,
        }
    }
}
impl Attachment {
    // The file with the cover of a track.
    pub fn art(&self) -> Option<i64> {
        self.song.as_ref().map(|s| s.art).filter(|id| *id > 0)
    }
    pub fn is_song(&self) -> bool {
        self.song.is_some() && !self.lost
    }
    pub fn is_gif(&self) -> bool {
        self.kind == "gif" && !self.lost && !self.locked
    }
    // The same GIF, to be sent once more.
    pub fn as_animation(&self) -> Value {
        json!({"@type":"inputAnimation","animation":{"@type":"inputFileId","id":self.file},"thumbnail":null,
            "added_sticker_file_ids":[],"duration":self.duration,"width":self.width,"height":self.height})
    }
    // The same track, to be put into the own profile.
    pub fn as_audio(&self) -> Option<Value> {
        let s = self.song.as_ref()?;
        let short = |s: &str| s.chars().take(64).collect::<String>();
        Some(
            json!({"@type":"inputAudio","audio":{"@type":"inputFileId","id":self.file},"album_cover_thumbnail":null,
            "duration":self.duration,"title":short(&s.title),"performer":short(&s.artist)}),
        )
    }
    // The same sticker as Telegram describes it, for one that belongs to no set.
    pub fn as_sticker(&self) -> Value {
        let format = match self.kind {
            "tgs" => "stickerFormatTgs",
            "clip" => "stickerFormatWebm",
            _ => "stickerFormatWebp",
        };
        json!({"sticker":{"id":self.file},"format":{"@type":format},"width":self.width,"height":self.height,"emoji":""})
    }
    // A deleted message: only the local copy is left.
    pub fn saved(c: &Value, path: Option<PathBuf>) -> Option<Self> {
        let mut a = Self::parse(c)?;
        a.ready = path.as_ref().is_some_and(|p| p.is_file());
        a.lost = !a.ready;
        a.path = path.unwrap_or_default();
        // File numbers live only as long as the session, so neither the effect nor the cover
        // can be asked for.
        a.burst = 0;
        if let Some(song) = &mut a.song {
            song.art = 0;
            song.cover = a.ready;
        }
        Some(a)
    }
    pub fn shown(c: &Value, access: Access) -> Option<Self> {
        if access == Access::Hidden {
            return None;
        }
        let mut a = Self::parse(c)?;
        a.locked |= access == Access::Seen;
        Some(a)
    }
    pub fn parse(c: &Value) -> Option<Self> {
        if c["is_secret"] == true {
            return None;
        }
        let file = file(c)?;
        // The object with the size, duration and preview of the media.
        let (format, media, name): (_, _, String) = match kind(c) {
            "messagePhoto" => ("photo", largest(&c["photo"]["sizes"])?, "photo.jpg".into()),
            "messageVideo" => (
                "video",
                &c["video"],
                filename(string(&c["video"]["file_name"]), "video.mp4"),
            ),
            "messageDocument" => (
                "file",
                &c["document"],
                filename(string(&c["document"]["file_name"]), "file"),
            ),
            "messageAudio" => {
                let a = &c["audio"];
                let title = match (string(&a["performer"]), string(&a["title"])) {
                    (_, "") => string(&a["file_name"]).to_owned(),
                    ("", title) => format!("{title}.mp3"),
                    (who, title) => format!("{who} - {title}.mp3"),
                };
                ("audio", a, filename(&title, "audio.mp3"))
            }
            k if matches!(k, "messageSticker" | "messageAnimatedEmoji") || present(c) => {
                let s = sticker(c);
                let (format, name) = match kind(&s["format"]) {
                    "stickerFormatTgs" => ("tgs", "sticker.tgs"),
                    "stickerFormatWebm" => ("clip", "sticker.webm"),
                    _ => ("sticker", "sticker.webp"),
                };
                (format, s, name.into())
            }
            "messageVoiceNote" => ("voice", &c["voice_note"], "voice.ogg".into()),
            "messageVideoNote" => ("round", &c["video_note"], "video.mp4".into()),
            "messageAnimation" => (
                "gif",
                &c["animation"],
                filename(string(&c["animation"]["file_name"]), "animation.mp4"),
            ),
            _ => return None,
        };
        let mini = if format == "photo" {
            &c["photo"]["minithumbnail"]
        } else {
            &media["minithumbnail"]
        };
        let mut a = Self::of(format, file, media, &name)?;
        a.mini = string(&mini["data"]).into();
        if format == "audio" {
            a.mini = string(&media["album_cover_minithumbnail"]["data"]).into();
            a.song = Some(Song::parse(media));
        }
        a.spoiler = c["has_spoiler"] == true;
        a.heard = match kind(c) {
            "messageVoiceNote" => c["is_listened"] != false,
            "messageVideoNote" => c["is_viewed"] != false,
            _ => true,
        };
        // The set of the usual animated emoji belongs to Telegram itself.
        let s = sticker(c);
        if kind(c) == "messageSticker"
            || kind(c) == "messageAnimatedEmoji"
                && kind(&s["full_type"]) == "stickerFullTypeCustomEmoji"
        {
            let set = string(&s["set_id"]);
            a.pack = if set.is_empty() { "0" } else { set }.into();
        }
        Some(a)
    }
    // A file with the object that describes it.
    pub fn of(kind: &'static str, file: &Value, media: &Value, name: &str) -> Option<Self> {
        let id = num(&file["id"]);
        if id <= 0 {
            return None;
        }
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).ok()?;
        Some(Self {
            key: format!("{:032x}", u128::from_ne_bytes(random)),
            kind,
            file: id,
            name: name.into(),
            size: num(&file["size"]).max(num(&file["expected_size"])),
            // The video of a story has a fraction of a second.
            duration: media["duration"].as_f64().unwrap_or_default().round() as i64,
            width: num(&media["width"]),
            height: num(&media["height"]),
            waveform: string(&media["waveform"]).into(),
            heard: true,
            speech: crate::messages::perks::words(media),
            burst: num(&media["full_type"]["premium_animation"]["id"]),
            mini: string(&media["minithumbnail"]["data"]).into(),
            song: None,
            pack: String::new(),
            lost: false,
            spoiler: false,
            locked: false,
            progress: None,
            ready: false,
            failed: false,
            path: PathBuf::new(),
            selected: None,
        })
    }
    // The same file in a message that has changed: what is loaded stays, and the page goes on
    // showing and playing it.
    pub fn keep(&mut self, old: Self) {
        if old.file == self.file && old.kind == self.kind {
            *self = Self {
                name: std::mem::take(&mut self.name),
                size: self.size,
                heard: self.heard,
                speech: self.speech.take(),
                mini: std::mem::take(&mut self.mini),
                song: self.song.take(),
                spoiler: self.spoiler,
                locked: self.locked,
                ..old
            }
        }
    }
    pub fn update(&mut self, f: &Value, done: bool) {
        if done {
            self.progress = None;
            self.ready = num(&f["id"]) == self.file
                && f["local"]["is_downloading_completed"] == true
                && !string(&f["local"]["path"]).is_empty();
            self.failed = !self.ready;
            if self.ready {
                self.path = PathBuf::from(string(&f["local"]["path"]));
            }
        } else if self.progress.is_some() && self.size > 0 {
            self.progress = Some(
                (num(&f["local"]["downloaded_size"]).saturating_mul(100) / self.size).clamp(0, 99)
                    as u8,
            );
        }
    }
    // `dir` belongs to the account, `base` holds the copies of deleted messages of them all.
    fn source(&self, dir: &Path, base: &Path) -> Option<PathBuf> {
        if !self.ready {
            return None;
        }
        let path = self.path.canonicalize().ok()?;
        if self.selected.as_ref().is_some_and(|s| s.matches(&path)) {
            return Some(path);
        }
        let root = dir.canonicalize().ok()?;
        let valid = path.starts_with(base.canonicalize().ok()?.join("saved"))
            || ["files", "td"].iter().any(|base| {
                [
                    "stickers",
                    "thumbnails",
                    "video_stickers",
                    "animated_stickers",
                    "custom_emoji",
                    "photos",
                    "videos",
                    "documents",
                    "music",
                    "voice",
                    "animations",
                    "audio",
                    "voice_notes",
                    "video_notes",
                    "wallpapers",
                    "profile_photos",
                    "stories",
                ]
                .iter()
                .any(|folder| path.starts_with(root.join(base).join(folder)))
            });
        (valid && path.is_file()).then_some(path)
    }
}

// A key is random and long, so it belongs to one file of one account.
fn owned(app: &tauri::AppHandle, key: &str) -> Option<(Attachment, PathBuf, Arc<Service>)> {
    app.state::<Hub>().all().into_iter().find_map(|s| {
        let media = s.inbox.borrow().resource(key)?;
        let path = media.source(&s.dir, &s.root)?;
        Some((media, path, s))
    })
}
pub fn resolve(app: &tauri::AppHandle, key: &str) -> Option<(Attachment, PathBuf)> {
    owned(app, key).map(|(media, path, _)| (media, path))
}

#[tauri::command]
pub async fn animation(app: tauri::AppHandle, key: String) -> Result<String, ()> {
    tauri::async_runtime::spawn_blocking(move || {
        let (a, path, s) = owned(&app, &key).ok_or(())?;
        if !matches!(a.kind, "tgs" | "pattern") {
            return Err(());
        }
        crate::media::sticker_image(&path, &s.dir, &s.root).ok_or(())
    })
    .await
    .map_err(|_| ())?
}

pub fn copy_to(source: &Path, destination: &Path) -> std::io::Result<()> {
    let mut input = File::open(source)?;
    let mut tmp = tempfile::NamedTempFile::new_in(
        destination
            .parent()
            .ok_or(std::io::ErrorKind::InvalidInput)?,
    )?;
    std::io::copy(&mut input, &mut tmp)?;
    tmp.as_file().sync_all()?;
    tmp.persist(destination)?;
    Ok(())
}

#[tauri::command]
pub async fn save_attachment(app: tauri::AppHandle, key: String) -> Result<bool, ()> {
    tauri::async_runtime::spawn_blocking(move || {
        let (a, _) = resolve(&app, &key).filter(|(a, _)| !a.locked).ok_or(())?;
        let Some(target) = rfd::FileDialog::new().set_file_name(a.name).save_file() else {
            return Ok(false);
        };
        // The chat can become protected while the save dialog is open.
        let (_, source) = resolve(&app, &key).filter(|(a, _)| !a.locked).ok_or(())?;
        if target.canonicalize().ok().as_ref() == Some(&source) {
            return Err(());
        }
        copy_to(&source, &target).map_err(|_| ())?;
        Ok(true)
    })
    .await
    .map_err(|_| ())?
}

// A picture that was drawn on in the photo window.
#[tauri::command]
pub async fn save_picture(name: String, data: String) -> Result<bool, ()> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = STANDARD.decode(data).map_err(|_| ())?;
        imagesize::blob_size(&bytes).map_err(|_| ())?;
        let name = filename(&name, "photo.jpg");
        let Some(target) = rfd::FileDialog::new().set_file_name(name).save_file() else {
            return Ok(false);
        };
        std::fs::write(target, bytes).map_err(|_| ())?;
        Ok(true)
    })
    .await
    .map_err(|_| ())?
}

const CHUNK: u64 = 2 * 1024 * 1024;
fn bounds(header: &str, size: u64) -> Option<(u64, u64)> {
    let (a, b) = header.strip_prefix("bytes=")?.split_once('-')?;
    let last = size.checked_sub(1)?;
    let (start, end) = if a.is_empty() {
        (size.saturating_sub(b.parse().ok()?), last)
    } else {
        (
            a.parse::<u64>().ok()?,
            if b.is_empty() {
                last
            } else {
                b.parse::<u64>().ok()?.min(last)
            },
        )
    };
    (start <= end).then(|| (start, end.min(start.saturating_add(CHUNK - 1))))
}
fn serve(path: &Path, format: &str, request: &Request<Vec<u8>>) -> Option<Response<Vec<u8>>> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    if len == 0 {
        return None;
    }
    let mut head = [0; 12];
    file.read_exact(&mut head).ok()?;
    // A GIF and a round message are ordinary videos.
    let format = match format {
        "gif" | "round" => "video",
        f => f,
    };
    let mime = match format {
        "audio" if head.starts_with(b"ID3") || head[0] == 255 && head[1] & 224 == 224 => {
            "audio/mpeg"
        }
        "audio" if &head[4..8] == b"ftyp" => "audio/mp4",
        "audio" if head.starts_with(b"OggS") => "audio/ogg",
        "audio" if head.starts_with(b"fLaC") => "audio/flac",
        "audio" if head.starts_with(b"RIFF") => "audio/wav",
        "voice" if head.starts_with(b"OggS") => "audio/ogg",
        "voice" if &head[4..8] == b"ftyp" => "audio/mp4",
        "clip" if head.starts_with(&[26, 69, 223, 163]) => "video/webm",
        "sticker" if &head[8..] == b"WEBP" => "image/webp",
        "sticker" if head.starts_with(&[255, 216, 255]) => "image/jpeg",
        "video" if &head[4..8] == b"ftyp" => "video/mp4",
        "video" if head.starts_with(&[26, 69, 223, 163]) => "video/webm",
        "photo" if head.starts_with(&[255, 216, 255]) => "image/jpeg",
        "photo" if head.starts_with(b"\x89PNG") => "image/png",
        "photo" if &head[8..] == b"WEBP" => "image/webp",
        _ => return None,
    };
    let mut builder = Response::builder()
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("X-Content-Type-Options", "nosniff")
        // Lets the interface copy a picture: the protocol answers only the windows of the program.
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-store");
    let range = request.headers().get("range").and_then(|h| h.to_str().ok());
    let (start, end) = if let Some(raw) = range {
        let Some((start, end)) = bounds(raw, len) else {
            return builder
                .status(416)
                .header("Content-Range", format!("bytes */{len}"))
                .body(vec![])
                .ok();
        };
        builder = builder
            .status(206)
            .header("Content-Range", format!("bytes {start}-{end}/{len}"));
        (start, end)
    } else if matches!(format, "video" | "voice" | "audio")
        && len > CHUNK
        && request.method() != "HEAD"
    {
        builder = builder
            .status(206)
            .header("Content-Range", format!("bytes 0-{}/{len}", CHUNK - 1));
        (0, CHUNK - 1)
    } else {
        (0, len - 1)
    };
    let bytes = end - start + 1;
    let mut data = Vec::new();
    if request.method() != "HEAD" {
        if bytes > 16 * 1024 * 1024 {
            return None;
        }
        file.seek(SeekFrom::Start(start)).ok()?;
        data.resize(bytes as usize, 0);
        file.read_exact(&mut data).ok()?;
    }
    builder.header("Content-Length", bytes).body(data).ok()
}
pub fn stream(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let key = request.uri().path().trim_start_matches('/');
        // "wallpaper" of the first account, "wallpaper-2" of another one.
        let wall = key.strip_prefix("wallpaper").map(|rest| match rest {
            "" => Some(0),
            n => n.strip_prefix('-').and_then(|n| n.parse().ok()),
        });
        let response = if let Some(slot) = wall {
            slot.and_then(|slot| app.state::<Hub>().service(slot))
                .and_then(|s| crate::desktop::wallpaper_path(&s))
                .and_then(|p| serve(&p, "photo", &request))
        } else {
            resolve(&app, key).and_then(|(a, path)| serve(&path, a.kind, &request))
        };
        let response =
            response.unwrap_or_else(|| Response::builder().status(404).body(vec![]).unwrap());
        responder.respond(response);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn ranges_and_copy() {
        assert_eq!(bounds("bytes=-5", 20), Some((15, 19)));
        assert_eq!(bounds("bytes=20-", 20), None);
        assert_eq!(bounds("bytes=0-", CHUNK * 4), Some((0, CHUNK - 1)));
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("movie");
        std::fs::write(&p, b"0000ftypisom12345678").unwrap();
        let req = Request::builder()
            .header("Range", "bytes=4-7")
            .body(vec![])
            .unwrap();
        let response = serve(&p, "video", &req).unwrap();
        assert_eq!(response.status(), 206);
        assert_eq!(response.body(), b"ftyp");
        let dest = dir.path().join("copy");
        copy_to(&p, &dest).unwrap();
        assert_eq!(std::fs::read(p).unwrap(), std::fs::read(dest).unwrap());
    }
    #[test]
    fn restrict_photo_to_tdlib_cache() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("files/photos");
        std::fs::create_dir_all(&dir).unwrap();
        let photo = dir.join("tiny.png");
        use base64::{engine::general_purpose::STANDARD, Engine};
        let bytes=STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=").unwrap();
        std::fs::write(&photo, &bytes).unwrap();
        let mut a=Attachment::parse(&json!({"@type":"messagePhoto","photo":{"sizes":[{"width":1,"height":1,"photo":{"id":1}}]}})).unwrap();
        a.update(
            &json!({"id":1,"local":{"is_downloading_completed":true,"path":photo}}),
            true,
        );
        // Another account does not get to the files of this one.
        let other = root.path().join("accounts/1");
        std::fs::create_dir_all(&other).unwrap();
        assert!(a.source(&other, root.path()).is_none());
        let path = a.source(root.path(), root.path()).unwrap();
        let result = serve(&path, "photo", &Request::new(vec![])).unwrap();
        assert_eq!(result.headers()["content-type"], "image/png");
        assert_eq!(result.body(), &bytes);
        a.path = root.path().join("private");
        std::fs::write(&a.path, &bytes).unwrap();
        assert!(a.source(root.path(), root.path()).is_none())
    }
    #[test]
    fn media_details_reach_the_interface() {
        let voice = json!({"@type":"messageVoiceNote","voice_note":{"duration":7,"waveform":"Dw==","voice":{"id":4,"size":10}}});
        let a = Attachment::parse(&voice).unwrap();
        assert_eq!(
            (a.kind, a.duration, a.waveform.as_str(), a.file),
            ("voice", 7, "Dw==", 4)
        );
        let round =
            json!({"@type":"messageVideoNote","video_note":{"duration":3,"video":{"id":5}}});
        assert_eq!(Attachment::parse(&round).unwrap().kind, "round");
        let story = json!({"@type":"messageVideo","video":{"duration":28.4,"width":720,"height":1280,"video":{"id":5}}});
        assert_eq!(Attachment::parse(&story).unwrap().duration, 28);
        let song = json!({"@type":"messageAudio","audio":{"title":"Песня","performer":"Кто-то","audio":{"id":6}}});
        assert_eq!(Attachment::parse(&song).unwrap().name, "Кто-то - Песня.mp3");
        assert_eq!(Attachment::parse(&song).unwrap().art(), None);
        // The own cover is better than the one that Telegram has found.
        let mut with = song.clone();
        with["audio"]["external_album_covers"] =
            json!([{"width":600,"file":{"id":8}},{"width":100,"file":{"id":7}}]);
        assert_eq!(Attachment::parse(&with).unwrap().art(), Some(7));
        with["audio"]["album_cover_thumbnail"] = json!({"width":320,"file":{"id":9}});
        with["audio"]["album_cover_minithumbnail"] = json!({"data":"AAAA"});
        let a = Attachment::parse(&with).unwrap();
        assert_eq!((a.art(), a.mini.as_str()), (Some(9), "AAAA"));
        let shown = serde_json::to_value(&a).unwrap();
        assert_eq!(
            shown["song"],
            serde_json::json!({"title":"Песня","artist":"Кто-то","cover":true})
        );
        assert_eq!(Attachment::saved(&with, None).unwrap().art(), None);
        let gone = Attachment::saved(&voice, None).unwrap();
        assert!(gone.lost && !gone.ready);
        // The copy of a deleted voice message is served like the original.
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("saved/1");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("0a");
        std::fs::write(&path, b"OggS and the rest").unwrap();
        let a = Attachment::saved(&voice, Some(path)).unwrap();
        let source = a.source(root.path(), root.path()).unwrap();
        let answer = serve(&source, a.kind, &Request::new(vec![])).unwrap();
        assert_eq!(answer.headers()["content-type"], "audio/ogg");
        let id3 = root.path().join("song");
        std::fs::write(&id3, b"ID3 and the rest").unwrap();
        assert!(serve(&id3, "audio", &Request::new(vec![])).is_some());
        assert!(serve(&id3, "video", &Request::new(vec![])).is_none());
    }
    #[test]
    fn photo_and_permissions() {
        let mut c = json!({"@type":"messagePhoto","photo":{"sizes":[{"width":640,"height":480,"photo":{"id":9}},{"width":12,"height":20,"photo":{"id":2}}]}});
        assert_eq!(Attachment::parse(&c).unwrap().file, 9);
        c["is_secret"] = json!(true);
        assert!(Attachment::parse(&c).is_none());
        assert!(!eligible(&json!({"can_be_saved":true,"auto_delete_in":1})));
        assert!(!eligible(&json!({"can_be_saved":false})));
        // It is not to be taken away, but there is no reason to hide it.
        assert!(lasting(&json!({"can_be_saved":false})));
        assert!(!lasting(
            &json!({"can_be_saved":false,"self_destruct_in":3.0})
        ));
        let c = json!({"@type":"messagePhoto","photo":{"sizes":[{"type":"x","width":9,"height":9,"photo":{"id":5,"size":1,"local":{},"remote":{}}}]}});
        assert!(Attachment::shown(&c, Access::Hidden).is_none());
        assert!(Attachment::shown(&c, Access::Seen).unwrap().locked);
        assert!(!Attachment::shown(&c, Access::Free).unwrap().locked);
        assert_eq!(filename("../folder\\dev:1", "file"), "folderdev1");
    }
}
