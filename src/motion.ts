import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"
import { flushSync } from "react-dom"

// Movement of the interface: only opacity and transform, so that it costs almost nothing.
export const still = () =>
  document.documentElement.hasAttribute("data-still") || document.hidden

// What is closed half way goes back from where it is, and what is opened again before its
// last frame has faded comes back from there.
function pose(from: HTMLElement, to: HTMLElement) {
  const style = getComputedStyle(from)
  to.style.setProperty("--from-opacity", style.opacity)
  to.style.setProperty("--from-transform", style.transform)
  to.style.transformOrigin = style.transformOrigin
  const after = linesOf(to)
  const now = linesOf(from).map((row) => {
    const { opacity, transform } = getComputedStyle(row)
    return [opacity, transform]
  })
  now.forEach(([opacity, transform], i) => {
    after[i]?.style.setProperty("--row-opacity", opacity)
    after[i]?.style.setProperty("--row-transform", transform)
  })
}
// The lines of a menu and the parts of a window move by themselves: they follow one another
// in, and leave from the last to the first before the plate folds.
const LINES = [
  [".drawer", "nav > *"],
  // All the reactions are open, the actions are away.
  [
    ".context:has(.reactions[data-open])",
    ".reactions-top > div > *, .reactions-grid > .reactions-bar, .reactions-rest > div > *",
  ],
  [
    ".context",
    "fieldset > :not(.menu-fold, .emoji-panel), .menu-fold > div > *",
  ],
  [".emoji-panel", ":scope > *"],
  [".box", ":scope > :not(.sheet-body), .sheet-body > fieldset > *"],
]
function linesOf(node: HTMLElement) {
  const kind = LINES.find(([kind]) => node.matches(kind))
  if (!kind) return []
  let all = [...node.querySelectorAll<HTMLElement>(kind[1])]
  // A page of a window: its own parts are meant.
  for (let i = 0; i < 2; i++) {
    const only = all.filter((el) => !el.matches("header"))
    if (only.length !== 1 || only[0].matches("button")) break
    const parts = [...only[0].children] as HTMLElement[]
    if (parts.length < 2) break
    all = all.flatMap((el) => (el === only[0] ? parts : [el]))
  }
  return all
}
// They are counted from the corner the window comes out of. What is not seen has no turn.
export function lineUp(node: HTMLElement | null) {
  if (!node || still()) return
  const box = node.getBoundingClientRect()
  const up = node.matches(".up, .emoji-panel")
  const seen = linesOf(node).filter((row) => {
    row.removeAttribute("data-line")
    const r = row.getBoundingClientRect()
    return r.height > 0 && r.bottom > box.top && r.top < box.bottom
  })
  if (up) seen.reverse()
  node.style.setProperty("--lines", String(Math.max(1, seen.length)))
  node.style.setProperty("--drop", up ? "9px" : "-9px")
  seen.forEach((row, i) => {
    row.dataset.line = ""
    row.style.setProperty("--row", String(i))
    row.style.setProperty("--rest", String(seen.length - 1 - i))
  })
}
// A window comes out of the place that was pressed, a little: it is large.
let pressed = { x: 0, y: 0, time: -Infinity }
window.addEventListener(
  "pointerdown",
  (e) => (pressed = { x: e.clientX, y: e.clientY, time: performance.now() }),
  true,
)
function origin(box: HTMLElement) {
  if (performance.now() - pressed.time > 2000) return
  const { offsetLeft, offsetTop } = box
  box.style.setProperty("--from-x", pressed.x - offsetLeft + "px")
  box.style.setProperty("--from-y", pressed.y - offsetTop + "px")
}
// Only what is there from the beginning comes in turn, the rest has its own ways.
export function arrive(node: HTMLElement | null) {
  if (!node || still()) return
  if (node.matches(".box:not(.drawer)")) origin(node)
  lineUp(node)
  node.dataset.coming = ""
  setTimeout(() => node.removeAttribute("data-coming"), 1000)
}
const scrollers = ".sheet-body, .peek-list, .panel-list, .records"
// Put back into the page, everything inside begins to appear once more, and the window would
// go away empty. What goes by scrolling or without an end stays as it is.
function settled(node: HTMLElement) {
  for (const move of node.getAnimations({ subtree: true })) {
    const { effect } = move
    if (
      move instanceof CSSAnimation &&
      move.animationName !== "lift-row" &&
      move.timeline === document.timeline &&
      effect instanceof KeyframeEffect &&
      effect.target !== node &&
      effect.getComputedTiming().endTime !== Infinity
    )
      move.finish()
  }
}
// React removes a closed window at once. Its last picture is put back for a moment
// to fade out, it takes no part in anything any more.
function farewell(node: HTMLElement | null, home: Element | null) {
  if (!node || still()) return () => {}
  // An element taken out of the page forgets how far it was scrolled.
  const tops = [node, ...node.querySelectorAll(scrollers)]
    .filter((el) => el.scrollTop > 0)
    .map((el) => [el, el.scrollTop] as const)
  // A window that is not modal any more is laid out by other rules and would jump.
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = node
  if (node.matches("dialog, .emoji-panel")) {
    pose(node, node)
    lineUp(node)
  }
  const dusk = darkness(node)
  // The moving pictures inside of it stay until it has gone, see reel.ts.
  node.dataset.parting = ""
  const chat = home instanceof HTMLElement ? home.dataset.chat : undefined
  return () => {
    // It has already gone its own way, see GiftCard.tsx.
    if (node.hasAttribute("data-gone")) return
    if (!home?.isConnected || node.isConnected) return
    if (node.matches(".splash") && "swap" in document.documentElement.dataset)
      return
    // With another chat everything over it changes at once.
    if (home instanceof HTMLElement && home.dataset.chat !== chat) return
    // Another one has taken its place already.
    if (
      [".pinned:not(.interpreter)", ".interpreter", ".splash", ".suggest"].some(
        (kind) =>
          node.matches(kind) &&
          home.querySelector(`:scope > ${kind}:not(.leaving)`),
      )
    )
      return
    node.removeAttribute("open")
    node.classList.add("leaving")
    node.inert = true
    node.ariaHidden = "true"
    // The bars under the head of a chat stand in a column, and it closes up at once.
    if (node.matches("dialog, .player-bar, .pinned"))
      Object.assign(node.style, {
        position: node.matches("dialog") ? "" : "absolute",
        inset: `${offsetTop}px auto auto ${offsetLeft}px`,
        width: offsetWidth + "px",
        height: offsetHeight + "px",
        maxWidth: "none",
        maxHeight: "none",
        margin: "0",
      })
    if (dusk) home.append(dusk)
    home.append(node)
    // Under another window it would not be seen at all.
    if (node.matches("dialog") && document.querySelector("dialog:modal"))
      for (const part of [dusk, node])
        if (part) {
          part.popover = "manual"
          part.showPopover()
        }
    tops.forEach(([el, top]) => (el.scrollTop = top))
    settled(node)
    const end = () => {
      node.remove()
      dusk?.remove()
    }
    node.addEventListener("animationend", (e) => e.target === node && end())
    // Longer than any way out in chat.css, only for an animation that does not end.
    setTimeout(end, 900)
  }
}
// The darkness behind a window belongs to the browser and is gone at once with the window
// itself. Its picture fades instead of it.
function darkness(node: HTMLElement) {
  if (!node.matches("dialog.box:modal")) return
  const { backgroundColor, opacity } = getComputedStyle(node, "::backdrop")
  if (!+opacity || /[,/] ?0\)$|transparent/.test(backgroundColor)) return
  const dusk = document.createElement("i")
  dusk.className = "dusk leaving"
  dusk.ariaHidden = "true"
  dusk.style.background = backgroundColor
  dusk.style.setProperty("--from-opacity", opacity)
  return dusk
}

