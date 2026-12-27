import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"

// Movement of the interface: only opacity and transform, so that it costs almost nothing.
export const still = () =>
  document.documentElement.hasAttribute("data-still") || document.hidden

const scrollers = ".sheet-body, .peek-list, .panel-list, .records"
// React removes a closed window at once. Its last picture is put back for a moment
// to fade out, it takes no part in anything any more.
function farewell(node: HTMLElement | null, home: Element | null) {
  if (!node || still()) return () => {}
  // An element taken out of the page forgets how far it was scrolled.
  const tops = [node, ...node.querySelectorAll(scrollers)]
    .filter((el) => el.scrollTop > 0)
    .map((el) => [el, el.scrollTop] as const)
  return () => {
    // It has already gone its own way, see GiftCard.tsx.
    if (node.hasAttribute("data-gone")) return
    if (!home?.isConnected || node.isConnected) return
    node.removeAttribute("open")
    node.classList.add("leaving")
    node.inert = true
    node.ariaHidden = "true"
    home.append(node)
    tops.forEach(([el, top]) => (el.scrollTop = top))
    const end = () => node.remove()
    node.addEventListener("animationend", (e) => e.target === node && end())
    setTimeout(end, 240)
  }
}
export function useFarewell(ref: RefObject<HTMLElement | null>) {
  const leave = useRef(() => {})
  // The first cleanup still sees the element in its place, the second runs without it.
  useLayoutEffect(() => {
    const node = ref.current
    return () => {
      leave.current = farewell(node, node?.parentElement ?? null)
    }
  }, [])
  useEffect(() => () => leave.current(), [])
}
