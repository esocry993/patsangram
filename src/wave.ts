// Telegram packs 100 five-bit amplitudes, the least significant bit first.
export function bars(raw: string, count: number) {
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
  } catch {
    bytes = new Uint8Array()
  }
  const total = Math.floor((bytes.length * 8) / 5)
  if (!total) return Array<number>(count).fill(0)
  const at = (i: number) => {
    const bit = i * 5
    const pair = bytes[bit >> 3] | ((bytes[(bit >> 3) + 1] ?? 0) << 8)
    return ((pair >> (bit % 8)) & 31) / 31
  }
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * total) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * total) / count))
    let peak = 0
    for (let k = from; k < to; k++) peak = Math.max(peak, at(k))
    return peak
  })
}
