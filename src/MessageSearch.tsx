import { invoke } from "@tauri-apps/api/core"
import { useEffect, useRef, useState } from "react"
import { command, type Dialog } from "./inbox"
import { Icon } from "./icons"
import { beside } from "./Picker"
interface Hit {
  chat: number
  id: number
  date: number
  title: string
  text: string
}
interface Results {
  hits: Hit[]
  next: string
}
function Snippet({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.toLowerCase())
  if (i < 0) return <>{text.slice(0, 170)}</>
  return (
    <>
      {i > 48 ? "…" : ""}
      {text.slice(Math.max(0, i - 48), i)}
      <mark>{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length, i + query.length + 110)}
    </>
  )
}
export function MessageSearch({
  current,
  close,
  local,
  text: initial = "",
}: {
  current?: Dialog
  close: () => void
  local: boolean
  text?: string
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [chat, setChat] = useState<number | null>(
    local && current ? current.id : null,
  )
  const [input, setInput] = useState(initial)
  const [results, setResults] = useState<Results>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const serial = useRef(0)
  useEffect(() => {
    const dlg = modal.current!
    dlg.showModal()
    dlg.querySelector("input")?.focus()
    if (initial) void search()
    return () => {
      serial.current++
      dlg.close()
    }
  }, [])
  function clear() {
    serial.current++
    setResults(undefined)
    setError("")
    setBusy(false)
  }
  async function search(offset = "") {
    const text = input.trim()
    if (!text || busy) return
    const request = ++serial.current
    setBusy(true)
    setError("")
    try {
      const page = await invoke<Results>("find_messages", {
        query: { chat, text, offset },
      })
      if (request !== serial.current) return
      const merged = new Map<string, Hit>()
      for (const hit of [
        ...(offset && results ? results.hits : []),
        ...page.hits,
      ])
        merged.set(hit.chat + "/" + hit.id, hit)
      setResults({
        hits: [...merged.values()],
        next: page.next === offset ? "" : page.next,
      })
    } catch (e) {
      if (request === serial.current)
        setError(
          e === "limit"
            ? "Слишком много запросов. Повторите позже."
            : "Поиск недоступен. Проверьте подключение и повторите запрос.",
        )
    } finally {
      if (request === serial.current) setBusy(false)
    }
  }
  async function open(m: Hit) {
    try {
      await command({ kind: "jump", chat: m.chat, id: m.id })
      close()
    } catch {
      setError("Не удалось открыть сообщение.")
    }
  }
  return (
    <dialog
      ref={modal}
      onCancel={close}
      onMouseDown={(e) => beside(e) && close()}
      className="sheet box find"
      aria-label="Поиск сообщений"
    >
      <header>
        <strong>Поиск сообщений</strong>
        <button className="flat" onClick={close} aria-label="Закрыть поиск">
          <Icon name="close" size={20} />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        {current && (
          <div className="scope">
            <button
              type="button"
              aria-pressed={chat === null}
              onClick={() => {
                clear()
                setChat(null)
              }}
            >
              Все чаты
            </button>
            <button
              type="button"
              aria-pressed={chat !== null}
              onClick={() => {
                clear()
                setChat(current.id)
              }}
            >
              {current.title}
            </button>
          </div>
        )}
        <div className="find-field">
          <input
            type="search"
            maxLength={250}
            placeholder="Текст сообщения"
            aria-label="Текст сообщения"
            value={input}
            onChange={(e) => {
              clear()
              setInput(e.target.value)
            }}
          />
          <button className="primary" disabled={busy || !input.trim()}>
            Найти
          </button>
        </div>
      </form>
      <div className="records">
        {error && <p role="alert">{error}</p>}
        {!results && !busy && !error && (
          <p>Введите запрос и нажмите Enter. Поиск выполняется в Telegram.</p>
        )}
        {results?.hits.map((m) => (
          <button
            className="hit"
            key={m.chat + "/" + m.id}
            onClick={() => void open(m)}
          >
            <b>{m.title}</b>
            <small>{new Date(m.date * 1000).toLocaleString("ru")}</small>
            <span dir="auto">
              <Snippet text={m.text} query={input.trim()} />
            </span>
          </button>
        ))}
        {!busy && results && !results.hits.length && (
          <p>Сообщений не найдено</p>
        )}
        {busy ? (
          <p>Поиск…</p>
        ) : (
          results?.next && (
            <button onClick={() => void search(results.next)}>
              Ещё результаты
            </button>
          )
        )}
      </div>
    </dialog>
  )
}
