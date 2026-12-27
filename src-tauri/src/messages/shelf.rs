use super::*;
use std::collections::VecDeque;

const LIMIT: usize = 6000;

// Files shown outside the open chat: profile photos, shared media, backgrounds.
#[derive(Default)]
pub struct Shelf {
    pub items: Arc<HashMap<String, Attachment>>,
    keys: HashMap<i64, String>,
    order: VecDeque<(i64, String)>,
}
impl Shelf {
    // One key for one file, so that it is downloaded and shown once.
    pub fn put(&mut self, a: Attachment) -> Attachment {
        if let Some(old) = self.keys.get(&a.file).and_then(|k| self.items.get(k)) {
            return old.clone();
        }
        let items = Arc::make_mut(&mut self.items);
        if self.order.len() >= LIMIT {
            if let Some((file, key)) = self.order.pop_front() {
                self.keys.remove(&file);
                items.remove(&key);
            }
        }
        self.keys.insert(a.file, a.key.clone());
        self.order.push_back((a.file, a.key.clone()));
        items.insert(a.key.clone(), a.clone());
        a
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
        let fill = &t["fill"];
        let color = |v: &Value| format!("#{:06x}", num(v) & 0xff_ffff);
        match kind(fill) {
            "backgroundFillSolid" => wall.colors = vec![color(&fill["color"])],
            "backgroundFillGradient" => {
                wall.colors = vec![color(&fill["top_color"]), color(&fill["bottom_color"])];
                wall.angle = num(&fill["rotation_angle"]);
            }
            "backgroundFillFreeformGradient" => {
                wall.colors = list(&fill["colors"]).iter().take(4).map(color).collect()
            }
            _ => {}
        }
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
    pub(super) fn hold(&mut self, f: tempfile::NamedTempFile) -> Option<String> {
        let path = f.path().to_str()?.to_owned();
        self.recordings.insert(path.clone(), f);
        Some(path)
    }
}
