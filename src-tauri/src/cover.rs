// The picture inside a music file. Telegram does not send it: a client is expected to take it
// from the file itself. Reads ID3 (MP3), FLAC and MP4 tags, also from the beginning of a file
// that is not loaded completely.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    io::{Read, Seek, SeekFrom},
    path::Path,
};

// How much of a track is loaded for its cover alone.
pub const HEAD: i64 = 600_000;
const LIMIT: u64 = 6 * 1024 * 1024;

pub fn from_file(path: &Path) -> Option<String> {
    let mut file = std::io::BufReader::new(std::fs::File::open(path).ok()?);
    let image = find(&mut file)?;
    let mime = if image.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if image.starts_with(b"\x89PNG") {
        "png"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{mime};base64,{}",
        STANDARD.encode(image)
    ))
}
fn find(r: &mut (impl Read + Seek)) -> Option<Vec<u8>> {
    let mut head = [0u8; 10];
    r.read_exact(&mut head).ok()?;
    if head.starts_with(b"ID3") {
        id3(r, head)
    } else if head.starts_with(b"fLaC") {
        flac(r)
    } else if &head[4..8] == b"ftyp" {
        mp4(r)
    } else {
        None
    }
}
fn big(b: &[u8]) -> usize {
    b.iter().fold(0, |n, x| n << 8 | usize::from(*x))
}
// Seven bits in every byte.
fn safe(b: &[u8]) -> usize {
    b.iter().fold(0, |n, x| n << 7 | usize::from(*x & 127))
}
fn part(r: &mut impl Read, size: u64) -> Option<Vec<u8>> {
    let mut data = vec![];
    r.take(size.min(LIMIT)).read_to_end(&mut data).ok()?;
    Some(data)
}
// A zero byte is put after every 255 there, so that players do not take it for sound.
fn restore(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len());
    for (i, x) in b.iter().enumerate() {
        if *x != 0 || i == 0 || b[i - 1] != 255 {
            out.push(*x)
        }
    }
    out
}
fn id3(r: &mut impl Read, head: [u8; 10]) -> Option<Vec<u8>> {
    let (version, flags) = (head[3], head[5]);
    let mut tag = part(r, safe(&head[6..10]) as u64)?;
    if flags & 128 != 0 && version < 4 {
        tag = restore(&tag);
    }
    let mut at = 0;
    if flags & 64 != 0 && version > 2 {
        let size = tag.get(..4)?;
        at = if version == 4 {
            safe(size)
        } else {
            big(size) + 4
        };
    }
    // The name of a part, its size and the length of its head.
    let (name, digits, start) = if version == 2 { (3, 3, 6) } else { (4, 4, 10) };
    let mut other = None;
    while let Some(frame) = tag.get(at..at + start) {
        if frame[0] == 0 {
            break;
        }
        let raw = &frame[name..name + digits];
        let size = if version == 4 { safe(raw) } else { big(raw) };
        let body = tag.get(at + start..at + start + size)?;
        if matches!(&frame[..name], b"APIC" | b"PIC") {
            let marks = if version == 4 { frame[9] } else { 0 };
            let body = body.get(if marks & 1 != 0 { 4 } else { 0 }..)?;
            let body = if marks & 2 != 0 || version == 4 && flags & 128 != 0 {
                restore(body)
            } else {
                body.to_vec()
            };
            if let Some((front, image)) = picture(&body, version) {
                if front {
                    return Some(image);
                }
                other.get_or_insert(image);
            }
        }
        at += start + size;
    }
    other
}
// Whether it is the front of the cover, and the picture.
fn picture(b: &[u8], version: u8) -> Option<(bool, Vec<u8>)> {
    let wide = matches!(b.first()?, 1 | 2);
    let mut at = if version == 2 {
        4
    } else {
        1 + b[1..].iter().position(|x| *x == 0)? + 1
    };
    let front = *b.get(at)? == 3;
    at += 1;
    // The description ends with one zero, or with two in a wide encoding.
    if wide {
        while b.get(at..at + 2)? != [0, 0] {
            at += 2
        }
        at += 2
    } else {
        at += b[at..].iter().position(|x| *x == 0)? + 1
    }
    let image = b.get(at..)?;
    (!image.is_empty()).then(|| (front, image.to_vec()))
}
fn flac(r: &mut (impl Read + Seek)) -> Option<Vec<u8>> {
    r.seek(SeekFrom::Start(4)).ok()?;
    let mut other = None;
    loop {
        let mut head = [0u8; 4];
        if r.read_exact(&mut head).is_err() {
            return other;
        }
        let size = big(&head[1..]);
        if head[0] & 127 == 6 {
            let b = part(r, size as u64)?;
            let word = |at: usize| b.get(at..at + 4).map(big);
            let mut at = 8 + word(4)?;
            at += 4 + word(at)? + 16;
            let image = b.get(at + 4..at + 4 + word(at)?)?.to_vec();
            if word(0)? == 3 {
                return Some(image);
            }
            other.get_or_insert(image);
        } else {
            r.seek(SeekFrom::Current(size as i64)).ok()?;
        }
        if head[0] & 128 != 0 {
            return other;
        }
    }
}
fn mp4(r: &mut (impl Read + Seek)) -> Option<Vec<u8>> {
    let mut at = 0;
    let mut end = r.seek(SeekFrom::End(0)).ok()?;
    // Every box lies inside the one before it.
    for name in [b"moov", b"udta", b"meta", b"ilst", b"covr", b"data"] {
        loop {
            if at + 8 > end {
                return None;
            }
            let mut head = [0u8; 8];
            r.seek(SeekFrom::Start(at)).ok()?;
            r.read_exact(&mut head).ok()?;
            let mut size = big(&head[..4]) as u64;
            let mut start = 8;
            if size == 1 {
                let mut long = [0u8; 8];
                r.read_exact(&mut long).ok()?;
                (size, start) = (u64::from_be_bytes(long), 16);
            }
            if size == 0 {
                size = end - at;
            }
            if size < start {
                return None;
            }
            if &head[4..] == name {
                end = end.min(at.checked_add(size)?);
                at += start + if name == b"meta" { 4 } else { 0 };
                break;
            }
            at = at.checked_add(size)?;
        }
    }
    // The kind of the data and its language come first.
    r.seek(SeekFrom::Start(at + 8)).ok()?;
    part(r, end.checked_sub(at + 8)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn image(tail: u8) -> Vec<u8> {
        vec![255, 216, 255, 0, 224, 1, 2, tail]
    }
    fn syncsafe(n: usize) -> [u8; 4] {
        [21, 14, 7, 0].map(|k| (n >> k & 127) as u8)
    }
    fn mp3(version: u8, flags: u8, frames: &[u8]) -> Vec<u8> {
        let mut b = vec![b'I', b'D', b'3', version, 0, flags];
        b.extend(syncsafe(frames.len() + 20));
        b.extend(frames);
        b.extend([0; 20]);
        b.extend([255, 251, 1, 2]);
        b
    }
    fn frame(version: u8, name: &[u8], body: &[u8]) -> Vec<u8> {
        let mut b = name.to_vec();
        match version {
            2 => b.extend(&(body.len() as u32).to_be_bytes()[1..]),
            3 => b.extend((body.len() as u32).to_be_bytes()),
            _ => b.extend(syncsafe(body.len())),
        }
        if version > 2 {
            b.extend([0, 0])
        }
        b.extend(body);
        b
    }
    fn read(b: Vec<u8>) -> Option<Vec<u8>> {
        find(&mut Cursor::new(b))
    }
    #[test]
    fn covers_of_mp3() {
        for version in [3, 4] {
            let apic = |kind: u8, tail| {
                [
                    b"\0image/jpeg\0".as_slice(),
                    &[kind],
                    b"cover\0",
                    &image(tail),
                ]
                .concat()
            };
            let long = vec![b'x'; 200];
            let tag = [
                frame(version, b"TIT2", &long),
                frame(version, b"APIC", &apic(4, 7)),
                frame(version, b"APIC", &apic(3, 9)),
            ]
            .concat();
            // The front of the cover is preferred to the back.
            assert_eq!(read(mp3(version, 0, &tag)), Some(image(9)));
            let tag = [
                frame(version, b"TIT2", &long),
                frame(version, b"APIC", &apic(4, 7)),
            ]
            .concat();
            assert_eq!(read(mp3(version, 0, &tag)), Some(image(7)));
        }
        // A description in a wide encoding and the short names of the old version.
        let wide = [
            b"\x01JPG\x03".as_slice(),
            &[255, 254, b'a', 0, 0, 0],
            &image(5),
        ]
        .concat();
        assert_eq!(read(mp3(2, 0, &frame(2, b"PIC", &wide))), Some(image(5)));
        // Bytes added for old players are taken out again.
        let body = [
            b"\0image/jpeg\0\x03\0".as_slice(),
            &[255, 0, 216, 255, 0, 0, 224, 1, 2, 9],
        ]
        .concat();
        let mut tag = frame(3, b"APIC", &body);
        // The size is counted without them.
        let plain = restore(&body).len() as u32;
        tag[4..8].copy_from_slice(&plain.to_be_bytes());
        assert_eq!(read(mp3(3, 128, &tag)), Some(image(9)));
        // Only a beginning, without the picture itself.
        let cut = mp3(3, 0, &frame(3, b"APIC", &body))[..30].to_vec();
        assert_eq!(read(cut), None);
        assert_eq!(read(vec![255, 251, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]), None);
    }
    #[test]
    fn covers_of_flac_and_mp4() {
        let word = |n: usize| (n as u32).to_be_bytes();
        let picture = [
            word(3).as_slice(),
            &word(10),
            b"image/jpeg",
            &word(2),
            b"hi",
            &[0; 16],
            &word(8),
            &image(4),
        ]
        .concat();
        let block = |kind: u8, b: &[u8]| {
            let mut out = word(b.len()).to_vec();
            out[0] = kind;
            out.extend(b);
            out
        };
        let file = [
            b"fLaC".as_slice(),
            &block(0, &[1; 34]),
            &block(6 | 128, &picture),
        ]
        .concat();
        assert_eq!(read(file), Some(image(4)));
        let atom = |name: &[u8], b: &[u8]| [&word(b.len() + 8), name, b].concat();
        let data = atom(
            b"data",
            &[&[0, 0, 0, 13, 0, 0, 0, 0], image(6).as_slice()].concat(),
        );
        let list = [atom(b"\xa9nam", &[0; 9]), atom(b"covr", &data)].concat();
        let meta = [&[0; 4], atom(b"ilst", &list).as_slice()].concat();
        let moov = atom(b"udta", &atom(b"meta", &meta));
        let file = [
            atom(b"ftyp", b"M4A \0\0\0\0"),
            atom(b"mdat", &[7; 50]),
            atom(b"moov", &moov),
        ]
        .concat();
        assert_eq!(read(file.clone()), Some(image(6)));
        assert_eq!(read(file[..60].to_vec()), None);
        // Sizes that make no sense end the search.
        let mut bad = file;
        bad[16..20].copy_from_slice(&word(3));
        assert_eq!(read(bad), None);
    }
}
