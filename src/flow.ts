import { useLayoutEffect, type RefObject } from "react"
import { still } from "./motion"

// What appears and disappears inside of a window or of a chat, without a line of code in the
// place itself: the page is changed at once, and what has been seen goes over to it. The old
// part fades where it stood, the new one comes after it, the neighbours move to their places.
// It is all done before the change is painted, and only for what is in sight.
const MOVE = { duration: 300, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
const OUT = 120
const IN = 220
const MOST = 60
const SIDES = "inset(-60px -80px -8px -80px)"

type Spot = { x: number; y: number; w: number; h: number }
const spot = (el: Element): Spot => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}
const own =
  ".leaving, .covering, .turned, .withdrawn, .ebbing, .past, [data-parting]"
// These have ways of their own, or change too often to be moved.
const apart =
  own +
  ", svg, p, .rich, .hero, .deck, .context, .emoji-panel, .editor, [data-virtuoso-scroller], [contenteditable], [data-calm]"
const small = /^(I|EM|B|IMG|CANVAS|VIDEO|AUDIO|BR|STRONG|OPTION|STYLE)$/
// In the answers of a poll the circle, the number and the tick are parts too.
const answer = ".poll > button"
const part = (n: Node, home: Element): n is HTMLElement =>
  n instanceof Element &&
  !n.matches(own) &&
  (home.matches(answer) || (n instanceof HTMLElement && !small.test(n.tagName)))

// The running movements of a place, so that the next change begins from where they are.
const running = new WeakMap<Element, Animation>()
function run(el: HTMLElement, frames: PropertyIndexedKeyframes) {
  const move = el.animate(frames, MOVE)
  running.set(el, move)
  const over = () => running.get(el) === move && running.delete(el)
  move.finished.then(over, over)
}
const halt = (el: Element) => {
  running.get(el)?.cancel()
  running.delete(el)
}

// Some places have no frame of their own: the next one around them is meant.
function frame(home: HTMLElement) {
  let el = home
  while (el.parentElement && getComputedStyle(el).display === "contents")
    el = el.parentElement
  return el
}
// How far the lists of a window are scrolled: what is taken out of the page forgets it.
const tops = new WeakMap<EventTarget, number>()
const note = ({ target }: Event) =>
  void tops.set(target!, (target as Element).scrollTop)
// What an element is seen as: some have no frame, only their children do.
const boxes = (el: Element): HTMLElement[] =>
  !(el instanceof HTMLElement) || el.matches(own)
    ? []
    : getComputedStyle(el).display === "contents"
      ? [...el.children].flatMap(boxes)
      : [el]
// Where it is seen now, wherever a running movement has brought it. That one is over.
function seat(el: HTMLElement): Spot {
  if (!running.has(el)) return spot(el)
  const [x = 0, y = 0] = getComputedStyle(el)
    .translate.split(" ")
    .map((n) => parseFloat(n) || 0)
  halt(el)
  const at = spot(el)
  return { ...at, x: at.x + x, y: at.y + y }
}
// Takes no part in anything any more, only its picture is left for a moment.
function ebb(el: HTMLElement, home: HTMLElement, at: Spot) {
  el.classList.add("ebbing")
  el.inert = true
  el.ariaHidden = "true"
  home.append(el)
  Object.assign(el.style, {
    position: "absolute",
    inset: "0 auto auto 0",
    width: at.w + "px",
    height: at.h + "px",
    margin: "0",
  })
  // Wherever its frame of reference is, it stands where it stood.
  const now = spot(el)
  el.style.left = at.x - now.x + "px"
  el.style.top = at.y - now.y + "px"
  const top = tops.get(el)
  if (top) el.scrollTop = top
  for (const move of el.getAnimations({ subtree: true }))
    if (move instanceof CSSAnimation) move.cancel()
  const end = () => el.remove()
  el.animate(
    { opacity: [+getComputedStyle(el).opacity, 0] },
    { duration: OUT, easing: "ease-out", fill: "forwards" },
  ).finished.then(end, end)
}

