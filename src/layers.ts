// The screens of the iPhone version lie on each other. A page comes from the right and moves
// what is under it aside, a finger from the left takes it away. A sheet comes from below.
// React only says which of them exist; how they come and go is here, and one that is gone
// for React still finishes its way as a picture.
//
// Everything lies in the top layer of the browser in the order it was opened: a page as a
// popover, a sheet as a modal dialog. So a chat can be opened over any window.
import { createContext, useLayoutEffect, useRef, type RefObject } from "react"
import { still } from "./motion"
import { phone, pull } from "./phone"
import { Glide, rubber, springs, type Part, type Spring } from "./spring"

export type Way = "page" | "sheet"
type Layer = {
  node: HTMLElement
  way: Way
  // Windows inside windows, for those that open together.
  level: number
  glide: Glide
  // What it moves aside, only while it moves itself.
  under?: HTMLElement
  moving: boolean
  // It leaves already, whether React knows it or not.
  leaving: boolean
  // A picture of what was here, under a page that takes its place.
  picture: boolean
  // It comes from below, as the next channel does.
  up?: boolean
  close: () => void
  off: () => void
}
export const Level = createContext(0)
const layers: Layer[] = []
let arrived: Layer[] = []
let removed: { layer: Layer; order: number }[] = []

const ASIDE = 28
const none = (v: string, off: boolean) => (off ? "none" : v)
const base = () => document.querySelector<HTMLElement>(".base") ?? undefined

const own = ({ node, way, up }: Pick<Layer, "node" | "way" | "up">): Part => ({
  node,
  key: "transform",
  at: (v) =>
    none(
      way === "sheet" || up
        ? `translateY(${(1 - v) * 100}%)`
        : `translateX(${Math.max(0, 1 - v) * 100}%)`,
      v === 1,
    ),
})
// Another property than its own way: it may still be on it.
const aside = (node: HTMLElement, up?: boolean): Part => ({
  node,
  key: "translate",
  at: (v) => none(`${up ? "0 " : ""}${-ASIDE * Math.min(1, v)}%`, v === 0),
})
const fade = (node: HTMLElement, from: number, done?: () => void) => {
  const show = node.animate({ opacity: [from, 1 - from] }, 200)
  if (done) show.onfinish = done
}
// The darkness behind a sheet goes with it, see ::backdrop in phone.css.
function shade(node: HTMLElement, value: number, slowly = false) {
  node.style.setProperty("--shade-time", slowly ? "0.32s" : "0s")
  node.style.setProperty("--shade", String(Math.max(0, Math.min(1, value))))
}

// Only the upper screen is touched and read aloud, and what is covered is not drawn.
function cover() {
  const top = layers.findLast((l) => l.way === "page" && !l.leaving)
  let hidden = false
  for (const l of layers.toReversed()) {
    l.node.style.visibility = hidden ? "hidden" : ""
    if (l.way !== "page") continue
    l.node.inert = l !== top
    if (!l.moving && !l.leaving) hidden = true
  }
  const chats = base()
  if (!chats) return
  chats.style.visibility = hidden ? "hidden" : ""
  chats.inert = !!top
}
// Takes hold of what lies right under a page, or lets it go.
function hold(layer: Layer, on: boolean) {
  const { glide, way } = layer
  const at = layers.indexOf(layer)
  const under =
    on && way === "page"
      ? (layers[(at < 0 ? layers.length : at) - 1]?.node ?? base())
      : undefined
  if (under === layer.under) return
  const [value] = glide.state
  glide.put(value)
  if (layer.under) layer.under.style.translate = ""
  layer.under = under
  glide.parts = under ? [own(layer), aside(under, layer.up)] : [own(layer)]
}
function run(
  layer: Layer,
  to: number,
  spring: Spring,
  speed?: number,
  done?: () => void,
) {
  speed ??= layer.glide.state[1]
  layer.moving = true
  hold(layer, true)
  cover()
  layer.glide.go(to, spring, {
    speed,
    done() {
      layer.moving = false
      if (to === 1) {
        layer.up = false
        hold(layer, false)
        dropPictures()
      }
      cover()
      done?.()
    },
  })
}
function dropPictures() {
  for (const l of [...layers])
    if (l.picture) {
      layers.splice(layers.indexOf(l), 1)
      l.node.remove()
    }
}
function raise(node: HTMLElement) {
  try {
    // Under a modal window nothing else could be pressed.
    if (node.matches("dialog") && document.querySelector("dialog:modal"))
      return (node as HTMLDialogElement).showModal()
    node.popover = "manual"
    node.showPopover()
  } catch {}
}

