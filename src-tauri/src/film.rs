// What has to be told about a video that is sent: its size and how long it lasts. Reads an
// ordinary MP4 and one that was recorded piece by piece, as browsers do: such a file does not
// say its length in the beginning, it is counted from the pieces.
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

const LIMIT: u64 = 64 * 1024 * 1024;

#[derive(Debug, PartialEq)]
pub struct Film {
    pub width: u32,
    pub height: u32,
    pub seconds: f64,
}
#[derive(Default)]
struct Track {
    id: u32,
    width: u32,
    height: u32,
    scale: u32,
    // How long one frame lasts when a piece does not say it.
    frame: u64,
}

// Only H.264: nothing else is shown by Telegram everywhere.
pub fn read(path: &Path) -> Option<Film> {
    let mut file = File::open(path).ok()?;
    let end = file.metadata().ok()?.len();
    let (mut at, mut seconds, mut last) = (0u64, 0f64, 0u64);
    let mut track: Option<Track> = None;
    while at + 8 <= end {
        let mut head = [0u8; 16];
        file.seek(SeekFrom::Start(at)).ok()?;
        file.read_exact(&mut head[..8]).ok()?;
        let (mut size, mut start) = (number(&head, 0, 4)?, 8);
        if size == 1 {
            file.read_exact(&mut head[8..]).ok()?;
            (size, start) = (number(&head, 8, 8)?, 16);
        }
        if size == 0 {
            size = end - at;
        }
        if size < start {
            break;
        }
        if matches!(&head[4..8], b"moov" | b"moof") {
            if size > LIMIT {
                return None;
            }
            let mut body = Vec::new();
            (&mut file).take(size - start).read_to_end(&mut body).ok()?;
            if &head[4..8] == b"moov" {
                let (found, length) = about(&body)?;
                track = Some(found);
                seconds = length;
            } else if let Some(track) = &track {
                last = piece(&body, track, last).unwrap_or(last);
            }
        }
        at = at.checked_add(size)?;
    }
    let track = track?;
    if seconds == 0.0 && track.scale > 0 {
        seconds = last as f64 / f64::from(track.scale);
    }
    Some(Film {
        width: track.width,
        height: track.height,
        seconds,
    })
}
fn about(moov: &[u8]) -> Option<(Track, f64)> {
    let track = boxes(moov)
        .filter(|(name, _)| name == b"trak")
        .find_map(|(_, trak)| {
            let mdia = inside(trak, b"mdia")?;
            let list = inside(inside(inside(mdia, b"minf")?, b"stbl")?, b"stsd")?;
            if !matches!(list.get(12..16)?, b"avc1" | b"avc3") {
                return None;
            }
            let head = inside(trak, b"tkhd")?;
            let side = |back: usize| Some(number(head, head.len().checked_sub(back)?, 2)? as u32);
            let track = Track {
                id: number(head, if *head.first()? == 1 { 20 } else { 12 }, 4)? as u32,
                width: side(8)?,
                height: side(4)?,
                scale: length(inside(mdia, b"mdhd")?)?.0,
                frame: 0,
            };
            (track.width > 0 && track.height > 0).then_some(track)
        })?;
    let (scale, mut long) = length(inside(moov, b"mvhd")?)?;
    let mut track = track;
    if let Some(more) = inside(moov, b"mvex") {
        if let (0, Some(b)) = (long, inside(more, b"mehd")) {
            long = number(b, 4, if *b.first()? == 1 { 8 } else { 4 })?;
        }
        track.frame = boxes(more)
            .filter(|(name, _)| name == b"trex")
            .find(|(_, b)| number(b, 4, 4) == Some(track.id.into()))
            .and_then(|(_, b)| number(b, 12, 4))
            .unwrap_or(0);
    }
    let seconds = if scale > 0 {
        long as f64 / f64::from(scale)
    } else {
        0.0
    };
    Some((track, seconds))
}
// Where the video ends after this piece.
fn piece(moof: &[u8], track: &Track, last: u64) -> Option<u64> {
    let mut end = last;
    for (_, b) in boxes(moof).filter(|(name, _)| name == b"traf") {
        let head = inside(b, b"tfhd")?;
        if number(head, 4, 4)? != u64::from(track.id) {
            continue;
        }
        let flags = number(head, 0, 4)?;
        let mut frame = track.frame;
        if flags & 8 != 0 {
            let skip = if flags & 1 != 0 { 8 } else { 0 } + if flags & 2 != 0 { 4 } else { 0 };
            frame = number(head, 8 + skip, 4)?;
        }
        if let Some(b) = inside(b, b"tfdt") {
            end = number(b, 4, if *b.first()? == 1 { 8 } else { 4 })?;
        }
        for (_, b) in boxes(b).filter(|(name, _)| name == b"trun") {
            let flags = number(b, 0, 4)?;
            let count = number(b, 4, 4)?;
            if flags & 0x100 == 0 {
                end = end.checked_add(frame.checked_mul(count)?)?;
                continue;
            }
            let mut at = 8;
            at += if flags & 1 != 0 { 4 } else { 0 };
            at += if flags & 4 != 0 { 4 } else { 0 };
            let step = 4 * (flags >> 8 & 15).count_ones() as usize;
            for frame in b.get(at..)?.chunks_exact(step).take(count as usize) {
                end = end.checked_add(number(frame, 0, 4)?)?;
            }
        }
    }
    Some(end)
}
// The time scale and the length of a film or of a track.
fn length(b: &[u8]) -> Option<(u32, u64)> {
    let (scale, long, size) = if *b.first()? == 1 {
        (20, 24, 8)
    } else {
        (12, 16, 4)
    };
    let long = number(b, long, size)?;
    // All ones: not known.
    let unknown = long == u64::MAX >> (64 - 8 * size);
    Some((number(b, scale, 4)? as u32, if unknown { 0 } else { long }))
}
fn number(b: &[u8], at: usize, size: usize) -> Option<u64> {
    let b = b.get(at..at.checked_add(size)?)?;
    Some(b.iter().fold(0, |n, x| n << 8 | u64::from(*x)))
}
fn inside<'a>(b: &'a [u8], name: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(b).find(|(n, _)| n == name).map(|(_, b)| b)
}
fn boxes(mut b: &[u8]) -> impl Iterator<Item = ([u8; 4], &[u8])> {
    std::iter::from_fn(move || {
        let (mut size, mut start) = (number(b, 0, 4)?, 8);
        let name = b.get(4..8)?.try_into().ok()?;
        if size == 1 {
            (size, start) = (number(b, 8, 8)?, 16);
        }
        let size = if size == 0 {
            b.len()
        } else {
            usize::try_from(size).ok()?
        };
        let body = b.get(start..size)?;
        b = &b[size..];
        Some((name, body))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = (body.len() as u32 + 8).to_be_bytes().to_vec();
        out.extend(name);
        out.extend(body);
        out
    }
    fn words(all: &[u32]) -> Vec<u8> {
        all.iter().flat_map(|n| n.to_be_bytes()).collect()
    }
    fn trak(id: u32, kind: &[u8; 4], width: u32, height: u32) -> Vec<u8> {
        let mut tkhd = words(&[0, 0, 0, id]);
        tkhd.extend([0; 60]);
        tkhd.extend(words(&[width << 16, height << 16]));
        let stsd = [&words(&[0, 1, 16])[..], kind, &[0; 8]].concat();
        let stbl = put(b"stbl", &put(b"stsd", &stsd));
        let mdhd = put(b"mdhd", &words(&[0, 0, 0, 30000, 0, 0]));
        let mdia = put(b"mdia", &[mdhd, put(b"minf", &stbl)].concat());
        put(b"trak", &[put(b"tkhd", &tkhd), mdia].concat())
    }
    fn moov(long: u32, kind: &[u8; 4]) -> Vec<u8> {
        let mvhd = put(b"mvhd", &words(&[0, 0, 0, 1000, long]));
        let trex = put(b"trex", &words(&[0, 2, 1, 1000, 0, 0]));
        let all = [
            mvhd,
            trak(1, b"Opus", 0, 0),
            trak(2, kind, 320, 180),
            put(b"mvex", &trex),
        ];
        put(b"moov", &all.concat())
    }
    fn moof(traf: &[Vec<u8>]) -> Vec<u8> {
        put(b"moof", &put(b"traf", &traf.concat()))
    }
    fn film(parts: &[Vec<u8>]) -> Option<Film> {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), parts.concat()).unwrap();
        read(file.path())
    }
    fn lasts(parts: &[Vec<u8>]) -> f64 {
        let film = film(parts).unwrap();
        assert_eq!((film.width, film.height), (320, 180));
        film.seconds
    }

    #[test]
    fn a_video_tells_its_size_and_length() {
        let ftyp = put(b"ftyp", b"isom");
        assert_eq!(lasts(&[ftyp.clone(), moov(2500, b"avc1")]), 2.5);
        // Sound of another track, own lengths of frames, the usual one and one for a piece.
        let sound = moof(&[
            put(b"tfhd", &words(&[0x20000, 1])),
            put(b"tfdt", &words(&[0, 900_000])),
            put(b"trun", &words(&[0x100, 1, 90_000])),
        ]);
        let first = moof(&[
            put(b"tfhd", &words(&[0x20000, 2])),
            put(b"tfdt", &words(&[0x0100_0000, 0, 0])),
            put(b"trun", &words(&[0x305, 2, 0, 0, 10_000, 7, 20_000, 7])),
        ]);
        let second = moof(&[
            put(b"tfhd", &words(&[0, 2])),
            put(b"trun", &words(&[0, 30])),
        ]);
        let third = moof(&[
            put(b"tfhd", &words(&[0xb, 2, 0, 0, 1, 500])),
            put(b"tfdt", &words(&[0, 60_000])),
            put(b"trun", &words(&[0, 30])),
        ]);
        let data = put(b"mdat", &[1; 40]);
        let head = [ftyp, moov(0, b"avc3")].concat();
        assert_eq!(lasts(&[head.clone()]), 0.0);
        let all = [head.clone(), first, data.clone(), sound, second, data];
        assert_eq!(lasts(&all), 2.0);
        assert_eq!(lasts(&[all.concat(), third]), 2.5);
        // A broken piece does not spoil what was already read.
        let broken = moof(&[put(b"tfhd", &[0; 3])]);
        assert_eq!(lasts(&[all.concat(), broken, vec![0, 0, 0, 3, 1]]), 2.0);
    }
    #[test]
    fn what_is_not_such_a_video_is_refused() {
        assert_eq!(film(&[moov(1000, b"hvc1")]), None);
        assert_eq!(film(&[b"plain words, not a film".to_vec()]), None);
        let whole = moov(1000, b"avc1");
        for cut in 0..whole.len() {
            film(&[whole[..cut].to_vec()]);
            let mut bad = whole.clone();
            bad[cut] = 255;
            film(&[bad]);
        }
    }
    // FILM=folder: files recorded by a real browser, see .tools\bench\recorded.cjs.
    #[test]
    #[ignore]
    fn real_files() {
        for f in std::fs::read_dir(std::env::var("FILM").unwrap()).unwrap() {
            let path = f.unwrap().path();
            println!("{:?} {:?}", path.file_name().unwrap(), read(&path));
        }
    }
}
