import { useEffect, useRef, useState, type RefObject } from "react"
import { createPortal, flushSync } from "react-dom"
import { Icon } from "./icons"
import { phone, pull, tap } from "./phone"
import { Glide, rubber, springs, type Part } from "./spring"

export type Deed = {
  icon: string
  label: string
  tone: string
  // The row goes away with it.
  leaves?: boolean
  run: () => void
}
type Side = 1 | -1
type Open = {
  id: number
  side: Side
  item: HTMLElement
  row: HTMLElement
  host: HTMLElement
  all: Deed[]
  glide: Glide
  leaving?: boolean
}
const SEGMENT = 80
const GAP = 6
const EDGE = 8

// A row of a list is pulled aside, and under it is what can be done with it. The buttons are
// made when a finger pulls and are gone after it, so a long list costs nothing.
export function Swipes({
  box,
  deeds,
}: {
  box: RefObject<HTMLElement | null>
  // What lies on that side, from the row to the edge. The last one answers a full pull.
  deeds: (id: number, side: Side) => Deed[]
}) {
  const [shown, setShown] = useState<Open>()
  const now = useRef(deeds)
  now.current = deeds
  const press = useRef((_: Deed) => {})
  useEffect(() => {
    const area = box.current
    if (!phone || !area) return
    let open: Open | undefined
    let begun: { id: number; row: HTMLElement } | undefined
    let from = 0
    // How much of the place the last button has taken: 1 when letting go is enough.
    let ripe = 0
    let full = false
    let frame = 0
    let swallow = false
    const wide = () => area.clientWidth
    const rest = (o: Open) => o.side * (o.all.length * SEGMENT + EDGE)

    function prepare(
      { id, row }: { id: number; row: HTMLElement },
      side: Side,
    ) {
      const all = now.current(id, side)
      if (!all.length) return
      const item = row.parentElement!
      const host = document.createElement("div")
      host.className = "deeds"
      item.dataset.pulled = ""
      item.append(host)
      open = { id, side, item, row, host, all, glide: new Glide([], 0, 0.4) }
      flushSync(() => setShown(open))
      const count = all.length
      const segment = (x: number) => Math.max(0, Math.abs(x) - EDGE) / count
      const parts: Part[] = [
        {
          node: row,
          key: "transform",
          at: (x) => (x ? `translateX(${x}px)` : "none"),
        },
      ]
      ;[...host.children].forEach((node, k) => {
        const last = k === count - 1
        const width = (x: number) => {
          const one = segment(x)
          return Math.max(0, one * (last ? 1 + (count - 1) * ripe : 1) - GAP)
        }
        // From the row, in the direction of the edge.
        const start = (x: number) =>
          segment(x) * (last ? k * (1 - ripe) : k) + GAP
        parts.push(
          {
            node: node as HTMLElement,
            key: "transform",
            at: (x) => {
              const way = Math.abs(x) - start(x)
              return `translateX(${side < 0 ? wide() - way : way - width(x)}px)`
            },
          },
          {
            node: node as HTMLElement,
            key: "width",
            at: (x) => width(x) + "px",
          },
          {
            node: node.firstElementChild as HTMLElement,
            key: "opacity",
            at: (x) => {
              const seen = Math.min(1, Math.max(0, (width(x) - 26) / 30))
              return String(last ? seen : seen * (1 - ripe))
            },
          },
        )
      })
      open.glide.parts = parts
    }
    function clear() {
      cancelAnimationFrame(frame)
      if (!open) return
      const { glide, host, item, row } = open
      ripe = 0
      full = false
      glide.put(0)
      row.style.transform = ""
      open = undefined
      flushSync(() => setShown(undefined))
      host.remove()
      delete item.dataset.pulled
    }
    function shut(speed?: number) {
      if (!open) return
      open.leaving = true
      open.glide.go(0, springs.back, { speed, done: clear })
    }
    // The button takes all the place, or gives it back, while the finger still holds.
    function ripen(to: boolean) {
      full = to
      tap()
      cancelAnimationFrame(frame)
      const start = ripe
      const began = performance.now()
      const step = () => {
        const t = Math.min(1, (performance.now() - began) / 220)
        ripe = start + (Number(to) - start) * (1 - (1 - t) ** 3)
        if (!open) return
        open.glide.put(open.glide.state[0])
        if (t < 1) frame = requestAnimationFrame(step)
      }
      step()
    }
    function perform(deed: Deed, speed?: number) {
      if (!open) return
      if (!deed.leaves) {
        shut(speed)
        return deed.run()
      }
      const mine = open
      open.leaving = true
      open.glide.go(open.side * wide(), springs.page, {
        speed,
        done() {
          deed.run()
          // It stays in the list when the wish has failed.
          setTimeout(() => open === mine && shut(), 900)
        },
      })
    }
    press.current = (deed) => perform(deed)

    const off = pull(area, {
      axis: "x",
      way: 0,
      start(at, target) {
        const row = open?.host.contains(target)
          ? open.row
          : target.closest<HTMLElement>(".dialog-row[data-id]")
        if (!row) return false
        begun = { id: Number(row.dataset.id), row }
        // At the left edge of a page the finger leads back.
        return area.closest(".sheet") && at.clientX < wide() * 0.35 ? -1 : true
      },
      begin() {
        if (open && open.row !== begun!.row) clear()
        if (open) {
          open.leaving = false
          open.glide.stop()
        }
        from = open?.glide.state[0] ?? 0
      },
      move(by) {
        let x = from + by
        const side = x < 0 ? -1 : 1
        if (x && open?.side !== side) {
          clear()
          prepare(begun!, side)
        }
        if (!open) return
        // One button alone is not worth a long way.
        const far = Math.max(
          wide() * 0.58,
          Math.abs(rest(open)) + (wide() - Math.abs(rest(open))) * 0.4,
        )
        const past = Math.abs(x) - far
        if (past > 0) x = side * (far + rubber(past, 120))
        open.glide.put(x)
        if (past > 0 !== full) ripen(past > 0)
      },
      end(_, speed) {
        if (!open) return
        const { glide, side } = open
        const fast = speed * 1000
        cancelAnimationFrame(frame)
        if (full) {
          ripe = 1
          return perform(open.all[open.all.length - 1], fast)
        }
        ripe = 0
        const goes = speed * side
        const at = Math.abs(glide.state[0])
        const stays =
          goes > 0.3 || (goes > -0.3 && at > Math.abs(rest(open)) * 0.45)
        if (stays) glide.go(rest(open), springs.back, { speed: fast })
        else shut(fast)
      },
    })
    // A tap anywhere else only closes what is open.
    const down = (e: TouchEvent) => {
      swallow = false
      if (!open || open.leaving) return
      if (open.host.contains(e.target as Node)) return
      if (open.row.contains(e.target as Node)) return void (swallow = true)
      swallow = area.contains(e.target as Node)
      shut()
    }
    const click = (e: Event) => {
      if (!swallow) return
      e.preventDefault()
      e.stopPropagation()
      if (e.type === "click") swallow = false
      if (open && !open.leaving) shut()
    }
    window.addEventListener("touchstart", down, { passive: true })
    area.addEventListener("click", click, true)
    area.addEventListener("contextmenu", click, true)
    return () => {
      off()
      cancelAnimationFrame(frame)
      open?.host.remove()
      window.removeEventListener("touchstart", down)
      area.removeEventListener("click", click, true)
      area.removeEventListener("contextmenu", click, true)
    }
  }, [])
  return (
    shown &&
    createPortal(
      shown.all.map((deed) => (
        <button
          key={deed.label}
          style={{ background: deed.tone }}
          // Whoever listens to the screen has all of this in the menu of the row.
          tabIndex={-1}
          onClick={() => press.current(deed)}
        >
          <span>
            <Icon name={deed.icon} size={24} />
            {deed.label}
          </span>
        </button>
      )),
      shown.host,
    )
  )
}
