import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react"
import type { Emote, Message } from "./inbox"
import { still, useFarewell } from "./motion"
import { inspect } from "./native"
import { Face, lead, react, same, type Allowed } from "./Reactions"
import { useSettings } from "./settings"

// A reaction without a menu, as in Telegram Desktop: a small button comes beside the message under
// the pointer, and under the pointer itself it grows into a standing pill that is turned by the
// wheel. The one that is always at hand is nearest, the rest go up from it.

// The round button, and one place of the open pill with what is around them.
const ROUND = 30
const WIDE = 38
const STEP = 34
const EDGE = 2
// Five and a half are seen, so it is clear that there are more.
const SEEN = 5.5
// A pointer that only passes by starts nothing.
const REST = 90
const OPEN = 50
const GONE = 220
// As long as it folds, see .quick-moods in chat.css.
const BACK = 220
// The same answer comes for nearly every message of a chat: the next one does not wait for it.
const known = new Map<number, Allowed>()

type Place = {
  id: number
  x: number
  y: number
  // It grows down where there is no room above.
  down: boolean
}
function spot(box: HTMLElement, bubble: HTMLElement, id: number, tall: number) {
  const view = box.getBoundingClientRect()
  const of = bubble.getBoundingClientRect()
  const style = getComputedStyle(box)
  const reach = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
  const top = view.top + reach("--high") + 6
  const end = view.bottom - reach("--low") - 6
  const out = bubble.matches(".out")
  const answer = bubble.querySelector(":scope > .quick-reply")
  let bottom = of.bottom
  let from = out ? of.left - 8 - ROUND : of.right + 8
  if (answer) {
    // Beside the button of the answer, or over it where the message is high enough for both.
    const beside = out ? from - 34 : from + 34
    const fits =
      beside >= view.left + 6 && beside + ROUND + 6 <= view.right - EDGE
    if (of.height >= ROUND * 2 + 4 || !fits) bottom -= ROUND + 4
    else from = beside
  }
  // Of a long message only a part is seen.
  bottom = Math.min(bottom, end)
  // The pill is a little wider than the button and stays inside.
  const side = (WIDE - ROUND) / 2
  const x = Math.max(
    view.left + side + EDGE,
    Math.min(from, view.right - ROUND - side - EDGE),
  )
  // The round arrows in the corner have their own work: it stands over them.
  for (const arrow of box.querySelectorAll(".jump:not(.leaving)")) {
    const a = arrow.getBoundingClientRect()
    const beside = x + ROUND + side < a.left || x - side > a.right
    if (!beside && bottom > a.top - 4 && bottom - ROUND < a.bottom + 4)
      bottom = a.top - 4
  }
  // At a low message it may come a little over the upper edge, but never away from it.
  if (bottom < of.top - 20 || bottom - ROUND < top) return
  const down = bottom - top < tall && end - bottom + ROUND > bottom - top
  return {
    id,
    x: Math.round(x - view.left),
    y: Math.round(down ? bottom - ROUND - view.top : view.bottom - bottom),
    down,
  }
}
const height = (count: number) =>
  Math.round(Math.min(count, SEEN) * STEP + EDGE * 2)

