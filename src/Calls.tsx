// The calls that have been made, a tab of the iPhone version.
import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import type { Person } from "./Contacts"
import { Icon } from "./icons"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { clean } from "./settings"
import { spell, stamp } from "./when"

type Made = Person & {
  message: number
  date: number
  out: boolean
  call: { video: boolean; reason: string; duration: number }
}
type Page = { rows: Made[]; next: string }
const lost = (m: Made) => !m.out && /missed|declined/.test(m.call.reason)

// Calls in a row with the same person are one line with a number, as in Telegram.
function gather(rows: Made[]) {
  const all: { first: Made; times: number }[] = []
  for (const m of rows) {
    const last = all[all.length - 1]
    if (
      last?.first.id === m.id &&
      lost(last.first) === lost(m) &&
      new Date(last.first.date * 1000).toDateString() ===
        new Date(m.date * 1000).toDateString()
    )
      last.times++
    else all.push({ first: m, times: 1 })
  }
  return all
}
const words = (m: Made) =>
  lost(m)
    ? "Пропущенный"
    : (m.out ? "Исходящий" : "Входящий") +
      (m.call.duration ? `, ${spell(m.call.duration)}` : "")

export function Calls({
  call,
  person,
}: {
  call: (user: number, video: boolean) => void
  person: (id: number) => void
}) {
  const [missed, setMissed] = useState(false)
  const [page, setPage] = useState<Page>()
  const [failed, setFailed] = useState(false)
  const turn = useRef(0)
  function load(offset: string) {
    const mine = ++turn.current
    setFailed(false)
    quietly<Page>({ kind: "calls", offset, missed })
      .then((next) => {
        if (mine !== turn.current) return
        setPage((old) => ({
          rows: [...(offset ? (old?.rows ?? []) : []), ...next.rows],
          next: next.next,
        }))
      })
      .catch(() => mine === turn.current && setFailed(true))
  }
  useEffect(() => {
    setPage(undefined)
    load("")
    // Another call may have ended while the program was away.
    const back = () => document.hidden || load("")
    document.addEventListener("visibilitychange", back)
    return () => document.removeEventListener("visibilitychange", back)
  }, [missed])
  return (
    <Sheet title="Звонки" busy={false} close={() => {}} kind="calls">
      <div className="tabs two" role="group" aria-label="Какие звонки">
        <button aria-pressed={!missed} onClick={() => setMissed(false)}>
          Все
        </button>
        <button aria-pressed={missed} onClick={() => setMissed(true)}>
          Пропущенные
        </button>
      </div>
      {failed && !page ? (
        <p role="alert">
          Не удалось загрузить звонки.{" "}
          <button className="link" onClick={() => load("")}>
            Повторить
          </button>
        </p>
      ) : !page ? (
        <p>Загрузка…</p>
      ) : !page.rows.length ? (
        <p>{missed ? "Пропущенных нет" : "Звонков пока не было"}</p>
      ) : (
        <div className="people">
          {gather(page.rows).map(({ first: m, times }) => (
            <div className="made" key={m.message + "/" + m.id}>
              <button
                aria-label={`Позвонить: ${m.title}`}
                onClick={() => call(m.id, m.call.video)}
              >
                <Avatar chat={m} />
                <span>
                  <span
                    className={"with-badge" + (lost(m) ? " missed" : "")}
                    dir="auto"
                  >
                    {clean(m.title) || "Без имени"}
                    {times > 1 && ` (${times})`}
                    <Badge who={m} still size={16} />
                  </span>
                  <small>
                    <Icon
                      name={m.call.video ? "video" : m.out ? "out" : "came"}
                      size={14}
                    />
                    {words(m)}
                  </small>
                </span>
                <time>{stamp(m.date)}</time>
              </button>
              <button
                className="flat"
                aria-label={`Профиль: ${m.title}`}
                onClick={() => person(m.id)}
              >
                <Icon name="info" size={24} />
              </button>
            </div>
          ))}
          {page.next && (
            <button className="wide" onClick={() => load(page.next)}>
              Показать ещё
            </button>
          )}
        </div>
      )}
    </Sheet>
  )
}
