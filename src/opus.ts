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
  const serial = crypto.getRandomValues(new Uint32Array(1))[0]
  const head = new Uint8Array([
    79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1, 128, 187, 0, 0, 0, 0, 0,
  ])
  const tags = new TextEncoder().encode("OpusTags\x0a\0\0\0Potsangram\0\0\0\0")
  const pages = [page(head, 0, 0, 2, serial), page(tags, 1, 0, 0, serial)]
  packets.forEach((data, i) => {
    if (i * frame >= samples.length + skip) return
    const end = Math.min((i + 1) * frame, samples.length + skip)
    pages.push(
      page(data, i + 2, end, end === samples.length + skip ? 4 : 0, serial),
    )
  })
  return new Blob(pages, { type: "audio/ogg;codecs=opus" })
}
