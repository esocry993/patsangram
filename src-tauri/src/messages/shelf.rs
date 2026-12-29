use super::*;
use std::collections::VecDeque;

const LIMIT: usize = 6000;

// Files shown outside the open chat: profile photos, shared media, backgrounds.
// An avatar, a picker result and a file from a chat can have the same TDLib id.
// Only the latter keys expire when that chat becomes protected.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Source {
    General,
    Picker,
    // A repost may have different permissions for the very same file.
    Chat(i64, bool),
}
#[derive(Default)]
pub struct Shelf {
    pub items: Arc<HashMap<String, Attachment>>,
    photos: VecDeque<(i64, i64, String)>,
    keys: HashMap<(Source, i64), String>,
    order: VecDeque<(Source, i64, String)>,
}
impl Shelf {
    pub fn put(&mut self, a: Attachment) -> Attachment {
        self.store(Source::General, a)
    }
    pub(super) fn shared(&mut self, chat: i64, a: Attachment) -> Attachment {
        self.store(Source::Chat(chat, a.locked), a)
    }
    // A profile can show messages outside the current thread. Only grant bulk
    // operations for a photo actually returned for this chat, while its key lives.
    pub(super) fn photo(&mut self, chat: i64, id: i64, key: String) {
        if self.photos.len() >= LIMIT {
            self.photos.pop_front();
        }
        self.photos.push_back((chat, id, key));
    }
    pub(super) fn photo_file(&self, chat: i64, id: i64) -> Option<&Attachment> {
        let (_, _, key) = self
            .photos
            .iter()
            .rev()
            .find(|(c, m, _)| id > 0 && *c == chat && *m == id)?;
        self.items.get(key)
    }
    pub(super) fn has_photo(&self, chat: i64, id: i64) -> bool {
        self.photo_file(chat, id).is_some_and(|a| !a.locked)
    }
    pub(super) fn forget_photos(&mut self, chat: i64, ids: &[i64]) {
        self.photos
            .retain(|(c, m, _)| *c != chat || !ids.contains(m));
    }
    pub(super) fn animation(&mut self, a: Attachment) -> Attachment {
        self.store(Source::Picker, a)
    }
    pub(super) fn gif(&self, key: &str) -> Option<&Attachment> {
        let a = self.items.get(key)?;
        (a.is_gif() && self.keys.get(&(Source::Picker, a.file))? == key).then_some(a)
    }
    fn store(&mut self, source: Source, a: Attachment) -> Attachment {
        let id = (source, a.file);
        if let Some(old) = self.keys.get(&id).and_then(|k| self.items.get(k)) {
            return old.clone();
        }
        self.insert(source, a.clone());
        self.keys.insert(id, a.key.clone());
        a
    }
    fn insert(&mut self, source: Source, a: Attachment) {
        let items = Arc::make_mut(&mut self.items);
        if self.order.len() >= LIMIT {
            if let Some((source, file, key)) = self.order.pop_front() {
                if self.keys.get(&(source, file)) == Some(&key) {
                    self.keys.remove(&(source, file));
                }
                items.remove(&key);
            }
        }
        self.order.push_back((source, a.file, a.key.clone()));
        items.insert(a.key.clone(), a);
    }
    // A kept copy has its own key, independent of the shared media list.
    pub fn keep(&mut self, chat: i64, a: Attachment) {
        if let Some(old) = self.items.get(&a.key) {
            if !old.ready && a.ready {
                Arc::make_mut(&mut self.items).insert(a.key.clone(), a);
            }
        } else {
            self.insert(Source::Chat(chat, a.locked), a);
        }
    }
    pub(super) fn revoke(&mut self, chat: i64) {
        self.photos.retain(|(c, _, _)| *c != chat);
        self.order.retain(|(source, file, key)| {
            if !matches!(*source, Source::Chat(id, _) if id == chat) {
                return true;
            }
            self.keys.remove(&(*source, *file));
            Arc::make_mut(&mut self.items).remove(key);
            false
        });
    }
    // Returns whether the file is ready.
    pub fn arrived(&mut self, key: &str, file: &Value) -> bool {
        Arc::make_mut(&mut self.items)
            .get_mut(key)
            .is_some_and(|a| {
                a.update(file, true);
                a.ready
            })
    }
}

// The background of one chat, as chosen in Telegram.
#[derive(Clone, Default, Serialize)]
pub struct Wall {
    kind: &'static str,
    key: String,
    ready: bool,
    colors: Vec<String>,
    angle: i64,
    blur: bool,
    dim: i64,
    intensity: i64,
    inverted: bool,
}
impl Wall {
    fn parse(v: &Value, shelf: &mut Shelf) -> Option<(Self, Option<i64>)> {
        let b = &v["background"];
        let t = &b["type"];
        let mut wall = Wall {
            dim: num(&v["dark_theme_dimming"]).clamp(0, 100),
            blur: t["is_blurred"] == true,
            ..Default::default()
        };
        (wall.colors, wall.angle) = fill(&t["fill"]);
        wall.kind = match kind(t) {
            "backgroundTypeWallpaper" => "image",
            "backgroundTypePattern" => "pattern",
            "backgroundTypeFill" => "fill",
            _ => return None,
        };
        wall.intensity = num(&t["intensity"]);
        wall.inverted = t["is_inverted"] == true;
        if wall.kind == "fill" {
            wall.ready = true;
            return Some((wall, None));
        }
        let d = &b["document"];
        let kind = if wall.kind == "image" {
            "photo"
        } else {
            "pattern"
        };
        let a = shelf.put(Attachment::of(kind, &d["document"], d, "background")?);
        wall.key = a.key.clone();
        wall.ready = a.ready;
        Some((wall, (!a.ready).then_some(a.file)))
    }
}

impl Model {
    pub(super) fn wall(&mut self, mut send: impl FnMut(Value)) {
        let found = self
            .dialogs
            .background(self.thread.chat)
            .and_then(|v| Wall::parse(v, &mut self.shelf));
        self.thread.wall = found.map(|(wall, file)| {
            if let Some(id) = file {
                send(
                    json!({"@type":"downloadFile","file_id":id,"priority":16,"synchronous":true,"@extra":{"shelf":wall.key}}),
                )
            }
            wall
        });
        self.dirty = true;
    }
    pub(super) fn shelf_event(&mut self, v: &Value) {
        let Some(key) = v["@extra"]["shelf"].as_str() else {
            return;
        };
        let ready = self.shelf.arrived(key, v);
        if let Some(w) = self.thread.wall.as_mut().filter(|w| w.key == key) {
            w.ready = ready;
        }
        self.dirty = true;
    }
    // Keeps a temporary file until the program is closed: TDLib reads it later.
    pub(super) fn hold(&mut self, f: impl Into<crate::media::Kept>) -> Option<String> {
        let f = f.into();
        let path = f.file.path().to_str()?.to_owned();
        self.recordings.insert(path.clone(), f);
        Some(path)
    }
}

#[test]
fn evicting_a_kept_copy_preserves_the_same_file_on_the_shelf() {
    let mut shelf = Shelf::default();
    let audio =
        |id: usize| Attachment::of("audio", &json!({"id":id}), &Value::Null, "song.mp3").unwrap();
    let copy = audio(1);
    let key = copy.key.clone();
    shelf.keep(1, copy);
    let original = shelf.shared(1, audio(1));
    for id in 2..=LIMIT {
        shelf.shared(1, audio(id));
    }
    assert!(!shelf.items.contains_key(&key));
    assert_eq!(shelf.shared(1, audio(1)).key, original.key);
    assert_eq!(shelf.items.len(), LIMIT);
}
