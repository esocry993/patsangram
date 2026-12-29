import "./stage"
import lottie from "lottie-web/build/player/lottie_light_canvas"
import { pack, unpack } from "./frames"
import { bytes, unpackTgs } from "./tgs"
import { film, whole, type Film } from "./webm"

// Animated stickers are drawn here, away from the window: its scrolling never waits for them.
// Every frame is drawn once and kept packed, after the first round a sticker costs almost
// nothing. The same sticker seen many times is one clip with many screens.
export type Order =
  // A canvas on which one or many of them are drawn.
  | { kind: "stage"; id: number; canvas: OffscreenCanvas }
  | { kind: "strike"; id: number }
  | {
      kind: "open"
      id: number
      clip: string
      stage: number
      x: number
      y: number
      width: number
      height: number
      still: boolean
      once: boolean
      // Not more frames in a second than this.
      rate: number
      // The one that is looked at: it is drawn before the others.
      front: boolean
    }
  | { kind: "source"; clip: string; src: string }
  | { kind: "seen"; all: [number, boolean][] }
  | { kind: "close"; id: number }
  // Somebody else shows it meanwhile, its place stays empty.
  | { kind: "lift"; id: number; on: boolean }
  | { kind: "picture"; id: number; src: string; side: number }
export type News =
  | { kind: "need"; clip: string }
  | { kind: "drawn"; id: number }
  | { kind: "played"; id: number }
  | { kind: "failed"; id: number }
  | { kind: "picture"; id: number; picture?: ImageBitmap }

type Screen = {
  id: number
  g: OffscreenCanvasRenderingContext2D
  x: number
  y: number
  once: boolean
  lifted: boolean
  seen: boolean
  // Something was drawn on it.
  drawn: boolean
  over: boolean
}
type Painter = { paint: (frame: number) => ImageData; close: () => void }
type Clip = {
  name: string
  width: number
  height: number
  still: boolean
  rate: number
  // From the first on without a gap, each one is the difference from the one before.
  frames: Uint32Array[]
  count: number
  // Milliseconds between two frames.
  gap: number
  bytes: number
  // What is seen now, and the same as whole pixels.
  picture: ImageData
  pixels: Uint32Array
  at: number
  due: number
  used: number
  // Since when it is seen without a break.
  since: number
  screens: Set<Screen>
  asked: boolean
  painter?: Painter
  film?: Film
  developing: boolean
  // Too much for the memory, or never shown a second time: nothing of it is kept, each
  // picture is drawn when its time comes.
  loose: boolean
  front: boolean
}
// For all clips of this worker, there are two of them.
const LIMIT = 32 * 1024 * 1024
const ONE = 6 * 1024 * 1024
const POSTERS = 500
// How long one step may last, so that the others are answered in time.
const SLICE = 9
// Nothing is prepared for a sticker that only flies by. What is kept moves at once.
const GLANCE = 180
// So many that are out of sight are still drawn to their end.
const UNSEEN = 5

const host = globalThis as unknown as {
  postMessage(news: News, transfer?: Transferable[]): void
  onmessage: (e: MessageEvent<Order>) => void
}
const clips = new Map<string, Clip>()
const screens = new Map<number, [Screen, Clip]>()
const stages = new Map<number, OffscreenCanvasRenderingContext2D>()
let total = 0

const animated = (c: Clip) =>
  !c.still && c.count > 1 && [...c.screens].some((s) => s.seen && !s.over)

function vector(data: { ip: number }, width: number, height: number): Painter {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext("2d", { willReadFrequently: true })!
  const item = lottie.loadAnimation({
    renderer: "canvas",
    animationData: data,
    loop: false,
    autoplay: false,
    rendererSettings: { context, clearCanvas: true },
  } as unknown as Parameters<typeof lottie.loadAnimation>[0])
  return {
    paint(frame) {
      item.goToAndStop(frame, true)
      return context.getImageData(0, 0, width, height)
    },
    close: () => item.destroy(),
  }
}
function blank({ data }: ImageData) {
  for (let i = 3; i < data.length; i += 16) if (data[i] > 24) return false
  return true
}

