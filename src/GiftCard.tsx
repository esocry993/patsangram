import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { onLeave } from "./ipc"
import { Avatar } from "./Avatar"
import { Backdrop, type Paint } from "./Backdrop"
import { price } from "./card"
import { Icon } from "./icons"
import { command, explain, set } from "./inbox"
import { Menu, type Item } from "./Menu"
import { still } from "./motion"
import { quietly } from "./native"
import { Sheet, type Point } from "./Picker"
import { StarIcon } from "./Shapes"
import { Stars } from "./Stars"
import { moment, plural } from "./when"

export type Someone = { id: number; name: string; avatar?: number } | null
// What the receiver may do with the gift, as Telegram tells it.
export type Own = {
  id: string
  // The others do not see it.
  hidden: boolean
  // So many stars are given for it, and until when.
  sell: number
  until: number
  drop: boolean
}
// How a gift can go for good.
export type End = "sell" | "drop"
// Opens the window where a gift is chosen for this person.
export const Give = createContext<((who: NonNullable<Someone>) => void) | null>(
  null,
)
// "Restless Jar #21544" is a name and a number, they never stand in one line.
export function named(title: string | null) {
  const [, name, number] = /^(.*?) #(\d+)$/.exec(title ?? "") ?? []
  return name ? { name, number: Number(number) } : { name: title, number: 0 }
}
// What is known about the gift itself.
export type Facts = {
  // Only of a unique gift.
  owner?: Someone
  address?: string
  traits?: { label: string; name: string; rare: string }[]
  name?: string
  issued?: number
  sale?: number
  burned?: boolean
  first?: { from: Someone; to: Someone; date: number; text: string } | null
  // How many of them there may be, and how many are left.
  total: number
  left?: number
}
// What Telegram counts about a unique gift. It is asked for before the card is opened, so
// that all of its lines are there at once.
const counted = new Map<string, Worth>()
const asked = new Map<string, Promise<Worth>>()
onLeave(() => asked.clear())
export function count(name: string | undefined) {
  if (!name) return Promise.reject()
  let work = asked.get(name)
  if (!work) {
    work = quietly<Worth>({ kind: "worth", name })
    work
      .then((w) => counted.set(name, w))
      .catch(() => setTimeout(() => asked.delete(name), 20_000))
    asked.set(name, work)
  }
  return work
}
type Worth = {
  currency: string
  value: number
  average: boolean
  first: number
  stars: number
  last: number
  price: number
}

// The gift that was pressed: where its picture is, and the picture itself.
export type Pressed = {
  x: number
  y: number
  side: number
  art?: HTMLElement
  card: HTMLElement
}
const FIGURE = 148
const picture = (card: HTMLElement) =>
  card.querySelector<HTMLCanvasElement | HTMLVideoElement | HTMLImageElement>(
    ":is(.gift-art, .sticker-art) :is(canvas, video, img)",
  )
