import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
import type { Dialog, Message } from "./inbox"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Aside } from "./Media"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { clean, useSettings } from "./settings"
import { Bubble, Ghosts, near } from "./Timeline"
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
  const here = useRef(true)
  // How far the bottom was before older messages were put above.
  const below = useRef(0)
  // The end stays in sight while pictures and stickers find their size.
  const ending = useRef(true)
  const tall = useRef(0)
  // The window comes at once with its messages. Only when they are late, it comes first.
  const [late, setLate] = useState(false)
  const [from] = useState(() =>
    document.querySelector(".dialog-row:hover")?.getBoundingClientRect(),
  )
  function load(from: number) {
    setState("loading")
    reader
      .current!.then((ticket) =>
        quietly<Page>({ kind: "peek", chat: chat.id, from, ticket }),
      )
      .then((page) => {
        if (!here.current) return
        const el = box.current
        below.current = from && el ? el.scrollHeight - el.scrollTop : 0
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
    here.current = true
    const timer = setTimeout(() => setLate(true), 260)
    const watch = invoke<number>("watch", { peek: true })
    reader.current = watch
    load(0)
    return () => {
      here.current = false
      clearTimeout(timer)
      void watch.then((ticket) => invoke("unveil", { ticket })).catch(() => {})
    }
  }, [])
  const shown = !!rows || late || state === "failed"
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !rows) return
    el.scrollTop = el.scrollHeight - below.current
    const heights = new Map<Element, number>()
    const sizes = new ResizeObserver((all) => {
      const top = el.getBoundingClientRect().top
      let above = 0
      for (const { target } of all) {
        const { bottom, height } = target.getBoundingClientRect()
        const grown = height - (heights.get(target) ?? height)
        heights.set(target, height)
        if (bottom - grown <= top) above += grown
      }
      tall.current = el.scrollHeight
      if (ending.current) el.scrollTop = el.scrollHeight
      else if (above) el.scrollTop += above
    })
    sizes.observe(el)
    for (const row of el.querySelectorAll(".entry")) sizes.observe(row)
    return () => sizes.disconnect()
  }, [rows, shown])
  // The window comes out of the pressed row. It has a place only once it is open.
  useEffect(() => {
    const sheet = box.current?.closest("dialog")
    if (!sheet || !from) return
    const x = from.x + from.width / 2 - sheet.offsetLeft
    const y = from.y + from.height / 2 - sheet.offsetTop
    sheet.style.transformOrigin = `${x}px ${y}px`
  }, [shown])
  const go = () => {
    close()
    open()
  }
  if (!shown) return null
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
          const { scrollTop, clientHeight } = e.currentTarget
          // The height that was seen last: a picture may have grown a moment ago.
          ending.current = tall.current - scrollTop - clientHeight < 3
          if (scrollTop < 300 && next && state === "ready") load(next)
        }}
      >
        {rows && !rows.length && <div className="pill">Сообщений пока нет</div>}
        {state === "failed" && (
          <button className="pill" onClick={() => load(next)}>
            Не удалось загрузить. Повторить
          </button>
        )}
        {!rows && state === "loading" && <Ghosts />}
        <Aside value={true}>
          {/* Made anew with the messages, so that they come softly whenever that is. */}
          <div className="peek-rows" key={rows ? "all" : "none"}>
            {rows?.map((m, i) => {
              const prev = rows[i - 1]
              return (
                <div
                  className={"entry" + (near(prev, m) ? " joined" : "")}
                  key={m.id}
                >
                  {m.date &&
                  (!prev || daysAgo(prev.date) !== daysAgo(m.date)) ? (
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
          </div>
        </Aside>
      </div>
      <button className="peek-open" onClick={go}>
        Открыть чат
      </button>
    </Sheet>
  )
}
