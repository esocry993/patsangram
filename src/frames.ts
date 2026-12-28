// Frames of small animations in little memory. A frame is kept as what differs from the one
// before it: pixels that stay, a run of one colour, and pixels as they are. Drawn figures
// have large even parts and a lot of emptiness, so that a frame takes a tenth of itself.
const STAY = 0
const FILL = 1
const RAW = 2
let draft = new Uint32Array(0)

export function pack(now: Uint32Array, before?: Uint32Array) {
  const end = now.length
  // Even the worst picture takes no more than this, see the shortest runs below.
  if (draft.length < end * 1.5 + 16) draft = new Uint32Array(end * 1.5 + 16)
  const out = draft
  let size = 0
  let at = 0
  // Where the pixels began that fit neither of the other two.
  let raw = -1
  const close = (to: number) => {
    if (raw < 0) return
    out[size++] = ((RAW << 30) | (to - raw)) >>> 0
    for (let i = raw; i < to; i++) out[size++] = now[i]
    raw = -1
  }
  while (at < end) {
    const color = now[at]
    let next = at
    while (next < end && now[next] === (before ? before[next] : 0)) next++
    if (next - at > 1 || (next > at && raw < 0)) {
      close(at)
      out[size++] = next - at
      at = next
      continue
    }
    next = at + 1
    while (next < end && now[next] === color) next++
    if (next - at > 2) {
      close(at)
      out[size++] = ((FILL << 30) | (next - at)) >>> 0
      out[size++] = color
      at = next
      continue
    }
    if (raw < 0) raw = at
    at++
  }
  close(end)
  return out.slice(0, size)
}

// The first frame is laid on emptiness, every other one on the frame before it.
export function unpack(packed: Uint32Array, onto: Uint32Array) {
  let to = 0
  for (let at = 0; at < packed.length;) {
    const head = packed[at++]
    const count = head & 0x3fffffff
    const kind = head >>> 30
    if (kind === FILL) onto.fill(packed[at++], to, to + count)
    else if (kind === RAW)
      for (let i = 0; i < count; i++) onto[to + i] = packed[at++]
    else if (kind !== STAY) throw Error("Frame")
    to += count
  }
}
