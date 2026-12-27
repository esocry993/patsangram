import { useEffect, useRef, useState, type ReactNode } from "react"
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
export type Pressed = { x: number; y: number; side: number; art?: HTMLElement }
const FIGURE = 130
export function pressed(card: HTMLElement): Pressed {
  const art = card.querySelector<
    HTMLCanvasElement | HTMLVideoElement | HTMLImageElement
  >(":is(.gift-art, .sticker-art) :is(canvas, video, img)")
  const box = (art ?? card).getBoundingClientRect()
  const from = {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    side: art ? box.width : FIGURE / 2,
  }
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
// The card grows out of the pressed gift. Its picture stands in the middle from the first
// moment, the moving one replaces it when the card has stopped: opening it takes time.
// It is used beside the window, not in it: the window is shown after its content.
function useGrowth(from: Pressed) {
  const ref = useRef<HTMLDivElement>(null)
  const [stopped, setStopped] = useState(false)
  useEffect(() => {
    const figure = ref.current!
    if (from.art) figure.prepend(from.art)
    const card = figure.closest("dialog")!
    if (still()) return setStopped(true)
    // On the phone every window comes from below, the picture waits for its end too.
    if (phone) {
      const timer = setTimeout(() => setStopped(true), 360)
      return () => clearTimeout(timer)
    }
    const box = figure.getBoundingClientRect()
    const whole = card.getBoundingClientRect()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    card.style.transformOrigin = `${x - whole.x}px ${y - whole.y}px`
    const way = card.animate(
      [
        {
          opacity: 0,
          transform: `translate(${from.x - x}px, ${from.y - y}px) scale(${from.side / box.width})`,
        },
        { opacity: 1, offset: 0.4 },
        { opacity: 1, transform: "none" },
      ],
      { duration: 380, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" },
    )
    way.onfinish = () => {
      card.style.transformOrigin = ""
      setStopped(true)
    }
    return () => {
      way.onfinish = null
    }
  }, [])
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
  return [ref, stopped] as const
}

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
  pressed: Pressed
  person: (id: number) => void
  close: () => void
}) {
  const [worth, setWorth] = useState<Worth>()
  const [figure, stopped] = useGrowth(from_)
  useEffect(() => {
    if (!facts.name) return
    let live = true
    quietly<Worth>({ kind: "worth", name: facts.name })
      .then((w) => live && setWorth(w))
      .catch(() => {})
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
  // These are counted by Telegram and come a little later.
  const later: [string, ReactNode][] = [
    [
      "Куплен",
      worth && worth.first > 0 && (
        <>
          {moment(worth.first)}
          {worth.stars > 0 && <Stars n={worth.stars} />}
        </>
      ),
    ],
    [
      "Перепродан",
      worth &&
        worth.last > 0 &&
        moment(worth.last) +
          (worth.price > 0 ? ` за ${price(worth.price, worth.currency)}` : ""),
    ],
    [
      "Оценка",
      worth &&
        worth.value > 0 &&
        (worth.average ? "≈ " : "") + price(worth.value, worth.currency),
    ],
  ]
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
      close={close}
      kind="light card gift-card grown"
    >
      <div className="gift-view">
        <div className={"gift-stage" + (paint ? " unique" : "")}>
          {paint && <Backdrop paint={paint} unit={65} middle={100} />}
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
        {facts.name && (
          <div className="late" data-on={(!!worth && stopped) || undefined}>
            <div>{table(later)}</div>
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
      </div>
    </Sheet>
  )
}
