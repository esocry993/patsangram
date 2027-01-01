// Emoji as Telegram shows them. Their pictures belong to Apple, so neither the repository nor the
// installer has them: a released program takes the open set of emoji-data once, puts its pictures
// into a copy of the own font and keeps that in the profile. Until then, and without a network,
// the page has the font it came with. The request is the same for everybody.
use crate::{releases, web};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    io::Write,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex, OnceLock},
    time::Duration,
};
use tauri::{
    utils::assets::{AssetKey, AssetsIter, CspHash},
    Assets, Wry,
};
use tokio::sync::watch;

// The same file in both places. Whatever does not have this sum is thrown away.
const FROM: [(&str, &str); 2] = [
    (
        "raw.githubusercontent.com",
        "/iamcal/emoji-data/v16.0.0/sheet_apple_64.png",
    ),
    (
        "cdn.jsdelivr.net",
        "/npm/emoji-datasource-apple@16.0.0/img/apple/sheets/64.png",
    ),
];
const SUM: &str = "22f08351cbdbf86192388411df64fa2044027a47fbe31db3f0dace39fb52c639";
const SIZE: usize = 19_999_794;
const HALF: &str = "half-";
// For every glyph of the font its column and row on the sheet, see scripts/emoji_map.mjs.
const MAP: &[u8] = include_bytes!("emoji.map");
const NONE: u16 = u16::MAX;
// A picture, and the one clear dot around it on the sheet.
const SIDE: usize = 64;
const STEP: usize = SIDE + 2;

static PLACE: OnceLock<PathBuf> = OnceLock::new();
// What the open pages wait for: the address of the font once it has other pictures, or nothing
// if it will not get them while the program runs.
static NEWS: LazyLock<watch::Sender<Option<Option<String>>>> =
    LazyLock::new(|| watch::channel(None).0);

// The name of the font changes with its content, so a new one never gets the pictures that
// were put into the former.
fn kept(key: &str) -> Option<PathBuf> {
    let name = key.trim_start_matches('/').strip_prefix("assets/")?;
    if !name.starts_with("emoji-") || !name.ends_with(".ttf") || name.contains(['/', '\\']) {
        return None;
    }
    Some(PLACE.get()?.join(format!("{}-{name}", &SUM[..8])))
}
// A spoilt font would leave the page without any emoji, so its sum is written behind it. It is
// counted once: several windows ask for the font, and it is long.
static WHOLE: Mutex<Option<(PathBuf, [u8; 32])>> = Mutex::new(None);
fn read(key: &str) -> Option<Vec<u8>> {
    let file = kept(key)?;
    let mut font = std::fs::read(&file).ok()?;
    let sum: [u8; 32] = font
        .split_off(font.len().checked_sub(32)?)
        .try_into()
        .ok()?;
    let known = Some((file, sum));
    let mut whole = WHOLE.lock().ok()?;
    if *whole != known {
        if Sha256::digest(&font)[..] != sum {
            return None;
        }
        *whole = known;
    }
    Some(font)
}

// The files of the page. Only the font of the emoji may come from the disk.
pub struct Pages(Option<Box<dyn Assets<Wry>>>);
impl Pages {
    pub fn over(context: &mut tauri::Context<Wry>) {
        let own = context.set_assets(Box::new(Pages(None)));
        context.set_assets(Box::new(Pages(Some(own))));
    }
}
impl Assets<Wry> for Pages {
    fn setup(&self, app: &tauri::App<Wry>) {
        if let Some(own) = &self.0 {
            own.setup(app)
        }
    }
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        match read(key.as_ref()) {
            Some(font) => Some(Cow::Owned(font)),
            None => self.0.as_ref()?.get(key),
        }
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        match &self.0 {
            Some(own) => own.iter(),
            None => Box::new(std::iter::empty()),
        }
    }
    fn csp_hashes(&self, page: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        match &self.0 {
            Some(own) => own.csp_hashes(page),
            None => Box::new(std::iter::empty()),
        }
    }
}