function forget(c: Clip) {
  for (const f of c.frames.splice(1)) {
    c.bytes -= f.byteLength
    total -= f.byteLength
  }
  if (c.at > 0) c.at = -1
}
// The clips that nobody sees give their frames away, the longest unseen ones first.
function save() {
  if (total <= LIMIT) return
  for (const c of [...clips.values()].sort((a, b) => a.used - b.used)) {
    if (total <= LIMIT * 0.9) return
    if (c.frames.length > 1 && !animated(c) && !c.developing) forget(c)
  }
}
function keep(c: Clip, frame: Uint32Array) {
  c.frames.push(frame)
  c.bytes += frame.byteLength
  total += frame.byteLength
  // One too long for the memory is drawn each time, only a drawn one can be.
  if (c.painter && (c.bytes > ONE || total > LIMIT * 1.4)) {
    c.loose = true
    forget(c)
  }
}
function drop(c: Clip) {
  for (const f of c.frames) total -= f.byteLength
  c.painter?.close()
  clips.delete(c.name)
}

// What draws a clip takes much more memory than its frames, only a seen one has it.
function release(c: Clip) {
  c.painter?.close()
  c.painter = undefined
  if (c.at >= c.frames.length) c.at = -1
}
function show(c: Clip, s: Screen) {
  if (s.lifted) return
  s.g.putImageData(c.picture, s.x, s.y)
  if (s.drawn) return
  s.drawn = true
  host.postMessage({ kind: "drawn", id: s.id })
}
// Every picture that is read takes new memory, and it is given back only much later when
// nobody asks for it: hundreds of megabytes while a set is being drawn.
function free({ data }: ImageData) {
  const buffer = data.buffer as ArrayBuffer & { transfer?: (n: number) => void }
  buffer.transfer?.(0)
}
// Goes to this frame if it can. The frames before it are passed through on the way.
function reach(c: Clip, to: number) {
  if (to < c.frames.length) {
    if (to <= c.at || c.at < 0) {
      c.pixels.fill(0)
      c.at = -1
    }
    while (c.at < to) unpack(c.frames[++c.at], c.pixels)
    return true
  }
  if (!c.painter) return false
  const picture = c.painter.paint(to * step(c))
  const now = new Uint32Array(picture.data.buffer)
  if (!c.loose && to === c.frames.length)
    keep(c, pack(now, c.at === to - 1 ? c.pixels : undefined))
  c.pixels.set(now)
  free(picture)
  c.at = to
  return true
}
function ahead(c: Clip) {
  const last = c.frames.length - 1
  if (c.at !== last) reach(c, last)
  reach(c, last + 1)
}
const speeds = new WeakMap<Clip, number>()
const step = (c: Clip) => speeds.get(c) ?? 1

// The source is here: the first picture is made at once, the rest when its time comes.
const fresh = new Set<Clip>()
async function begin(c: Clip, src: string) {
  try {
    if (src.startsWith("tgs:")) {
      const data = await unpackTgs(src.slice(4))
      c.asked = false
      // It was closed meanwhile, and perhaps opened again.
      if (!c.screens.size || c.painter || clips.get(c.name) !== c) return
      const every = Math.max(1, Math.round(data.fr / c.rate))
      speeds.set(c, every)
      c.count = Math.max(1, Math.floor((data.op - data.ip) / every))
      c.gap = (1000 / data.fr) * every
      c.painter = vector(data, c.width, c.height)
      fresh.add(c)
    } else {
      c.asked = false
      c.film = film(bytes(src.slice(5)))
      const { shots } = c.film
      c.count = shots.length
      const long = shots.at(-1)!.time - shots[0].time
      c.gap = shots.length > 1 ? Math.max(12, long / (shots.length - 1)) : 1000
      waiting.add(c)
      develop()
    }
    wake()
  } catch {
    fail(c)
  }
}
function fail(c: Clip) {
  fresh.delete(c)
  waiting.delete(c)
  for (const s of c.screens) {
    screens.delete(s.id)
    host.postMessage({ kind: "failed", id: s.id })
  }
  c.screens.clear()
  drop(c)
}
function first(c: Clip) {
  fresh.delete(c)
  if (!clips.has(c.name)) return
  if (!c.frames.length) {
    let picture = c.painter!.paint(0)
    // Some begin with an empty picture, their middle tells more.
    if (c.still && blank(picture))
      picture = c.painter!.paint(((c.count - 1) / 2) * step(c))
    c.pixels.set(new Uint32Array(picture.data.buffer))
    keep(c, pack(c.pixels))
    free(picture)
    c.at = 0
  }
  for (const s of c.screens) if (!s.drawn) show(c, s)
  // To take it apart a second time is dearer than to wait whether it stays in sight.
  if (!animated(c)) release(c)
}
// Seen since a moment only, and nothing but its first picture is there.
const flying = (c: Clip, now: number) =>
  !c.front && c.frames.length === 1 && c.at === 0 && now - c.since < GLANCE

