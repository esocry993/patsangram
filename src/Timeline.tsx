import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { EmptyBusiness } from "./BusinessProfile"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"
import {
  command,
  commentCount,
  explain,
  sentHere,
  set,
  useReadReceipts,
  type Dialog,
  type Message,
  type Quote,
  type View,
} from "./inbox"
import { onLeave } from "./ipc"
import { Actions, type Spot } from "./Actions"
import { Album } from "./Album"
import { QuickMoods } from "./QuickMoods"
import { react, same, SmallFace } from "./Reactions"
import { Aside, arrived, frameOf, Glimpse, isSticker, Media } from "./Media"
import { Avatar } from "./Avatar"
import { useSweep } from "./sweep"
import { Badge } from "./Badge"
import { Buttons } from "./BotKeys"
import { Present } from "./Gifts"
import { PackSheet } from "./PackSheet"
import { PollView } from "./Polls"
import { Icon } from "./icons"
import { LinkCard } from "./LinkCard"
import { quoteOf, useQuoted } from "./quoted"
import { RichText } from "./RichText"
import { head, type Row } from "./rows"
import { growth } from "./flow"
import { reshape, still, useFarewell, usePassage } from "./motion"
import { Coming } from "./talks"
import { useSaid } from "./translate"
import { EffectMark, useBurst } from "./Fx"
import { TodoView } from "./Todo"
import { askFall, fall, fallen } from "./wheel"
import { pictured, plates } from "./plates"
import { inspect } from "./native"
import { clean, settings, useSettings } from "./settings"
import { Shape, StarIcon } from "./Shapes"
import { day, daysAgo, full, spell, time } from "./when"

