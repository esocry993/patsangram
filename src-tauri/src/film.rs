// What a video says about itself: MP4, and MOV as an iPhone makes it. Only the table at the
// beginning or at the end of the file is read, never the pictures.
use std::{
    io::{Read, Seek, SeekFrom},
    path::Path,
};

#[derive(Debug, PartialEq)]
pub struct Film {
    // As it is shown: a phone films lying on its side and writes how to turn it.
    pub size: (u32, u32),
    pub coded: (u32, u32),
    pub seconds: f64,
    pub codec: [u8; 4],
    pub quicktime: bool,
}
impl Film {
    pub fn h264(&self) -> bool {
        matches!(&self.codec, b"avc1" | b"avc3")
    }
    // What the system has to do with a video of the phone before Telegram gets it: nothing,
    // put it into an MP4 as it is, or make it smaller. The names are those of AVFoundation.
    #[cfg_attr(not(mobile), allow(dead_code))]
    pub fn recipe(&self, bytes: u64) -> Option<&'static str> {
        const MODEST: f64 = 6_000_000.0;
        // Of a video whose length is not known half a minute is expected.
        let seconds = match self.seconds {
            0.0 => 30.0,
            s => s.max(1.0),
        };
        let light = self.size.0.min(self.size.1) <= 1080 && bytes as f64 * 8.0 <= MODEST * seconds;
        // The size of the preset is for lying pictures, a standing one would become tiny.
        let standing = self.coded.1 > self.coded.0;
        match (self.h264(), self.quicktime) {
            (true, false) if light || standing => None,
            (true, true) if light => Some("AVAssetExportPresetPassthrough"),
            _ if standing => Some("AVAssetExportPresetHighestQuality"),
            _ => Some("AVAssetExportPreset1280x720"),
        }
    }
}

pub fn read(path: &Path) -> Option<Film> {
    find(&mut std::fs::File::open(path).ok()?)
}
fn big(b: &[u8]) -> u64 {
    b.iter().fold(0, |n, x| n << 8 | u64::from(*x))
}
fn number(b: &[u8], at: usize, length: usize) -> Option<u64> {
    b.get(at..at.checked_add(length)?).map(big)
}
fn find(r: &mut (impl Read + Seek)) -> Option<Film> {
    // A table of an hour of video takes a few megabytes.
    const LIMIT: u64 = 64 * 1024 * 1024;
    let end = r.seek(SeekFrom::End(0)).ok()?;
    let mut at = 0;
    let mut quicktime = true;
    // Newer files begin with their kind. An old MOV may have none.
    for _ in 0..64 {
        r.seek(SeekFrom::Start(at)).ok()?;
        let mut head = [0; 16];
        r.read_exact(&mut head[..8]).ok()?;
        let (size, start) = match big(&head[..4]) {
            0 => (end - at, 8),
            1 => {
                r.read_exact(&mut head[8..]).ok()?;
                (big(&head[8..]), 16)
            }
            n => (n, 8),
        };
        let body = size.checked_sub(start)?;
        match &head[4..8] {
            b"ftyp" => {
                let mut brand = [0; 4];
                r.read_exact(&mut brand).ok()?;
                quicktime = &brand == b"qt  ";
            }
            b"moov" if body <= LIMIT => {
                let mut table = vec![];
                r.take(body).read_to_end(&mut table).ok()?;
                return film(&table, quicktime);
            }
            _ => {}
        }
        at = at.checked_add(size)?;
    }
    None
}
fn parts(mut b: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    std::iter::from_fn(move || {
        let (size, start) = match number(b, 0, 4)? {
            0 => (b.len() as u64, 8),
            1 => (number(b, 8, 8)?, 16),
            n => (n, 8),
        };
        let size = usize::try_from(size).ok()?;
        let part = (b.get(4..8)?, b.get(start..size)?);
        b = &b[size..];
        Some(part)
    })
}
fn part<'a>(b: &'a [u8], name: &[u8]) -> Option<&'a [u8]> {
    parts(b).find(|p| p.0 == name).map(|p| p.1)
}
fn film(table: &[u8], quicktime: bool) -> Option<Film> {
    let time = part(table, b"mvhd")?;
    // All ones instead of a length: whoever wrote the file did not know it.
    let (scale, length, unknown) = if time.first()? == &1 {
        (number(time, 20, 4)?, number(time, 24, 8)?, u64::MAX)
    } else {
        (number(time, 12, 4)?, number(time, 16, 4)?, u32::MAX.into())
    };
    let seconds = if scale == 0 || length == unknown {
        0.0
    } else {
        length as f64 / scale as f64
    };
    for (_, track) in parts(table).filter(|p| p.0 == b"trak") {
        let Some(media) = part(track, b"mdia") else {
            continue;
        };
        if part(media, b"hdlr").and_then(|h| h.get(8..12)) != Some(b"vide".as_slice()) {
            continue;
        }
        let list = part(media, b"minf")
            .and_then(|m| part(m, b"stbl"))
            .and_then(|s| part(s, b"stsd"))?;
        let coded = (number(list, 40, 2)? as u32, number(list, 42, 2)? as u32);
        let head = part(track, b"tkhd")?;
        let turn = if head.first()? == &1 { 52 } else { 40 };
        // Whole numbers with a fraction of sixteen bits.
        let whole = |at| Some((number(head, at, 4)? >> 16) as u32);
        let mut size = (whole(turn + 36)?, whole(turn + 40)?);
        if size.0 == 0 || size.1 == 0 {
            size = coded;
        }
        if number(head, turn, 4)? == 0 && number(head, turn + 16, 4)? == 0 {
            size = (size.1, size.0);
        }
        if size.0 == 0 || size.1 == 0 {
            return None;
        }
        return Some(Film {
            size,
            coded,
            seconds,
            codec: list.get(12..16)?.try_into().ok()?,
            quicktime,
        });
    }
    None
}

