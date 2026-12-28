// The frames of a video sticker, taken out of its file. Transparency is a second picture
// next to each frame, a player of videos knows it, the decoder alone does not.
export type Shot = {
  // Milliseconds from the beginning.
  time: number
  data: Uint8Array<ArrayBuffer>
  alpha?: Uint8Array<ArrayBuffer>
}
export type Film = {
  codec: string
  width: number
  height: number
  // How its colours are written down.
  color: VideoColorSpaceInit
  shots: Shot[]
}

const ENTER = new Set([
  0x18538067, // Segment
  0x1654ae6b, // Tracks
  0xae, // TrackEntry
  0xe0, // Video
  0x55b0, // Colour
  0x1f43b675, // Cluster
  0xa0, // BlockGroup
  0x75a1, // BlockAdditions
  0xa6, // BlockMore
])
const TIME = 0xe7
const CODEC = 0x86
const WIDTH = 0xb0
const HEIGHT = 0xba
const SIMPLE = 0xa3
const BLOCK = 0xa1
const MORE = 0xa5
const MATRIX = 0x55b1
const RANGE = 0x55b9
const TRANSFER = 0x55ba
const PRIMARIES = 0x55bb
const matrices: Record<number, VideoMatrixCoefficients> = {
  1: "bt709",
  5: "bt470bg",
  6: "smpte170m",
}
const transfers: Record<number, VideoTransferCharacteristics> = {
  1: "bt709",
  6: "smpte170m",
  13: "iec61966-2-1",
}
const primaries: Record<number, VideoColorPrimaries> = {
  1: "bt709",
  5: "bt470bg",
  6: "smpte170m",
}

export function film(file: Uint8Array<ArrayBuffer>): Film {
  let at = 0
  // A number whose length is told by its first bits.
  const number = (whole: boolean) => {
    const first = file[at]
    const length = Math.clz32(first) - 23
    if (!first || length > 8 || at + length > file.length) throw Error("Video")
    let value = whole ? first : first & (0xff >> length)
    // Every bit is set when the size is not known: what is inside just follows.
    let open = value === 0xff >> length
    for (let i = 1; i < length; i++) {
      value = value * 256 + file[at + i]
      open &&= file[at + i] === 255
    }
    at += length
    return !whole && open ? -1 : value
  }
  const plain = (size: number) => {
    let value = 0
    for (let i = 0; i < size; i++) value = value * 256 + file[at + i]
    return value
  }
  // Small videos that say nothing about their colours have the ones of old television. The
  // decoder would take those of the new one, and red would be too bright.
  const color: VideoColorSpaceInit = {
    primaries: "smpte170m",
    transfer: "smpte170m",
    matrix: "smpte170m",
    fullRange: false,
  }
  const out: Film = { codec: "", width: 0, height: 0, color, shots: [] }
  let cluster = 0
  while (at < file.length) {
    const id = number(true)
    const size = number(false)
    if (ENTER.has(id)) continue
    if (size < 0 || at + size > file.length) break
    if (id === TIME) cluster = plain(size)
    else if (id === WIDTH) out.width = plain(size)
    else if (id === HEIGHT) out.height = plain(size)
    else if (id === MATRIX) color.matrix = matrices[plain(size)] ?? color.matrix
    else if (id === TRANSFER)
      color.transfer = transfers[plain(size)] ?? color.transfer
    else if (id === PRIMARIES)
      color.primaries = primaries[plain(size)] ?? color.primaries
    else if (id === RANGE) color.fullRange = plain(size) === 2
    else if (id === CODEC)
      out.codec = String.fromCharCode(...file.subarray(at, at + size))
    else if (id === SIMPLE || id === BLOCK) {
      // The number of the track, the time from the beginning of the cluster, the flags.
      const time = (file[at + 1] << 8) | file[at + 2]
      out.shots.push({
        time: cluster + (time > 0x7fff ? time - 0x10000 : time),
        data: file.slice(at + 4, at + size),
      })
    } else if (id === MORE && out.shots.length)
      out.shots.at(-1)!.alpha = file.slice(at, at + size)
    at += size
    if (out.shots.length > 400) throw Error("Length")
  }
  if (
    !out.shots.length ||
    !out.width ||
    !out.height ||
    out.width > 1024 ||
    out.height > 1024
  )
    throw Error("Video")
  return out
}

// Whether a frame can be shown without the ones before it, told by its first bits.
export const whole = (codec: string, data: Uint8Array) =>
  codec === "V_VP8" ? !(data[0] & 1) : (data[0] & 0b1100) === 0