// A list that is about to show something else: its picture stays for a moment and fades.
export function remains(node: HTMLElement | null) {
  const home = node?.parentElement
  if (!home || still()) return
  home.querySelectorAll(":scope > .ebbing").forEach((el) => el.remove())
  const copy = node.cloneNode(true) as HTMLElement
  const tops = [...node.querySelectorAll("*")].map((el) => el.scrollTop)
  const at = spot(node)
  ebb(copy, home, at)
  ;[...copy.querySelectorAll("*")].forEach((el, i) => {
    if (tops[i]) el.scrollTop = tops[i]
  })
}

type Change = {
  home: HTMLElement
  box: HTMLElement
  gone: HTMLElement[]
  came: HTMLElement[]
  // Before the change: the height of the place and where its other parts stood.
  tall: number
  high: number
  left: number
  stood: Map<HTMLElement, Spot>
  // The same of what is before and after the place.
  around: Map<HTMLElement, Spot>
}
function changes(list: MutationRecord[], body: HTMLElement) {
  const all = new Map<HTMLElement, Change>()
  for (const { target, addedNodes, removedNodes } of list) {
    const home = target as HTMLElement
    if (!home.isConnected || !(home instanceof HTMLElement)) continue
    // A message is itself a part of a list that is not looked at.
    const far = home.closest(apart)
    if (far && !(body.matches(".bubble") && far.contains(body))) continue
    if (getComputedStyle(home).display.startsWith("inline")) continue
    let one = all.get(home)
    if (!one)
      all.set(
        home,
        (one = {
          home,
          box: frame(home),
          gone: [],
          came: [],
          tall: 0,
          high: 0,
          left: 0,
          stood: new Map(),
          around: new Map(),
        }),
      )
    for (const n of removedNodes)
      if (part(n, home) && !n.isConnected && !one.gone.includes(n))
        one.gone.push(n)
    for (const n of addedNodes)
      if (part(n, home) && n.parentElement === home && !one.came.includes(n))
        one.came.push(n)
  }
  const fresh = new Set([...all.values()].flatMap((c) => c.came))
  return [...all.values()].filter(({ home, gone, came }) => {
    if (!gone.length && !came.length) return false
    if (gone.length + came.length > MOST * 4) return false
    // A whole page has its own turn, see usePageTurn.
    if (came.some((el) => el.matches(".page-in, .page-back"))) return false
    // Inside of what has only now come there was nothing before.
    for (
      let el: Element | null = home;
      el && el !== body;
      el = el.parentElement
    )
      if (fresh.has(el as HTMLElement)) return false
    return true
  })
}

let typed = -Infinity
window.addEventListener(
  "input",
  (e) => {
    const field = e.target as HTMLInputElement
    if (!/^(checkbox|radio|range|color)$/.test(field.type))
      typed = performance.now()
  },
  true,
)