function Pill({
  at,
  list,
  open,
  chosen,
  pick,
}: {
  at: Place
  list: Emote[]
  open: boolean
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}) {
  const own = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  useFarewell(own)
  // The nearest one stands at the end that stays in its place. On the way back into the button
  // the row goes there together with it, not before it.
  const first = useRef(true)
  useLayoutEffect(() => {
    const row = line.current!
    const end = at.down ? 0 : row.scrollHeight - row.clientHeight
    const [from, start] = [row.scrollTop, performance.now()]
    if (first.current || open || still()) {
      first.current = false
      row.scrollTop = end
      return
    }
    // The way of scrollTo is broken off by the change of the height.
    let frame = 0
    const go = () => {
      const k = Math.min(1, (performance.now() - start) / BACK)
      row.scrollTop = from + (end - from) * (1 - (1 - k) ** 3)
      if (k < 1) frame = requestAnimationFrame(go)
    }
    go()
    return () => cancelAnimationFrame(frame)
  }, [list.length, open])
  const all = at.down ? list : [...list].reverse()
  return (
    <div
      ref={own}
      className="quick-moods"
      data-open={open || undefined}
      data-down={at.down || undefined}
      style={
        {
          left: at.x,
          [at.down ? "top" : "bottom"]: at.y,
          "--tall": height(list.length) + "px",
        } as CSSProperties
      }
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={line}>
        {all.map((e) => (
          <button
            key={e.custom ?? e.emoji}
            // Everything here is in the menu of the message too, and that is open to the keys.
            tabIndex={-1}
            aria-label={"Реакция " + e.emoji}
            aria-pressed={chosen(e)}
            onClick={() => pick(e)}
          >
            <span>
              <Face of={e} />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function QuickMoods({
  box,
  chat,
  quick,
  find,
  report,
}: {
  box: RefObject<HTMLDivElement | null>
  chat: number
  quick: Emote | null
  find: (id: number) => Message | undefined
  report: (text: string) => void
}) {
  const { quickOn } = useSettings()
  const [at, setAt] = useState<Place>()
  const [allowed, setAllowed] = useState<Allowed>()
  const [open, setOpen] = useState(false)
  const latest = { at, open, find, quickOn, quick }
  const now = useRef(latest)
  now.current = latest
  const quiet = useRef(0)
  const hide = () => {
    setAt(undefined)
    setOpen(false)
  }
  useEffect(() => {
    const root = box.current!
    let timer = 0
    let wanted = 0
    let asked = 0
    const later = (what: () => void, time: number) => {
      clearTimeout(timer)
      timer = window.setTimeout(what, time)
    }
    const gone = () => {
      clearTimeout(timer)
      wanted = 0
      asked++
      if (now.current.at) hide()
    }
    const show = (id: number, bubble: HTMLElement) => {
      if (!bubble.isConnected) return
      const put = (all: Allowed) => {
        const count = lead(all, now.current.quickOn ? now.current.quick : null)
        const place =
          count.length && bubble.isConnected
            ? spot(root, bubble, id, height(count.length))
            : undefined
        setOpen(false)
        setAllowed(all)
        setAt(place)
      }
      const before = known.get(chat)
      if (before) put(before)
      const turn = ++asked
      inspect<Allowed>({ kind: "reactions", chat, id })
        .catch(() => undefined)
        .then((all) => {
          if (turn !== asked) return
          if (!all) return before ? undefined : gone()
          const same = JSON.stringify(all) === JSON.stringify(before)
          known.set(chat, all)
          // What is open already does not change under the hand.
          if (!same && !now.current.open) put(all)
        })
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return
      const target = e.target as Element
      const pill = target.closest(".quick-moods:not(.leaving)")
      // Something is being selected or moved.
      if (e.buttons && !pill) return gone()
      if (performance.now() < quiet.current) return
      if (pill) {
        if (wanted !== -1) {
          wanted = -1
          if (!now.current.open) later(() => setOpen(true), OPEN)
          else clearTimeout(timer)
        }
        return
      }
      const entry = target.closest(".entry")
      const bubble = entry?.querySelector<HTMLElement>(".bubble[data-mid]")
      const id = Number(bubble?.dataset.mid ?? 0)
      const m = id ? now.current.find(id) : undefined
      const able =
        m &&
        m.state === "sent" &&
        !m.deleted &&
        !m.service &&
        m.sponsor === null
      if (!able || !bubble) {
        if (wanted !== -2) later(gone, GONE)
        wanted = -2
        return
      }
      if (wanted === id) return
      wanted = id
      if (now.current.at?.id === id) {
        if (now.current.open) later(() => setOpen(false), OPEN * 2)
        else clearTimeout(timer)
        return
      }
      later(() => show(id, bubble), REST)
    }
    const leave = () => {
      wanted = -2
      later(gone, GONE)
    }
    // Everything has moved from under it. The pointer tells where it is when the list stands.
    const scroll = (e: Event) => {
      if ((e.target as Element).closest?.(".quick-moods")) return
      gone()
    }
    const press = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".quick-moods")) gone()
    }
    root.addEventListener("pointermove", move, { passive: true })
    root.addEventListener("pointerleave", leave)
    root.addEventListener("pointerdown", press)
    root.addEventListener("scroll", scroll, { capture: true, passive: true })
    window.addEventListener("resize", gone)
    return () => {
      clearTimeout(timer)
      asked++
      root.removeEventListener("pointermove", move)
      root.removeEventListener("pointerleave", leave)
      root.removeEventListener("pointerdown", press)
      root.removeEventListener("scroll", scroll, true)
      window.removeEventListener("resize", gone)
    }
  }, [chat])
  const m = at && find(at.id)
  const gone = !m || !!m.deleted || m.state !== "sent"
  // It was taken away while the button was beside it.
  useEffect(() => {
    if (at && gone) hide()
  }, [at, gone])
  if (!at || !allowed || gone) return null
  const chosen = (e: Emote) => m.reactions.some((r) => same(r, e) && r.chosen)
  return (
    <Pill
      key={at.id}
      at={at}
      list={lead(allowed, quickOn ? quick : null).slice(0, 40)}
      open={open}
      chosen={chosen}
      pick={(e) => {
        // It goes at once, and what comes under the pointer after it does not open by itself.
        quiet.current = performance.now() + 500
        hide()
        react(chat, m.id, e, chosen(e)).catch(() =>
          report("Telegram не принял эту реакцию."),
        )
      }}
    />
  )
}
