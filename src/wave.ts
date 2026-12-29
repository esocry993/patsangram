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
// How far one bar stands from the next, and how thick it is.
export const STEP = 5
const BAR = 3
// The bars as one picture. A quiet recording fills the height too, and every bar leans on
// its neighbours: the line flows and does not fall apart into dots.
export function outline(raw: string, count: number, high: number) {
  const all = bars(raw, count)
  const top = Math.max(...all, 0.2)
  const path = all.map((h, i) => {
    const near = ((all[i - 1] ?? h) + (all[i + 1] ?? h)) / 2
    const tall = ((h * 0.68 + near * 0.32) / top) ** 0.85
    // The round ends are drawn outside of the line.
    const half = Math.max(1, (tall * (high - BAR)) / 2).toFixed(1)
    return `M${i * STEP + BAR / 2} ${high / 2 - Number(half)}v${Number(half) * 2}`
  })
  const width = count * STEP - (STEP - BAR)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${high}"><path d="${path.join("")}" stroke="#000" stroke-width="${BAR}" stroke-linecap="round"/></svg>`
  return { width, mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
}
