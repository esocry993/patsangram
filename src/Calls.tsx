import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import type { Person } from "./Contacts"
import { Icon } from "./icons"
import { explain, type Past } from "./inbox"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { newRoom } from "./RoomView"
import { clean } from "./settings"
import { day, daysAgo, spell, time } from "./when"

type Made = { who: Person; id: number; date: number; out: boolean; call: Past }
type Page = { calls: Made[]; next: string }
const missed = (m: Made) => !m.out && m.call.reason === "missed"
// Calls with one person that follow each other on one day make one line, as in Telegram.
function together(all: Made[]) {
  const rows: (Made & { times: number })[] = []
  for (const m of all) {
    const last = rows.at(-1)
    if (
      last?.who.id === m.who.id &&
      last.out === m.out &&
      missed(last) === missed(m) &&
      last.call.video === m.call.video &&
      !last.call.group === !m.call.group &&
      daysAgo(last.date) === daysAgo(m.date)
    )
      last.times++
    else rows.push({ ...m, times: 1 })
  }
  return rows
}

export function Calls({
  jump,
  call,
  begin,
  close,
}: {
  // To the message about the call.
  jump: (chat: number, id: number) => void
  call: (user: number, video: boolean) => void
  // A call for several people was made.
  begin: (link: string) => void
  close: () => void
}) {
  const [all, setAll] = useState<Made[]>()
  const [next, setNext] = useState("")
  const [error, setError] = useState("")
  // The part that did not come waits for a press.
  const [failed, setFailed] = useState<string>()
  const [busy, setBusy] = useState(false)
  const loading = useRef(false)
  function load(offset: string) {
    if (loading.current) return
    loading.current = true
    setFailed(undefined)
    quietly<Page>({ kind: "calls", offset })
      .finally(() => (loading.current = false))
      .then((page) => {
        setAll((old) => [...(offset ? (old ?? []) : []), ...page.calls])
        setNext(page.next === offset ? "" : page.next)
      })
      .catch(() => setFailed(offset))
  }
  useEffect(() => load(""), [])
  // The next part comes when the end is near. Lines that went together may not even fill the
  // window, then there is nothing to scroll.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = list.current?.closest(".sheet-body")
    if (!box || !next || failed !== undefined) return
    const look = () => {
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 400) load(next)
    }
    look()
    box.addEventListener("scroll", look, { passive: true })
    return () => box.removeEventListener("scroll", look)
  }, [all, next, failed])
  return (
    <Sheet title="Звонки" busy={busy} close={close} kind="light card calls">
      <button
        className="row"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          newRoom()
            .then(begin)
            .catch((e) => {
              setBusy(false)
              setError(
                typeof e === "string"
                  ? explain(e)
                  : "Не удалось создать звонок. Проверьте соединение.",
              )
            })
        }}
      >
        <Icon name="users" size={22} />
        <span>Создать групповой звонок</span>
      </button>
      {error && <p role="alert">{error}</p>}
      <div ref={list} className="people">
        {!all && failed === undefined && <p>Загрузка…</p>}
        {all && !all.length && <p>Звонков пока не было</p>}
        {all &&
          together(all).map((m) => (
            <div className="person-line" key={m.who.id + "/" + m.id}>
              <button onClick={() => jump(m.who.id, m.id)}>
                <Avatar chat={m.who} />
                <span>
                  <span className="with-badge">
                    <span dir="auto">{clean(m.who.title)}</span>
                    <Badge who={m.who} still size={16} />
                    {m.times > 1 && <em>({m.times})</em>}
                  </span>
                  <small className={missed(m) ? "missed" : "answered"}>
                    <Icon name={m.out ? "arrowout" : "arrowin"} size={15} />
                    <span>
                      {m.call.group && (
                        <>
                          <span>Групповой звонок</span>,{" "}
                        </>
                      )}
                      {day(m.date)}, {time(m.date)}
                      {m.times === 1 &&
                        m.call.duration > 0 &&
                        ", " + spell(m.call.duration)}
                    </span>
                  </small>
                </span>
              </button>
              {/* A call of several people cannot be made again to one of them. */}
              {!m.call.group && (
                <button
                  className="flat"
                  title={m.call.video ? "Видеозвонок" : "Позвонить"}
                  aria-label={m.call.video ? "Видеозвонок" : "Позвонить"}
                  onClick={() => call(m.who.id, m.call.video)}
                >
                  <Icon name={m.call.video ? "video" : "phone"} size={22} />
                </button>
              )}
            </div>
          ))}
        {failed !== undefined && (
          <p>
            <button className="link" onClick={() => load(failed)}>
              Не загрузилось. Повторить
            </button>
          </p>
        )}
      </div>
    </Sheet>
  )
}
