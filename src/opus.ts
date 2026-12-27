// Ogg Opus (RFC 7845). One packet per page, granules in 48 kHz samples.
function page(
  packet: Uint8Array,
  sequence: number,
  granule: number,
  flags: number,
  serial: number,
) {
  const segments = Math.floor(packet.length / 255) + 1
  const bytes = new Uint8Array(27 + segments + packet.length)
  const view = new DataView(bytes.buffer)
  bytes.set([79, 103, 103, 83, 0, flags])
  view.setUint32(6, granule, true)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  bytes[26] = segments
  bytes.fill(255, 27, 26 + segments)
  bytes[26 + segments] = packet.length % 255
  bytes.set(packet, 27 + segments)
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 24
    for (let i = 0; i < 8; i++) crc = (crc << 1) ^ ((crc >>> 31) * 0x04c11db7)
  }
  view.setUint32(22, crc, true)
  return bytes
}

export function waveform(samples: Float32Array) {
  // Telegram packs 100 five-bit peak amplitudes least significant bit first.
  const peaks = new Float32Array(100)
  for (let i = 0; i < samples.length; i++) {
    const column = Math.floor((i * 100) / samples.length)
    peaks[column] = Math.max(peaks[column], Math.abs(samples[i]))
  }
  const scale = 31 / Math.max(0.01, ...peaks)
  const bytes = new Uint8Array(63)
  peaks.forEach((peak, i) => {
    const start = i * 5
    const value = Math.round(peak * scale) << (start % 8)
    bytes[start >> 3] |= value
    if (start % 8 > 3) bytes[(start >> 3) + 1] |= value >> 8
  })
  return btoa(String.fromCharCode(...bytes))
}

export async function encode(samples: Float32Array) {
  const packets: Uint8Array[] = []
  let failure: DOMException | undefined
  const encoder = new AudioEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      packets.push(data)
    },
    error(e) {
      failure = e
    },
  })
  const skip = 312 // Opus lookahead at 48 kHz
  const frame = 960
  try {
    encoder.configure({
      codec: "opus",
      numberOfChannels: 1,
      sampleRate: 48000,
      bitrate: 32000,
    })
    for (let i = 0; i < samples.length + skip; i += frame) {
      const data = new Float32Array(frame)
      data.set(samples.subarray(i, i + frame))
      const audio = new AudioData({
        data,
        format: "f32",
        sampleRate: 48000,
        numberOfFrames: frame,
        numberOfChannels: 1,
        timestamp: (i / 48) * 1000,
      })
      encoder.encode(audio)
      audio.close()
      if (encoder.encodeQueueSize > 100) await encoder.flush()
    }
    await encoder.flush()
    if (failure || !packets.length) throw failure ?? new Error("Empty audio")
  } finally {
    if (encoder.state !== "closed") encoder.close()
  }
  const total = samples.length + skip
  return ogg(packets.slice(0, Math.ceil(total / frame)), frame, total)
}
function ogg(packets: Uint8Array[], frame: number, total: number) {
  const serial = crypto.getRandomValues(new Uint32Array(1))[0]
  const head = new Uint8Array([
    79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1, 128, 187, 0, 0, 0, 0, 0,
  ])
  const tags = new TextEncoder().encode("OpusTags\x08\0\0\0Rustgram\0\0\0\0")
  const pages = [page(head, 0, 0, 2, serial), page(tags, 1, 0, 0, serial)]
  packets.forEach((data, i) =>
    pages.push(
      page(
        data,
        i + 2,
        Math.min((i + 1) * frame, total),
        i === packets.length - 1 ? 4 : 0,
        serial,
      ),
    ),
  )
  return new Blob(pages, { type: "audio/ogg;codecs=opus" })
}

// Where the browser cannot encode sound, its recorder has already done it. The packets
// are taken out of WebM and put into Ogg as they are, Telegram knows only the latter.
export function repack(webm: ArrayBuffer) {
  const bytes = new Uint8Array(webm)
  const packets: Uint8Array[] = []
  const number = (at: number, keep: boolean) => {
    const size = Math.clz32(bytes[at]) - 23
    let value = keep ? bytes[at] : bytes[at] & (0xff >> size)
    for (let i = 1; i < size; i++) value = value * 256 + bytes[at + i]
    // All ones: the size was not known while recording.
    const open = !keep && value === 2 ** (7 * size) - 1
    return { size, value: open ? Infinity : value }
  }
  const walk = (at: number, end: number) => {
    while (at < end) {
      const id = number(at, true)
      const size = number(at + id.size, false)
      const from = at + id.size + size.size
      const to = Math.min(end, from + size.value)
      // Segment, Cluster and BlockGroup hold others.
      if ([0x18538067, 0x1f43b675, 0xa0].includes(id.value)) walk(from, to)
      // A block: the number of the track, two bytes of time, flags, the packet.
      else if (id.value === 0xa3 || id.value === 0xa1)
        packets.push(bytes.slice(from + number(from, false).size + 3, to))
      at = to
    }
  }
  walk(0, bytes.length)
  if (!packets.length) throw Error("Empty audio")
  const frame = samples(packets[0])
  return ogg(packets, frame, packets.length * frame)
}
// How much sound is in a packet of Opus, in samples (RFC 6716, 3.1).
function samples(packet: Uint8Array) {
  const kind = packet[0] >> 3
  const one =
    kind < 12
      ? [480, 960, 1920, 2880][kind % 4]
      : kind < 16
        ? [480, 960][kind % 2]
        : [120, 240, 480, 960][kind % 4]
  const code = packet[0] & 3
  return one * (code === 0 ? 1 : code < 3 ? 2 : packet[1] & 63)
}
