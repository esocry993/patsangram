// The keyboard of the phone, and the panel of emoji that takes its place. The chat, a window
// or the entrance moves together with them as one piece: the system tells beforehand how high
// the keyboard will be and how long it goes, see phone.rs. Only the place is animated, the
// page is laid out once.
import { still } from "./motion"
import { phone } from "./phone"

const root = document.documentElement
// As the keyboard itself goes.
const EASE = "cubic-bezier(0.38, 0.7, 0.125, 1)"
const TIME = 420
// How high it was the last time. Before that, as on most iPhones.
let usual = 336
let system = 0
let panel = false
// What the page is laid out for, and where it is going.
let laid = 0
let goal = 0
let going:
  { nodes: HTMLElement[]; all: Animation[]; end: () => void } | undefined

const put = (high: number) => {
  laid = high
  root.style.setProperty("--keys", high + "px")
  root.toggleAttribute("data-keys", high > 0)
}
const shift = (node: HTMLElement | undefined) =>
  node ? parseFloat(getComputedStyle(node).translate.split(" ")[1] ?? "0") : 0

// What is above the keyboard: the chat without its head, or a window from below.
function surface() {
  const at = document.activeElement
  const box = at?.closest<HTMLElement>("dialog, .login, .conversation")
  if (box?.matches("dialog"))
    return box.matches(".from-side") ? undefined : { box, nodes: [box] }
  if (box?.matches(".login"))
    return { box, nodes: [...box.children] as HTMLElement[] }
  const chat = document.querySelector<HTMLElement>(".conversation:not(.ghost)")
  if (!chat || document.querySelector("dialog:modal")) return
  const nodes = [...chat.children].filter(
    (e) => !e.matches(".walls, .chat-head, .player-bar, .pinned, dialog"),
  ) as HTMLElement[]
  return { box: chat, nodes, chat }
}
const lists = "#timeline > .scroll-area [data-virtuoso-scroller]"

function move(next: number, time: number) {
  if (next === goal) return
  goal = next
  const over = surface()
  // The finger or another field has changed its mind on the way.
  const was = going
  going = undefined
  const from = shift(was?.nodes[0])
  was?.all.forEach((a) => a.cancel())
  const where = over?.nodes.at(-1)
  if (!over || !where || still() || document.hidden) {
    put(next)
    reveal()
    return
  }
  const place = () => where.getBoundingClientRect()
  const edge = () => (over.chat ? place().top : place().bottom)
  // The list keeps its lower edge. Its place is remembered: a list that grows at its end is
  // moved by the browser itself.
  const tops = () => {
    const all = over.chat?.querySelectorAll<HTMLElement>(lists) ?? []
    const were = [...all].map((list) => [list, list.scrollTop] as const)
    return (way: number) =>
      were.forEach(([list, top]) => (list.scrollTop = top + way))
  }
  const before = edge()
  const old = laid
  const scroll = tops()
  put(next)
  // The way of the whole piece, measured and not counted: there is the line of the phone
  // under the text, too.
  const by = edge() - before
  let path = [from - by, 0]
  let end = () => {}
  if (over.chat && by < 0) {
    // While it goes up, what leaves at the top is still seen: the place is given away last.
    put(old)
    scroll(0)
    path = [from, by]
    end = () => {
      const again = tops()
      put(next)
      again(-by)
    }
  } else scroll(-by)
  const run = {
    nodes: over.nodes,
    end,
    all: over.nodes.map((node) =>
      node.animate(
        { translate: path.map((y) => `0 ${y}px`) },
        { duration: time, easing: EASE, fill: "both" },
      ),
    ),
  }
  going = run
  run.all[0].onfinish = () => {
    if (going !== run) return
    going = undefined
    end()
    run.all.forEach((a) => a.cancel())
    reveal()
  }
}
// In a page that scrolls by itself the field comes above the keyboard.
function reveal() {
  const at = document.activeElement
  if (!goal || !at?.matches("input, textarea, [contenteditable]")) return
  if (at.closest(".conversation")) return
  const { bottom } = at.getBoundingClientRect()
  if (bottom > window.innerHeight - goal - 12)
    at.scrollIntoView({
      block: "center",
      behavior: still() ? "auto" : "smooth",
    })
}
const update = (time = TIME) => move(panel ? usual : system, time)

export function setKeyboard(high: number, seconds = 0) {
  system = high > 120 ? high : 0
  if (system) usual = system
  root.style.setProperty("--panel", usual + "px")
  update(Math.max(TIME, seconds * 1000))
}
// The panel stands exactly where the keyboard was, so nothing moves when they change.
export function setPanel(on: boolean) {
  if (!phone || panel === on) return
  panel = on
  update()
}

export function watchKeyboard() {
  let told = false
  window.addEventListener("keyboard", (e) => {
    told = true
    const { height, seconds } = (e as CustomEvent).detail
    setKeyboard(height, seconds)
  })
  // Where nobody tells it, the visible part of the page becomes smaller.
  const screen = window.visualViewport
  const fit = () => {
    window.scrollTo(0, 0)
    if (!told) setKeyboard(window.innerHeight - (screen?.height ?? innerHeight))
  }
  root.style.setProperty("--panel", usual + "px")
  screen?.addEventListener("resize", fit)
  screen?.addEventListener("scroll", fit)
  // A finger that pulls the messages down over the keyboard takes it away.
  window.addEventListener(
    "touchmove",
    (e) => {
      const at = document.activeElement as HTMLElement | null
      if (!laid || going || !system || e.touches.length > 1) return
      if (!(e.target as Element).closest?.("#timeline")) return
      if (e.touches[0].clientY > window.innerHeight - laid - 20) at?.blur()
    },
    { passive: true },
  )
}
