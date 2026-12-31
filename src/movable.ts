import {
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent,
  type RefObject,
} from "react"

// How close to the edge of the program a panel may come, unless it takes all the place.
const GAP = 8
function within(moved: number, from: number, size: number, all: number) {
  const gap = size + 2 * GAP > all ? 0 : GAP
  return Math.max(gap - from, Math.min(moved, all - gap - size - from))
}

// A large call gives the chats back as soon as they are pressed: it folds into the small panel.
// The small one stays, whatever is pressed around it.
export function useYield(
  ref: RefObject<HTMLElement | null>,
  large: boolean,
  fold: () => void,
) {
  const now = useRef(fold)
  now.current = fold
  useEffect(() => {
    if (!large) return
    const pressed = (e: Event) => {
      const at = e.target as Element
      // Its own windows, and the bar the program is moved by, are not the chats.
      if (!ref.current?.contains(at) && !at.closest?.("dialog, .frame"))
        now.current()
    }
    document.addEventListener("pointerdown", pressed, true)
    return () => document.removeEventListener("pointerdown", pressed, true)
  }, [large])
}
// A panel over the chats that is moved by hand. Whatever happens to its size and to the
// window around it, all of it stays in sight: its buttons end a call.
export function useMovable(
  ref: RefObject<HTMLElement | null>,
  fixed = "button",
) {
  const at = useRef({ x: 0, y: 0 })
  const put = (x: number, y: number) => {
    const node = ref.current
    if (!node) return
    const r = node.getBoundingClientRect()
    // Where it would stand if nobody had moved it.
    const [left, top] = [r.left - at.current.x, r.top - at.current.y]
    at.current = {
      x: within(x, left, r.width, innerWidth),
      y: within(y, top, r.height, innerHeight),
    }
    node.style.translate = `${at.current.x}px ${at.current.y}px`
  }
  useLayoutEffect(() => {
    const again = () => put(at.current.x, at.current.y)
    const size = new ResizeObserver(again)
    size.observe(ref.current!)
    addEventListener("resize", again)
    return () => {
      size.disconnect()
      removeEventListener("resize", again)
    }
  }, [])
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as Element).closest(fixed)) return
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.buttons === 1 && e.currentTarget.hasPointerCapture(e.pointerId))
        put(at.current.x + e.movementX, at.current.y + e.movementY)
    },
  }
}
