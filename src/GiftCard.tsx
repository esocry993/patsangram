import { useEffect, useState, type ReactNode } from "react"
import { Backdrop, type Paint } from "./Backdrop"
import { price } from "./card"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { Stars } from "./Stars"
import { moment } from "./when"

export type Someone = { id: number; name: string } | null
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
  person: (id: number) => void
  close: () => void
}) {
  const [worth, setWorth] = useState<Worth>()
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
  const who = (p: Someone) =>
    p &&
    (p.id ? (
      <button className="link" dir="auto" onClick={() => person(p.id)}>
        {p.name}
      </button>
    ) : (
      <span dir="auto">{p.name}</span>
    ))
  const number = (n: number) => n.toLocaleString("ru")
  const first = facts.first
  const rows: [string, ReactNode][] = [
    ["Владелец", who(facts.owner ?? owner) || facts.address],
    ["От кого", who(from) || (!facts.name && "Имя скрыто")],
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
    ["Продаётся за", !!facts.sale && <Stars n={facts.sale} />],
  ]
  return (
    <Sheet
      title={title ?? "Подарок"}
      busy={false}
      close={close}
      kind="light card gift-card"
    >
      <div className="gift-view">
        <div className={"gift-stage" + (paint ? " unique" : "")}>
          {paint && <Backdrop paint={paint} unit={65} middle={100} />}
          {art}
        </div>
        {text && (
          <p className="gift-words" dir="auto">
            {text}
          </p>
        )}
        <dl className="traits">
          {rows.map(
            ([label, value]) =>
              !!value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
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