function place(card: HTMLElement) {
  const art = picture(card)
  const box = (art ?? card).getBoundingClientRect()
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    side: art ? box.width : FIGURE / 2,
    card,
  }
}
export function pressed(card: HTMLElement): Pressed {
  const art = picture(card)
  const from = place(card)
  if (!art) return from
  const [w, h] =
    art instanceof HTMLVideoElement
      ? [art.videoWidth, art.videoHeight]
      : art instanceof HTMLImageElement
        ? [art.naturalWidth, art.naturalHeight]
        : [art.width, art.height]
  if (!w || !h) return from
  const copy = document.createElement("canvas")
  copy.width = copy.height = FIGURE * 2
  const k = copy.width / Math.max(w, h)
  copy
    .getContext("2d")!
    .drawImage(
      art,
      (copy.width - w * k) / 2,
      (copy.height - h * k) / 2,
      w * k,
      h * k,
    )
  return { ...from, art: copy }
}
// The card grows out of the pressed gift and goes back into it. Its picture stands in the
// middle from the first moment, the moving one replaces it when the card has stopped:
// opening it takes time. This is used beside the window, not in it: the window is shown
// after its content.
function useGrowth(from: Pressed, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [stopped, setStopped] = useState(false)
  const leaving = useRef(false)
  // The way between the gift and the card, the middle of the picture leads.
  function way(there: { x: number; y: number; side: number }) {
    const card = ref.current!.closest("dialog")!
    const box = ref.current!.getBoundingClientRect()
    const whole = card.getBoundingClientRect()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    card.style.transformOrigin = `${x - whole.x}px ${y - whole.y}px`
    const small = `translate(${there.x - x}px, ${there.y - y}px) scale(${there.side / box.width})`
    return [card, small] as const
  }
  useEffect(() => {
    if (from.art) ref.current!.prepend(from.art)
    if (still()) return setStopped(true)
    const [card, small] = way(from)
    const grow = card.animate(
      [
        { opacity: 0, transform: small },
        { opacity: 1, offset: 0.4 },
        { opacity: 1, transform: "none" },
      ],
      { duration: 380, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" },
    )
    grow.onfinish = () => setStopped(true)
    return () => {
      grow.onfinish = null
    }
  }, [])
  function leave() {
    if (leaving.current) return
    // The gift may have been scrolled away or gone meanwhile.
    const there = from.card.isConnected ? place(from.card) : undefined
    const seen =
      there && there.y > 0 && there.y < innerHeight && there.x > 0 && there.side
    if (!there || !seen || still()) return close()
    leaving.current = true
    const [card, small] = way(there)
    card.dataset.gone = ""
    const time = { duration: 300, easing: "cubic-bezier(0.4, 0, 0.3, 1)" }
    card.animate([{ opacity: 1 }, { opacity: 0 }], {
      ...time,
      pseudoElement: "::backdrop",
      fill: "forwards",
    })
    card.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 1, offset: 0.55 },
        { opacity: 0, transform: small },
      ],
      { ...time, fill: "forwards" },
    ).onfinish = close
  }
  useEffect(() => {
    if (!stopped || !from.art) return
    // The still picture goes as soon as the other one is there.
    let frame = 0
    const look = () => {
      const art = ref.current?.querySelector(
        ":is(.gift-art, .sticker-art) :is(canvas, video, img)",
      )
      // A canvas is there at once, but its first picture comes later.
      const there =
        art instanceof HTMLVideoElement
          ? art.readyState > 1
          : art instanceof HTMLImageElement
            ? art.complete
            : !!art?.closest("[data-drawn]")
      // If it never comes, the still picture stays.
      if (!there && performance.now() - since > 10_000) return
      frame = requestAnimationFrame(there ? () => from.art!.remove() : look)
    }
    const since = performance.now()
    look()
    return () => cancelAnimationFrame(frame)
  }, [stopped])
  return [ref, stopped, leave] as const
}

// What is looked at turns a little after the cursor.
export function turn(e: React.PointerEvent, scene: HTMLElement, back = false) {
  if (still()) return
  const box = e.currentTarget.getBoundingClientRect()
  const at = (n: number) =>
    String(back ? 0 : Math.max(-0.5, Math.min(0.5, n - 0.5)))
  scene.style.setProperty("--turn-x", at((e.clientX - box.x) / box.width))
  scene.style.setProperty("--turn-y", at((e.clientY - box.y) / box.height))
}
// What is wanted of the gifts whose change is on its way.
const wishes = new Map<string, boolean>()
onLeave(() => wishes.clear())
// Shows an own gift to the others or hides it. The answer of Telegram is not waited for.
// Presses that come meanwhile go after it one by one, and a refusal puts back what Telegram
// has confirmed last.
export async function expose(own: Own, change: (next: Own) => void) {
  const hidden = !own.hidden
  change({ ...own, hidden })
  const running = wishes.has(own.id)
  wishes.set(own.id, hidden)
  if (running) return
  let told = own.hidden
  try {
    for (let next = hidden; next !== told; next = wishes.get(own.id) ?? told) {
      await set("toggleGiftIsSaved", {
        received_gift_id: own.id,
        is_saved: !next,
      })
      told = next
    }
  } catch (e) {
    change({ ...own, hidden: told })
    throw explain(e)
  } finally {
    wishes.delete(own.id)
  }
}
// So many stars are given for it now: the time for that comes to an end.
export const sale = (own?: Own | null) =>
  own && own.sell > 0 && (!own.until || own.until * 1000 > Date.now())
    ? own.sell
    : 0