// Videos. Each is decoded once from its beginning to its end, faster than it is played:
// first the first pictures of all, then those that are seen.
const waiting = new Set<Clip>()
let busy = 0
function develop() {
  while (busy < 2) {
    const all = [...waiting]
    const next =
      all.find((c) => c.film && !c.frames.length && c.screens.size) ??
      all.find(
        (c) => c.film && animated(c) && performance.now() - c.since > GLANCE,
      )
    if (!next) return
    waiting.delete(next)
    busy++
    next.developing = true
    const rest = next.frames.length > 0 && !next.still
    run(next, rest ? next.count : 1)
      .then(() => {
        if (next.frames.length < next.count && !next.still) waiting.add(next)
        else next.film = undefined
      })
      .catch(() => fail(next))
      .finally(() => {
        next.developing = false
        busy--
        save()
        develop()
        wake()
      })
  }
}
const pause = () => new Promise((f) => setTimeout(f))
// Decoded pictures in the order in which they are shown.
function decoded(
  codec: string,
  look: Pick<Film, "width" | "height" | "color">,
  parts: { time: number; data: Uint8Array<ArrayBuffer> }[],
) {
  const ready: VideoFrame[] = []
  let failed = false
  let ended = false
  let call = () => {}
  let sent = 0
  const decoder = new VideoDecoder({
    output: (frame) => (ready.push(frame), call()),
    error: () => ((failed = true), call()),
  })
  decoder.configure({
    codec: codec === "V_VP8" ? "vp8" : "vp09.00.31.08",
    codedWidth: look.width,
    codedHeight: look.height,
    colorSpace: look.color,
    hardwareAcceleration: "prefer-software",
  })
  // Only a few ahead: every picture that waits is a megabyte.
  const feed = () => {
    while (sent < parts.length && ready.length + decoder.decodeQueueSize < 4) {
      const { time, data } = parts[sent++]
      decoder.decode(
        new EncodedVideoChunk({
          type: whole(codec, data) ? "key" : "delta",
          timestamp: time * 1000,
          data,
        }),
      )
    }
    if (sent === parts.length && !ended) {
      ended = true
      decoder.flush().then(
        () => call(),
        () => ((failed = true), call()),
      )
    }
  }
  return {
    async next() {
      for (;;) {
        if (failed) throw Error("Video")
        const frame = ready.shift()
        if (frame) return frame
        const more = new Promise<void>((f) => (call = f))
        feed()
        if (!ready.length) await more
        if (ended && !ready.length && decoder.state !== "configured")
          throw Error("Video")
      }
    },
    close() {
      ready.forEach((f) => f.close())
      if (decoder.state !== "closed") decoder.close()
    },
  }
}
const large = new OffscreenCanvas(1, 1)
const largeContext = large.getContext("2d", { willReadFrequently: true })!
async function run(c: Clip, until: number) {
  if (typeof VideoDecoder === "undefined") throw Error("Video")
  const look = c.film!
  const { codec, shots, width, height } = look
  const parts = shots.slice(0, until)
  const clear = parts.every((s) => s.alpha)
  const color = decoded(codec, look, parts)
  const shape = clear
    ? decoded(
        codec,
        look,
        parts.map((s) => ({ time: s.time, data: s.alpha! })),
      )
    : undefined
  const small = new OffscreenCanvas(c.width, c.height)
  const g = small.getContext("2d", { willReadFrequently: true })!
  g.imageSmoothingQuality = "high"
  const scale = Math.min(c.width / width, c.height / height)
  const [w, h] = [width * scale, height * scale]
  const before = new Uint32Array(c.width * c.height)
  for (const f of c.frames) unpack(f, before)
  let light = new Uint8Array(0)
  let since = performance.now()
  try {
    for (let i = 0; i < until; i++) {
      const [frame, mask] = await Promise.all([color.next(), shape?.next()])
      try {
        // What is already kept only had to be decoded for the ones after it.
        if (i < c.frames.length) continue
        if (large.width !== width || large.height !== height) {
          large.width = width
          large.height = height
        }
        largeContext.globalCompositeOperation = "copy"
        largeContext.drawImage(frame, 0, 0, width, height)
        if (mask) {
          const need = mask.allocationSize()
          if (light.length < need) light = new Uint8Array(need)
          const [plane] = await mask.copyTo(light)
          const picture = largeContext.getImageData(0, 0, width, height)
          const { data } = picture
          for (let y = 0, to = 3; y < height; y++)
            for (
              let from = plane.offset + y * plane.stride, x = 0;
              x < width;
              x++, to += 4
            )
              data[to] = light[from++]
          largeContext.putImageData(picture, 0, 0)
          free(picture)
        }
        g.clearRect(0, 0, c.width, c.height)
        g.drawImage(large, (c.width - w) / 2, (c.height - h) / 2, w, h)
        const picture = g.getImageData(0, 0, c.width, c.height)
        const now = new Uint32Array(picture.data.buffer)
        keep(c, pack(now, i ? before : undefined))
        before.set(now)
        free(picture)
        if (!i) {
          c.pixels.set(before)
          c.at = 0
          for (const s of c.screens) if (!s.drawn) show(c, s)
        }
      } finally {
        frame.close()
        mask?.close()
      }
      if (performance.now() - since > SLICE) {
        await pause()
        since = performance.now()
        wake()
      }
    }
  } finally {
    color.close()
    shape?.close()
  }
}

