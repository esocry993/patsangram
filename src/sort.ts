import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react"
import { flushSync } from "react-dom"
import { still } from "./motion"

const SOFT = "cubic-bezier(0.32, 0.72, 0, 1)"
type Hold = {
  id: number
  row: HTMLElement
  // The rows that change places, in their order. All of them are equally high.
  rows: HTMLElement[]
  step: number
  from: number
  to: number
  // Where the pointer went down and where it is.
  start: number
  y: number
  box: Element
  scroll: number
  on: boolean
}
const children = (list: HTMLElement) => [...list.children] as HTMLElement[]
const shift = (el: HTMLElement) =>
  new DOMMatrix(getComputedStyle(el).transform).m42

// The rows of a short list change places under the pointer: the one that is held follows it,
// the others make room. Nothing is drawn by React until it is let go.
export function useSort(
  ids: number[],
  done: (ids: number[]) => Promise<unknown>,
) {
  const [mine, setMine] = useState<number[]>()
  const order = mine ?? ids
  const list = useRef<HTMLDivElement>(null)
  const hold = useRef<Hold>(undefined)
  // The row was carried: the click that comes after it opens nothing.
  const carried = useRef(false)
  const landing = useRef<HTMLElement>(undefined)
  const seen = useRef<{ tall: number; tops: Map<Element, number> }>(undefined)

  // From where every row was to where it stands now.
  function arrange() {
    const box = list.current!
    const was = seen.current
    const now = new Map(children(box).map((r) => [r, r.offsetTop]))
    seen.current = { tall: box.offsetHeight, tops: now }
    const row = landing.current
    landing.current = undefined
    let last: Animation | undefined
    if (was && !still()) {
      const timing = { duration: 260, easing: SOFT }
      for (const [r, top] of now) {
        const by = (was.tops.get(r) ?? top) - top
        if (!by) continue
        const slide = r.animate(
          [{ transform: `translateY(${by}px)` }, { transform: "none" }],
          timing,
        )
        if (r === row) last = slide
      }
      // What is under the list comes nearer together with it.
      if (was.tall !== box.offsetHeight)
        box.animate(
          [{ height: was.tall + "px" }, { height: box.offsetHeight + "px" }],
          timing,
        )
    }
    for (const r of now.keys()) r.style.transition = ""
    const land = () => row && delete row.dataset.held
    if (last) last.onfinish = last.oncancel = land
    else land()
  }
  const key = order.join()
  useLayoutEffect(arrange, [key])
  // Telegram, or the program, has another list by now.
  useEffect(() => {
    if (hold.current) release(order)
    setMine(undefined)
  }, [ids.join()])

  // Lets everything go, from the places where it is seen at this moment.
  function release(next: number[]) {
    const held = hold.current
    hold.current = undefined
    const box = list.current
    if (!box) return
    const all = children(box)
    seen.current = {
      tall: box.offsetHeight,
      tops: new Map(all.map((r) => [r, r.offsetTop + shift(r)])),
    }
    for (const r of all) {
      r.style.transition = "none"
      r.style.transform = ""
    }
    if (held?.on) {
      landing.current = held.row
      carried.current = true
    }
    if (next.join() === key) return arrange()
    flushSync(() => setMine(next))
    // Another try is up to the user, the old order comes back.
    done(next).catch(() => setMine(undefined))
  }
  function follow() {
    const h = hold.current!
    const by = h.y - h.start + h.box.scrollTop - h.scroll
    if (!h.on) {
      if (Math.abs(by) < 5) return
      h.on = true
      h.row.dataset.held = ""
      for (const r of h.rows)
        r.style.transition =
          r === h.row || still() ? "none" : `transform 0.24s ${SOFT}`
      requestAnimationFrame(roll)
    }
    const [low, high] = [
      -h.from * h.step,
      (h.rows.length - 1 - h.from) * h.step,
    ]
    const kept = Math.max(low, Math.min(high, by))
    // Beyond the ends it only leans a little.
    const over = Math.max(-6, Math.min(6, (by - kept) / 8))
    h.row.style.transform = `translateY(${kept + over}px)`
    const to = Math.round(h.from + kept / h.step)
    if (to === h.to) return
    h.to = to
    h.rows.forEach((r, i) => {
      if (r === h.row) return
      const by =
        i > h.from && i <= to ? -h.step : i < h.from && i >= to ? h.step : 0
      r.style.transform = `translateY(${by}px)`
    })
  }
  // A long list is scrolled by the row that is held at its edge.
  function roll() {
    const h = hold.current
    if (!h?.on) return
    const { top, bottom } = h.box.getBoundingClientRect()
    const by =
      h.y < top + 34 && h.to > 0
        ? -6
        : h.y > bottom - 34 && h.to < h.rows.length - 1
          ? 6
          : 0
    if (by) {
      h.box.scrollTop += by
      follow()
    }
    requestAnimationFrame(roll)
  }
  const moved = (from: number, to: number) =>
    order.toSpliced(from, 1).toSpliced(to, 0, order[from])

  // While it is held, Escape puts it back and does not close the window.
  useEffect(() => {
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !hold.current?.on) return
      e.preventDefault()
      e.stopPropagation()
      release(order)
    }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  })
  return {
    order,
    list,
    // What the row is taken by: the row itself or a part of it.
    grip: (id: number) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        carried.current = false
        if (e.button || hold.current) return
        const row = e.currentTarget.closest<HTMLElement>("[data-sort]")!
        const rows = children(list.current!).filter((r) => r.dataset.sort)
        const from = rows.indexOf(row)
        if (rows.length < 2) return
        const box = row.closest(".sheet-body")!
        hold.current = {
          id,
          row,
          rows,
          step: rows[1].offsetTop - rows[0].offsetTop,
          from,
          to: from,
          start: e.clientY,
          y: e.clientY,
          box,
          scroll: box.scrollTop,
          on: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const h = hold.current
        if (!h || h.id !== id) return
        // It was let go outside of the window.
        if (!e.buttons) return release(order)
        h.y = e.clientY
        follow()
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const h = hold.current
        if (!h) return
        if (h.on) release(moved(h.from, h.to))
        else hold.current = undefined
        // The row has the pointer, so a press that was led aside comes to it as a click too.
        const under = document.elementFromPoint(e.clientX, e.clientY)
        carried.current ||= !e.currentTarget.contains(under)
      },
      onPointerCancel: () => hold.current && release(order),
      // A picture would be carried by the browser instead of the row.
      onDragStart: (e: DragEvent) => e.preventDefault(),
      onClickCapture: (e: MouseEvent) => {
        // The keyboard presses without a pointer.
        if (!carried.current || !e.detail) return
        carried.current = false
        e.stopPropagation()
        e.preventDefault()
      },
    }),
    // The same without a mouse.
    keys: (id: number) => ({
      "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]
        if (!by || !e.altKey) return
        e.preventDefault()
        const from = order.indexOf(id)
        if (hold.current || !(from + by in order)) return
        const { currentTarget: el } = e
        release(moved(from, from + by))
        el.focus({ preventScroll: true })
      },
    }),
  }
}