function pass(list: MutationRecord[], body: HTMLElement) {
  if (still()) return
  const set = changes(list, body)
  if (!set.length) return
  // A list that is sifted by every letter answers at once, or it would only blink.
  if (performance.now() - typed < 400 && set.some((c) => c.gone.length)) return
  const view = body.getBoundingClientRect()
  const card = body.matches(".bubble")
  if (card && (view.bottom < 0 || view.top > innerHeight)) return
  const pane =
    (card
      ? body.closest("[data-virtuoso-scroller]")
      : body.querySelector(":scope > .records")) ?? body
  const top = pane.scrollTop
  // The same in a window: there it is known how far it was scrolled.
  const was = Math.max(top, card ? 0 : (tops.get(pane) ?? 0))
  // Only when it has been moved: a write stops the scrolling that is still going on.
  const scroll = (to: number) =>
    void (pane.scrollTop !== to && (pane.scrollTop = to))
  const seen = ({ y, h, w }: Spot) =>
    w > 0 && h > 0 && y < view.bottom && y + h > view.top
  // Where the running movements have brought it by now.
  const begun = new Map<HTMLElement, number>()
  for (const { box } of set)
    if (running.has(box) && !begun.has(box)) {
      begun.set(box, box.getBoundingClientRect().height)
      halt(box)
    }
  // The page as it was: what has gone stands in its place again, what has come is not there.
  const hidden: [HTMLElement, string][] = []
  for (const { came } of set)
    for (const el of came) {
      hidden.push([el, el.style.display])
      el.style.setProperty("display", "none", "important")
    }
  const homes = new Map(set.map((c) => [c.home as Node, c]))
  for (const r of [...list].reverse()) {
    const c = homes.get(r.target)
    if (!c) continue
    for (const n of [...r.removedNodes].reverse())
      if (c.gone.includes(n as HTMLElement) && !n.isConnected) {
        const { nextSibling: next, previousSibling: before } = r
        if (next?.parentNode === c.home) c.home.insertBefore(n, next)
        else if (before?.parentNode === c.home)
          c.home.insertBefore(n, before.nextSibling)
        else c.home.append(n)
      }
  }
  scroll(was)
  const held = new Map<HTMLElement, Spot>()
  const place = (el: HTMLElement) => {
    if (!held.has(el)) held.set(el, seat(el))
    return held.get(el)!
  }
  for (const c of set) {
    const r = spot(c.box)
    Object.assign(c, { tall: begun.get(c.box) ?? r.h, high: r.y, left: r.x })
    let n = 0
    for (const el of c.home.children as Iterable<HTMLElement>) {
      if (!(el instanceof HTMLElement) && !c.home.matches(answer)) continue
      if (c.came.includes(el)) continue
      if (el.matches(own) || ++n > MOST * 4) continue
      c.stood.set(el, place(el))
    }
    if (card) continue
    for (let el = c.home; el !== body; el = el.parentElement!)
      for (const other of el.parentElement!.children)
        if (other !== el && c.around.size < MOST * 4)
          for (const one of boxes(other)) c.around.set(one, place(one))
  }
  for (const c of set) for (const el of c.gone) el.remove()
  for (const [el, display] of hidden)
    if (display) el.style.display = display
    else el.style.removeProperty("display")
  scroll(top)
  // The page as it is.
  const now = set.map((c) => ({
    c,
    at: spot(c.box),
    kept: [...c.stood.keys()]
      .filter((el) => el.isConnected)
      .map((el) => [el, spot(el)] as const),
    around: [...c.around.keys()].map((el) => [el, spot(el)] as const),
    came: c.came
      .slice(0, MOST)
      .map((el) => [el, spot(el)] as const)
      .filter(([, at]) => seen(at)),
  }))
  const moved = new Set<HTMLElement>()
  for (const { c, at, kept, around, came } of now) {
    const { home, box, tall, high, left, stood } = c
    let ghosts = 0
    for (const el of c.gone) {
      const old = stood.get(el)
      if (old && seen(old) && ghosts++ < MOST) ebb(el, home, old)
    }
    // What changes under the edge of the window is not seen, and the list only gets longer.
    const inside =
      box === body || Math.min(high + tall, at.y + at.h) < view.bottom + 1
    // Its sides stay open: the top of a profile goes out of them.
    const cut = box === body ? "hidden" : "clip"
    const grows = inside && Math.abs(at.h - tall) > 1
    if (grows)
      run(box, {
        height: [tall + "px", at.h + "px"],
        boxSizing: ["border-box", "border-box"],
        // Around a message are its tail and its buttons: only what is below it is cut off.
        ...(box === body && card
          ? { clipPath: [SIDES, SIDES] }
          : { overflowY: [cut, cut] }),
      })
    // A place that gets higher step by step takes everything after it along. Otherwise what is
    // around it is already where it belongs and goes there by itself.
    const along = grows && box !== body
    const [dx, dy] = along || box === body ? [at.x - left, at.y - high] : [0, 0]
    for (const [el, r] of along ? kept : [...kept, ...around]) {
      const old = held.get(el)!
      // It was not there before, or is not any more.
      if (!old.w || !old.h || !r.w || !r.h) continue
      const x = old.x + dx - r.x
      const y = old.y + dy - r.y
      if (Math.abs(x) + Math.abs(y) < 1 || !(seen(old) || seen(r))) continue
      if (moved.has(el)) continue
      moved.add(el)
      run(el, { translate: [`${x}px ${y}px`, "0px 0px"] })
    }
    if (along && was > top) scroll(was)
    for (const [el] of came)
      if (!el.getAnimations().length)
        el.animate(
          { opacity: [0, +getComputedStyle(el).opacity] },
          {
            duration: IN,
            delay: ghosts ? OUT - 30 : 50,
            easing: "ease-out",
            fill: "backwards",
          },
        )
  }
}
// The part of a window that scrolls: everything in it that comes and goes.
export function useFlow(
  ref: RefObject<HTMLElement | null>,
  find?: string,
  off?: boolean,
) {
  useLayoutEffect(() => {
    const body = find
      ? ref.current?.querySelector<HTMLElement>(find)
      : ref.current
    if (!body || off) return
    const watch = new MutationObserver((list) => {
      pass(list, body)
      // Its own work is not news.
      watch.takeRecords()
    })
    watch.observe(body, { childList: true, subtree: true })
    body.addEventListener("scroll", note, { capture: true, passive: true })
    return () => {
      watch.disconnect()
      body.removeEventListener("scroll", note, true)
    }
  }, [off])
}