let planned = false
let timer = 0
function wake() {
  if (planned) return
  planned = true
  clearTimeout(timer)
  requestAnimationFrame(tick)
}
function tick() {
  planned = false
  const start = performance.now()
  const late = () => performance.now() - start > SLICE
  for (const c of fresh) {
    if (late()) return wake()
    try {
      first(c)
    } catch {
      fail(c)
    }
  }
  let soon = Infinity
  // Who waits longest goes first, so that all move when there is too much to draw.
  const moving = [...clips.values()]
    .filter((c) => c.at >= 0 && animated(c))
    .sort((a, b) => Number(b.front) - Number(a.front) || a.due - b.due)
  for (const c of moving) {
    c.used = start
    if (c.due > start + 2) {
      soon = Math.min(soon, c.due)
      continue
    }
    if (late()) return wake()
    if (c.painter && flying(c, start)) {
      // It has not begun yet, so nothing of it is late.
      c.due = start
      soon = Math.min(soon, c.since + GLANCE + 1)
      continue
    }
    // All with the same speed change together: one change of the screen for all of them.
    const beat = Math.floor((start + 2) / c.gap) * c.gap
    // But no more than two at once: a short one would be over before it was seen.
    const behind = Math.min(2, Math.floor((beat - c.due) / c.gap))
    let to = c.at + 1
    // What is kept or not worth keeping can be passed over: it stays on time with fewer
    // pictures. What is drawn for the next rounds goes on without a gap.
    if (behind > 0 && c.due) {
      if (to + behind < c.frames.length) to += behind
      else if (c.loose && c.painter && to < c.count)
        to = Math.min(to + behind, c.count - 1)
    }
    if (to >= c.count) {
      for (const s of c.screens)
        if (s.once && s.seen && !s.over) {
          s.over = true
          host.postMessage({ kind: "played", id: s.id })
        }
      if (!animated(c)) continue
      to = 0
    }
    try {
      if (reach(c, to)) {
        for (const s of c.screens) if (s.seen && !s.over) show(c, s)
        // It is all here, nobody has to draw it again.
        if (c.painter && c.frames.length === c.count) {
          c.painter.close()
          c.painter = undefined
        }
      } else if (!c.film && !c.asked) {
        if (start - c.since > GLANCE) ask(c)
        else {
          soon = Math.min(soon, c.since + GLANCE + 1)
          continue
        }
      }
    } catch {
      fail(c)
      continue
    }
    c.due = beat + c.gap
    soon = Math.min(soon, c.due)
  }
  // To take a sticker apart is dearer than to draw it. What was begun is finished in the
  // free time even when it went out of sight, so that it never has to be begun again.
  const rest = [...clips.values()].filter(
    (c) => c.painter && !animated(c) && !fresh.has(c),
  )
  rest.sort((a, b) => b.used - a.used)
  for (const [i, c] of rest.entries()) {
    if (c.loose || c.still || c.frames.length < 2 || i >= UNSEEN) release(c)
    while (c.painter && !late()) {
      if (c.frames.length === c.count) release(c)
      else ahead(c)
    }
    if (c.painter) soon = 0
  }
  save()
  develop()
  if (soon < Infinity)
    timer = setTimeout(
      wake,
      Math.max(0, soon - performance.now() - 6),
    ) as unknown as number
}
function ask(c: Clip) {
  c.asked = true
  host.postMessage({ kind: "need", clip: c.name })
}

