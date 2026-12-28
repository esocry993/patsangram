import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"
import {
  command,
  explain,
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
import { Face, quick, react, same } from "./Reactions"
import { Aside, arrived, isSticker, Media } from "./Media"
import { Avatar } from "./Avatar"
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
import { still } from "./motion"
import { NextUp } from "./NextUp"
import { phone, useAnswerPull } from "./phone"
import { inspect } from "./native"
import { clean, settings, useSettings } from "./settings"
import { Shape, StarIcon } from "./Shapes"
import { day, daysAgo, full, spell, time } from "./when"

// The last wish that was fulfilled: the list that is opened for it must not repeat it.
let sought = 0
// The list of the chat that was just left. It stays over the next one until that is drawn,
// so that between two chats there are never bare wallpapers.
let leftover:
  | {
      node: HTMLElement
      home: Element | null
      tops: [HTMLElement, number][]
      time: number
    }
  | undefined
let leftoverTimer = 0
onLeave(() => {
  sought = 0
  leftover = undefined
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
function useCover(
  box: React.RefObject<HTMLDivElement | null>,
  drawn: boolean,
  waiting: boolean,
) {
  const cover = useRef<HTMLElement>(undefined)
  useLayoutEffect(() => {
    const own = box.current!
    const area = own.querySelector<HTMLElement>(":scope > .scroll-area")
    const old = leftover
    leftover = undefined
    const home = own.closest(".conversation")
    // On the phone another chat is another page, and this list goes away with its own.
    if (old?.home === home && performance.now() - old.time < 400 && !still()) {
      old.node.classList.add("cover")
      old.node.inert = true
      old.node.ariaHidden = "true"
      own.append(old.node)
      old.tops.forEach(([el, top]) => (el.scrollTop = top))
      cover.current = old.node
      // The new list does not fade in by itself, the old one fades away over it.
      own.dataset.handed = ""
    }
    return () => {
      if (!area || still()) return
      // Taken out of the page, an element forgets how far it was scrolled.
      const tops = [
        ...area.querySelectorAll<HTMLElement>("[data-virtuoso-scroller]"),
      ].map((el) => [el, el.scrollTop] as [HTMLElement, number])
      leftover?.node.remove()
      leftover = { node: area, home, tops, time: performance.now() }
      clearTimeout(leftoverTimer)
      // Nobody took it: the next chat did not open.
      leftoverTimer = window.setTimeout(() => (leftover = undefined), 400)
    }
  }, [])
  useEffect(() => () => cover.current?.remove(), [])
  // The next list is drawn, or nothing is known of it yet: the old one fades away.
  const done = drawn || waiting
  useEffect(() => {
    const node = cover.current
    if (!node || !done) return
    const area = box.current!.querySelector(":scope > .scroll-area:not(.cover)")
    // The list tells of its first line while it only tries it on. Then it is empty until
    // it knows its place, on a busy computer for several frames.
    const filled = () => {
      const lines = area?.querySelectorAll("[data-index]") ?? []
      const { top = 0, bottom = 0 } = area?.getBoundingClientRect() ?? {}
      return [...lines].some((line) => {
        const at = line.getBoundingClientRect()
        return at.height > 0 && at.bottom > top && at.top < bottom
      })
    }
    const leave = () => {
      if (still()) return node.remove()
      node.classList.add("gone")
      // What ends inside of it, such as a button under the pointer, does not count.
      node.addEventListener("transitionend", (e) => {
        if (e.target === node) node.remove()
      })
      setTimeout(() => node.remove(), 400)
    }
    const from = performance.now()
    let good = 0
    const look = () => {
      good =
        waiting || filled() || performance.now() - from > 500 ? good + 1 : 0
      // One more frame: the first place of a list that has just been drawn is not exact.
      if (good > 1) leave()
      else frame = requestAnimationFrame(look)
    }
    let frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [done])
}
// The list goes on under the message line, and on glass under the head of the chat.
const ends = {
  Header: () => <div className="entry start" />,
  Footer: () => <div className="entry end" />,
}
// Tells the styles how high the parts above and below the list are.
// Returns what brings the end of the chat back into sight, if it was there.
function useEdges(ref: React.RefObject<HTMLDivElement | null>, end: boolean) {
  const keep = useRef(() => {})
  const ending = useRef(end)
  ending.current = end
  useLayoutEffect(() => {
    const list = ref.current!
    const chat = list.parentElement!
    const measure = () => {
      let high = 0
      let low = 0
      for (const part of chat.children) {
        if (part === list || part.classList.contains("walls")) continue
        const { offsetHeight } = part as HTMLElement
        if (part.compareDocumentPosition(list) & 4) high += offsetHeight
        else low += offsetHeight
      }
      chat.style.setProperty("--high", high + "px")
      chat.style.setProperty("--low", low + "px")
      // The last message stays above a line that has grown.
      keep.current()
    }
    // The list, while its end is seen. A line that grows makes it shorter without a scroll.
    // Nothing has scrolled yet: a message that comes while the chat is being opened would
    // leave the list at its top.
    let down: HTMLElement | undefined | null = null
    keep.current = () => {
      const at =
        down === null && ending.current
          ? document.querySelector(LIST + " [data-virtuoso-scroller]")
          : down
      if (at) at.scrollTop = at.scrollHeight
    }
    const scrolled = (e: Event) => {
      const box = e.target as HTMLElement
      // The list of the chat before may still lie over this one.
      if (box.dataset.virtuosoScroller && !box.closest(".cover"))
        down =
          box.scrollHeight - box.scrollTop - box.clientHeight < 40
            ? box
            : undefined
    }
    list.addEventListener("scroll", scrolled, { capture: true, passive: true })
    const sizes = new ResizeObserver(measure)
    const follow = () => {
      sizes.disconnect()
      // The list itself: a smaller window, or the keyboard of a phone.
      sizes.observe(list)
      for (const part of chat.children)
        if (part !== list && !part.classList.contains("walls"))
          sizes.observe(part)
      measure()
    }
    const parts = new MutationObserver(follow)
    parts.observe(chat, { childList: true })
    follow()
    // Rows are measured only when they are drawn, so the first place is not exact.
    const later = [150, 600].map((ms) => setTimeout(() => keep.current(), ms))
    return () => {
      later.forEach(clearTimeout)
      list.removeEventListener("scroll", scrolled, true)
      sizes.disconnect()
      parts.disconnect()
    }
  }, [])
  return keep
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

const LIST = "#timeline > .scroll-area:not(.cover)"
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
    fresh: (id: number) => Date.now() - (fresh.current.get(id) ?? 0) < 400,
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
            duration: 320,
            easing: "cubic-bezier(0.22, 0.9, 0.28, 1)",
            composite: "add",
          },
        )
    },
  }
}

