import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
import type { Dialog, Message } from "./inbox"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Aside } from "./Media"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { clean, useSettings } from "./settings"
import { Bubble, near } from "./Timeline"
import { wallpaper } from "./walls"
import { day, daysAgo } from "./when"

type Page = { messages: Message[]; next: number }
const nothing = () => {}
// A look into a chat without opening it: nothing in it becomes read.
export function Peek({
  chat,
  open,
  close,
}: {
  chat: Dialog
  open: () => void
  close: () => void
}) {
  const s = useSettings()
  const [rows, setRows] = useState<Message[]>()
  const [next, setNext] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const box = useRef<HTMLDivElement>(null)
  const reader = useRef<Promise<number>>(undefined)
  // How far the bottom was before older messages were put above.
  const below = useRef(0)
  function load(from: number) {
    setState("loading")
    reader.current!
      .then((ticket) =>
        quietly<Page>({ kind: "peek", chat: chat.id, from, ticket }),
      )
      .then((page) => {
        const el = box.current
        if (!el) return
        below.current = from ? el.scrollHeight - el.scrollTop : 0
        setRows((old = []) => {
          const known = new Set(old.map((m) => m.id))
          return page.messages.filter((m) => !known.has(m.id)).concat(old)
        })
        setNext(page.next)
        setState("ready")
      })
      .catch(() => setState("failed"))
  }
  useEffect(() => {
    const watch = invoke<number>("watch", { peek: true })
    reader.current = watch
    load(0)
    return () => {
      void watch.then((ticket) => invoke("unveil", { ticket })).catch(() => {})
    }
  }, [])
  useLayoutEffect(() => {
    const el = box.current
    if (el && rows) el.scrollTop = el.scrollHeight - below.current
  }, [rows])
  const go = () => {
    close()
    open()
  }
  return (
    <Sheet title="Просмотр чата" busy={false} close={close} kind="light peek">
      <button className="peek-head" onClick={go}>
        <Avatar chat={chat} online={chat.online} />
        <span>
          <b dir="auto" className="with-badge">
            <span>{clean(chat.title) || "Без имени"}</span>
            <Badge who={chat} still />
          </b>
          {chat.online && <small className="online">в сети</small>}
        </span>
      </button>
      <div
        className="peek-list"
        ref={box}
        style={{ background: wallpaper(s) }}
        onScroll={(e) => {
          if (e.currentTarget.scrollTop < 300 && next && state === "ready")
            load(next)
        }}
      >
        {rows && !rows.length && <div className="pill">Сообщений пока нет</div>}
        {state === "failed" && (
          <button className="pill" onClick={() => load(next)}>
            Не удалось загрузить. Повторить
          </button>
        )}
        <Aside value={true}>
          {rows?.map((m, i) => {
            const prev = rows[i - 1]
            return (
              <div
                className={"entry" + (near(prev, m) ? " joined" : "")}
                key={m.id}
              >
                {m.date && (!prev || daysAgo(prev.date) !== daysAgo(m.date)) ? (
                  <div className="day">{day(m.date)}</div>
                ) : null}
                <Bubble
                  message={m}
                  chat={chat}
                  first={!near(prev, m)}
                  last={!near(m, rows[i + 1])}
                  menu={nothing}
                  person={nothing}
                  jump={nothing}
                  call={nothing}
                  reactions={s.reactions}
                  quoted={
                    m.reply ? rows.find((x) => x.id === m.reply) : undefined
                  }
                />
              </div>
            )
          })}
        </Aside>
      </div>
      <button className="peek-open" onClick={go}>
        Открыть чат
      </button>
    </Sheet>
  )
}
