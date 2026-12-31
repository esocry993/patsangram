import { still } from "./motion"

// A wheel goes by leaps, and the browser takes each of them apart: it starts late and stops
// short. Here one spring carries the list, the same one as in Fold.ts. It is off at once,
// comes to rest softly, and the next turn of the wheel only bends the way it goes.
const PULL = 16
// The way to the end of a chat is longer and begins softer.
const DOWN = 13
// However far the end is, the eye sees as many heights of the list go by, and no more.
const FAR = 2.2

let box: Element | undefined
let at = 0
let speed = 0
let goal = 0
let put = 0
let before = 0
let frame = 0
let pull = PULL
// The way to the end: what is left out of it, at the moment when everything flies fastest.
let falling = false
let hop = 0

const end = (e: Element) => e.scrollHeight - e.clientHeight
function stop() {
  cancelAnimationFrame(frame)
  frame = 0
  box = undefined
  pull = PULL
  falling = false
  hop = 0
}
// The next place of the spring after so many milliseconds. Small even steps, so that a late
// frame does not throw it over.
export function spring(
  at: number,
  speed: number,
  goal: number,
  ms: number,
  pull = PULL,
) {
  for (let left = Math.min(64, Math.max(0, ms)); left > 0; left -= 4) {
    const dt = Math.min(4, left) / 1000
    speed += (pull * pull * (goal - at) - 2 * pull * speed) * dt
    at += speed * dt
  }
  return [at, speed]
}
// The list is moved between two frames, as the browser does it: then it learns of that at the
// very beginning of the next one, and has its new rows measured and in place before they are
// drawn. Moved within a frame, it would show them a frame late and throw the chat about.
const after = new MessageChannel()
after.port1.onmessage = (e: MessageEvent<number>) => frame && step(e.data)
const next = () =>
  (frame = requestAnimationFrame((now) => after.port2.postMessage(now)))
function step(now: number) {
  if (!box?.isConnected) return stop()
  // The list has put something above the screen, or measured a row anew: the way is the same.
  const moved = box.scrollTop - put
  if (Math.abs(moved) > 0.5) {
    at += moved
    goal += moved
  }
  // The end moves while its rows are being measured, and it is the end that is wanted.
  if (falling) goal = end(box) - hop
  goal = Math.min(end(box), Math.max(0, goal))
  const was = speed
  ;[at, speed] = spring(at, speed, goal, now - before, pull)
  before = now
  if (hop && speed <= was) {
    at += hop
    goal += hop
    hop = 0
  }
  const there = Math.abs(goal - at) < 0.4 && Math.abs(speed) < 12
  box.scrollTop = there ? goal : at
  put = box.scrollTop
  // The browser itself tells the list of it. Told by hand at once, Virtuoso drew its new rows
  // a frame early and forgot by the time it measured them which way it goes (it does so every
  // 50 ms): the rows were not made up for, and the chat was thrown back by up to 45 px.
  if (there) stop()
  else next()
}
// What the wheel moves here: the nearest list that has somewhere to go, as in the browser.
function under(target: EventTarget | null, by: number) {
  let e = target instanceof Element ? target : null
  for (; e && e !== document.documentElement; e = e.parentElement) {
    const { overflowY, overscrollBehaviorY, position } = getComputedStyle(e)
    if (/auto|scroll/.test(overflowY) && end(e) > 1) {
      // A list that has just come to its end does not hand the same turn over to another one.
      if (e === box) return e
      if (by < 0 ? e.scrollTop > 0.5 : e.scrollTop < end(e) - 0.5) return e
      if (overscrollBehaviorY !== "auto") return
    }
    if (position === "fixed") return
  }
}
function turn(e: WheelEvent) {
  const notch = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0
  // A touchpad moves the page by itself, point by point.
  if (e.defaultPrevented || e.ctrlKey || e.shiftKey || !notch || notch % 120)
    return stop()
  if (still() || e.deltaMode || Math.abs(e.deltaX) > 0.5) return stop()
  const list = under(e.target, e.deltaY)
  if (!list) return
  e.preventDefault()
  if (list !== box) {
    stop()
    box = list
    at = goal = put = list.scrollTop
    speed = 0
  }
  goal = Math.min(end(list), Math.max(0, goal + e.deltaY))
  if (frame) return
  before = performance.now()
  next()
}
// Carries a chat to its last message: off softly, fast in the middle, softly to rest. A long
// way takes no longer than a short one, its middle is left out while nobody can read there.
export function fall(list: Element) {
  const way = end(list) - list.scrollTop
  if (still()) return void (list.scrollTop = end(list))
  if (way < 1) return
  stop()
  box = list
  at = put = list.scrollTop
  speed = 0
  pull = DOWN
  falling = true
  hop = Math.max(0, way - list.clientHeight * FAR)
  goal = end(list) - hop
  before = performance.now()
  next()
}
// The end may not be loaded yet. Then the list that is opened there comes from below by itself,
// as if it had been scrolled to.
let asked = 0
export const askFall = () => {
  asked = Date.now()
}
export function fallen() {
  const yes = Date.now() - asked < 3000 && !still()
  asked = 0
  return yes
}
export function smoothWheel() {
  window.addEventListener("wheel", turn, { passive: false })
  // A hand on the list stops it, and so does a key that moves it.
  window.addEventListener("pointerdown", stop, { capture: true, passive: true })
  window.addEventListener(
    "keydown",
    (e) => /^(Home|End|Page|Arrow)/.test(e.key) && stop(),
    { capture: true, passive: true },
  )
}