type Calls = {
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
        if (!(e.target as Element).closest("button, a, .rich, .day"))
          calls.twice(m.id)
      }}
    >
      {divider ? <div className="day">{day(m.date)}</div> : null}
      {picked !== undefined && !m.service && m.sponsor === null && (
        <i className="tick" />
      )}
      <Bubble
        message={m}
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

export function Timeline({
  data,
  chat,
  older,
  newer,
  reply,
  edit,
  person,
  jump,
  call,
  report,
  picks,
  pick,
  seek,
  open,
}: {
  open: (id: number) => void
  data: View
  chat: Dialog
  older: () => void
  newer: () => void
  reply: (id: number, quote?: Quote) => void
  edit: (m: Message) => void
  person: (id: number) => void
  jump: (id: number) => void
  call: (video: boolean) => void
  report: (text: string) => void
  // The chosen messages, while some are being chosen.
  picks?: Set<number>
  pick: (ids: number[], on: boolean) => void
  // A message to show, asked for from outside.
  seek?: { id: number; time: number }
}) {
  useReadReceipts(chat.id)
  const ref = useRef<VirtuosoHandle>(null)
  const area = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(false)
  useCover(area, drawn, !data.messages.length)
  // Nothing was known of the chat when it was opened.
  const [awaited] = useState(!data.messages.length)
  const { reactions } = useSettings()
  const [bottom, setBottom] = useState(true)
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
  const keep = useEdges(area, !data.anchor && !data.newer)
  useEffect(() => arrived(chat.id, data.messages, report), [data])
  const arrivals = useArrivals(data.messages, bottom && !data.newer)
  // What is already loaded is reached by scrolling, the rest is opened anew.
  const [lit, setLit] = useState(0)
  function show(id: number) {
    const at = find(id)
    if (at < 0) return jump(id)
    ref.current?.scrollToIndex({
      index: at,
      align: "center",
      behavior: still() ? "auto" : "smooth",
    })
    setLit(id)
  }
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
  // The lines get functions that never change, the newest ones stand behind them.
  const latest = {
    reply: (id: number) => reply(id),
    twice: (id: number) => {
      const m = byId.get(id)
      if (!m) return
      const s = settings()
      if (s.double === "reply" || !s.quickOn || !reactions)
        return answerable(chat, m) && reply(id)
      if (m.deleted || m.state !== "sent") return
      const e = quick(s)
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
      const good = (m: Message) => !m.service && m.state !== "pending"
      pick(
        all.flatMap((r) => r.filter(good).map((m) => m.id)),
        on,
      )
    },
  }
  const now = useRef(latest)
  now.current = latest
  const calls = useMemo<Calls>(
    () => ({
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
  useAnswerPull(area, (id) => {
    const m = byId.get(id)
    return m && answerable(chat, m) ? () => reply(id) : undefined
  })
  const today = new Date().toDateString()
  const onward = () => {
    if (data.newer && !data.leading && !data.fetching) newer()
  }
  return (
    <div
      className="history"
      id="timeline"
      ref={area}
      data-picking={picks ? "" : undefined}
    >
      {target && action && (
        <Actions
          key={action.id}
          chat={chat}
          message={target}
          dialogs={data.dialogs}
          spot={action.spot}
          reactions={reactions}
          reply={answerable(chat, target) ? () => reply(target.id) : undefined}
          quote={
            answerable(chat, target)
              ? (part) => reply(target.id, quoteOf(target, part))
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
                  command({ kind: "sticker", chat: chat.id, file }).then(() => {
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
          Не удалось загрузить. Повторить
        </button>
      )}
      <div className={"scroll-area" + (awaited ? " awaited" : "")}>
        {data.anchor > 0 && !data.fetching && anchor < 0 && !data.problem && (
          <small className="pill">Сообщение больше недоступно</small>
        )}
        {rows.length && (data.messages.length || !data.fetching) ? (
          <Virtuoso
            ref={ref}
            data={rows}
            firstItemIndex={data.first}
            computeItemKey={(_, [m]) =>
              m.sponsor === null ? "m" + arrivals.key(m.id) : "ad" + m.id
            }
            initialTopMostItemIndex={
              anchor < 0
                ? { index: "LAST", align: "end" }
                : { index: anchor, align: "center" }
            }
            alignToBottom
            increaseViewportBy={{ top: 600, bottom: 200 }}
            itemsRendered={(items) => {
              if (items.length && !drawn) setDrawn(true)
            }}
            startReached={() => {
              if (data.older && !data.fetching && !data.problem) older()
            }}
            endReached={onward}
            // The next pages of an old part are read on, not jumped over.
            followOutput={(atBottom) =>
              atBottom && !data.newer ? "auto" : false
            }
            atBottomStateChange={(at) => {
              setBottom(at)
              if (at) onward()
            }}
            atBottomThreshold={40}
            // A picture or an answer that has just come makes the last rows higher.
            totalListHeightChanged={() => {
              keep.current()
              arrivals.slide()
            }}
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
                  reactions={reactions}
                  quoted={m.reply ? byId.get(m.reply) : undefined}
                  calls={calls}
                  today={today}
                />
              )
            }}
          />
        ) : !data.fetching && !data.problem ? (
          <div className="pill empty-chat">
            {chat.saved
              ? "Здесь можно хранить заметки и пересланное"
              : "Сообщений пока нет"}
          </div>
        ) : !data.problem ? (
          // The chat comes from the network: quiet outlines of messages until then.
          <div className="ghosts" aria-hidden>
            {GHOSTS.map(([out, width, high], i) => (
              <i
                key={i}
                className={out ? "out" : undefined}
                style={{ width: width + "%", height: high }}
              />
            ))}
          </div>
        ) : null}
      </div>
      <NextUp
        box={area}
        chat={chat}
        dialogs={data.dialogs}
        ready={!data.newer && !picks}
        open={open}
      />
      {(!!chat.mentions || !!chat.hearts) && (
        <Unseen
          chat={chat}
          raised={!bottom || data.newer}
          show={(id) => show(id)}
          report={report}
        />
      )}
      {(!bottom || data.newer) && (
        <button
          className="jump"
          title="К последнему сообщению"
          onClick={() =>
            data.newer
              ? jump(0)
              : ref.current?.scrollToIndex({ index: "LAST", align: "end" })
          }
        >
          <Icon name="down" />
          {chat.unread > 0 && <em>{chat.unread}</em>}
        </button>
      )}
    </div>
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
  const next = (hearts: boolean) =>
    void inspect<number>({ kind: "unseen", chat: chat.id, hearts })
      .then((id) => id && show(id))
      .catch(() => report("Не удалось найти сообщение."))
  const all = (hearts: boolean) => (e: React.MouseEvent) => {
    e.preventDefault()
    void set(hearts ? "readAllChatReactions" : "readAllChatMentions", {
      chat_id: chat.id,
    }).catch((e) => report(explain(e)))
  }
  return (
    <div className={"unseen" + (raised ? " raised" : "")}>
      {!!chat.hearts && (
        <button
          className="jump"
          title="К новой реакции. Правая кнопка: просмотреть все"
          aria-label="К новой реакции"
          onClick={() => next(true)}
          onContextMenu={all(true)}
        >
          <Icon name="heart" />
          <em>{chat.hearts}</em>
        </button>
      )}
      {!!chat.mentions && (
        <button
          className="jump"
          title="К упоминанию. Правая кнопка: просмотреть все"
          aria-label="К упоминанию"
          onClick={() => next(false)}
          onContextMenu={all(false)}
        >
          <Icon name="at" />
          <em>{chat.mentions}</em>
        </button>
      )}
    </div>
  )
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

export function Bubble({
  message: m,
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
  const { dimDeleted, seconds } = useSettings()
  const answered = useQuoted(chat.id, m.reply, quoted)
  const aside = useContext(Aside)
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
  const a = m.attachment
  // A channel speaks for itself, also when its owner writes: the posts stand on the left.
  const channel = chat.kind === "channel"
  const mine = m.out && !channel
  const group = chat.kind === "group" && !m.out
  const named = (group || channel) && first && !!m.sender
  const plain = m.caption ?? m.text
  // Ranges are counted in the original text, so only bare text is tidied up.
  const words =
    m.plain || m.caption ? (
      <RichText
        person={person}
        value={{
          text: m.entities?.length ? plain : clean(plain),
          entities: m.entities ?? [],
        }}
      />
    ) : null
  // A text message has an attachment only when it is a single animated emoji.
  const emoji = m.plain && a
  const bare = !!a && !m.gift && (isSticker(a) || a.kind === "round")
  const picture = !!a && ["photo", "video", "gif"].includes(a.kind)
  // The words of files stand right under them.
  const files = !!album && !picture
  const covered = !!a && !words && (picture || bare) && !a.lost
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
  const seen = reactions && m.reactions.length > 0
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
              <RichText
                person={person}
                value={{ text: m.caption ?? "", entities: m.entities ?? [] }}
              />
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
          />
        )}
        {/* Without an attachment the label is all there is to show. */}
        {files
          ? null
          : (words ??
            (m.poll ? (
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
      className={
        "bubble" +
        (mine ? " out" : "") +
        (last ? " last" : "") +
        (bare || emoji ? " bare" : "") +
        (a && !words && !picture && !bare && !m.gift ? " compact" : "") +
        (m.gift ? " only gifted" : "") +
        (m.call && !words ? " called" : "") +
        (picture ? " framed" : "") +
        (picture && !words && !named && !m.forward && !m.reply ? " only" : "") +
        (m.deleted ? " gone" + (dimDeleted ? " faded" : "") : "") +
        (group ? " in-group" : "")
      }
      data-mid={m.id}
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
          onClick={() => m.from && person(m.from)}
        >
          <Avatar chat={{ id: m.from, title: m.sender, avatar: m.avatar }} />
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
      {m.reply !== 0 && (
        <button className="quoted" onClick={() => jump(m.reply)}>
          <b dir="auto">
            {answered
              ? answered.out && !channel
                ? "Вы"
                : answered.sender
              : "Ответ"}
          </b>
          <span dir="auto" className={m.quote ? "exact" : undefined}>
            {m.quote ||
              (answered?.text ??
                (answered === null
                  ? "Сообщение удалено"
                  : "Показать сообщение"))}
          </span>
        </button>
      )}
      {m.link?.above && <LinkCard link={m.link} />}
      {body}
      {m.link && !m.link.above && <LinkCard link={m.link} />}
      {!(covered && picture) && (!seen || covered || !!emoji) && meta}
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
              {r.paid ? <StarIcon size={16} /> : <Face of={r} />}{" "}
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
    <div className={"with-buttons" + (mine ? " out" : "")}>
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