// The page that opens in a moment comes from below.
let below = 0
export const fromBelow = () => void (below = performance.now() + 1000)

function appear(layer: Layer) {
  const { node, way, glide } = layer
  // A chat is opened over everything, unfinished questions are not needed any more.
  if (node.matches(".conversation"))
    for (const l of [...layers]) if (l.way === "sheet") l.close()
  if (way === "page") raise(node)
  else (node as HTMLDialogElement).showModal()
  layers.push(layer)
  layer.up = way === "page" && performance.now() < below
  below = 0
  if (still()) {
    glide.put(1)
    dropPictures()
    cover()
    if (!document.hidden) fade(node, 0)
    return
  }
  if (way === "sheet") {
    shade(node, 0)
    void node.offsetWidth
    shade(node, 1, true)
  }
  glide.put(0)
  run(layer, 1, springs[way])
}

const scrollers =
  ".sheet-body, .peek-list, .panel-list, .records, [data-virtuoso-scroller]"
// What React is about to take out: how it looked just now.
function remember(layer: Layer) {
  const { node, glide } = layer
  const tops = [node, ...node.querySelectorAll(scrollers)]
    .filter((e) => e.scrollTop > 0)
    .map((e) => [e, e.scrollTop] as const)
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = node
  const { display } = getComputedStyle(node)
  const [value, speed] = glide.state
  return () => {
    node.removeAttribute("open")
    node.inert = true
    node.ariaHidden = "true"
    node.classList.add("ghost")
    Object.assign(node.style, {
      position: "fixed",
      inset: `${offsetTop}px auto auto ${offsetLeft}px`,
      width: offsetWidth + "px",
      height: offsetHeight + "px",
      maxWidth: "none",
      maxHeight: "none",
      margin: "0",
      display,
      pointerEvents: "none",
      visibility: "",
    })
    // The styles of a chat hang on the element it lies in.
    const home = node.matches(".conversation") && document.querySelector("main")
    ;(home || document.body).append(node)
    node.popover = "manual"
    try {
      node.showPopover()
    } catch {}
    tops.forEach(([e, top]) => (e.scrollTop = top))
    glide.put(value)
    return speed
  }
}
const memory = new WeakMap<Layer, () => number>()
function depart(layer: Layer) {
  const speed = memory.get(layer)!()
  const end = () => layer.node.remove()
  if (still()) {
    layer.glide.put(1)
    return fade(layer.node, 1, end)
  }
  if (layer.way === "sheet") {
    // Put into the top layer again, it has to know where its darkness begins.
    void getComputedStyle(layer.node, "::backdrop").opacity
    shade(layer.node, 0, true)
  }
  run(layer, 0, springs[layer.way], speed, end)
}

// All that has come and gone in one step of React, before anything is drawn.
function settle() {
  const came = arrived.sort((a, b) => a.level - b.level)
  // Of several that go only the upper one is seen.
  const [last, ...rest] = removed
    .sort((a, b) => b.order - a.order)
    .map((r) => r.layer)
  arrived = []
  removed = []
  for (const l of last ? [last, ...rest] : []) {
    if (l.under) l.under.style.translate = ""
    l.under = undefined
    l.glide.parts = [own(l)]
    if (l !== last) l.glide.put(0)
  }
  const page = came.find((l) => l.way === "page")
  if (last && !document.hidden) {
    if (page && !last.leaving && last.way === "page") {
      memory.get(last)!()
      last.glide.put(1)
      last.picture = true
      layers.push(last)
    } else if (last.glide.state[0] > 0.003) depart(last)
  }
  came.forEach(appear)
  cover()
}
const plan = () => {
  if (arrived.length + removed.length === 1) queueMicrotask(settle)
}