// A message that gets a reaction, an answer of a poll or a task: it grows, and the rest of the
// chat goes with it. Its words and media have ways of their own. The rows that come and go
// while the chat is scrolled are whole, nothing changes inside of them.
const LIVE = ".reaction-row, .poll, .poll *, .todo, .todo *"
export function growth(rows: Element, settle: () => void) {
  const row = (n: Node) => n instanceof Element && n.matches(".reaction-row")
  const watch = new MutationObserver((all) => {
    const cards = new Map<HTMLElement, MutationRecord[]>()
    const reacted = new Set<HTMLElement>()
    for (const r of all) {
      const target = r.target as HTMLElement
      const whole = target.matches(".bubble")
      const card =
        whole || target.matches(LIVE)
          ? target.closest<HTMLElement>(".bubble")
          : null
      if (!card) continue
      // The time of the message goes into the row and out of it again.
      if (whole && [...r.addedNodes, ...r.removedNodes].some(row))
        reacted.add(card)
      const list = cards.get(card)
      if (list) list.push(r)
      else cards.set(card, [r])
    }
    // What comes late to a chat that has just been opened is there at once.
    if (!cards.size || still() || rows.closest("[data-opening]")) return
    let grown = false
    for (const [card, records] of cards) {
      const list = records.filter((r) => r.target !== card || reacted.has(card))
      if (!list.length) continue
      pass(list, card)
      grown = true
      for (const { addedNodes } of list)
        for (const n of addedNodes)
          if (n instanceof Element && n.matches(".poll u")) {
            const bar = n.firstElementChild as HTMLElement
            bar.animate(
              { width: ["0%", bar.style.width] },
              {
                duration: 500,
                delay: 60,
                easing: MOVE.easing,
                fill: "backwards",
              },
            )
          }
    }
    watch.takeRecords()
    // What has become shorter has already moved the end of the chat down.
    if (grown) settle()
  })
  watch.observe(rows, { childList: true, subtree: true })
  return () => watch.disconnect()
}
// The column of a chat: the plates under its head and the line for a message. They stand over
// the messages, so what grows takes its new place at once and only its picture follows: the
// field by its height, the messages by a shift, see useEdges in Timeline.tsx. The list of the
// messages itself is not looked at: it changes with every step of scrolling.
const FOOT = ".composer, .pick-bar, .read-only"
const BARS = ".pinned, .player-bar"
const ROWS = "form, .recorder, .line-pill"
function quit(el: HTMLElement, kind: string) {
  el.classList.add(...kind.split(" "))
  el.inert = true
  el.ariaHidden = "true"
  setTimeout(() => el.remove(), 180)
}
const appear = (el: Element, delay = 0) =>
  void el.animate(
    { opacity: [0, 1] },
    { duration: IN, delay, easing: "ease-out", fill: "backwards" },
  )
