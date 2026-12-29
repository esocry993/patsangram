import { useEffect, useRef, type RefObject } from "react"

// Choosing messages by dragging over them, as in Telegram for the desktop. Inside one message
// the words are selected as always. When the cursor leaves it, whole messages are chosen, and
// when it comes back, the words again.
type Sweep = {
  // The message where the button was pressed, and the point.
  from: number
  x: number
  y: number
  // The place in its words.
  words?: Range
  // Messages are being chosen, and the last one of them.
  live: boolean
  to: number
}
// Without words under it the cursor has to move a little, a press is never quite still.
const START = 9
// How near to the edge the list begins to move, and its greatest speed in a second.
const ZONE = 64
const FASTEST = 2600

const LIST = ":scope > .scroll-area:not(.cover) [data-virtuoso-scroller]"
// Things that have their own use for a press. A picture only opens by a click.
const OWN =
  "a, button:not(.picture), input, select, textarea, [role=slider], .voice, .song, .compact:has(> .voice)"

export function useSweep(
  box: RefObject<HTMLElement | null>,
  act: {
    // Whether messages are being chosen already.
    choosing: boolean
    begin: (from: number) => void
    // All between the two, in place of what this movement has chosen before. With 0 nothing.
    paint: (from: number, to: number) => void
  },
) {
  const now = useRef(act)
  now.current = act
  useEffect(() => {
    const area = box.current!
    let sweep: Sweep | undefined
    let [x, y, frame, last] = [0, 0, 0, 0]
    const list = () => area.querySelector<HTMLElement>(LIST)
    // The message at the height of the cursor, or the nearest one.
    const under = () => {
      let found = 0
      for (const row of list()?.querySelectorAll(".entry") ?? []) {
        const one = row.querySelector<HTMLElement>("[data-mid]")
        if (!one || one.dataset.ad !== undefined) continue
        found = Number(one.dataset.mid)
        if (row.getBoundingClientRect().bottom > y) break
      }
      return found
    }
    const update = () => {
      if (!sweep) return
      const to = under()
      if (!sweep.live) {
        const far = Math.hypot(x - sweep.x, y - sweep.y) >= START
        if (sweep.words ? to === sweep.from : !far) return
        sweep.live = true
        window.getSelection()?.removeAllRanges()
        now.current.begin(sweep.from)
      }
      if (sweep.words && to === sweep.from) {
        if (sweep.to) now.current.paint(sweep.from, (sweep.to = 0))
        // The browser has lost its place there, so the words are selected by hand.
        const end = document.caretRangeFromPoint(x, y)
        if (end)
          window
            .getSelection()
            ?.setBaseAndExtent(
              sweep.words.startContainer,
              sweep.words.startOffset,
              end.startContainer,
              end.startOffset,
            )
      } else if (to !== sweep.to) {
        window.getSelection()?.removeAllRanges()
        now.current.paint(sweep.from, (sweep.to = to))
      }
      if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(roll)
      }
    }
    // Near an edge the list goes on by itself, the faster the farther the cursor is.
    const roll = (time: number) => {
      frame = 0
      const scroller = list()
      if (!sweep?.live || !scroller) return
      const edge = (name: string) =>
        parseFloat(getComputedStyle(area).getPropertyValue(name)) || 0
      const view = scroller.getBoundingClientRect()
      const up = view.top + edge("--high") + ZONE - y
      const down = y - (view.bottom - edge("--low") - ZONE)
      const pull = Math.max(up, down)
      if (pull <= 0) return
      const speed = Math.min(FASTEST, 90 + 620 * (pull / ZONE) ** 1.7)
      const way = (speed * Math.min(50, time - last)) / 1000
      last = time
      const before = scroller.scrollTop
      scroller.scrollTop += up > down ? -Math.max(1, way) : Math.max(1, way)
      if (scroller.scrollTop !== before) update()
      frame ||= requestAnimationFrame(roll)
    }
    const press = (e: PointerEvent) => {
      const target = e.target as Element
      const row = target.closest(".entry")
      const one = row?.querySelector<HTMLElement>("[data-mid]")
      if (e.button || e.pointerType !== "mouse" || !one) return
      if (one.dataset.ad !== undefined) return
      const { choosing } = now.current
      if (!choosing && target.closest(OWN)) return
      const bubble = target.closest(".bubble")
      const words =
        !choosing &&
        !target.closest(".picture") &&
        bubble?.querySelector(".rich")
      ;[x, y] = [e.clientX, e.clientY]
      sweep = {
        from: Number(one.dataset.mid),
        x,
        y,
        words: words
          ? (document.caretRangeFromPoint(x, y) ?? undefined)
          : undefined,
        live: false,
        to: 0,
      }
    }
    const move = (e: PointerEvent) => {
      if (!sweep) return
      // The button was released where the page could not see it.
      if (!(e.buttons & 1)) return drop()
      ;[x, y] = [e.clientX, e.clientY]
      update()
    }
    const drop = () => {
      const done = sweep?.live
      sweep = undefined
      cancelAnimationFrame(frame)
      frame = 0
      if (!done) return
      // The release is not a press on what is under the cursor.
      const swallow = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
      }
      window.addEventListener("click", swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener("click", swallow, true))
    }
    const scrolled = () => sweep?.live && update()
    const own = (e: Event) => {
      // Nothing else is selected or carried away while messages are.
      if (sweep && (!sweep.words || sweep.live)) e.preventDefault()
    }
    const carried = (e: Event) => {
      own(e)
      if (!e.defaultPrevented) sweep = undefined
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") drop()
    }
    area.addEventListener("pointerdown", press)
    area.addEventListener("selectstart", own)
    area.addEventListener("dragstart", carried)
    area.addEventListener("scroll", scrolled, { capture: true, passive: true })
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", drop)
    window.addEventListener("pointercancel", drop)
    window.addEventListener("blur", drop)
    window.addEventListener("keydown", key, true)
    return () => {
      drop()
      area.removeEventListener("pointerdown", press)
      area.removeEventListener("selectstart", own)
      area.removeEventListener("dragstart", carried)
      area.removeEventListener("scroll", scrolled, true)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", drop)
      window.removeEventListener("pointercancel", drop)
      window.removeEventListener("blur", drop)
      window.removeEventListener("keydown", key, true)
    }
  }, [])
}