// The finger has let it go away. React usually answers at once, a chat a moment later.
function dismiss(layer: Layer, speed?: number) {
  layer.leaving = true
  layer.node.style.pointerEvents = "none"
  if (layer.way === "sheet") shade(layer.node, 0, true)
  run(layer, 0, springs[layer.way], speed)
  layer.close()
  setTimeout(() => {
    if (!layers.includes(layer) || !layer.node.isConnected) return
    // It was not allowed to close.
    layer.leaving = false
    layer.node.style.pointerEvents = ""
    if (layer.way === "sheet") shade(layer.node, 1, true)
    run(layer, 1, springs.back)
  }, 900)
}
// For the buttons that lead back.
export function goBack(node: HTMLElement | null, close: () => void) {
  const layer = layers.find((l) => l.node === node)
  if (!layer || still()) return close()
  if (!layer.leaving) dismiss(layer)
}

function sideways(target: Element, end: Element) {
  for (let e: Element | null = target; e && e !== end; e = e.parentElement)
    if (
      e.scrollWidth > e.clientWidth + 1 &&
      /auto|scroll/.test(getComputedStyle(e).overflowX)
    )
      return true
  return false
}
function swipe(layer: Layer) {
  const { node, glide } = layer
  let from = 1
  const wide = () => node.offsetWidth || innerWidth
  return pull(node, {
    axis: "x",
    way: 1,
    start(at, target) {
      if (layer.leaving) return false
      if (target.closest("input[type=range], [data-own], .wave")) return false
      // Something that scrolls sideways goes first, except at the very edge.
      if (at.clientX > 24 && sideways(target, node)) return false
      return at.clientX < Math.max(16, Math.min(200, wide() * 0.35))
    },
    begin() {
      if (layer.up) glide.put(1)
      layer.up = false
      glide.stop()
      from = glide.state[0]
      layer.moving = true
      hold(layer, true)
      cover()
    },
    move: (x) => glide.put(Math.min(1, from - Math.max(0, x) / wide())),
    end(x, speed) {
      const fast = (-speed * 1000) / wide()
      if ((x / wide() > 0.4 || speed > 0.35) && speed > -0.1)
        dismiss(layer, fast)
      else run(layer, 1, springs.back, fast)
    },
  })
}
// A sheet is pulled away by its top, or by its content when that is at its start.
function lower(layer: Layer) {
  const { node, glide } = layer
  let from = 1
  const high = () => node.offsetHeight || innerHeight
  return pull(node, {
    axis: "y",
    way: 0,
    start(_, target) {
      if (layer.leaving) return false
      if (target.closest("input, textarea, [data-own]")) return false
      if (target.closest(".sheet > header")) return true
      for (
        let e: Element | null = target;
        e && e !== node;
        e = e.parentElement
      ) {
        if (e.scrollTop > 0) return false
        // Content that can scroll keeps the way up for itself.
        if (
          e.scrollHeight > e.clientHeight + 1 &&
          /auto|scroll/.test(getComputedStyle(e).overflowY)
        )
          return 1
      }
      return node.contains(target)
    },
    begin() {
      glide.stop()
      from = glide.state[0]
      layer.moving = true
    },
    move(y) {
      const at = (1 - from) * high() + y
      glide.put(1 - (at < 0 ? rubber(at, 60) : at) / high())
      shade(node, glide.state[0])
    },
    end(y, speed) {
      const fast = (-speed * 1000) / high()
      if ((y > high() * 0.35 || speed > 0.5) && speed > -0.1)
        return dismiss(layer, fast)
      shade(node, 1, true)
      run(layer, 1, springs.back, fast)
    },
  })
}

export function useLayer(
  ref: RefObject<HTMLElement | null>,
  way: Way | undefined,
  close: () => void,
  level = 0,
) {
  const now = useRef(close)
  now.current = close
  useLayoutEffect(() => {
    const node = ref.current
    if (!phone || !way || !node) return
    const layer: Layer = {
      node,
      way,
      level,
      glide: new Glide([own({ node, way })], 0),
      moving: false,
      leaving: false,
      picture: false,
      close: () => now.current(),
      off: () => {},
    }
    layer.off = way === "page" ? swipe(layer) : lower(layer)
    arrived.push(layer)
    plan()
    // The element is still in the page when this runs, right after it is not.
    return () => {
      layer.off()
      const order = layers.indexOf(layer)
      if (order < 0) return void arrived.splice(arrived.indexOf(layer), 1)
      memory.set(layer, remember(layer))
      layers.splice(order, 1)
      removed.push({ layer, order })
      plan()
    }
  }, [])
}
