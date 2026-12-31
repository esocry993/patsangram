import type { News, Order } from "./reel.worker"

// Moving stickers of the window. They are drawn by workers onto canvases of the page, see
// reel.worker.ts: the page only says where they are and which of them are seen.
type Screen = {
  hand: Hand
  clip: string
  src: string
  // What stands in the page for it.
  target: HTMLElement
  canvas: HTMLCanvasElement
  area: [number, number, number, number]
  ready?: () => void
  played?: () => void
  fail: () => void
}
type Hand = {
  worker: Worker
  stages: number
  // How many stickers it has or is about to get.
  load: number
}
const hands: Hand[] = []
const HANDS = 2
// Which of them has the frames of a sticker already.
const homes = new Map<string, Hand>()
const screens = new Map<number, Screen>()
const pictures = new Map<
  number,
  { hand: Hand; done: (p: ImageBitmap) => void; fail: () => void }
>()
let last = 0
let rest = 0

const tell = (hand: Hand, order: Order, transfer: Transferable[] = []) =>
  hand.worker.postMessage(order, transfer)

function hire() {
  const hand: Hand = {
    worker: new Worker(new URL("./reel.worker.ts", import.meta.url), {
      type: "module",
      name: "stickers",
    }),
    stages: 0,
    load: 0,
  }
  hand.worker.onmessage = ({ data: news }: MessageEvent<News>) => {
    if (news.kind === "need") {
      for (const s of screens.values())
        if (s.clip === news.clip && s.hand === hand)
          return tell(hand, { kind: "source", clip: s.clip, src: s.src })
      return
    }
    if (news.kind === "picture") {
      const p = pictures.get(news.id)
      pictures.delete(news.id)
      if (news.picture) p?.done(news.picture)
      else p?.fail()
      return settle()
    }
    const s = screens.get(news.id)
    if (news.kind === "drawn") {
      s?.target.toggleAttribute("data-drawn", true)
      s?.ready?.()
    } else if (news.kind === "played") s?.played?.()
    else s?.fail()
  }
  hand.worker.onerror = () => {
    for (const s of [...screens.values()]) if (s.hand === hand) s.fail()
    for (const [id, p] of pictures)
      if (p.hand === hand) {
        pictures.delete(id)
        p.fail()
      }
  }
  hands.push(hand)
  return hand
}
// One is enough for a chat, a panel full of stickers has two.
function hand(sticker: string) {
  clearTimeout(rest)
  const home = homes.get(sticker)
  if (home) return home
  const least = hands.toSorted((a, b) => a.load - b.load)[0]
  const chosen =
    !least || (least.load > 7 && hands.length < HANDS) ? hire() : least
  if (!sticker) return chosen
  homes.set(sticker, chosen)
  if (homes.size > 1000) homes.delete(homes.keys().next().value!)
  return chosen
}
// Nothing moves any more: the memory of all frames goes back at once.
const idle = () => !pictures.size && hands.every((h) => !h.stages)
function settle() {
  if (!idle()) return
  clearTimeout(rest)
  rest = window.setTimeout(() => {
    if (!idle()) return
    for (const h of hands.splice(0)) h.worker.terminate()
    homes.clear()
  }, 10000)
}

// The changes of one moment go in one message.
const changed = new Map<number, boolean>()
const places = new WeakMap<Element, number>()
const watcher =
  typeof IntersectionObserver === "undefined"
    ? undefined
    : new IntersectionObserver((all) => {
        for (const e of all) {
          const id = places.get(e.target)
          if (id) changed.set(id, e.isIntersecting)
        }
        for (const h of hands) {
          const own = [...changed].filter(([id]) => screens.get(id)?.hand === h)
          if (own.length) tell(h, { kind: "seen", all: own })
        }
        changed.clear()
      })

