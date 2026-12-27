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
  useReadReceipts,
  type Dialog,
  type Message,
  type View,
} from "./inbox"
import { Actions, type Spot } from "./Actions"
import { Face, quick, react, same } from "./Reactions"
import { Aside, arrived, isSticker, Media } from "./Media"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Buttons } from "./BotKeys"
import { Present } from "./Gifts"
import { PackSheet } from "./PackSheet"
import { PollView } from "./Polls"
import { Icon } from "./icons"
import { RichText } from "./RichText"
import { still } from "./motion"
import { phone, useAnswerPull } from "./phone"
import { clean, settings, useSettings } from "./settings"
import { Shape, StarIcon } from "./Shapes"
import { day, daysAgo, full, spell, time } from "./when"

// The last wish that was fulfilled: the list that is opened for it must not repeat it.
let sought = 0
// The list goes on under the message line, and on glass under the head of the chat.
const ends = {
  Header: () => <div className="entry start" />,
  Footer: () => <div className="entry end" />,
}
// Tells the styles how high the parts above and below the list are.
// Returns what brings the end of the chat back into sight, if it was there.
function useEdges(ref: React.RefObject<HTMLDivElement | null>) {
  const keep = useRef(() => {})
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
    let down: HTMLElement | undefined
    keep.current = () => {
      if (down) down.scrollTop = down.scrollHeight
    }
    const scrolled = (e: Event) => {
      const box = e.target as HTMLElement
      if (box.dataset.virtuosoScroller)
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
          const place = document.querySelector(`#timeline [data-mid="${last}"]`)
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
      const place = document.querySelector(`#timeline [data-mid="${from.id}"]`)
      const list = document.querySelector(
        '#timeline [data-testid="virtuoso-item-list"]',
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
}
// One line of a chat. It is drawn again only when it or its neighbours change,
// not with every step of scrolling and not when somebody else goes online.
const Entry = memo(function Entry({
  message: m,
  prev,
  next,
  chat,
  matched,
  fresh,
  reactions,
  quoted,
  calls,
}: {
  message: Message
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
  const divider = m.date && (!prev || daysAgo(prev.date) !== daysAgo(m.date))
  const can = answerable(chat, m)
  return (
    <div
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
      <Bubble
        message={m}
        chat={chat}
        first={!near(prev, m)}
        last={!near(m, next)}
        menu={(spot) => calls.menu(m.id, spot)}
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
  seek,
}: {
  data: View
  chat: Dialog
  older: () => void
  newer: () => void
  reply: (id: number) => void
  edit: (m: Message) => void
  person: (id: number) => void
  jump: (id: number) => void
  call: (video: boolean) => void
  report: (text: string) => void
  // A message to show, asked for from outside.
  seek?: { id: number; time: number }
}) {
  useReadReceipts(chat.id)
  const ref = useRef<VirtuosoHandle>(null)
  const { reactions } = useSettings()
  const [bottom, setBottom] = useState(true)
  const [action, setAction] = useState<{ id: number; spot: Spot }>()
  const [pack, setPack] = useState<{ key: string }>()
  const target = data.messages.find((m) => m.id === action?.id)
  const rows = useMemo(
    () => data.messages.concat(data.ads),
    [data.messages, data.ads],
  )
  const byId = useMemo(
    () => new Map(data.messages.map((m) => [m.id, m])),
    [data.messages],
  )
  const anchor = data.anchor
    ? data.messages.findIndex((m) => m.id === data.anchor)
    : -1
  useEffect(() => arrived(chat.id, data.messages, report), [data])
  const arrivals = useArrivals(data.messages, bottom && !data.newer)
  // What is already loaded is reached by scrolling, the rest is opened anew.
  const [lit, setLit] = useState(0)
  function show(id: number) {
    const at = data.messages.findIndex((m) => m.id === id)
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
  // The lines get functions that never change, the newest ones stand behind them.
  const latest = {
    reply,
    twice: (id: number) => {
      const m = byId.get(id)
      if (!m) return
      if (settings().double === "reply" || !reactions)
        return answerable(chat, m) && reply(id)
      if (m.deleted || m.state !== "sent") return
      const e = quick(settings())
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
    }),
    [],
  )
  const area = useRef<HTMLDivElement>(null)
  const keep = useEdges(area)
  useAnswerPull(area, (id) => {
    const m = byId.get(id)
    return m && answerable(chat, m) ? () => reply(id) : undefined
  })
  const today = new Date().toDateString()
  const onward = () => {
    if (data.newer && !data.leading && !data.fetching) newer()
  }
  return (
    <div className="history" id="timeline" ref={area}>
      {target && action && (
        <Actions
          key={action.id}
          chat={chat}
          message={target}
          dialogs={data.dialogs}
          spot={action.spot}
          reactions={reactions}
          reply={answerable(chat, target) ? () => reply(target.id) : undefined}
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
      <div className="scroll-area">
        {data.anchor > 0 && !data.fetching && anchor < 0 && !data.problem && (
          <small className="pill">Сообщение больше недоступно</small>
        )}
        {rows.length && (data.messages.length || !data.fetching) ? (
          <Virtuoso
            ref={ref}
            data={rows}
            firstItemIndex={data.first}
            computeItemKey={(_, m) =>
              m.sponsor === null ? "m" + arrivals.key(m.id) : "ad" + m.id
            }
            initialTopMostItemIndex={
              anchor < 0
                ? { index: "LAST", align: "end" }
                : { index: anchor, align: "center" }
            }
            alignToBottom
            increaseViewportBy={{ top: 600, bottom: 200 }}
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
            itemContent={(index, m) => {
              const at = index - data.first
              return (
                <Entry
                  message={m}
                  prev={rows[at - 1]}
                  next={rows[at + 1]}
                  chat={chat}
                  matched={m.id === (lit || data.anchor)}
                  fresh={arrivals.fresh(m.id)}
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
        ) : null}
      </div>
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
        {a && (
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
        {words ??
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
                <small className={m.call.duration > 0 ? "answered" : "missed"}>
                  <Icon name={m.out ? "arrowout" : "arrowin"} size={15} />
                  <time title={full(m.date)}>{time(m.date, seconds)}</time>
                  {m.call.duration > 0 && ", " + spell(m.call.duration)}
                </small>
              </span>
              <Shape name={m.call.video ? "video" : "phone"} size={25} />
            </button>
          ) : a ? null : (
            <span className="unsupported">{m.text}</span>
          ))}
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
          className={"name tone" + Math.abs((channel ? chat.id : m.from) % 7)}
          dir="auto"
          onClick={() => (channel ? person(chat.id) : m.from && person(m.from))}
        >
          {clean(m.sender)}
          <Badge who={m} size={17} />
        </button>
      )}
      {m.forward && (
        <div className="forwarded">
          Переслано от <b dir="auto">{m.forward}</b>
        </div>
      )}
      {m.reply !== 0 && (
        <button className="quoted" onClick={() => jump(m.reply)}>
          <b dir="auto">
            {quoted ? (quoted.out && !channel ? "Вы" : quoted.sender) : "Ответ"}
          </b>
          <span dir="auto">{quoted?.text ?? "Показать сообщение"}</span>
        </button>
      )}
      {body}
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