pub fn start(app: &tauri::AppHandle, dir: &Path) {
    let _ = PLACE.set(dir.join("emoji"));
    let app = app.clone();
    std::thread::spawn(move || {
        let key = app
            .asset_resolver()
            .iter()
            .map(|(key, _)| key.into_owned())
            .find(|key| kept(key).is_some());
        let news = key.filter(|key| read(key).is_none() && releases::asks());
        let news = news.filter(|key| {
            // The first seconds belong to the chats.
            std::thread::sleep(Duration::from_secs(5));
            app.asset_resolver()
                .get(key.clone())
                .is_some_and(|font| fetched(key, &font.bytes))
        });
        NEWS.send_replace(Some(news));
    });
}
fn fetched(key: &str, font: &[u8]) -> bool {
    let mut pause = Duration::from_secs(60);
    let sheet = loop {
        if let Some(sheet) = FROM.iter().find_map(|(host, path)| fetch(host, path)) {
            break sheet;
        }
        std::thread::sleep(pause);
        pause = (pause * 4).min(Duration::from_secs(6 * 3600));
    };
    Sheet::open(&sheet)
        .and_then(|sheet| dress(font, MAP, &sheet))
        .is_some_and(|font| keep(key, &font).is_some())
}
fn fetch(host: &str, path: &str) -> Option<Vec<u8>> {
    let mut body = Vec::with_capacity(SIZE);
    let status = web::send(
        &web::Ask {
            method: "GET",
            host,
            path,
            headers: "Accept: image/png\r\n",
            body: &[],
            follow: true,
        },
        &mut |part| {
            body.extend_from_slice(part);
            body.len() <= SIZE
        },
    );
    let sum = Sha256::digest(&body)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    (status == Some(200) && sum == SUM).then_some(body)
}
fn keep(key: &str, font: &[u8]) -> Option<()> {
    let (place, file) = (PLACE.get()?, kept(key)?);
    std::fs::create_dir_all(place).ok()?;
    // Without room on the disk the half of it goes by itself.
    let mut half = tempfile::Builder::new()
        .prefix(HALF)
        .tempfile_in(place)
        .ok()?;
    half.write_all(font).ok()?;
    half.write_all(&Sha256::digest(font)).ok()?;
    half.persist(&file).ok()?;
    // The fonts of former versions, and what was left when the program was closed half-way.
    for old in std::fs::read_dir(place).ok()?.flatten() {
        let name = old.file_name().to_string_lossy().into_owned();
        let own = name.starts_with(HALF) || (name.contains("-emoji-") && name.ends_with(".ttf"));
        if own && old.path() != file {
            let _ = std::fs::remove_file(old.path());
        }
    }
    Some(())
}
// Answers when the font has got its pictures while the page was open.
#[tauri::command]
pub async fn emoji() -> Option<String> {
    let mut news = NEWS.subscribe();
    let told = news.wait_for(Option::is_some).await.ok()?.clone();
    told.flatten()
}

fn two(from: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_be_bytes(from.get(at..at + 2)?.try_into().ok()?) as usize)
}
fn four(from: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(from.get(at..at + 4)?.try_into().ok()?) as usize)
}