// The same in a window that stays open over that moment.
export function useSale(own?: Own | null) {
  const [, again] = useState(0)
  useEffect(() => {
    const left = (own?.until ?? 0) * 1000 - Date.now()
    if (left <= 0 || left > 864e5) return
    const timer = setTimeout(() => again((n) => n + 1), left + 50)
    return () => clearTimeout(timer)
  }, [own?.until])
  return sale(own)
}
export const showing = (hidden: boolean, channel: boolean) =>
  hidden
    ? channel
      ? "Показать на странице"
      : "Показать в профиле"
    : channel
      ? "Скрыть со страницы"
      : "Скрыть из профиля"
const some = (n: number) => plural(n, "звезда", "звезды", "звёзд")

// The question before a gift goes for good. Only its button sends anything.
export function Part({
  own,
  end,
  channel,
  done,
  close,
}: {
  own: Own
  end: End
  channel: boolean
  done: () => void
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState("")
  const sell = end === "sell"
  const price = useSale(own)
  const late = sell && !price
  const left = Math.floor((own.until * 1000 - Date.now()) / 864e5)
  const [born] = useState(() => performance.now())
  function go() {
    // Asked about something that cannot be undone, nobody has read it so soon.
    if (late || performance.now() - born < 450) return
    setBusy(true)
    setIssue("")
    command(
      sell
        ? { kind: "sellGift", id: own.id, stars: own.sell }
        : { kind: "dropGift", id: own.id },
    )
      .then(done)
      .catch((e) => {
        setIssue(explain(e))
        setBusy(false)
      })
  }
  return (
    <Sheet
      title={sell ? "Обменять на звёзды?" : "Удалить подарок?"}
      busy={busy}
      close={close}
      kind="light gift-part"
    >
      {sell && (
        <p className="gift-gain">
          <StarIcon size={34} />
          <b>+{own.sell.toLocaleString("ru")}</b>
        </p>
      )}
      <p>
        {sell
          ? `Подарок исчезнет навсегда, вернуть его будет нельзя. ${channel ? "Звёзды придут на баланс канала." : "Звёзды сразу придут на ваш баланс."}`
          : "Подарок исчезнет навсегда, вернуть его будет нельзя."}
      </p>
      {late ? (
        <p role="alert">Срок обмена этого подарка истёк.</p>
      ) : (
        sell &&
        own.until > 0 && (
          <p className="gift-note">
            {left > 0
              ? `Обмен доступен ещё ${plural(left, "день", "дня", "дней")}.`
              : `Обменять можно только до: ${moment(own.until)}.`}
          </p>
        )
      )}
      {!sell && price > 0 && (
        <p className="gift-note">
          Звёзды за удаление не начисляются. Этот подарок ещё можно обменять на{" "}
          {some(price)}.
        </p>
      )}
      {issue && <p role="alert">{issue}</p>}
      <div className="buttons">
        <button disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          className={sell ? "primary" : "danger"}
          disabled={busy || late}
          onClick={go}
        >
          {busy ? "Подождите…" : sell ? "Обменять" : "Удалить"}
        </button>
      </div>
    </Sheet>
  )
}

const waiting = <i className="waiting" aria-label="Загрузка" />
// Everything about one gift, as it is known to Telegram.
export function GiftCard({
  title,
  art,
  paint,
  stars,
  date,
  from,
  owner,
  hidden,
  text,
  refunded,
  facts,
  own,
  channel = false,
  change,
  gone,
  pressed: from_,
  person,
  close,
}: {
  title: string | null
  art: ReactNode
  paint: Paint | null
  stars: number
  date: number
  from: Someone
  owner: Someone
  // Only the receiver sees who gave it.
  hidden?: boolean
  text: string
  refunded?: boolean
  facts: Facts
  // Of an own gift, or of a gift of an own channel.
  own?: Own | null
  channel?: boolean
  change?: (next: Own) => void
  // It was sold or deleted, and this card has closed after that.
  gone?: (end: End) => void
  pressed: Pressed
  person: (id: number) => void
  close: () => void
}) {
  // Not known yet, or not to be known at all.
  const [worth, setWorth] = useState<Worth | null | undefined>(
    counted.get(facts.name ?? ""),
  )
  const ended = useRef<End>(undefined)
  const [figure, stopped, leave] = useGrowth(from_, () => {
    close()
    if (ended.current) gone?.(ended.current)
  })
  const stage = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<Point>()
  const [asking, setAsking] = useState<End>()
  const [issue, setIssue] = useState("")
  const give = use(Give)
  const price_ = useSale(own)
  useEffect(() => {
    if (!facts.name || worth) return
    let live = true
    count(facts.name)
      .then((w) => live && setWorth(w))
      .catch(() => live && setWorth(null))
    return () => {
      live = false
    }
  }, [facts.name])
  const who = (p: Someone, face = false) => {
    if (!p) return null
    const all = (
      <>
        {face && (
          <Avatar chat={{ id: p.id, title: p.name, avatar: p.avatar ?? 0 }} />
        )}
        <span>{p.name}</span>
      </>
    )
    return p.id ? (
      <button className="link who" dir="auto" onClick={() => person(p.id)}>
        {all}
      </button>
    ) : (
      <span className="who" dir="auto">
        {all}
      </span>
    )
  }
  const number = (n: number) => n.toLocaleString("ru")
  const unique = !!facts.name
  const known = named(title)
  const first = facts.first
  const keeper = facts.owner ?? owner
  const rows: [string, ReactNode][] = [
    ["Владелец", unique && (who(keeper, true) || facts.address)],
    [
      "От кого",
      from ? (
        <>
          {who(from, true)}
          {own && give && from.id > 0 && from.id !== keeper?.id && (
            <button className="gift-pill" onClick={() => give(from)}>
              подарить
            </button>
          )}
        </>
      ) : (
        !unique && (
          <span className="who">
            <i className="gift-nobody">
              <Icon name="hidden" size={14} />
            </i>
            Имя скрыто
          </span>
        )
      ),
    ],
    [unique ? "Получен" : "Подарен", date > 0 && moment(date)],
    [
      "Цена",
      stars > 0 && (
        <>
          <Stars n={stars} />
          {price_ > 0 && (
            <button className="gift-pill" onClick={() => setAsking("sell")}>
              обменять на {number(price_)}
            </button>
          )}
        </>
      ),
    ],
    ...(facts.traits ?? []).map((t): [string, ReactNode] => [
      t.label,
      <>
        <span dir="auto">{t.name}</span>
        {t.rare && <small className="rare">{t.rare}</small>}
      </>,
    ]),
    [
      "Выпущено",
      facts.issued
        ? number(facts.issued) +
          (facts.total ? ` из ${number(facts.total)}` : "")
        : 0,
    ],
    [
      "Осталось",
      !unique &&
        facts.total > 0 &&
        `${number(facts.left ?? 0)} из ${number(facts.total)}`,
    ],
    ["Продаётся", !!facts.sale && <Stars n={facts.sale} />],
  ]
  if (unique && worth !== null)
    rows.push(
      [
        "Куплен",
        !worth
          ? waiting
          : worth.first > 0 && (
              <>
                {moment(worth.first)}
                {worth.stars > 0 && <Stars n={worth.stars} />}
              </>
            ),
      ],
      [
        "Оценка",
        !worth
          ? waiting
          : worth.value > 0 &&
            (worth.average ? "≈ " : "") + price(worth.value, worth.currency),
      ],
    )
  const resold =
    worth &&
    worth.last > 0 &&
    moment(worth.last) +
      (worth.price > 0 ? ` за ${price(worth.price, worth.currency)}` : "")
  // Rare, and the only line that may come later than the others.
  const [early] = useState(!!resold)
  if (resold && early) rows.push(["Перепродан", resold])
  const table = (list: [string, ReactNode][]) => (
    <dl className="traits">
      {list.map(
        ([label, value]) =>
          !!value && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  )
  const items: Item[] = [
    unique && {
      icon: "link",
      label: "Скопировать ссылку",
      run: () => {
        navigator.clipboard
          .writeText("https://t.me/nft/" + facts.name)
          .catch(() => setIssue("Не удалось скопировать ссылку."))
      },
    },
    own?.drop && {
      icon: "trash",
      label: "Удалить подарок",
      danger: true,
      run: () => setAsking("drop"),
    },
  ]
  const subtitle = unique
    ? known.number > 0 && `Коллекционный № ${number(known.number)}`
    : price_ > 0
      ? "Оставьте его на память или обменяйте на звёзды"
      : facts.total > 0 && `Лимитированный, всего ${number(facts.total)}`
  return (
    <Sheet
      title={known.name || "Подарок"}
      busy={false}
      close={leave}
      cover={{ edge: paint?.edge, ink: paint ? "#fff" : undefined }}
      kind={"light card gift-card grown" + (paint ? " painted" : "")}
      tools={
        items.some(Boolean) && (
          <button
            className="flat gift-more"
            aria-label="Ещё"
            title="Ещё"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setMenu({ x: box.right - 250, y: box.bottom + 6 })
            }}
          >
            <Icon name="dots" size={18} />
          </button>
        )
      }
    >
      <div
        className="gift-stage"
        ref={stage}
        onPointerMove={(e) => turn(e, stage.current!)}
        onPointerLeave={(e) => turn(e, stage.current!, true)}
      >
        {paint ? (
          <Backdrop paint={paint} unit={74} middle={112} />
        ) : (
          <i className="gift-light" />
        )}
        <div className="gift-figure" ref={figure}>
          {stopped && art}
        </div>
        <h3 dir="auto">
          {known.name || (own ? "Полученный подарок" : "Подарок")}
        </h3>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="gift-about">
        <div className="gift-table">
          {table(rows)}
          {unique && !early && (
            <div className="late" data-on={(!!resold && stopped) || undefined}>
              <div>{table([["Перепродан", resold]])}</div>
            </div>
          )}
          {text && (
            <p className="gift-words" dir="auto">
              {text}
            </p>
          )}
        </div>
        {first && (first.from || first.to) && (
          <p className="gift-first">
            Впервые подарен {moment(first.date)}
            {first.from && <> · от {who(first.from)}</>}
            {first.to && <> · для {who(first.to)}</>}
            {first.text && <span dir="auto">«{first.text}»</span>}
          </p>
        )}
        {hidden && !own?.hidden && (
          <p className="gift-first">
            Имя дарителя и пожелание видны только вам.
          </p>
        )}
        {refunded && <p className="gift-first">Подарок возвращён.</p>}
        {issue && !(own && change) && <p role="alert">{issue}</p>}
        {own && change && (
          <div className="gift-own">
            {issue && <p role="alert">{issue}</p>}
            <p>
              {own.hidden
                ? channel
                  ? "Подарок скрыт, его видят только администраторы."
                  : "Подарок скрыт, его видите только вы."
                : channel
                  ? "Подарок виден всем на странице канала."
                  : "Подарок виден всем в вашем профиле."}
            </p>
            <button
              className={own.hidden ? "primary wide" : "wide"}
              onClick={() => {
                setIssue("")
                expose(own, change).catch(setIssue)
              }}
            >
              {showing(own.hidden, channel)}
            </button>
          </div>
        )}
      </div>
      {menu && (
        <Menu
          title="Подарок"
          at={menu}
          items={items}
          close={() => setMenu(undefined)}
        />
      )}
      {asking && own && (
        <Part
          own={own}
          end={asking}
          channel={channel}
          close={() => setAsking(undefined)}
          done={() => {
            ended.current = asking
            setAsking(undefined)
            leave()
          }}
        />
      )}
    </Sheet>
  )
}
