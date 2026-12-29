// A plain MP4 file (ISO/IEC 14496-12): the index first, then the media in one piece.
export type Frame = { data: Uint8Array; time: number; key: boolean }
export type Track = {
  // Codec configuration as the encoder gives it: avcC, or AudioSpecificConfig, or OpusHead.
  config: Uint8Array
  frames: Frame[]
  // Units per second in which `time` is counted.
  scale: number
  // Length of the last frame.
  last: number
}
type Video = Track & { width: number; height: number }
type Audio = Track & { codec: "aac" | "opus"; rate: number; channels: number }

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const u16 = (...n: number[]) =>
  Uint8Array.from(n.flatMap((v) => [(v >> 8) & 255, v & 255]))
const u32 = (...n: number[]) =>
  Uint8Array.from(
    n.flatMap((v) => [
      (v >>> 24) & 255,
      (v >>> 16) & 255,
      (v >>> 8) & 255,
      v & 255,
    ]),
  )
const bytes = (...n: number[]) => Uint8Array.from(n)
const zeros = (n: number) => new Uint8Array(n)
function join(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}
function box(type: string, ...parts: Uint8Array[]) {
  const body = join(parts)
  return join([u32(body.length + 8), text(type), body])
}
const full = (type: string, flags: number, ...parts: Uint8Array[]) =>
  box(type, u32(flags), ...parts)
const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)
// Equal neighbours are written once with their number.
function runs(values: number[]) {
  const list: [number, number][] = []
  for (const v of values) {
    const top = list.at(-1)
    if (top && top[1] === v) top[0]++
    else list.push([1, v])
  }
  return u32(list.length, ...list.flat())
}
const MOVIE = 1000

function media(
  track: Track,
  id: number,
  entry: Uint8Array,
  video: Video | null,
  offset: number,
) {
  const { frames, scale, last } = track
  const steps = frames.map((f, i) =>
    Math.max(1, (frames[i + 1]?.time ?? f.time + last) - f.time),
  )
  const total = steps.reduce((a, b) => a + b, 0)
  const keys = frames.flatMap((f, i) => (f.key ? [i + 1] : []))
  const table = box(
    "stbl",
    full("stsd", 0, u32(1), entry),
    full("stts", 0, runs(steps)),
    ...(video ? [full("stss", 0, u32(keys.length, ...keys))] : []),
    full("stsc", 0, u32(1, 1, frames.length, 1)),
    full("stsz", 0, u32(0, frames.length, ...frames.map((f) => f.data.length))),
    full("stco", 0, u32(1, offset)),
  )
  const duration = Math.round((total * MOVIE) / scale)
  return box(
    "trak",
    full(
      "tkhd",
      3,
      u32(0, 0, id, 0, duration, 0, 0),
      u16(0, 0, video ? 0 : 0x100, 0),
      matrix,
      u32((video?.width ?? 0) << 16, (video?.height ?? 0) << 16),
    ),
    box(
      "mdia",
      full("mdhd", 0, u32(0, 0, scale, total), u16(0x55c4, 0)),
      full(
        "hdlr",
        0,
        u32(0),
        text(video ? "vide" : "soun"),
        zeros(12),
        text("Potsangram\0"),
      ),
      box(
        "minf",
        video ? full("vmhd", 1, zeros(8)) : full("smhd", 0, zeros(4)),
        box("dinf", full("dref", 0, u32(1), full("url ", 1))),
        table,
      ),
    ),
  )
}
function describeVideo(v: Video) {
  return box(
    "avc1",
    zeros(6),
    u16(1),
    zeros(16),
    u16(v.width, v.height),
    u32(0x480000, 0x480000, 0),
    u16(1),
    zeros(32),
    u16(24, 0xffff),
    box("avcC", v.config),
  )
}
function describeAudio(a: Audio) {
  const head = [
    zeros(6),
    u16(1),
    zeros(8),
    u16(a.channels, 16),
    zeros(4),
    u32(a.rate << 16),
  ]
  if (a.codec === "opus") {
    // The same fields as in OpusHead, but big-endian and without the signature.
    const view = new DataView(a.config.buffer, a.config.byteOffset)
    const known = a.config.length >= 19
    return box(
      "Opus",
      ...head,
      box(
        "dOps",
        bytes(0, a.channels),
        u16(known ? view.getUint16(10, true) : 312),
        u32(a.rate),
        u16(0),
        bytes(0),
      ),
    )
  }
  const tag = (id: number, ...parts: Uint8Array[]) => {
    const body = join(parts)
    return join([bytes(id, 0x80, 0x80, 0x80, body.length), body])
  }
  return box(
    "mp4a",
    ...head,
    full(
      "esds",
      0,
      tag(
        3,
        bytes(0, 1, 0),
        tag(
          4,
          bytes(0x40, 0x15, 0, 0, 0),
          u32(128000, 128000),
          tag(5, a.config),
        ),
        tag(6, bytes(2)),
      ),
    ),
  )
}

export function mp4(video: Video, audio?: Audio) {
  const type = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"))
  const tracks = audio?.frames.length ? 2 : 1
  const pieces = video.frames
    .concat(tracks === 2 ? audio!.frames : [])
    .map((f) => f.data)
  const first = video.frames.reduce((n, f) => n + f.data.length, 0)
  const length = (t: Track) =>
    ((t.frames.at(-1)?.time ?? 0) - (t.frames[0]?.time ?? 0) + t.last) / t.scale
  const duration = Math.round(
    Math.max(length(video), tracks === 2 ? length(audio!) : 0) * MOVIE,
  )
  const index = (start: number) =>
    box(
      "moov",
      full(
        "mvhd",
        0,
        u32(0, 0, MOVIE, duration, 0x10000),
        u16(0x100, 0),
        zeros(8),
        matrix,
        zeros(24),
        u32(tracks + 1),
      ),
      media(video, 1, describeVideo(video), video, start),
      ...(tracks === 2
        ? [media(audio!, 2, describeAudio(audio!), null, start + first)]
        : []),
    )
  // The size of the index does not depend on the offsets inside it.
  const start = type.length + index(0).length + 8
  return join([type, index(start), box("mdat", ...pieces)])
}
