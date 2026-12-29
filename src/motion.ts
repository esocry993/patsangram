import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"

// Movement of the interface: only opacity and transform, so that it costs almost nothing.
export const still = () =>
  document.documentElement.hasAttribute("data-still") || document.hidden

// A menu may return to the same point before its last frame has faded.
function pose(from: HTMLElement, to: HTMLElement) {
  const style = getComputedStyle(from)
  to.style.setProperty("--from-opacity", style.opacity)
  to.style.setProperty("--from-transform", style.transform)
  to.style.transformOrigin = style.transformOrigin
}
const scrollers = ".sheet-body, .peek-list, .panel-list, .records"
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
  if (node.matches(".context")) pose(node, node)
  return () => {
    // It has already gone its own way, see GiftCard.tsx.
    if (node.hasAttribute("data-gone")) return
    if (!home?.isConnected || node.isConnected) return
    node.removeAttribute("open")
    node.classList.add("leaving")
    node.inert = true
    node.ariaHidden = "true"
    if (node.matches("dialog"))
      Object.assign(node.style, {
        inset: `${offsetTop}px auto auto ${offsetLeft}px`,
        width: offsetWidth + "px",
        height: offsetHeight + "px",
        maxWidth: "none",
        maxHeight: "none",
        margin: "0",
      })
    home.append(node)
    tops.forEach(([el, top]) => (el.scrollTop = top))
    const end = () => node.remove()
    node.addEventListener("animationend", (e) => e.target === node && end())
    // Longer than --box-out in style.css, only for an animation that does not end.
    setTimeout(end, 400)
  }
}
export function useFarewell(ref: RefObject<HTMLElement | null>) {
  const leave = useRef(() => {})
  // The first cleanup still sees the element in its place, the second runs without it.
  useLayoutEffect(() => {
    const node = ref.current
    if (node?.matches(".context")) {
      const old = [
        ...document.querySelectorAll<HTMLElement>(".context.leaving"),
      ].find(
        (el) =>
          el.ariaLabel === node.ariaLabel && el.style.left === node.style.left,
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