// Between two chats there is neither a bare wallpaper nor two lists at once: the messages of
// the one that was left stay until the next ones are drawn, go quickly, and only after them
// the new ones come. What takes longer than this is waited for with outlines.
const KEPT = 260
let past:
  | { node: HTMLElement; tops: [Element, number][]; time: number; who: unknown }
  | undefined
const EDGES = [
  "--high",
  "--low",
  "--plates",
  "--rim-high",
  "--rim-low",
  "--tone",
  "--sign",
]
function release(node: HTMLElement) {
  if (node.hasAttribute("data-go")) return
  node.dataset.go = ""
  for (const own of node.parentElement?.querySelectorAll(
    ":scope > [data-held]",
  ) ?? [])
    own.removeAttribute("data-held")
  const end = () => node.remove()
  // Another chat: it is there in the same frame, as in Telegram Desktop.
  const chat = node.parentElement
  if (chat?.querySelector(":scope > .history[data-at-once]")) {
    chat.querySelector(":scope > .covering")?.remove()
    delete chat.dataset.covered
    return end()
  }
  node.addEventListener("animationend", (e) => e.target === node && end())
  setTimeout(end, 500)
}
// Taken out of its place for a moment: nobody reads it, presses it or counts it any more.
function resting(node: HTMLElement) {
  node.removeAttribute("id")
  for (const el of node.querySelectorAll("[data-mid]"))
    el.removeAttribute("data-mid")
  node.inert = true
  node.ariaHidden = "true"
}
const scrolled = (node: HTMLElement) =>
  [node, ...node.querySelectorAll("[data-virtuoso-scroller], " + scrollers)]
    .filter((el) => el.scrollTop > 0)
    .map((el) => [el, el.scrollTop] as [Element, number])