struct Table {
    tag: [u8; 4],
    at: usize,
    size: usize,
}
fn tables(font: &[u8]) -> Option<Vec<Table>> {
    (0..two(font, 4)?)
        .map(|i| {
            let line = 12 + i * 16;
            Some(Table {
                tag: font.get(line..line + 4)?.try_into().ok()?,
                at: four(font, line + 8)?,
                size: four(font, line + 12)?,
            })
        })
        .collect()
}
// The same font with the pictures of the sheet. What the sheet lacks keeps its own. Sums of
// tables are left as they were: the browser counts them anew and nobody else reads the file.
fn dress(font: &[u8], map: &[u8], sheet: &Sheet) -> Option<Vec<u8>> {
    let tables = tables(font)?;
    let table = |tag: &[u8; 4]| {
        let t = tables.iter().find(|t| t.tag == *tag)?;
        font.get(t.at..t.at + t.size)
    };
    let (mut places, pictures) = (table(b"CBLC")?.to_vec(), table(b"CBDT")?);
    // One size and one run of glyphs, as emoji_font.py writes them.
    let run = four(&places, 8)?;
    if (four(&places, 4)?, four(&places, 16)?) != (1, 1) {
        return None;
    }
    let (first, last) = (two(&places, run)?, two(&places, run + 2)?);
    let list = run + four(&places, run + 4)?;
    if (two(&places, list)?, two(&places, list + 2)?) != (1, 17) {
        return None;
    }
    let base = four(&places, list + 4)?;
    let mut new = pictures.get(..base)?.to_vec();
    let mut from = base + four(&places, list + 8)?;
    for glyph in first..=last {
        let line = list + 12 + (glyph - first) * 4;
        let to = base + four(&places, line)?;
        let own = pictures.get(from..to)?;
        from = to;
        // Five bytes of measures, the length, the picture.
        let place = u16::from_le_bytes(map.get(glyph * 2..glyph * 2 + 2)?.try_into().ok()?);
        if place == NONE {
            new.extend_from_slice(own);
        } else {
            let picture = sheet.picture((place & 255) as usize, (place >> 8) as usize)?;
            new.extend_from_slice(own.get(..5)?);
            new.extend_from_slice(&(picture.len() as u32).to_be_bytes());
            new.extend_from_slice(&picture);
        }
        let end = ((new.len() - base) as u32).to_be_bytes();
        places.get_mut(line..line + 4)?.copy_from_slice(&end);
    }
    let mut out = font.get(..12 + tables.len() * 16)?.to_vec();
    for (i, t) in tables.iter().enumerate() {
        let body = match &t.tag {
            b"CBLC" => &places,
            b"CBDT" => &new,
            tag => table(tag)?,
        };
        let line = 12 + i * 16;
        let at = out.len() as u32;
        out[line + 8..line + 12].copy_from_slice(&at.to_be_bytes());
        out[line + 12..line + 16].copy_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(body);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    Some(out)
}

// A PNG of four bytes a dot, the only kind that is needed here.
struct Sheet {
    wide: usize,
    dots: Vec<u8>,
}
const HEAD: &[u8] = b"\x89PNG\r\n\x1a\n";
// How a byte is foretold by the ones to the left, above and between them.
fn foretold(kind: u8, left: u8, up: u8, corner: u8) -> u8 {
    match kind {
        1 => left,
        2 => up,
        3 => ((left as u16 + up as u16) / 2) as u8,
        4 => {
            let (a, b, c) = (left as i16, up as i16, corner as i16);
            let (to_left, to_up, to_corner) = ((b - c).abs(), (a - c).abs(), (a + b - 2 * c).abs());
            if to_left <= to_up && to_left <= to_corner {
                left
            } else if to_up <= to_corner {
                up
            } else {
                corner
            }
        }
        _ => 0,
    }
}
impl Sheet {
    fn open(png: &[u8]) -> Option<Self> {
        let (mut at, mut packed, mut size) = (HEAD.len(), vec![], None);
        if !png.starts_with(HEAD) {
            return None;
        }
        loop {
            let long = four(png, at)?;
            let body = png.get(at + 8..at + 8 + long)?;
            match &png[at + 4..at + 8] {
                b"IHDR" if body.get(8..)? == [8, 6, 0, 0, 0] => {
                    size = Some((four(body, 0)?, four(body, 4)?))
                }
                b"IHDR" => return None,
                b"IDAT" => packed.extend_from_slice(body),
                b"IEND" => break,
                _ => {}
            }
            at += 12 + long;
        }
        let (wide, high) = size.filter(|(w, h)| *w <= 8192 && *h <= 8192)?;
        let line = wide * 4;
        let raw =
            miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(&packed, (line + 1) * high)
                .ok()?;
        if raw.len() != (line + 1) * high {
            return None;
        }
        let mut dots = vec![0u8; line * high];
        for y in 0..high {
            let (kind, from) = (raw[y * (line + 1)], y * (line + 1) + 1);
            for x in 0..line {
                let here = y * line + x;
                let left = if x < 4 { 0 } else { dots[here - 4] };
                let up = if y == 0 { 0 } else { dots[here - line] };
                let corner = if x < 4 || y == 0 {
                    0
                } else {
                    dots[here - line - 4]
                };
                dots[here] = raw[from + x].wrapping_add(foretold(kind, left, up, corner));
            }
        }
        Some(Self { wide, dots })
    }
    fn picture(&self, column: usize, row: usize) -> Option<Vec<u8>> {
        let (x, y) = (column * STEP + 1, row * STEP + 1);
        if x + SIDE > self.wide {
            return None;
        }
        let mut dots = Vec::with_capacity(SIDE * SIDE * 4);
        for line in y..y + SIDE {
            let from = (line * self.wide + x) * 4;
            dots.extend_from_slice(self.dots.get(from..from + SIDE * 4)?);
        }
        Some(png(SIDE, &mut dots))
    }
}
fn png(wide: usize, dots: &mut [u8]) -> Vec<u8> {
    // The colour of a dot nobody sees only takes room.
    for dot in dots.chunks_exact_mut(4).filter(|dot| dot[3] == 0) {
        dot.fill(0);
    }
    let line = wide * 4;
    let high = dots.len() / line;
    let mut raw = Vec::with_capacity(dots.len() + high);
    for y in 0..high {
        // Of all ways to tell a line the one with the smallest numbers is packed best.
        let told = (0..5u8).map(|kind| {
            let mut told = vec![kind];
            told.extend((0..line).map(|x| {
                let here = y * line + x;
                let left = if x < 4 { 0 } else { dots[here - 4] };
                let up = if y == 0 { 0 } else { dots[here - line] };
                let corner = if x < 4 || y == 0 {
                    0
                } else {
                    dots[here - line - 4]
                };
                dots[here].wrapping_sub(foretold(kind, left, up, corner))
            }));
            told
        });
        let weight = |told: &Vec<u8>| -> u32 {
            let far = |b: &u8| (*b as i8).unsigned_abs() as u32;
            told[1..].iter().map(far).sum()
        };
        raw.extend(told.min_by_key(weight).unwrap_or_default());
    }
    let mut out = HEAD.to_vec();
    let mut part = |tag: &[u8; 4], body: &[u8]| {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        let from = out.len();
        out.extend_from_slice(tag);
        out.extend_from_slice(body);
        let sum = crc(&out[from..]);
        out.extend_from_slice(&sum.to_be_bytes());
    };
    let mut size = vec![];
    size.extend_from_slice(&(wide as u32).to_be_bytes());
    size.extend_from_slice(&(high as u32).to_be_bytes());
    size.extend_from_slice(&[8, 6, 0, 0, 0]);
    part(b"IHDR", &size);
    part(
        b"IDAT",
        &miniz_oxide::deflate::compress_to_vec_zlib(&raw, 9),
    );
    part(b"IEND", &[]);
    out
}
fn crc(of: &[u8]) -> u32 {
    !of.iter().fold(!0, |sum, byte| {
        (0..8).fold(sum ^ *byte as u32, |s, _| {
            (s >> 1) ^ (0xedb8_8320 & (s & 1).wrapping_neg())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FONT: &[u8] = include_bytes!("../../src/assets/emoji.ttf");
    fn table<'a>(font: &'a [u8], tag: &[u8; 4]) -> &'a [u8] {
        let t = tables(font).unwrap();
        let t = t.iter().find(|t| t.tag == *tag).unwrap();
        &font[t.at..t.at + t.size]
    }
    // The picture of every glyph that has one.
    fn pictures(font: &[u8]) -> Vec<(usize, Vec<u8>)> {
        let (places, all) = (table(font, b"CBLC"), table(font, b"CBDT"));
        let run = four(places, 8).unwrap();
        let (first, last) = (two(places, run).unwrap(), two(places, run + 2).unwrap());
        let list = run + four(places, run + 4).unwrap();
        let base = four(places, list + 4).unwrap();
        let at = |i: usize| base + four(places, list + 8 + i * 4).unwrap();
        (first..=last)
            .map(|g| {
                let one = &all[at(g - first)..at(g - first + 1)];
                assert_eq!(four(one, 5), Some(one.len() - 9));
                (g, one[9..].to_vec())
            })
            .collect()
    }
    fn place(map: &[u8], glyph: usize) -> u16 {
        u16::from_le_bytes([map[glyph * 2], map[glyph * 2 + 1]])
    }

    #[test]
    fn a_font_gets_the_pictures_of_the_sheet_and_keeps_the_rest() {
        assert_eq!(two(table(FONT, b"maxp"), 4), Some(MAP.len() / 2));
        // The browser paints nothing outside of this box: left, bottom, right and top.
        let side = |at: usize| two(table(FONT, b"head"), at).unwrap() as i16;
        assert!(side(36) <= 0 && side(38) <= -321 && side(40) >= 1285 && side(42) >= 963);
        let (own, mut map) = (pictures(FONT), MAP.to_vec());
        let with = own.iter().filter(|(g, _)| place(MAP, *g) != NONE).count();
        assert!(with > 3700 && own.len() - with < 20, "{with}");
        // All of them take half a minute without optimization.
        for (i, place) in map.chunks_exact_mut(2).enumerate() {
            if i % 50 > 0 {
                place.fill(255)
            }
        }
        // Every place of the sheet has a colour of its own.
        let wide = 62 * STEP;
        let mut dots = vec![0u8; wide * wide * 4];
        for (i, dot) in dots.chunks_exact_mut(4).enumerate() {
            let (x, y) = (i % wide, i / wide);
            dot.copy_from_slice(&[(x / STEP) as u8, (y / STEP) as u8, (x + y) as u8, 255]);
        }
        let sheet = Sheet { wide, dots };
        let new = dress(FONT, &map, &sheet).unwrap();
        for tag in [b"cmap", b"GSUB", b"glyf", b"hmtx", b"post"] {
            assert!(table(&new, tag) == table(FONT, tag));
        }
        let got = pictures(&new);
        assert_eq!(own.len(), got.len());
        for ((glyph, before), (_, now)) in own.iter().zip(&got) {
            let place = place(&map, *glyph);
            if place == NONE {
                assert!(before == now);
                continue;
            }
            let one = Sheet::open(now).unwrap();
            assert_eq!((one.wide, one.dots.len()), (SIDE, SIDE * SIDE * 4));
            let colour = [place as u8, (place >> 8) as u8];
            assert!(one.dots.chunks_exact(4).all(|d| d[..2] == colour));
        }
        // What is written is read back the same, whatever the lines were told by.
        let mut dots: Vec<u8> = (0..40 * 30u32)
            .flat_map(|i| [i * i, i * 7, i / 40, i * 13 | 1].map(|n| n as u8))
            .collect();
        let png = png(40, &mut dots);
        assert!(Sheet::open(&png).unwrap().dots == dots);
        assert!(Sheet::open(&png[..png.len() / 2]).is_none());
    }
    #[test]
    fn only_a_whole_font_of_the_page_is_taken_from_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let _ = PLACE.set(dir.path().join("emoji"));
        let key = "/assets/emoji-DnmYV8DP.ttf";
        assert!(read(key).is_none());
        for other in [
            "/index.html",
            "/assets/emoji-a.js",
            "/assets/inter-a.ttf",
            "/assets/emoji-/../../a.ttf",
            "/assets/emoji-\\..\\a.ttf",
        ] {
            assert!(kept(other).is_none(), "{other}");
        }
        std::fs::create_dir_all(PLACE.get().unwrap()).unwrap();
        let other = |name: &str| {
            let file = PLACE.get().unwrap().join(name);
            std::fs::write(&file, b"old").unwrap();
            file
        };
        let old = [other("11111111-emoji-a.ttf"), other("half-abc")];
        let foreign = other("kept.txt");
        keep(key, FONT).unwrap();
        assert!(read(key).unwrap() == FONT && read(key).unwrap() == FONT);
        assert!(!old.iter().any(|f| f.exists()) && foreign.exists());
        // Cut short, empty, or of the right length with something else inside.
        let whole = std::fs::read(kept(key).unwrap()).unwrap();
        let mut spoilt = whole.clone();
        spoilt[5_000_000] ^= 1;
        for wrong in [&whole[..whole.len() / 2], b"", &[0; 32], &spoilt] {
            std::fs::write(kept(key).unwrap(), wrong).unwrap();
            *WHOLE.lock().unwrap() = None;
            assert!(read(key).is_none());
        }
        // The next download puts it right.
        keep(key, FONT).unwrap();
        assert!(read(key).unwrap() == FONT);
    }
    // With the real sheet: SHEET=path FONT_OUT=path cargo test --release real_sheet -- --ignored
    #[test]
    #[ignore]
    fn real_sheet() {
        let png = std::fs::read(std::env::var("SHEET").unwrap()).unwrap();
        let from = std::time::Instant::now();
        let new = dress(FONT, MAP, &Sheet::open(&png).unwrap()).unwrap();
        println!("{} KB, {:?}", new.len() / 1024, from.elapsed());
        std::fs::write(std::env::var("FONT_OUT").unwrap(), new).unwrap();
    }
}