// The last wish that was fulfilled: the list that is opened for it must not repeat it.
let sought = 0
onLeave(() => {
  sought = 0
})
// Outgoing or not, width in per cent, height in pixels: the last messages of an imagined chat.
const GHOSTS: [boolean, number, number][] = [
  [false, 46, 38],
  [false, 30, 38],
  [true, 38, 38],
  [false, 52, 58],
  [true, 28, 38],
  [true, 44, 58],
  [false, 34, 38],
]
// The chat comes from the network: quiet outlines of messages until then.
export const Ghosts = () => (
  <div className="ghosts" aria-hidden>
    {GHOSTS.map(([out, width, high], i) => (
      <i
        key={i}
        className={out ? "out" : undefined}
        style={{ width: width + "%", height: high }}
      />
    ))}
  </div>
)
// Virtuoso renders a probe and then positions rows at estimated heights while
// its list is hidden. Neither is a painted frame, even if itemsRendered fired.
function useDrawn(
  box: React.RefObject<HTMLDivElement | null>,
  populated: boolean,
  end: boolean,
  // Whether another place than the end has been reached, and the way to it. Pages that come
  // meanwhile move that place, so both are asked anew each time.
  there: (() => boolean) | undefined,
  go: () => void,
) {
  const [drawn, setDrawn] = useState(false)
  const way = useRef({ there, go })
  way.current = { there, go }
  useLayoutEffect(() => {
    if (!populated) return setDrawn(false)
    const area = box.current!.querySelector<HTMLElement>(":scope > .scroll-area")!
    let frame = 0
    let was = ""
    const began = performance.now()
    // Virtuoso shows the list by a timer, 150 ms after its last move. It stands in its
    // place long before that: the same for two frames in a row, and where it has to be.
    const settled = (list: HTMLElement, scroller: HTMLElement) => {
      const { scrollTop, scrollHeight, clientHeight } = scroller
      const now = [scrollTop, scrollHeight, clientHeight, list.childElementCount].join()
      const same = now === was
      was = now
      if (!same) return false
      if (end) return scrollHeight - clientHeight - scrollTop < 8
      const { there, go } = way.current
      if (!there) return false
      if (there()) return true
      go()
      return false
    }
    const ready = () => {
      const list = area.querySelector<HTMLElement>('[data-testid="virtuoso-item-list"]')
      const scroller = list?.closest<HTMLElement>("[data-virtuoso-scroller]")
      if (!scroller || !list?.childElementCount) return
      const hidden = list.style.visibility === "hidden"
      // Virtuoso may take its list for ready in a wrong place, it is not shown there.
      const strict = hidden || !!way.current.there
      if (strict && !settled(list, scroller) && performance.now() - began < 1500) {
        cancelAnimationFrame(frame)
        return void (frame = requestAnimationFrame(ready))
      }
      if (hidden) area.dataset.ready = ""
      observer.disconnect()
      // Fractional line heights can leave Virtuoso several pixels short.
      if (end) scroller.scrollTop = scroller.scrollHeight
      setDrawn(true)
    }
    const observer = new MutationObserver(ready)
    observer.observe(area, { subtree: true, childList: true, attributeFilter: ["style"] })
    ready()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [populated])
  return drawn
}
const ends = {
  Header: () => <div className="entry start" />,
  Footer: () => <div className="entry end" />,
}
// Older messages come above what is being read, and Virtuoso only guesses how high they are.
// The first line that is seen stays where it is, until the person or a jump moves the list.
function useHold(
  ref: React.RefObject<HTMLDivElement | null>,
  drawn: boolean,
  // The end has a care of its own.
  atEnd: () => boolean,
  // For a message that is not drawn any more.
  bring: (id: number, top: number) => void,
  // Where the chat was opened, when that is not its end.
  first: { id: number; top: number } | undefined,
  // The number of the first row, less of it means more above.
  number: number,
) {
  const free = useRef(() => {})
  const grew = useRef({ number, at: -1e4 })
  if (number < grew.current.number) grew.current.at = performance.now()
  grew.current.number = number
  const latest = useRef({ atEnd, bring })
  latest.current = { atEnd, bring }
  useLayoutEffect(() => {
    if (!drawn) return
    const box = ref.current!.querySelector<HTMLElement>(".scroll-area [data-virtuoso-scroller]")!
    const list = box.querySelector<HTMLElement>('[data-testid="virtuoso-item-list"]')!
    let held = first
    // What grows by itself, like a round video that is watched, has its own way to stay.
    let fresh = true
    let timer = 0
    let input = 0
    const topOf = (e: Element) =>
      (e.closest(".entry") ?? e).getBoundingClientRect().top - box.getBoundingClientRect().top
    const take = () => {
      held = undefined
      if (latest.current.atEnd()) return
      const line = highOf(ref.current)
      for (const e of list.querySelectorAll<HTMLElement>("[data-mid]")) {
        if (e.getBoundingClientRect().bottom - box.getBoundingClientRect().top < line + 60) continue
        return void (held = { id: Number(e.dataset.mid), top: topOf(e) })
      }
    }
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(take, 250)
    }
    free.current = () => {
      held = undefined
      later()
    }
    const touched = () => {
      input = performance.now()
      fresh = false
      free.current()
    }
    const scrolled = () => {
      if (!held) later()
      else if (performance.now() - input < 500) free.current()
    }
    const settle = () => {
      if (!held || latest.current.atEnd()) return
      if (!fresh && performance.now() - grew.current.at > 700) return
      const row = list.querySelector(`[data-mid="${held.id}"]`)
      if (!row) return latest.current.bring(held.id, held.top)
      const way = topOf(row) - held.top
      if (Math.abs(way) > 0.5) box.scrollTop += way
    }
    const drawing = new MutationObserver(settle)
    drawing.observe(list, { childList: true, attributeFilter: ["style"] })
    const sizes = new ResizeObserver(settle)
    sizes.observe(list)
    const events = ["wheel", "pointerdown", "keydown"] as const
    for (const name of events) window.addEventListener(name, touched, { capture: true, passive: true })
    box.addEventListener("scroll", scrolled, { passive: true })
    if (!held) later()
    return () => {
      free.current = () => {}
      clearTimeout(timer)
      drawing.disconnect()
      sizes.disconnect()
      for (const name of events) window.removeEventListener(name, touched, { capture: true })
      box.removeEventListener("scroll", scrolled)
    }
  }, [drawn])
  return free
}
// Tells the styles how high the parts above and below the list are.
function useEdges(
  ref: React.RefObject<HTMLDivElement | null>,
  drawn: boolean,
  end: boolean,
  newer: boolean,
  slide: () => void,
) {
  const down = useRef(end)
  const animate = useRef(slide)
  animate.current = slide
  const keep = useRef(() => {})
  // The last messages go up or down together with the line under them, see flow.ts.
  const glide = useRef((_way: number) => {})
  const followSent = useRef(() => {})
  useLayoutEffect(() => {
    const list = ref.current!
    const chat = list.parentElement!
    let was = ""
    let room = ""
    let lower = 0
    let gliding = 0
    let shapes = ""
    const show = (now: string) => chat.style.setProperty("--plates", pictured(now))
    const measure = () => {
      let high = 0
      let low = 0
      for (const part of chat.children) {
        if (part === list || part.matches(".walls, .leaving")) continue
        const { offsetHeight } = part as HTMLElement
        const { marginTop, marginBottom } = getComputedStyle(part)
        const height = offsetHeight + parseFloat(marginTop) + parseFloat(marginBottom)
        if (part.compareDocumentPosition(list) & 4) high += height
        else low += height
      }
      const before = shapes
      const found = plates(chat)
      shapes = found.shapes
      // One line in place of another of the same height moves nothing.
      const now = [high, low, list.offsetHeight].join()
      if (now === was) {
        if (shapes !== before && !("gliding" in chat.dataset)) show(shapes)
        return
      }
      const place = [chat.clientWidth, chat.clientHeight].join()
      const first = place !== room
      was = now
      room = place
      // A window of another size and a chat that is only being opened move nothing.
      const calm = first || still() || "opening" in chat.dataset
      if (!calm) chat.dataset.gliding = ""
      // Under a plate that is going away the messages stay till it has gone.
      show(calm ? shapes : before + shapes)
      const way = low - lower
      lower = low
      chat.style.setProperty("--high", high + "px")
      chat.style.setProperty("--low", low + "px")
      // Up to the plates themselves, or words would be seen in the gap between two of them.
      const rim = (part: number, whole: number) =>
        Math.max(0, part && whole - part) + "px"
      chat.style.setProperty("--rim-high", rim(found.above, high))
      chat.style.setProperty("--rim-low", rim(found.below, low))
      // The last message stays above a line that has grown.
      keep.current()
      if (calm) return
      clearTimeout(gliding)
      gliding = window.setTimeout(() => {
        delete chat.dataset.gliding
        show(shapes)
      }, 340)
      glide.current(way)
    }
    const sizes = new ResizeObserver(measure)
    const follow = () => {
      sizes.disconnect()
      // The list itself: a smaller window, or the keyboard of a phone.
      sizes.observe(list)
      for (const part of chat.children)
        if (part !== list && !part.matches(".walls, .leaving")) {
          sizes.observe(part)
          if (part.matches(".chat-head"))
            for (const plate of part.children) sizes.observe(plate)
          // The buttons beside the field come and go without another height.
          if (part.matches(".composer"))
            for (const row of [part, ...part.querySelectorAll(":scope > form")]) {
              parts.observe(row, { childList: true })
              for (const plate of row.children) sizes.observe(plate)
            }
        }
      measure()
    }
    const parts = new MutationObserver(follow)
    parts.observe(chat, { childList: true })
    follow()
    return () => {
      clearTimeout(gliding)
      delete chat.dataset.gliding
      sizes.disconnect()
      parts.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    if (!drawn) return
    const area = ref.current!.querySelector(":scope > .scroll-area")!
    const box = area.querySelector<HTMLElement>("[data-virtuoso-scroller]")!
    const rows = box.querySelector('[data-testid="virtuoso-item-list"]')!
    const footer = box.querySelector(".entry.end")!
    // A translated list temporarily increases scrollHeight. Its footer stays
    // in normal flow and gives the actual destination even during a slide.
    const distance = () =>
      footer.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom
    let frame = 0
    let top = box.scrollTop
    const scrolled = () => {
      // A scroll notification for our own write may arrive after the next
      // row has already grown. Only moving up leaves the end.
      // Even a slow one does, or the list would be pulled back from under the hand.
      const gap = distance()
      if (box.scrollTop < top) {
        // A list that has become shorter also ends up at its end, nobody went there.
        if (gap > 1) down.current = false
      } else if (gap <= 1 || (box.scrollTop > top && gap < 40))
        down.current = !newer
      top = box.scrollTop
    }
    // Opened somewhere else, it may still have come to its end.
    if (!newer && distance() <= 1) down.current = true
    keep.current = () => {
      if (!down.current || frame) return
      const gap = distance()
      if (Math.abs(gap) > 0.5) box.scrollTop += gap
      top = box.scrollTop
    }
    // At the end they stand on the line, elsewhere it only covers more or less of them.
    glide.current = (way) => {
      if (!down.current || frame || Math.abs(way) < 1) return
      rows.animate(
        { translate: [`0px ${way}px`, "0px 0px"] },
        {
          duration: 300,
          easing: "cubic-bezier(0.32, 0.72, 0, 1)",
          composite: "add",
        },
      )
    }
    const cancel = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    // An estimated row height can change even during the last scroll step.
    // Ease the remaining distance to the measured footer, not a fixed offset.
    followSent.current = () => {
      if (down.current && !frame) return keep.current()
      cancel()
      const started = performance.now()
      const duration = still() ? 0 : Math.min(420, 180 + distance() / 6)
      let left = 1
      const step = (now: number) => {
        const t = duration ? Math.max(0, (now - started) / duration) : 1
        const gap = distance()
        if (t >= 1 || gap <= 1) {
          frame = 0
          down.current = true
          keep.current()
          return
        }
        const next = (1 - t) ** 3
        box.scrollTop += gap * (1 - next / left)
        left = next
        frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }
    box.addEventListener("wheel", cancel, { passive: true })
    box.addEventListener("pointerdown", cancel)
    box.addEventListener("keydown", cancel)
    box.addEventListener("scroll", scrolled, { passive: true })
    const observer = new ResizeObserver(() => {
      keep.current()
      animate.current()
    })
    observer.observe(rows, { box: "border-box" })
    observer.observe(footer)
    observer.observe(box)
    // A message that grows by itself keeps the end where it is.
    const alone = growth(rows, () => keep.current())
    return () => {
      alone()
      cancel()
      followSent.current = keep.current = () => {}
      glide.current = () => {}
      box.removeEventListener("wheel", cancel)
      box.removeEventListener("pointerdown", cancel)
      box.removeEventListener("keydown", cancel)
      box.removeEventListener("scroll", scrolled)
      observer.disconnect()
    }
  }, [drawn, newer])
  return [followSent, down] as const
}
const short = (n: number) =>
  n < 1000
    ? String(n)
    : (n < 1e6
        ? (n / 1000).toFixed(1) + "K"
        : (n / 1e6).toFixed(1) + "M"
      ).replace(".0", "")
export const near = (a: Message | undefined, b: Message | undefined) =>
  !!a &&
  !!b &&
  a.out === b.out &&
  a.from === b.from &&
  a.sender === b.sender &&
  a.sponsor === null &&
  b.sponsor === null &&
  !a.service &&
  !b.service &&
  !a.gift &&
  !b.gift &&
  Math.abs(a.date - b.date) < 600 &&
  daysAgo(a.date) === daysAgo(b.date)

// How many rows above the screen are loaded beforehand.
const AHEAD = 70
const LIST = "#timeline > .scroll-area"
// Messages that have just come move into their place, the loaded history does not.
function useArrivals(messages: Message[], down: boolean) {
  const known = useRef<Message[]>(undefined)
  const fresh = useRef(new Map<number, number>())
  // A sent message gets another identifier, for the page it stays the same one.
  const names = useRef(new Map<number, number>())
  // Where the last message stood before a new one has pushed it up.
  const before = useRef<{ id: number; top: number }>(undefined)
  const old = known.current
  if (old !== messages) {
    known.current = messages
    const had = new Set(old?.map((m) => m.id))
    const has = new Set(messages.map((m) => m.id))
    const gone = (old ?? []).filter((m) => m.out && !has.has(m.id))
    const came = messages.slice(-10).filter((m) => !had.has(m.id))
    const renamed =
      gone.length === 1 &&
      came.length === 1 &&
      came[0].out &&
      gone[0].state === "pending"
    if (renamed) {
      const [from, to] = [gone[0].id, came[0].id]
      names.current.set(to, names.current.get(from) ?? from)
      const time = fresh.current.get(from)
      if (time) fresh.current.set(to, time)
    } else if (had.size && !gone.length) {
      const top = Math.max(...had)
      const last = old!.at(-1)!.id
      for (const m of came)
        if (m.id > top) {
          fresh.current.set(m.id, Date.now())
          const place = document.querySelector(`${LIST} [data-mid="${last}"]`)
          if (down && !still() && place && !before.current)
            before.current = {
              id: last,
              top: place.getBoundingClientRect().top,
            }
        }
    }
  }
  return {
    // Longer than any of the movements: without the class they would break off half way.
    fresh: (id: number) => Date.now() - (fresh.current.get(id) ?? 0) < 1200,
    key: (id: number) => names.current.get(id) ?? id,
    // The whole list moves up to its new place instead of jumping there. Several messages
    // in a row add their ways together.
    slide() {
      const from = before.current
      if (!from) return
      const place = document.querySelector(`${LIST} [data-mid="${from.id}"]`)
      const list = document.querySelector(
        LIST + ' [data-testid="virtuoso-item-list"]',
      )
      if (!place || !list) return void (before.current = undefined)
      const way = from.top - place.getBoundingClientRect().top
      if (way < 1) return
      before.current = undefined
      if (way < window.innerHeight)
        list.animate(
          { transform: [`translateY(${way}px)`, "none"] },
          {
            duration: 560,
            easing: "cubic-bezier(0.3, 0.7, 0.1, 1)",
            composite: "add",
          },
        )
    },
  }
}

type Calls = {
  comments: (id: number, target: HTMLElement) => void
  reply: (id: number) => void
  // A double click.
  twice: (id: number) => void
  menu: (id: number, spot: Spot) => void
  person: (id: number) => void
  jump: (id: number) => void
  call: (video: boolean) => void
  pack: (key: string) => void
  report: (text: string) => void
  // Chooses messages, with Shift all of them up to this one.
  pick: (row: Row, range: boolean) => void
}
// One line of a chat. It is drawn again only when it or its neighbours change,
// not with every step of scrolling and not when somebody else goes online.
const Entry = memo(function Entry({
  row,
  picked,
  prev,
  next,
  chat,
  matched,
  fresh,
  unread,
  reactions,
  quoted,
  calls,
}: {
  row: Row
  // Only while messages are being chosen.
  picked?: boolean
  prev?: Message
  next?: Message
  chat: Dialog
  matched: boolean
  fresh: boolean
  // The first one that has not been read, see Thread::mark.
  unread: boolean
  reactions: boolean
  quoted?: Message
  calls: Calls
  // Changes at midnight, the dates are written anew then.
  today: string
}) {
  const m = head(row)
  const divider = m.date && (!prev || daysAgo(prev.date) !== daysAgo(m.date))
  const can = answerable(chat, m)
  // Nothing in the message reacts while it is only being chosen.
  const choose = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "click" && !m.service && m.sponsor === null)
      calls.pick(row, e.shiftKey)
  }
  return (
    <div
      onClickCapture={picked === undefined ? undefined : choose}
      onDoubleClickCapture={picked === undefined ? undefined : choose}
      onContextMenuCapture={picked === undefined ? undefined : choose}
      aria-selected={picked}
      className={
        "entry" +
        (matched ? " matched" : "") +
        (fresh ? " fresh" : "") +
        (near(prev, m) ? " joined" : "")
      }
      onDoubleClick={(e) => {
        // The whole line works, beside the bubble as well.
        if (!(e.target as Element).closest("button, a, .rich, .day, .round-video, .compact:has(> .voice)"))
          calls.twice(m.id)
      }}
    >
      {divider ? <div className="day">{day(m.date)}</div> : null}
      {unread && <div className="day unread-line">Непрочитанные сообщения</div>}
      {!m.service && m.sponsor === null && <i className="tick" />}
      <Bubble
        message={m}
        comments={calls.comments}
        album={row.length > 1 ? row : undefined}
        chat={chat}
        first={!near(prev, m)}
        last={!near(m, next)}
        menu={(spot) => calls.menu(spot.id ?? m.id, spot)}
        reply={can ? () => calls.reply(m.id) : undefined}
        person={calls.person}
        jump={calls.jump}
        call={calls.call}
        pack={calls.pack}
        report={calls.report}
        reactions={reactions}
        quoted={quoted}
      />
    </div>
  )
})
const answerable = (chat: Dialog, m: Message) =>
  chat.write && m.state === "sent" && !m.deleted && !m.service