// The chat is closed: the empty window takes the place of the whole of it. The plates of glass
// fade each by itself, faded together they would lose what they blur.
export function useVacancy(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const own = ref.current!
    const old = past
    past = undefined
    const chat = old?.node.parentElement
    if (!old || !chat || chat.isConnected || still()) return
    if (performance.now() - old.time > 100) return
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = own
    resting(chat)
    chat
      .querySelectorAll(":scope > .leaving, :scope > .walls")
      .forEach((el) => el.remove())
    chat.classList.add("leaving", "vacated")
    // Inside of the chat they lie as before: taken out of the row, they would let the field
    // of the message up to the head.
    for (const side of ["position", "inset", "width", "height", "margin"])
      old.node.style.removeProperty(side)
    Object.assign(chat.style, {
      position: "absolute",
      inset: `${offsetTop}px auto auto ${offsetLeft}px`,
      width: offsetWidth + "px",
      height: offsetHeight + "px",
    })
    own.before(chat)
    old.tops.forEach(([el, top]) => (el.scrollTop = top))
    setTimeout(() => chat.remove(), 220)
  }, [])
}

let leaf:
  | {
      node: HTMLElement
      home: Element
      time: number
      view: DOMRect
      box: DOMRect
      tops: [Element, number][]
    }
  | undefined
// Where a page stands before something over it goes together with it. When React takes the page
// out, that is already gone, and the old page would jump into its place.
const stood = new WeakMap<Element, DOMRect>()
export const hold = (page: Element | null) =>
  void (page && stood.set(page, page.getBoundingClientRect()))