#[cfg(test)]
pub mod tests {
    use super::*;

    fn atom(name: &[u8], body: &[u8]) -> Vec<u8> {
        [&(body.len() as u32 + 8).to_be_bytes(), name, body].concat()
    }
    // A video without pictures. Turned: filmed by a phone that stood.
    pub fn made(brand: &[u8; 4], codec: &[u8; 4], coded: (u16, u16), turned: bool) -> Vec<u8> {
        let mut time = vec![0; 100];
        time[12..16].copy_from_slice(&600u32.to_be_bytes());
        time[16..20].copy_from_slice(&5700u32.to_be_bytes());
        let mut head = vec![0; 84];
        let one = 65536u32.to_be_bytes();
        for at in if turned { [44, 52] } else { [40, 56] } {
            head[at..at + 4].copy_from_slice(&one);
        }
        head[76..78].copy_from_slice(&coded.0.to_be_bytes());
        head[80..82].copy_from_slice(&coded.1.to_be_bytes());
        let mut entry = vec![0; 78];
        entry[24..26].copy_from_slice(&coded.0.to_be_bytes());
        entry[26..28].copy_from_slice(&coded.1.to_be_bytes());
        let list = [vec![0, 0, 0, 0, 0, 0, 0, 1], atom(codec, &entry)].concat();
        let kind = |name: &[u8]| atom(b"hdlr", &[&[0; 8], name, &[0; 12]].concat());
        let sound = atom(b"trak", &atom(b"mdia", &kind(b"soun")));
        let media = [
            kind(b"vide"),
            // Apple puts one more of them deeper.
            atom(
                b"minf",
                &[kind(b"alis"), atom(b"stbl", &atom(b"stsd", &list))].concat(),
            ),
        ]
        .concat();
        let track = atom(
            b"trak",
            &[atom(b"tkhd", &head), atom(b"mdia", &media)].concat(),
        );
        let table = [atom(b"mvhd", &time), sound, track].concat();
        [
            atom(b"ftyp", &[brand.as_slice(), &[0; 8]].concat()),
            atom(b"wide", &[]),
            atom(b"mdat", &[7; 5000]),
            atom(b"moov", &table),
        ]
        .concat()
    }
    fn look(b: &[u8]) -> Option<Film> {
        find(&mut std::io::Cursor::new(b))
    }

    #[test]
    fn a_phone_films_on_its_side() {
        let film = look(&made(b"qt  ", b"hvc1", (1920, 1080), true)).unwrap();
        assert_eq!((film.size, film.coded), ((1080, 1920), (1920, 1080)));
        assert_eq!((film.seconds, film.quicktime), (9.5, true));
        assert!(!film.h264());
        let film = look(&made(b"isom", b"avc1", (1280, 720), false)).unwrap();
        assert_eq!((film.size, film.quicktime), ((1280, 720), false));
        assert!(film.h264());
    }
    #[test]
    fn an_unknown_length_is_not_a_long_one() {
        let mut file = made(b"qt  ", b"avc1", (1280, 720), false);
        let at = file.windows(4).position(|w| w == b"mvhd").unwrap() + 4;
        file[at + 16..at + 20].fill(255);
        let film = look(&file).unwrap();
        assert_eq!(film.seconds, 0.0);
        let recipe = Some("AVAssetExportPresetPassthrough");
        assert_eq!(film.recipe(2_000_000), recipe);
        assert_ne!(film.recipe(200_000_000), recipe);
    }
    #[test]
    fn a_broken_file_is_no_video() {
        let whole = made(b"isom", b"avc1", (1280, 720), false);
        for cut in (0..whole.len()).step_by(7) {
            assert_eq!(look(&whole[..cut]), None, "{cut}");
        }
        let mut endless = whole.clone();
        endless[12 + 8..12 + 12].fill(255);
        assert_eq!(look(&endless), None);
    }
    #[test]
    fn only_a_heavy_or_unusual_video_is_made_again() {
        let ask = |brand, codec, coded, turned, bytes| {
            look(&made(brand, codec, coded, turned))
                .unwrap()
                .recipe(bytes)
        };
        let light = 5_000_000;
        assert_eq!(ask(b"isom", b"avc1", (1920, 1080), false, light), None);
        assert_eq!(ask(b"isom", b"avc1", (1080, 1920), false, light * 9), None);
        let small = Some("AVAssetExportPreset1280x720");
        assert_eq!(ask(b"isom", b"avc1", (1920, 1080), false, light * 9), small);
        assert_eq!(ask(b"qt  ", b"hvc1", (1920, 1080), true, light), small);
        assert_eq!(ask(b"qt  ", b"avc1", (3840, 2160), true, light), small);
        assert_eq!(
            ask(b"qt  ", b"avc1", (1920, 1080), true, light),
            Some("AVAssetExportPresetPassthrough")
        );
        assert_eq!(
            ask(b"qt  ", b"hvc1", (1080, 1920), false, light),
            Some("AVAssetExportPresetHighestQuality")
        );
    }
}