// The same file has the same end: a packed animation closes with its sum. Videos have no
// sum, a few characters from all over them tell them apart.
function print(src: string) {
  let sum = src.length
  const step = Math.max(1, Math.floor(src.length / 300))
  for (let i = 4; i < src.length; i += step)
    sum = (Math.imul(sum, 31) + src.charCodeAt(i)) | 0
  return sum.toString(36) + src.slice(-14)
}

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches
type Calls = { ready?: () => void; played?: () => void; fail: () => void }
// full: with all of its pictures even when it is small. front: before all others.
type How = Calls & {
  still?: boolean
  once?: boolean
  full?: boolean
  front?: boolean
}
// A canvas over a part of the page. Many stickers next to each other share one, that is
// much less work for the graphics card than a canvas for each.
export type Stage = {
  show: (
    target: HTMLElement,
    src: string,
    area: { x: number; y: number; width: number; height: number },
    how: How,
  ) => () => void
  close: () => void
}
// A window that is closing keeps its pictures until it is not seen, see motion.ts.
const part = (from: Element, end: () => void) =>
  from.closest("[data-parting]") ? void setTimeout(end, 500) : end()
function build(
  box: HTMLElement,
  width: number,
  height: number,
  count: number,
  first = "",
): Stage {
  const scale = devicePixelRatio || 1
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const own = hand(first)
  const stage = ++last
  box.append(canvas)
  const paper = canvas.transferControlToOffscreen()
  tell(own, { kind: "stage", id: stage, canvas: paper }, [paper])
  own.stages++
  own.load += count
  return {
    show(target, src, area, { still, once, full, front, ...calls }) {
      const id = ++last
      const [x, y, w, h] = [area.x, area.y, area.width, area.height].map((n) =>
        Math.round(n * scale),
      )
      // In rows and among words half of the pictures of a second look the same.
      const small = !full && Math.max(area.width, area.height) <= 110
      const clip = name(
        src,
        w,
        h,
        still ? "s" : once ? "o" + id : small ? "" : "l",
      )
      screens.set(id, {
        hand: own,
        clip,
        src,
        target,
        canvas,
        area: [x, y, w, h],
        ...calls,
      })
      places.set(target, id)
      tell(own, {
        kind: "open",
        id,
        clip,
        stage,
        x,
        y,
        width: Math.max(1, w),
        height: Math.max(1, h),
        still: !!still,
        once: !!once,
        rate: small ? 30 : 60,
        front: !!front || (!!full && !once),
      })
      if (!still) watcher?.observe(target)
      return () => {
        if (!screens.delete(id)) return
        watcher?.unobserve(target)
        part(target, () => {
          target.removeAttribute("data-drawn")
          tell(own, { kind: "close", id })
          settle()
        })
      }
    },
    close() {
      part(box, () => {
        own.stages--
        own.load -= count
        tell(own, { kind: "strike", id: stage })
        canvas.remove()
        settle()
      })
    },
  }
}
const name = (src: string, w: number, h: number, kind: string) =>
  [print(src), w, h, kind].join()

// A band of still pictures needs neither a worker nor a canvas.
export function stage(box: HTMLElement, count: number): Stage {
  let own: Stage | undefined
  let closed = false
  return {
    show(...args) {
      // A preview can arrive between layout cleanup and the tile's effect cleanup.
      if (closed) return () => {}
      own ??= build(box, box.offsetWidth, box.offsetHeight, count)
      return own.show(...args)
    },
    close() {
      if (closed) return
      closed = true
      own?.close()
    },
  }
}
// Shows one sticker in this element until the returned function is called.
export function project(box: HTMLElement, src: string, how: How) {
  const width = box.offsetWidth || 64
  const height = box.offsetHeight || 64
  // The same smiley again and again is one clip, so all of them have one worker.
  const own = build(box, width, height, 1, print(src))
  const end = own.show(box, src, { x: 0, y: 0, width, height }, how)
  return () => {
    end()
    own.close()
  }
}
// What is seen in the place of this element now, for the one that is held.
export function portrait(target: Element) {
  const s = screens.get(places.get(target) ?? 0)
  return s && { canvas: s.canvas, area: s.area }
}
export function lift(target: Element, on: boolean) {
  const id = places.get(target) ?? 0
  const s = screens.get(id)
  if (s) tell(s.hand, { kind: "lift", id, on })
}
// The first picture of an animation that shows something.
export function poster(src: string, side: number) {
  return new Promise<ImageBitmap>((done, fail) => {
    const id = ++last
    const own = hand("")
    pictures.set(id, { hand: own, done, fail: () => fail(Error("Picture")) })
    tell(own, { kind: "picture", id, src, side })
  })
}