// Pages in one window: what was there goes aside while the next page comes.
export function usePageTurn(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const own = ref.current!
    const home = own.parentElement!
    // A page inside of the next one comes first, but the old page is not its own to take.
    const old = leaf?.home === home ? leaf : undefined
    if (old) leaf = undefined
    if (old && performance.now() - old.time < 100 && !still())
      // After everybody has set how far the new page is scrolled, still before it is painted.
      queueMicrotask(() => {
        const { node, view, box, tops } = old
        home.querySelector(":scope > .turned")?.remove()
        const sheet = document.createElement("div")
        sheet.className = "turned"
        sheet.ariaHidden = "true"
        sheet.dataset.to = own.matches(".page-back") ? "right" : "left"
        Object.assign(sheet.style, {
          width: view.width + "px",
          height: view.height + "px",
        })
        resting(node)
        node.classList.remove("page-in", "page-back")
        Object.assign(node.style, {
          position: "absolute",
          inset: `${box.top - view.top}px auto auto ${box.left - view.left}px`,
          width: box.width + "px",
          height: box.height + "px",
          margin: "0",
        })
        sheet.append(node)
        home.append(sheet)
        const now = sheet.getBoundingClientRect()
        sheet.style.left = view.left - now.left + "px"
        sheet.style.top = view.top - now.top + "px"
        tops.forEach(([el, top]) => (el.scrollTop = top))
        const end = () => sheet.remove()
        sheet.addEventListener(
          "animationend",
          (e) => e.target === sheet && end(),
        )
        setTimeout(end, 500)
      })
    return () => {
      if (still()) return
      // A page inside of this one goes with it: the whole of it is meant.
      if (
        leaf?.node.contains(own) &&
        leaf.node !== own &&
        performance.now() - leaf.time < 100
      )
        return
      const view = own.closest(".sheet-body") ?? own
      const tops = scrolled(own)
      // The window may change its paddings together with the page.
      own.style.padding = getComputedStyle(own).padding
      own.dataset.parting = ""
      leaf = {
        node: own,
        home,
        time: performance.now(),
        view: stood.get(view) ?? view.getBoundingClientRect(),
        box: stood.get(own) ?? own.getBoundingClientRect(),
        tops,
      }
    }
  }, [])
}
export function usePassage(
  ref: RefObject<HTMLElement | null>,
  drawn: boolean,
  waiting: boolean,
  // Whose messages they are, and whether they come from a side.
  who: unknown,
  travels: boolean,
) {
  const seen = useRef(false)
  useLayoutEffect(() => {
    const own = ref.current!
    const home = own.parentElement!
    const old = past
    past = undefined
    const staying = () =>
      home.querySelector<HTMLElement>(":scope > .past:not([data-go])")
    if (!travels && old?.who !== who) own.dataset.atOnce = ""
    if (old && performance.now() - old.time < 100 && !still()) {
      const { node, tops } = old
      staying()?.remove()
      resting(node)
      node.classList.add("leaving", "past")
      own.before(node)
      tops.forEach(([el, top]) => (el.scrollTop = top))
      setTimeout(() => release(node), "atOnce" in own.dataset ? 400 : KEPT)
    }
    if (staying()) own.dataset.held = own.dataset.after = ""
    return () => {
      // What has not been drawn yet has nothing to leave: the one before it goes on staying.
      if (!seen.current || still()) return
      const now = getComputedStyle(own)
      for (const name of EDGES)
        own.style.setProperty(name, now.getPropertyValue(name))
      own.dataset.parting = ""
      delete own.dataset.atOnce
      // It goes on lying under all the plates. Where it stands now says nothing: the head may be
      // gone already, and by that the messages jumped up for the time the next chat was laid
      // out. The place is given before anything is measured: in a taller list the last messages
      // would be scrolled to another place.
      Object.assign(own.style, {
        position: "absolute",
        inset: "0",
        margin: "0",
      })
      past = {
        node: own,
        who,
        time: performance.now(),
        tops: [...own.querySelectorAll("[data-virtuoso-scroller]")].map(
          (el) => [el, el.scrollTop],
        ),
      }
    }
  }, [])
  const ready = drawn || !waiting
  useLayoutEffect(() => {
    if (!ready) return
    seen.current = drawn
    const node = ref.current!.parentElement!.querySelector<HTMLElement>(
      ":scope > .past:not([data-go])",
    )
    if (node) release(node)
  }, [ready, drawn])
}
// One of several is taken out: it fades where it stood, and the others go to their new places.
export function withdraw(node: HTMLElement | null, remove: () => void) {
  const home = node?.parentElement
  if (!home || still()) return remove()
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = node
  const places = new Map(
    [...home.children].map((el) => [el, el.getBoundingClientRect()]),
  )
  const tall = home.clientHeight
  flushSync(remove)
  // The whole list may be gone together with the last one.
  if (!home.isConnected || node.isConnected) return
  const go = { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
  // The window around it gets smaller together with the list.
  if (home.clientHeight < tall)
    home.animate({ height: [tall + "px", home.clientHeight + "px"] }, go)
  for (const el of home.children) {
    const [was, now] = [places.get(el), el.getBoundingClientRect()]
    if (!was || !now.width || !now.height) continue
    const [x, y] = [was.left - now.left, was.top - now.top]
    // The last photo gets larger, and it is not flattened on the way.
    const k = Math.max(was.width / now.width, was.height / now.height)
    if (Math.abs(x) + Math.abs(y) < 1 && Math.abs(k - 1) < 0.01) continue
    el.animate(
      {
        transformOrigin: ["0 0", "0 0"],
        transform: [`translate(${x}px, ${y}px) scale(${k})`, "none"],
      },
      go,
    )
  }
  node.inert = true
  node.ariaHidden = "true"
  node.classList.add("withdrawn")
  Object.assign(node.style, {
    position: "absolute",
    inset: `${offsetTop}px auto auto ${offsetLeft}px`,
    width: offsetWidth + "px",
    height: offsetHeight + "px",
  })
  home.append(node)
  const end = () => node.remove()
  // The next row comes over a wide one: what it has reached is not seen through it.
  const row = offsetWidth > offsetHeight * 3
  if (row)
    node.animate(
      { clipPath: ["inset(0)", `inset(0 0 ${offsetHeight}px)`] },
      { ...go, fill: "forwards" },
    )
  node
    .animate(
      { opacity: [1, 0], scale: [1, row ? 1 : 0.92] },
      { duration: 160, easing: "ease-out", fill: "forwards" },
    )
    .finished.then(end, end)
}
export function useFarewell(ref: RefObject<HTMLElement | null>) {
  const leave = useRef(() => {})
  // The first cleanup still sees the element in its place, the second runs without it.
  useLayoutEffect(() => {
    const node = ref.current
    if (node?.matches(".context, .drawer")) {
      const old = [
        ...document.querySelectorAll<HTMLElement>(
          ":is(.context, .drawer).leaving",
        ),
      ].find(
        (el) =>
          el.ariaLabel === node.ariaLabel &&
          (node.matches(".drawer") || el.style.left === node.style.left),
      )
      if (old) {
        pose(old, node)
        old.remove()
      }
    }
    return () => {
      leave.current = farewell(node, node?.parentElement ?? null)
    }
  }, [])
  useEffect(() => () => leave.current(), [])
}

// A frame whose words have changed goes over to its new size, and the new words come up in it.
export function reshape(node: HTMLElement | null, from: DOMRect) {
  if (!node || still()) return
  const to = node.getBoundingClientRect()
  const size = (r: DOMRect) => ({
    width: r.width + "px",
    height: r.height + "px",
  })
  if (
    Math.abs(to.height - from.height) > 1 ||
    Math.abs(to.width - from.width) > 1
  )
    node.animate(
      [
        { ...size(from), boxSizing: "border-box", overflow: "clip" },
        { ...size(to), boxSizing: "border-box", overflow: "clip" },
      ],
      { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    )
  for (const words of node.querySelectorAll(
    ":scope > :not(.meta, .name, .author, .quick-reply)",
  ))
    words.animate({ opacity: [0, 1] }, { duration: 260, easing: "ease-out" })
}
