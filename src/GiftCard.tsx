import { useEffect, useRef, useState, type ReactNode } from "react"
import { onLeave } from "./ipc"
import { Avatar } from "./Avatar"
import { Backdrop, type Paint } from "./Backdrop"
import { price } from "./card"
import { still } from "./motion"
import { quietly } from "./native"
import { phone } from "./phone"
import { Sheet } from "./Picker"
import { Stars } from "./Stars"
import { moment } from "./when"

export type Someone = { id: number; name: string; avatar?: number } | null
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
const FIGURE = 130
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
    // On the phone every window comes from below, the picture waits for its end too.
    if (phone) {
      const timer = setTimeout(() => setStopped(true), 360)
      return () => clearTimeout(timer)
    }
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
    if (!there || !seen || phone || still()) return close()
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
      const there =
        art instanceof HTMLVideoElement
          ? art.readyState > 1
          : art instanceof HTMLImageElement
            ? art.complete
            : !!art
      frame = requestAnimationFrame(there ? () => from.art!.remove() : look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [stopped])
  return [ref, stopped, leave] as const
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
  place: shown,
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
  // Of an own gift: whether the others see it, and how to change that.
  place?: { hidden: boolean; channel: boolean; toggle: () => void }
  pressed: Pressed
  person: (id: number) => void
  close: () => void
}) {
  // Not known yet, or not to be known at all.
  const [worth, setWorth] = useState<Worth | null | undefined>(
    counted.get(facts.name ?? ""),
  )
  const [figure, stopped, leave] = useGrowth(from_, close)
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
        {p.name}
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
  const first = facts.first
  const rows: [string, ReactNode][] = [
    ["Владелец", who(facts.owner ?? owner, true) || facts.address],
    ["От кого", who(from, true) || (!facts.name && "Имя скрыто")],
    [facts.name ? "Получен" : "Подарен", date > 0 && moment(date)],
    ["Цена", stars > 0 && <Stars n={stars} />],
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
      "Осталось в продаже",
      !facts.name &&
        facts.total > 0 &&
        `${number(facts.left ?? 0)} из ${number(facts.total)}`,
    ],
    ["Продаётся за", !!facts.sale && <Stars n={facts.sale} />],
  ]
  const unique = !!facts.name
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
  return (
    <Sheet
      title={title ?? "Подарок"}
      busy={false}
      close={leave}
      kind="light card gift-card grown"
    >
      <div className="gift-view">
        <div className={"gift-stage" + (paint ? " unique" : "")}>
          {paint && <Backdrop paint={paint} unit={65} middle={87} />}
          <div className="gift-figure" ref={figure}>
            {stopped && art}
          </div>
        </div>
        {text && (
          <p className="gift-words" dir="auto">
            {text}
          </p>
        )}
        {table(rows)}
        {unique && !early && (
          <div className="late" data-on={(!!resold && stopped) || undefined}>
            <div>{table([["Перепродан", resold]])}</div>
          </div>
        )}
        {first && (first.from || first.to) && (
          <p className="gift-first">
            Впервые подарен {moment(first.date)}
            {first.from && <> · от {who(first.from)}</>}
            {first.to && <> · для {who(first.to)}</>}
            {first.text && <span dir="auto">«{first.text}»</span>}
          </p>
        )}
        {hidden && (
          <p className="gift-first">
            Имя дарителя и пожелание видны только вам.
          </p>
        )}
        {refunded && <p className="gift-first">Подарок возвращён.</p>}
        {shown && (
          <p className="gift-first">
            {shown.hidden
              ? shown.channel
                ? "Подарок скрыт, его видят только администраторы. "
                : "Подарок скрыт, его видите только вы. "
              : shown.channel
                ? "Подарок виден всем на странице канала. "
                : "Подарок виден всем в вашем профиле. "}
            <button className="link" onClick={shown.toggle}>
              {shown.hidden ? "Показать" : "Скрыть"}
            </button>
          </p>
        )}
      </div>
    </Sheet>
  )
}
