import { useLayoutEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { still } from "./motion"
import { Sheet } from "./Picker"
import { day, plural } from "./when"

export type Rating = {
  level: number
  // The highest level there is.
  last: boolean
  points: number
  // Where this level begins and the next one starts.
  from: number
  to: number
}
const said = (n: number) => n.toLocaleString("ru")
const points = (n: number) => plural(n, "очко", "очка", "очков")

// The sign of a level: a small one beside the status, a large one in the window.
export const Shield = ({
  value,
  size = 19,
}: {
  value: number
  size?: number
}) => (
  <svg
    className="level"
    viewBox="0 0 20 20"
    width={size}
    height={size}
    role="img"
    aria-label={"Уровень " + value}
  >
    <path d="M10 1.300c2.200 1.300 4.700 1.900 7.300 1.900.6 0 1 .4 1 1v4.600c0 4.700-3.300 8.300-7.800 9.900a1.500 1.500 0 0 1-1 0C5 17.100 1.700 13.500 1.700 8.800V4.200c0-.6.4-1 1-1 2.600 0 5.100-.6 7.300-1.900Z" />
    <text x="10" y="13.400" textAnchor="middle" fontSize={value > 99 ? 7 : 10}>
      {value}
    </text>
  </svg>
)

// "17K", as Telegram writes it over the line.
const short = (n: number, like = n) =>
  Math.abs(like) < 1e4
    ? said(n)
    : Math.abs(like) < 1e6
      ? Math.floor(n / 1e3) + "K"
      : (Math.floor(n / 1e5) / 10).toLocaleString("ru") + "M"

// The line fills up to its place and takes the bubble along. The bubble leans back while it
// is carried and swings to rest when the line stops. Tells how much of the way is done.
const RUN = 1300
function useRun(share: number) {
  const box = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(() => (still() ? 1 : 0))
  useLayoutEffect(() => {
    const put = (part: number, lean: number) => {
      box.current?.style.setProperty("--share", String(share * part))
      box.current?.style.setProperty("--lean", lean.toFixed(2) + "deg")
    }
    if (still()) return put(1, 0)
    put(0, 0)
    let [start, last, was, lean, speed, frame] = [0, 0, 0, 0, 0, 0]
    const go = (time: number) => {
      // The window itself comes first.
      start ||= time + 180
      last ||= time
      const passed = Math.min(0.05, (time - last) / 1000)
      last = time
      const t = Math.min(1, Math.max(0, (time - start) / RUN))
      const part = t < 1 ? 1 - Math.pow(1 - t, 2.4) * (1 + 1.7 * t) : 1
      // A spring that is pulled by the speed of the line.
      const pull = passed ? (-15 * share * (part - was)) / passed / 2 : 0
      was = part
      for (let i = 0; i < 4; i++) {
        speed += ((pull - lean) * 170 - speed * 7) * (passed / 4)
        lean += speed * (passed / 4)
      }
      put(part, lean)
      setDone(part)
      if (t < 1 || Math.abs(lean) > 0.05 || Math.abs(speed) > 0.5)
        frame = requestAnimationFrame(go)
      else put(1, 0)
    }
    frame = requestAnimationFrame(go)
    return () => cancelAnimationFrame(frame)
  }, [share])
  return { box, done }
}

const WHAT: { icon: string; title: string; adds: boolean; text: string }[] = [
  {
    icon: "gift",
    title: "Подарки от Telegram",
    adds: true,
    text: "100% звёзд за подарки, купленные у Telegram.",
  },
  {
    icon: "fans",
    title: "Подарки и посты людей",
    adds: true,
    text: "20% звёзд за перекупленные подарки, платные сообщения и посты в каналах.",
  },
  {
    icon: "refund",
    title: "Возвраты и обмен",
    adds: false,
    text: "Возвращённые звёзды в десятикратном размере и 85% от подарков, обменянных на звёзды.",
  },
]

// How far it is to the next level and what the rating is made of, as in Telegram.
export function RatingSheet({
  me,
  now,
  soon,
  at,
  close,
}: {
  me: boolean
  now: Rating
  // Only of the own account: what the rating will be from that day on.
  soon?: Rating | null
  at?: number
  close: () => void
}) {
  const whole = now.to - now.from
  const share =
    now.last || whole <= 0
      ? 1
      : Math.min(1, Math.max(0, (now.points - now.from) / whole))
  const { box, done } = useRun(share)
  const ends = (
    <span>
      <b>Уровень {now.level}</b>
      {!now.last && <b>Уровень {now.level + 1}</b>}
    </span>
  )
  return (
    <Sheet title="Рейтинг" busy={false} close={close} kind="light rating">
      <div className="rating-scale" ref={box}>
        <span className="rating-tip">
          <svg viewBox="0 0 20 16" width="19" height="15" aria-hidden>
            <path d="M2 3.200a1.200 1.200 0 1 1 1.700 1.100l2.500 2.900L9.300 2.700a1.300 1.300 0 1 1 1.400 0l3.100 4.500 2.500-2.900A1.200 1.200 0 1 1 18 3.200a1.200 1.200 0 0 1-.6 1l-1.200 7.300H3.800L2.600 4.200A1.200 1.200 0 0 1 2 3.200ZM4 12.800h12v1.200a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" />
          </svg>
          <b>{short(Math.round(now.points * done), now.points)}</b>
          {!now.last && <span>/{short(now.to)}</span>}
        </span>
        <div className="rating-line">
          {ends}
          {/* The same words in white, seen only over the filled part. */}
          <i aria-hidden>{ends}</i>
        </div>
        <p>
          {now.last
            ? "Это самый высокий уровень"
            : `До уровня ${now.level + 1} ещё ${points(Math.max(0, now.to - now.points))}`}
        </p>
      </div>
      {soon && soon.points !== now.points && (
        <p className="rating-soon">
          {at ? day(at) : "Скоро"} станет {points(soon.points)}
          {soon.level !== now.level ? `, уровень ${soon.level}` : ""}
        </p>
      )}
      <p className="rating-about">
        Рейтинг показывает {me ? "вашу активность" : "активность человека"} в
        Telegram. Он складывается так:
      </p>
      <ul>
        {WHAT.map((w) => (
          <li key={w.icon}>
            <Icon name={w.icon} size={26} />
            <div>
              <b>{w.title}</b>
              <p>
                <em data-adds={w.adds || undefined}>
                  {w.adds ? "Прибавляют" : "Отнимают"}
                </em>{" "}
                {w.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <button className="primary" onClick={close}>
        Понятно
      </button>
    </Sheet>
  )
}