const exact = (e: HTMLElement) => e.getBoundingClientRect().height
// How high the plates over the list are, see useEdges.
const highOf = (history: HTMLElement | null) =>
  parseFloat(getComputedStyle(history ?? document.querySelector(".conversation") ?? document.body).getPropertyValue("--high")) || 64
export function Timeline({
  data,
  restore,
  comments,
  chat,
  laid,
  older,
  newer,
  reply,
  elsewhere,
  edit,
  person,
  jump,
  call,
  report,
  picks,
  pick,
  seek,
}: {
  data: View
  comments: Calls["comments"]
  restore?: { id: number; top: number }
  chat: Dialog
  // The messages stand in their places, see talks.tsx.
  laid: () => void
  older: () => void
  newer: () => void
  reply: (id: number, quote?: Quote) => void
  // The same, but the answer is written in another chat.
  elsewhere: (to: number, id: number, quote?: Quote) => void
  edit: (m: Message) => void
  person: (id: number) => void
  jump: (id: number) => void
  call: (video: boolean) => void
  report: (text: string) => void
  // The chosen messages, while some are being chosen.
  picks?: Set<number>
  // With `base` they are added to those, or taken from them, and not to what is chosen now.
  pick: (ids: number[], on: boolean, base?: Set<number>) => void
  // A message to show, asked for from outside.
  seek?: { id: number; time: number }
}) {
  const coming = useContext(Coming)
  const ref = useRef<VirtuosoHandle>(null)
  const box = useRef<HTMLDivElement>(null)
  useReadReceipts(box, chat.id, (chat.hearts ?? 0) + (chat.mentions ?? 0), coming)
  // Save the visible post, not a pixel distance from the start of a virtual
  // list. More rows may have arrived at either end while reading comments.
  const [place] = useState(restore)
  const [index] = useState(() => place ? data.rows.findIndex((row) => row.some((m) => m.id === place.id)) : -1)
  // The chat was opened with something unread: it is shown from there.
  const border =
    data.mark && !data.anchor && index < 0
      ? data.rows.findIndex((row) => row.some((m) => m.id > data.mark! && !m.out && m.sponsor === null))
      : -1
  const begin =
    index >= 0 && place
      ? { index, top: place.top }
      : border >= 0
        ? { index: border, top: highOf(box.current) + 8 }
        : undefined
  const [fell] = useState(fallen)
  const end = !data.anchor && !data.newer && index < 0 && !data.mark
  // How far that row is from its place, nothing while it is not drawn.
  const off = () => {
    const scroller = box.current?.querySelector<HTMLElement>("[data-virtuoso-scroller]")
    const row = scroller?.querySelector('[data-index="' + begin?.index + '"] .entry')
    if (!begin || !scroller || !row) return
    const top = border >= 0 ? highOf(box.current) + 8 : begin.top
    return { scroller, way: row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - top }
  }
  const there = () => {
    const now = off()
    if (!now) return false
    const { scroller, way } = now
    // With too little below it, the end is as far as it goes.
    return Math.abs(way) < 8 || (way > 0 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 8)
  }
  const go = () => {
    const now = off()
    if (now) now.scroller.scrollTop += now.way
    else if (begin) ref.current?.scrollToIndex({ index: begin.index, align: "start", offset: -begin.top })
  }
  // What Telegram has given so far ends before the first unread message.
  const lacks = !!data.mark && !data.anchor && index < 0 && border < 0 && data.newer
  useEffect(() => {
    if (lacks && !data.leading && !data.fetching && !data.problem) newer()
  }, [lacks, data.leading, data.fetching, data.problem])
  const drawn = useDrawn(box, !!data.rows.length && !lacks, end, begin && there, go)
  const travel = data.discussion ? "in" : place ? "out" : fell ? "down" : undefined
  const waiting = !data.problem && (data.fetching || !!data.rows.length)
  usePassage(box, drawn, waiting)
  useLayoutEffect(() => {
    if (!drawn && waiting) return
    // It takes the place of another chat as it is: nothing of it comes up slowly after that.
    if (coming)
      for (const a of box.current!.parentElement!.getAnimations({ subtree: true }))
        if (a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity) a.finish()
    laid()
  }, [drawn, waiting])
  const latestGo = useRef(go)
  latestGo.current = go
  useLayoutEffect(() => {
    if (!drawn || !begin) return
    go()
    const frame = requestAnimationFrame(() => latestGo.current())
    return () => cancelAnimationFrame(frame)
  }, [drawn])
  // Nothing was known of the chat when it was opened.
  const [awaited] = useState(!data.rows.length)
  const { reactions, quickBeside } = useSettings()
  const [bottom, setBottom] = useState(true)
  // While the list finds its place it says for a moment that it is not at its end.
  const [away, setAway] = useState(false)
  const far = drawn && (!bottom || data.newer)
  useEffect(() => {
    if (!far) return setAway(false)
    const timer = setTimeout(() => setAway(true), 150)
    return () => clearTimeout(timer)
  }, [far])
  const [action, setAction] = useState<{ id: number; spot: Spot }>()
  const [pack, setPack] = useState<{ key: string }>()
  const target = data.messages.find((m) => m.id === action?.id)
  const rows = useMemo(
    () => data.rows.concat(data.ads.map((m) => [m])),
    [data.rows, data.ads],
  )
  const byId = useMemo(
    () => new Map(data.messages.map((m) => [m.id, m])),
    [data.messages],
  )
  const find = (id: number) =>
    data.rows.findIndex((r) => r.some((m) => m.id === id))
  const anchor = data.anchor ? find(data.anchor) : -1

  useEffect(() => arrived(chat.id, data.messages, report), [data])
  const arrivals = useArrivals(data.messages, bottom && !data.newer)
  const [followSent, down] = useEdges(box, drawn && !!data.rows.length, end, data.newer, arrivals.slide)
  const free = useHold(box, drawn && !!data.rows.length, () => down.current, (id, top) => {
    const at = find(id)
    if (at >= 0) ref.current?.scrollToIndex({ index: at, align: "start", offset: -top })
  }, begin && { id: data.rows[begin.index][0].id, top: begin.top }, data.first)
  // What is already loaded is reached by scrolling, the rest is opened anew.
  const [lit, setLit] = useState(0)
  function show(id: number) {
    const at = find(id)
    if (at < 0) return jump(id)
    free.current()
    ref.current?.scrollToIndex({
      index: at,
      align: "center",
      behavior: still() ? "auto" : "smooth",
    })
    setLit(id)
  }
  // The send command can finish before its new row arrives. Follow the
  // appended outgoing row, never an incoming one or a page of loaded history.
  const tail = useRef<number>(undefined)
  useEffect(() => {
    const previous = tail.current
    const last = data.messages.at(-1)
    tail.current = data.newer ? undefined : last?.id
    if (data.newer || !last || previous === undefined || last.id === previous) return
    const at = data.messages.findLastIndex(m => m.id === previous)
    const own = (m: Message) => m.out && !m.service && (m.state === "pending" || sentHere())
    if (at < 0 || !data.messages.slice(at + 1).some(own)) return
    free.current()
    followSent.current()
  }, [data.messages, data.newer])
  useEffect(() => {
    if (!seek || seek.time <= sought || Date.now() - seek.time > 1000) return
    sought = seek.time
    show(seek.id)
  }, [seek])
  useEffect(() => {
    if (!lit) return
    const timer = setTimeout(() => setLit(0), 1600)
    return () => clearTimeout(timer)
  }, [lit])
  // The one that was chosen last, a range goes from it.
  const before = useRef(0)
  const choosable = (m: Message) => !m.service && m.state !== "pending"
  // What was chosen before a movement over the messages, and whether it adds to that.
  const sweep = useRef({ base: new Set<number>(), on: true })
  useSweep(box, {
    choosing: !!picks,
    begin: (from) => {
      const row = data.rows[find(from)] ?? []
      sweep.current = {
        base: picks ?? new Set(),
        on: !row.some((m) => picks?.has(m.id)),
      }
    },
    paint: (from, to) => {
      const { base, on } = sweep.current
      const [a, b] = [find(from), to ? find(to) : -1]
      if (a < 0 || b < 0) return pick([], on, base)
      before.current = to
      // From where it began, so that the farthest ones are left out when there are too many.
      const all = data.rows.slice(Math.min(a, b), Math.max(a, b) + 1)
      if (b < a) all.reverse()
      pick(
        all.flatMap((r) => r.filter(choosable).map((m) => m.id)),
        on,
        base,
      )
    },
  })
  // The lines get functions that never change, the newest ones stand behind them.
  const latest = {
    comments,
    reply: (id: number) => reply(id),
    twice: (id: number) => {
      const m = byId.get(id)
      if (!m) return
      const s = settings()
      const e = data.quick
      if (s.double === "reply" || !s.quickOn || !reactions || !e)
        return answerable(chat, m) && reply(id)
      if (m.deleted || m.state !== "sent") return
      const chosen = m.reactions.some((r) => same(r, e) && r.chosen)
      react(chat.id, id, e, chosen).catch(() =>
        report("Telegram не принял эту реакцию."),
      )
    },
    person,
    call,
    jump: show,
    menu: (id: number, spot: Spot) => setAction({ id, spot }),
    pack: (key: string) => setPack({ key }),
    report,
    pick: (row: Row, range: boolean) => {
      const on = !row.some((m) => picks?.has(m.id))
      const [from, to] = [find(before.current), find(row[0].id)]
      before.current = row[0].id
      const all =
        range && from >= 0
          ? data.rows.slice(Math.min(from, to), Math.max(from, to) + 1)
          : [row]
      pick(
        all.flatMap((r) => r.filter(choosable).map((m) => m.id)),
        on,
      )
    },
  }
  const now = useRef(latest)
  now.current = latest
  const calls = useMemo<Calls>(
    () => ({
      comments: (id, target) => now.current.comments(id, target),
      reply: (id) => now.current.reply(id),
      twice: (id) => now.current.twice(id),
      person: (id) => now.current.person(id),
      call: (video) => now.current.call(video),
      jump: (id) => now.current.jump(id),
      menu: (id, spot) => now.current.menu(id, spot),
      pack: (key) => now.current.pack(key),
      report: (text) => now.current.report(text),
      pick: (row, range) => now.current.pick(row, range),
    }),
    [],
  )
  // Older pages come while there is still something to read above. An edge that was
  // reached during another request would never ask again by itself.
  const top = useRef<number>(undefined)
  const early = () => {
    if (!data.older || data.fetching || data.problem) return
    if (top.current === undefined || !drawn || (bottom && data.rows.length > 20)) return
    if (top.current - data.first < AHEAD) older()
  }
  useEffect(early, [data.older, data.fetching, data.problem, data.first, bottom, drawn])
  const today = new Date().toDateString()
  const onward = () => {
    if (data.newer && !data.leading && !data.fetching) newer()
  }
  return (
    <div
      className="history"
      id={coming ? undefined : "timeline"}
      data-travel={travel}
      ref={box}
      data-picking={picks ? "" : undefined}
      onDragStart={chat.protected ? (e) => e.preventDefault() : undefined}
      onCopy={(e) => {
        if (!chat.protected) return
        e.preventDefault()
        report("В этом чате нельзя копировать.")
      }}
    >
      {target && action && (
        <Actions
          key={action.id}
          chat={chat}
          message={target}
          dialogs={data.dialogs}
          spot={action.spot}
          reactions={reactions}
          quick={data.quick}
          reply={answerable(chat, target) ? () => reply(target.id) : undefined}
          quote={
            answerable(chat, target)
              ? (part) => reply(target.id, quoteOf(target, part))
              : undefined
          }
          elsewhere={
            target.state === "sent" && !target.deleted
              ? (to, part) => elsewhere(to, target.id, quoteOf(target, part))
              : undefined
          }
          select={() => {
            const row = data.rows[find(target.id)] ?? [target]
            before.current = row[0].id
            pick(
              row.map((m) => m.id),
              true,
            )
          }}
          edit={() => edit(target)}
          report={report}
          person={person}
          pinned={data.pins.some((p) => p.id === target.id)}
          pack={
            target.attachment?.pack
              ? () => setPack({ key: target.attachment!.key })
              : undefined
          }
          close={() => setAction(undefined)}
        />
      )}
      {pack && (
        <PackSheet
          key={pack.key}
          from={pack}
          send={
            chat.write
              ? (file) =>
                  command({ kind: "sticker", chat: chat.id, thread: chat.thread, file }).then(() => {
                    if (data.newer) jump(0)
                  })
              : undefined
          }
          report={report}
          close={() => setPack(undefined)}
        />
      )}
      {data.problem && (
        <button className="pill" onClick={older}>
          {data.discussion ? "Не удалось загрузить комментарии. Повторить" : "Не удалось загрузить. Повторить"}
        </button>
      )}
      <div className={"scroll-area" + (!drawn ? "" : awaited ? " awaited" : " shown")}>
        {data.anchor > 0 && !data.fetching && anchor < 0 && !data.problem && (
          <small className="pill">Сообщение больше недоступно</small>
        )}
        {rows.length && !lacks && (data.messages.length || !data.fetching) ? (
          <Virtuoso
            ref={ref}
            // Measure rows above the viewport before paint. Waiting a frame
            // shows the new photos at their estimated positions first.
            skipAnimationFrameInResizeObserver
            // Virtuoso rounds a row to a whole point, and what it makes up for is then up to half
            // a point off at every row: the chat crept a little each time.
            itemSize={exact}
            data={rows}
            firstItemIndex={data.first}
            computeItemKey={(_, [m]) =>
              m.sponsor === null ? "m" + arrivals.key(m.id) : "ad" + m.id
            }
            initialTopMostItemIndex={
              begin ? { index: begin.index, align: "start", offset: -begin.top } : anchor < 0
                ? { index: "LAST", align: "end" }
                : { index: anchor, align: "center" }
            }
            alignToBottom
            increaseViewportBy={{ top: 600, bottom: 200 }}
            rangeChanged={({ startIndex }) => {
              top.current = startIndex
              early()
            }}
            endReached={onward}
            atBottomStateChange={(at) => {
              setBottom(at)
              if (at) onward()
            }}
            atBottomThreshold={40}
            components={ends}
            itemContent={(index, row) => {
              const at = index - data.first
              const m = head(row)
              const wanted = lit || data.anchor
              return (
                <Entry
                  row={row}
                  picked={picks && row.some((m) => picks.has(m.id))}
                  prev={rows[at - 1]?.at(-1)}
                  next={rows[at + 1]?.[0]}
                  chat={chat}
                  matched={!!wanted && row.some((m) => m.id === wanted)}
                  fresh={arrivals.fresh(row[0].id)}
                  unread={at === border}
                  reactions={reactions}
                  quoted={m.reply ? byId.get(m.reply) : undefined}
                  calls={calls}
                  today={today}
                />
              )
            }}
          />
        ) : !data.fetching && !data.problem ? (
          chat.kind === "user" && !chat.saved && data.presence.kind !== "bot" ? (
            <EmptyBusiness key={chat.id} id={chat.id} write={chat.write} report={report} />
          ) : <div className="pill empty-chat">
            {chat.saved
              ? "Здесь можно хранить заметки и пересланное"
              : "Сообщений пока нет"}
          </div>
        ) : null}
        {!data.problem && !drawn &&
          (data.fetching || lacks || (awaited && !!data.rows.length)) && <Ghosts />}
      </div>
      {reactions && quickBeside && !coming && !picks && !action && (
        <QuickMoods
          box={box}
          chat={chat.id}
          quick={data.quick}
          find={(id) => byId.get(id)}
          report={report}
        />
      )}
      <Unseen
        chat={chat}
        raised={away}
        show={(id) => show(id)}
        report={report}
      />
      {away && (
        <Down
          unread={chat.unread}
          go={() => {
            const list = box.current?.querySelector("[data-virtuoso-scroller]")
            free.current()
            if (list) fall(list)
            if (!data.newer) return
            askFall()
            jump(0)
          }}
        />
      )}
    </div>
  )
}

