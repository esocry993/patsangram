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
  // The rows of the main menu move by themselves.
  if (!to.matches(".drawer")) return
  const after = to.querySelectorAll<HTMLElement>("nav > *")
  const now = [...from.querySelectorAll("nav > *")].map((row) => {
    const { opacity, transform } = getComputedStyle(row)
    return [opacity, transform]
  })
  now.forEach(([opacity, transform], i) => {
    after[i]?.style.setProperty("--row-opacity", opacity)
    after[i]?.style.setProperty("--row-transform", transform)
  })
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
  if (node.matches("dialog, .emoji-panel")) pose(node, node)
  // The moving pictures inside of it stay until it has gone, see reel.ts.
  node.dataset.parting = ""
  return () => {
    // It has already gone its own way, see GiftCard.tsx.
    if (node.hasAttribute("data-gone")) return
    if (!home?.isConnected || node.isConnected) return
    // Another one has taken its place already.
    if (
      [".pinned", ".splash", ".suggest"].some(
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
    home.append(node)
    // Under another window it would not be seen at all.
    if (node.matches("dialog") && document.querySelector("dialog:modal")) {
      node.popover = "manual"
      node.showPopover()
    }
    tops.forEach(([el, top]) => (el.scrollTop = top))
    settled(node)
    const end = () => node.remove()
    node.addEventListener("animationend", (e) => e.target === node && end())
    // Longer than any way out in chat.css, only for an animation that does not end.
    setTimeout(end, 600)
  }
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
  const go = { duration: 260, easing: "cubic-bezier(0.22, 0.9, 0.28, 1)" }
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
      { duration: 140, easing: "ease-in", fill: "forwards" },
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