const real = (n: Node): n is HTMLElement =>
  n instanceof HTMLElement && !n.matches(own)

export function column(chat: HTMLElement | null) {
  if (!chat) return
  let line: HTMLElement | null = null
  // Who is there or is typing, in the head.
  let label: Element | null = null
  let field: HTMLElement | null = null
  let [wide, lines] = [0, 0]
  // How it was before the last change: the height of the field, how far the message line is
  // from the lower edge, where the plates under the head stand.
  const tall = new WeakMap<Element, number>()
  const under = new WeakMap<Element, number>()
  let bars = new Map<HTMLElement, number>()
  let who = chat.dataset.chat
  // The chat before that is still there, see cover. Its row in the list is marked till then.
  let shown: string | undefined
  const light = (id: string | undefined, on: boolean) =>
    document
      .querySelectorAll(`.dialog-row[data-of="${id}"]`)
      .forEach((el) => (el.ariaCurrent = String(on)))
  // While a chat is being opened, what comes late to it does not move either. What is pressed
  // in it already moves as always.
  let opening = 0
  const opened = () => void delete chat!.dataset.opening
  function open() {
    chat!.dataset.opening = ""
    clearTimeout(opening)
    opening = window.setTimeout(opened, 700)
  }
  chat.addEventListener("pointerdown", opened, true)
  // The melting edges follow the scroll, not the time.
  const finish = (a: Animation) =>
    a.timeline === document.timeline &&
    (a as CSSAnimation).animationName !== "late" &&
    a.effect?.getComputedTiming().endTime !== Infinity &&
    a.finish()
  const started = (e: AnimationEvent) => {
    if ("opening" in chat!.dataset)
      (e.target as Element)
        .getAnimations({ subtree: !!e.pseudoElement })
        .forEach(finish)
  }
  chat.addEventListener("animationstart", started)

  // The field gets higher or lower and its lower edge stays. What has gone from it, the
  // answered message, is still seen under the edge that comes down.
  function grow(gone?: HTMLElement) {
    const pill = field?.parentElement
    if (!pill) return
    const from = running.has(pill)
      ? pill.getBoundingClientRect().height
      : tall.get(pill)
    halt(pill)
    pill.querySelectorAll(":scope > .ebbing").forEach((el) => el.remove())
    delete pill.dataset.growing
    const to = pill.offsetHeight
    const calm = still() || wide !== chat!.clientWidth
    tall.set(pill, to)
    wide = chat!.clientWidth
    lines = field!.offsetHeight
    if (calm || from === undefined || Math.abs(from - to) < 1) return
    if (gone) {
      gone.classList.add("ebbing")
      gone.inert = true
      gone.ariaHidden = "true"
      pill.prepend(gone)
      gone.animate(
        { opacity: [1, 0] },
        { duration: 160, easing: "ease-out", fill: "forwards" },
      )
    }
    pill.dataset.growing = ""
    run(pill, {
      height: [from + "px", to + "px"],
      marginTop: [to - from + "px", "0px"],
    })
    running.get(pill)!.finished.then(
      () => {
        delete pill.dataset.growing
        pill.querySelectorAll(":scope > .ebbing").forEach((el) => el.remove())
      },
      () => {},
    )
  }
  const sizes = new ResizeObserver(() => {
    if (field && field.offsetHeight !== lines) grow()
  })
  const rowOf = (home: HTMLElement) =>
    [...home.children].find((el) => real(el) && el.matches(ROWS)) as
      HTMLElement | undefined
  const low = (el: HTMLElement) =>
    (el.offsetParent as HTMLElement).offsetHeight -
    el.offsetTop -
    el.offsetHeight
  function settle() {
    const next = chat!.querySelector<HTMLElement>(":scope > .composer")
    const top = chat!.querySelector(":scope > .chat-head")
    const name = top?.querySelector(".detail") ?? null
    if (next !== line || name !== label) {
      line = next
      label = name
      watch.disconnect()
      watch.observe(chat!, { childList: true })
      if (line) watch.observe(line, { childList: true, subtree: true })
      if (top) watch.observe(top, { childList: true })
      if (label) watch.observe(label, { childList: true })
    }
    const now = line?.querySelector<HTMLElement>(".line-pill > .line-field")
    if (now !== field) {
      sizes.disconnect()
      field = now ?? null
      if (field) {
        const pill = field.parentElement!
        if (!running.has(pill)) tall.set(pill, pill.offsetHeight)
        ;[wide, lines] = [chat!.clientWidth, field.offsetHeight]
        sizes.observe(field)
      }
    }
    const row = line && rowOf(line)
    if (row) under.set(row, low(row))
    bars = new Map(
      ([...chat!.children] as HTMLElement[])
        .filter((el) => real(el) && el.matches(BARS))
        .map((el) => [el, el.offsetTop]),
    )
  }

  // Inside of the message line and of the head.
  function within(home: HTMLElement, gone: HTMLElement[], came: HTMLElement[]) {
    if (home.matches(".detail")) {
      const [old, next] = [gone.at(-1), came.at(-1)]
      if (!old || !next) return
      // Who is there and who is typing: one goes where the other comes.
      quit(old, "ebbing traded")
      Object.assign(old.style, {
        left: next.offsetLeft + "px",
        top: next.offsetTop + "px",
      })
      home.prepend(old)
      return appear(next, 90)
    }
    if (home.matches(".line-pill"))
      return grow(gone.find((el) => el.matches(".context-line")))
    if (home.matches(".line-field"))
      return came.forEach((el) => el.matches("button") && appear(el))
    if (home.matches("form")) {
      const [old, next] = [gone.at(-1), came.at(-1)]
      if (!old?.matches(".round") || !next?.matches(".round")) return
      // First in the line: the styles know the button by being the last one.
      quit(old, "ebbing traded")
      Object.assign(old.style, {
        left: next.offsetLeft + "px",
        top: next.offsetTop + "px",
      })
      home.prepend(old)
      return appear(next)
    }
    const row = rowOf(home)
    const old = gone.find((el) => el.matches(ROWS))
    if (row && old && came.includes(row)) {
      // The plates are in the same places: only what lies on them changes.
      quit(old, "ebbing traded")
      old.style.bottom = (under.get(old) ?? 10) + "px"
      home.append(old)
      for (const el of row.querySelectorAll(
        ".line-pill > *, .round:not(.send) > *, .round.send",
      ))
        appear(el, 70)
    }
    for (const el of gone)
      if (el.matches("p, .keys")) {
        quit(el, "ebbing traded")
        home.append(el)
      }
    // What has come under it or gone from there: the line goes to its new place.
    const was = under.get(
      old && row && came.includes(row) ? old : (row ?? home),
    )
    if (row && was !== undefined && Math.abs(low(row) - was) > 1)
      run(row, { translate: [`0px ${low(row) - was}px`, "0px 0px"] })
  }

  // The messages of another chat take some frames to be laid out. Till then the whole chat
  // before is seen, with its own head and line, and then everything changes in one frame:
  // see usePassage in motion.ts, which takes this away.
  function cover(gone: HTMLElement[], before?: string) {
    if (!chat!.querySelector(":scope > .history[data-held]")) return
    if (!chat!.querySelector(":scope > .covering")) {
      const made = covering(gone)
      if (!made) return
      chat!.append(made)
      chat!.dataset.covered = ""
      shown = before
    }
    light(who, false)
    light(shown, true)
  }
  function uncover() {
    light(shown, false)
    light(who, true)
    shown = undefined
  }
  function covering(gone: HTMLElement[]) {
    const old = document.createElement("div")
    old.className = "conversation covering"
    old.inert = true
    old.ariaHidden = "true"
    const room = document.createElement("div")
    room.className = "history"
    const parts = (kind: string) =>
      gone.filter((el) => !el.isConnected && el.matches(kind))
    old.append(...parts(".chat-head"), ...parts(BARS), room, ...parts(FOOT))
    return old.childElementCount > 1 ? old : undefined
  }

  // The parts of the column itself.
  function parts(gone: HTMLElement[], came: HTMLElement[]) {
    for (const kind of [FOOT, ".chat-head"]) {
      const [old, next] = [gone, came].map((l) =>
        l.find((n) => n.matches(kind)),
      )
      // The same line of another chat looks the same and is there at once.
      if (!old || !next) continue
      if (kind === FOOT && old.classList[0] === next.classList[0]) continue
      // The bar of the chosen messages goes by itself, see Select.tsx.
      if (!old.matches(".pick-bar") && !old.isConnected) {
        quit(old, "leaving part-gone")
        chat!.append(old)
      }
      next.dataset.next = ""
      setTimeout(() => delete next.dataset.next, 500)
    }
    // The other plates under the head make room, or take it back.
    for (const [el, top] of bars) {
      const way = top - el.offsetTop
      if (el.isConnected && real(el) && Math.abs(way) > 1)
        run(el, { translate: [`0px ${way}px`, "0px 0px"] })
    }
  }

  const watch = new MutationObserver((list) => {
    const all = new Map<HTMLElement, [HTMLElement[], HTMLElement[]]>()
    for (const { target, addedNodes, removedNodes } of list) {
      const home = target as HTMLElement
      if (
        home !== chat &&
        !home.matches(".composer, form, .line-field, .line-pill, .detail")
      )
        continue
      if (!home.isConnected || home.closest(own)) continue
      const pair = all.get(home) ?? [[], []]
      // What says good-bye by itself is already here again, see useFarewell.
      for (const n of removedNodes)
        if (n instanceof HTMLElement && (home === chat || !n.isConnected))
          pair[0].push(n)
      for (const n of addedNodes)
        if (real(n) && n.parentElement === home) pair[1].push(n)
      if (pair[0].length + pair[1].length) all.set(home, pair)
    }
    if (!all.size) {
      // Another person in the same head.
      if (label && !label.isConnected) settle()
      return
    }
    // Another chat is there at once, with all that stands around its messages.
    const before = who
    who = chat.dataset.chat
    const [gone] = all.get(chat) ?? [[]]
    if (gone.some((el) => el.matches(".covering"))) uncover()
    if (before !== who) {
      open()
      cover(gone, before)
    }
    if ("opening" in chat.dataset) {
      chat
        .querySelectorAll(":scope > .leaving:not(.past), .ebbing")
        .forEach((el) => el.remove())
      chat.getAnimations({ subtree: true }).forEach(finish)
    } else if (!still())
      for (const [home, [gone, came]] of all)
        if (home === chat) parts(gone, came)
        else within(home, gone, came)
    settle()
    watch.takeRecords()
  })
  watch.observe(chat, { childList: true })
  settle()
  open()
  return () => {
    watch.disconnect()
    sizes.disconnect()
    clearTimeout(opening)
    chat.removeEventListener("animationstart", started)
    chat.removeEventListener("pointerdown", opened, true)
    if (shown) light(shown, false)
  }
}