function Down({ unread, go }: { unread: number; go: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useFarewell(button)
  return (
    <button
      className="jump"
      title="К последнему сообщению"
      onClick={go}
      ref={button}
    >
      <Icon name="down" />
      {unread > 0 && <em>{unread}</em>}
    </button>
  )
}
// The ways to the messages that name the user and to new reactions, over the round arrow.
function Unseen({
  chat,
  raised,
  show,
  report,
}: {
  chat: Dialog
  raised: boolean
  show: (id: number) => void
  report: (text: string) => void
}) {
  const here = useRef(chat.id)
  here.current = chat.id
  useEffect(() => () => void (here.current = 0), [])
  const next = (hearts: boolean) =>
    void inspect<number>({ kind: "unseen", chat: chat.id, hearts })
      .then((id) => {
        // Another chat has been opened meanwhile.
        if (here.current !== chat.id) return
        if (id) show(id)
        // The message is gone, and nothing would ever take the number away.
        else void set(hearts ? "readAllChatReactions" : "readAllChatMentions", { chat_id: chat.id }).catch(() => {})
      })
      .catch(() => report("Не удалось найти сообщение."))
  const all = (hearts: boolean) => (e: React.MouseEvent) => {
    e.preventDefault()
    void set(hearts ? "readAllChatReactions" : "readAllChatMentions", {
      chat_id: chat.id,
    }).catch((e) => report(explain(e)))
  }
  const hearts = useLinger(chat.hearts)
  const mentions = useLinger(chat.mentions)
  if (!hearts && !mentions) return null
  return (
    <div className={"ways-up" + (raised ? " raised" : "")}>
      {!!hearts && (
        <button
          className="jump"
          title="К новой реакции. Правая кнопка: просмотреть все"
          aria-label="К новой реакции"
          disabled={!chat.hearts}
          onClick={() => next(true)}
          onContextMenu={all(true)}
        >
          <Icon name="heart" />
          <em>{hearts}</em>
        </button>
      )}
      {!!mentions && (
        <button
          className="jump"
          title="К упоминанию. Правая кнопка: просмотреть все"
          aria-label="К упоминанию"
          disabled={!chat.mentions}
          onClick={() => next(false)}
          onContextMenu={all(false)}
        >
          <Icon name="at" />
          <em>{mentions}</em>
        </button>
      )}
    </div>
  )
}
// The last number stays for a moment while its button fades away.
function useLinger(n = 0) {
  const [shown, setShown] = useState(n)
  useEffect(() => {
    if (n) return setShown(n)
    const timer = setTimeout(() => setShown(0), still() ? 0 : 200)
    return () => clearTimeout(timer)
  }, [n])
  return n || shown
}

function Meta({ m, chat, over }: { m: Message; chat: Dialog; over?: boolean }) {
  const s = useSettings()
  return (
    <span className={"meta" + (over ? " over" : "")}>
      {m.deleted > 0 && (
        <span className="deleted" title={full(m.deleted)}>
          <Icon name="trash" size={14} />
        </span>
      )}
      {m.views > 0 && (
        <span className="views">
          <Icon name="views" size={15} />
          {short(m.views)}
        </span>
      )}
      {m.effect && !m.deleted && <EffectMark m={m} chat={chat.id} />}
      {m.edited && !m.deleted && s.editedMark && <span>{s.editedMark}</span>}
      <time title={full(m.date)}>{time(m.date, s.seconds)}</time>
      {m.out &&
        !m.deleted &&
        // Nobody reads a post for the whole channel, it only shows how it is sent.
        (chat.kind !== "channel" || ["failed", "pending"].includes(m.state)) &&
        (m.state === "failed" ? (
          <span role="alert" title="Не отправлено">
            <Icon name="warn" size={15} />
          </span>
        ) : (
          <Icon
            name={
              m.state === "pending"
                ? "clock"
                : m.id <= chat.read || chat.saved
                  ? "checks"
                  : "check"
            }
            size={15}
          />
        ))}
    </span>
  )
}

// The words under one file of several.
function Caption({
  m,
  chat,
  person,
}: {
  m: Message
  chat: number
  person: (id: number) => void
}) {
  const { said } = useSaid(chat, m)
  return (
    <RichText
      person={person}
      value={
        said?.state === "done"
          ? said
          : { text: m.caption ?? "", entities: m.entities ?? [] }
      }
    />
  )
}
export function Bubble({
  message: m,
  comments,
  album,
  chat,
  first,
  last,
  menu,
  reply,
  person,
  jump,
  call,
  reactions,
  quoted,
  pack,
  report,
}: {
  message: Message
  comments?: Calls["comments"]
  // All parts of a post with several photos or files, the message is one of them.
  album?: Message[]
  chat: Dialog
  first: boolean
  last: boolean
  menu: (spot: Spot) => void
  reply?: () => void
  person: (id: number) => void
  jump: (id: number) => void
  call: (video: boolean) => void
  reactions: boolean
  quoted?: Message
  // Opens the set of a sticker.
  pack?: (key: string) => void
  report?: (text: string) => void
}) {
  const { dimDeleted, seconds, channelFace, emojiLarge } = useSettings()
  const card = useRef<HTMLElement>(null)
  const { said, before } = useSaid(chat.id, m, card)
  const done = said?.state === "done" ? said : undefined
  useBurst(card, m.attachment, m.date, m.out)
  useLayoutEffect(() => {
    const from = before.current
    before.current = undefined
    if (from) reshape(card.current, from)
  }, [done])
  const answered = useQuoted(chat.id, m.reply, quoted)
  const aside = useContext(Aside)
  const quote =
    m.quote ||
    (answered?.text ??
      (answered === null ? "Сообщение удалено" : "Показать сообщение"))
  if (m.sponsor !== null)
    return (
      <article className="bubble ad last" data-mid={m.id} data-ad="">
        <b className="name">Реклама · {m.sender}</b>
        <div dir="auto">{m.text}</div>
        {/^https:\/\//i.test(m.sponsor) && (
          <a
            href={m.sponsor}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              void command({ kind: "sponsor", chat: chat.id, id: m.id }).catch(
                () => {},
              )
            }
          >
            Открыть
          </a>
        )}
      </article>
    )
  if (m.service)
    return (
      <div className="day" data-mid={m.id}>
        {m.sender && chat.kind === "group" ? m.sender + " · " : ""}
        {m.text}
      </div>
    )
  // A single emoji comes as a picture of its own. Whoever wants it small sees the words.
  const a = m.plain && !emojiLarge ? null : m.attachment
  // A channel speaks for itself, also when its owner writes: the posts stand on the left.
  const channel = chat.kind === "channel"
  const post = channel && !aside && comments
    ? (album ?? [m]).filter((part) => part.comments && !part.deleted)
        .reduce<Message | undefined>((best, part) =>
          !best || part.comments!.count > best.comments!.count ? part : best, undefined)
    : undefined
  const info = post?.comments
  const mine = m.out && !channel
  const group = chat.kind === "group" && !m.out
  // The photo of the channel stands beside its name, as that of a person beside the last words.
  const face = channel && channelFace && !chat.thread
  const plain = m.caption ?? m.text
  // Ranges are counted in the original text, so only bare text is tidied up.
  const words =
    m.plain || m.caption ? (
      <RichText
        person={person}
        value={
          done ?? {
            text: m.entities?.length ? plain : clean(plain),
            entities: m.entities ?? [],
          }
        }
      />
    ) : null
  // A text message has an attachment only when it is a single animated emoji.
  const emoji = m.plain && a
  const art = !!a && !m.gift && (isSticker(a) || a.kind === "round")
  const bare = art || !!emoji
  // What has no bubble has no name either, as in Telegram: only the photo and the time.
  const named = !bare && (group || channel) && first && !!m.sender && !(chat.thread && !m.from && m.forward)
  const picture = !!a && ["photo", "video", "gif"].includes(a.kind)
  // The words of files stand right under them.
  const files = !!album && !picture
  const covered = !!a && !words && (picture || art) && !a.lost
  // A gift has no time, like the other events of a chat. Only the bin is left.
  // The time of a call is in its second line.
  const event = !!m.gift || (!!m.call && !words)
  const meta = event ? (
    m.deleted > 0 && (
      <span className={"meta" + (m.gift ? " over" : "")}>
        <span className="deleted" title={full(m.deleted)}>
          <Icon name="trash" size={14} />
        </span>
      </span>
    )
  ) : (
    <Meta m={m} chat={chat} over={covered || !!emoji} />
  )
  // The time lies on the picture itself, whatever stands below it.
  const alone = (art && covered) || !!emoji
  const seen = reactions && m.reactions.length > 0
  const only = !post && picture && !words && !named && !m.forward && !m.reply
  const frame =
    picture && !only ? (frameOf(album ? null : a) as CSSProperties) : undefined
  let body: ReactNode
  if (m.gift)
    body = (
      <Present
        message={m}
        chat={chat.id}
        personal={chat.kind === "user"}
        person={person}
      />
    )
  else if (emoji)
    body = (
      <Media
        key={a.key}
        chat={chat.id}
        id={m.id}
        file={a}
        fallback={<span className="big-emoji">{words}</span>}
        pack={pack}
        deleted={m.deleted > 0}
      />
    )
  else
    body = (
      <>
        {album && (
          <Album
            parts={album}
            chat={chat.id}
            overlay={covered ? meta : undefined}
            words={(m) => (
              <Caption m={m} chat={chat.id} person={person} />
            )}
          />
        )}
        {!album && a && (
          <Media
            key={a.key}
            chat={chat.id}
            id={m.id}
            file={a}
            overlay={covered && picture ? meta : undefined}
            pack={pack}
            deleted={m.deleted > 0}
          />
        )}
        {/* Without an attachment the label is all there is to show. */}
        {files
          ? null
          : (words ??
            (m.todo ? (
              <TodoView
                message={m}
                chat={chat.id}
                still={aside}
                person={person}
              />
            ) : m.poll ? (
              <PollView message={m} chat={chat.id} still={aside} />
            ) : m.call ? (
              <button className="past-call" onClick={() => call(m.call!.video)}>
                <span>
                  <b>
                    {m.call.reason === "missed"
                      ? m.out
                        ? "Без ответа"
                        : "Пропущенный звонок"
                      : m.call.reason === "declined"
                        ? "Отклонённый звонок"
                        : m.out
                          ? "Исходящий звонок"
                          : "Входящий звонок"}
                  </b>
                  <small
                    className={m.call.duration > 0 ? "answered" : "missed"}
                  >
                    <Icon name={m.out ? "arrowout" : "arrowin"} size={15} />
                    <time title={full(m.date)}>{time(m.date, seconds)}</time>
                    {m.call.duration > 0 && ", " + spell(m.call.duration)}
                  </small>
                </span>
                <Shape name={m.call.video ? "video" : "phone"} size={25} />
              </button>
            ) : a ? null : (
              <span className="unsupported">{m.text}</span>
            )))}
      </>
    )
  const bubble = (
    <article
      ref={card}
      data-said={said?.state}
      className={
        "bubble" +
        (mine ? " out" : "") +
        (last ? " last" : "") +
        (bare ? " bare" : "") +
        (emoji ? " lone-emoji" : "") +
        // The time of a post has a line of its own, elsewhere it stands beside the words.
        (channel && !event && !covered && !emoji ? " post" : "") +
        (a &&
        !words &&
        !picture &&
        !art &&
        !m.gift &&
        (!channel || a.kind === "voice")
          ? " compact"
          : "") +
        (m.gift ? " only gifted" : "") +
        (m.call && !words ? " called" : "") +
        (picture ? " framed" : "") +
        (only ? " only" : "") +
        (m.deleted ? " gone" + (dimDeleted ? " faded" : "") : "") +
        (group || face ? " in-group" : "")
      }
      data-mid={m.id}
      style={frame}
      onDragStart={a?.locked ? (e) => e.preventDefault() : undefined}
      onClick={
        a?.kind === "voice" && !words
          ? (e) => {
              // Padding and timestamp are part of a plain voice bubble too.
              const target = e.target as Element
              if (target === e.currentTarget || target.closest(".meta"))
                e.currentTarget.querySelector<HTMLElement>(":scope > .voice")?.click()
            }
          : undefined
      }
      onContextMenu={(e) => {
        if (m.state === "pending") return
        e.preventDefault()
        const selection = window.getSelection()
        const inside =
          selection &&
          e.currentTarget.contains(selection.anchorNode) &&
          e.currentTarget.contains(selection.focusNode)
        menu({
          x: e.clientX,
          y: e.clientY,
          picked: inside ? selection.toString().trim() : "",
          link: (e.target as Element).closest("a")?.href,
          image: !!(e.target as Element).closest(".picture"),
          id: Number(
            (e.target as Element).closest<HTMLElement>("[data-mid]")?.dataset
              .mid,
          ),
        })
      }}
    >
      {group && last && (
        <button
          className="author"
          aria-label={"Профиль: " + m.sender}
          onClick={() => {
            if (m.from) person(m.from)
            else if (m.origin && "chat" in m.origin) person(m.origin.chat)
          }}
        >
          <Avatar chat={{ id: m.from, title: m.sender, avatar: m.avatar }} />
        </button>
      )}
      {face && first && (
        <button
          className="author above"
          aria-label={"Профиль: " + clean(chat.title)}
          onClick={() => person(chat.id)}
        >
          <Avatar chat={chat} />
        </button>
      )}
      {named && (
        <button
          className={
            "name tone" +
            (channel && chat.tone !== undefined
              ? chat.tone
              : Math.abs((channel ? chat.id : m.from) % 7))
          }
          dir="auto"
          onClick={() => (channel ? person(chat.id) : m.from && person(m.from))}
        >
          {clean(m.sender)}
          <Badge who={m} size={17} />
        </button>
      )}
      {m.forward && (
        <button
          className="forwarded"
          disabled={aside}
          onClick={() => {
            const from = m.origin
            if (!from) report?.("Отправитель скрыл свой аккаунт.")
            else if ("user" in from) person(from.user)
            else
              command({ kind: "visit", ...from }).catch((e) =>
                report?.(explain(e)),
              )
          }}
        >
          Переслано от <b dir="auto">{m.forward}</b>
        </button>
      )}
      {m.abroad && (
        <button
          className="quoted"
          disabled={aside}
          style={{
            minWidth: `min(100%, ${Math.min(22, m.abroad.text.length)}ch + 24px)`,
          }}
          onClick={() => {
            const { chat, id } = m.abroad!
            if (!chat) return report?.("Этот чат вам недоступен.")
            command({ kind: "visit", chat, id }).catch((e) =>
              report?.(explain(e)),
            )
          }}
        >
          <b dir="auto">{m.abroad.name || "Другой чат"}</b>
          <span dir="auto" className={m.quote ? "exact" : undefined}>
            {m.abroad.text || "Показать сообщение"}
          </span>
        </button>
      )}
      {m.reply !== 0 && (
        <button
          className="quoted"
          // A long message that is answered does not make a short answer wide.
          style={{ minWidth: `min(100%, ${Math.min(22, quote.length)}ch + 24px)` }}
          onClick={() => jump(m.reply)}
        >
          <Glimpse of={answered} />
          <b dir="auto">
            {answered
              ? answered.out && !channel
                ? "Вы"
                : answered.sender
              : "Ответ"}
          </b>
          <span dir="auto" className={m.quote ? "exact" : undefined}>
            {quote}
          </span>
        </button>
      )}
      {m.link?.above && <LinkCard link={m.link} />}
      {alone ? (
        <div className="held">
          {body}
          {meta}
        </div>
      ) : (
        body
      )}
      {m.link && !m.link.above && <LinkCard link={m.link} />}
      {!alone && !(covered && picture) && (!seen || covered) && meta}
      {seen && (
        <div className="reaction-row">
          {m.reactions.map((r) => (
            <button
              key={r.custom ?? (r.paid ? "star" : r.emoji)}
              aria-pressed={r.chosen}
              // A star is paid for, here it is only seen.
              disabled={r.paid}
              title={
                (r.who?.map((p) => clean(p.title)).join(", ") || "") +
                (r.who?.length ? "\n" : "") +
                (r.chosen ? "Убрать реакцию" : "Добавить реакцию")
              }
              onClick={() =>
                void react(chat.id, m.id, r, r.chosen).catch(() => {})
              }
            >
              {r.paid ? (
                <span className="small-face">
                  <StarIcon size={16} />
                </span>
              ) : (
                <SmallFace of={r} />
              )}
              {!channel && r.who && r.who.length === r.count ? (
                <span className="reacted">
                  {r.who.map((p) => (
                    <Avatar key={p.id} chat={p} />
                  ))}
                </span>
              ) : (
                <span>{r.count}</span>
              )}
            </button>
          ))}
          {/* The time shares the line with them, so a message grows by one line at most. */}
          {!covered && !emoji && meta}
        </div>
      )}
      {info && post && comments && (
        <button className="comment-link" onClick={(event) => comments(post.id, event.currentTarget)}>
          {info.recent.length ? (
            <span className="reacted" aria-hidden="true">
              {info.recent.slice(0, 3).map((person) => <Avatar key={person.id} chat={person} />)}
            </span>
          ) : <Icon name="chat" size={20} />}
          <span>{info.count ? commentCount(info.count) : "Прокомментировать"}</span>
          {info.unread && <i aria-label="Новые комментарии" />}
          <Icon name="right" size={16} />
        </button>
      )}
      {reply && (
        <button
          className="quick-reply"
          title="Ответить"
          aria-label="Ответить"
          onClick={reply}
        >
          <Icon name="reply" size={18} />
        </button>
      )}
    </article>
  )
  if (!m.buttons?.length || m.deleted) return bubble
  // The buttons are as wide as the message above them.
  return (
    <div className={"with-buttons" + (mine ? " out" : "")} style={frame}>
      {bubble}
      <Buttons
        chat={chat.id}
        message={m}
        person={person}
        report={report ?? (() => {})}
      />
    </div>
  )
}