function open(o: Extract<Order, { kind: "open" }>) {
  let c = clips.get(o.clip)
  const { width, height } = o
  if (!c) {
    const picture = new ImageData(width, height)
    c = {
      name: o.clip,
      width,
      height,
      still: o.still,
      rate: o.rate,
      frames: [],
      count: 0,
      gap: 1000,
      bytes: 0,
      picture,
      pixels: new Uint32Array(picture.data.buffer),
      at: -1,
      due: 0,
      used: performance.now(),
      since: 0,
      screens: new Set(),
      asked: false,
      developing: false,
      loose: o.once,
      front: o.front,
    }
    clips.set(o.clip, c)
    if (clips.size > POSTERS)
      for (const old of clips.values()) {
        if (clips.size <= POSTERS) break
        if (!old.screens.size && !old.developing) drop(old)
      }
  }
  const s: Screen = {
    id: o.id,
    g: stages.get(o.stage)!,
    x: o.x,
    y: o.y,
    once: o.once,
    lifted: false,
    seen: false,
    drawn: false,
    over: false,
  }
  c.screens.add(s)
  screens.set(o.id, [s, c])
  c.used = performance.now()
  if (c.frames.length) {
    if (c.at < 0) reach(c, 0)
    show(c, s)
  } else if (!c.asked) ask(c)
}

host.onmessage = ({ data: o }) => {
  if (o.kind === "stage")
    stages.set(o.id, o.canvas.getContext("2d", { willReadFrequently: true })!)
  else if (o.kind === "strike") stages.delete(o.id)
  else if (o.kind === "open") open(o)
  else if (o.kind === "source") {
    const c = clips.get(o.clip)
    if (c?.screens.size) void begin(c, o.src)
  } else if (o.kind === "seen") {
    for (const [id, on] of o.all) {
      const [s, c] = screens.get(id) ?? []
      if (!s || !c) continue
      if (on && !animated(c)) c.since = performance.now()
      s.seen = on
      if (on && c.at < 0 && c.frames.length) reach(c, 0)
    }
    develop()
    wake()
  } else if (o.kind === "close") {
    const [s, c] = screens.get(o.id) ?? []
    screens.delete(o.id)
    if (!s || !c) return
    c.screens.delete(s)
    s.g.clearRect(s.x, s.y, c.width, c.height)
    if (c.screens.size) return
    // Its frames stay for the next time, what draws it does not.
    release(c)
    c.film = undefined
    c.asked = false
    waiting.delete(c)
    fresh.delete(c)
    // One that moves only once has its own name, nobody asks for it again.
    if ((!c.frames.length || s.once) && !c.developing) drop(c)
  } else if (o.kind === "lift") {
    const [s, c] = screens.get(o.id) ?? []
    if (!s || !c || s.lifted === o.on) return
    s.lifted = o.on
    if (o.on) s.g.clearRect(s.x, s.y, c.width, c.height)
    else if (c.at >= 0) show(c, s)
  } else {
    void unpackTgs(o.src.slice(4))
      .then((data) => {
        const painter = vector(data, o.side, o.side)
        let picture = painter.paint(0)
        if (blank(picture)) picture = painter.paint((data.op - data.ip) / 2)
        painter.close()
        return createImageBitmap(picture)
      })
      .then(
        (picture) =>
          host.postMessage({ kind: "picture", id: o.id, picture }, [picture]),
        () => host.postMessage({ kind: "picture", id: o.id }),
      )
  }
}
