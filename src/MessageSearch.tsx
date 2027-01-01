import { invoke } from "./ipc"
import { useEffect, useRef, useState } from "react"
import { command, explain, set, type Dialog, type Emote } from "./inbox"
import { get } from "./native"
import { usePerks } from "./perks"
import { same, SmallFace } from "./Reactions"
import { Icon } from "./icons"
import { useFlow } from "./flow"
import { arrive, useFarewell } from "./motion"
import { beside, Sheet } from "./Picker"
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
// What a mark means, in a few letters. Telegram keeps it for all devices.
function Name({
  tag,
  close,
}: {
  tag: Emote & { label: string }
  close: () => void
}) {
  const [label, setLabel] = useState(tag.label)
  const [error, setError] = useState("")
  return (
    <Sheet title="Название метки" busy={false} close={close}>
      <div className="stack">
        <input
          autoFocus
          maxLength={12}
          aria-label="Название метки"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button
            type="button"
            className="primary"
            onClick={() =>
              void set("setSavedMessagesTagLabel", {
                tag: tag.custom
                  ? {
                      "@type": "reactionTypeCustomEmoji",
                      custom_emoji_id: tag.custom,
                    }
                  : { "@type": "reactionTypeEmoji", emoji: tag.emoji },
                label: label.trim(),
              })
                .then(close)
                .catch((e) => setError(explain(e)))
            }
          >
            Сохранить
          </button>
        </div>
      </div>
    </Sheet>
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
  useFarewell(modal)
  useFlow(modal)
  const [chat, setChat] = useState<number | null>(
    local && current ? current.id : null,
  )
  const [input, setInput] = useState(initial)
  const [results, setResults] = useState<Results>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const serial = useRef(0)
  // Which message is gone to, and nothing once the window is closed.
  const going = useRef(0)
  useEffect(() => {
    const dlg = modal.current!
    dlg.showModal()
    arrive(dlg)
    dlg.querySelector("input")?.focus()
    if (initial) void search()
    return () => {
      serial.current++
      going.current = -1
      dlg.close()
    }
  }, [])
  function clear() {
    serial.current++
    setResults(undefined)
    setError("")
    setBusy(false)
  }
  const { tags, premium } = usePerks()
  const marked = premium && !!current?.saved && chat !== null
  const [marks, setMarks] = useState(tags)
  // Telegram tells about the tags only after they were asked for, and then of every change.
  useEffect(() => {
    if (!marked) return
    let live = true
    get<typeof tags>("getSavedMessagesTags", { saved_messages_topic_id: 0 })
      .then((t) => live && setMarks(t))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [marked, tags])
  const [tag, setTag] = useState<Emote>()
  const [naming, setNaming] = useState<(typeof tags)[number]>()
  async function search(offset = "", mark: Emote | null = tag ?? null) {
    const text = input.trim()
    if (!text && !mark) return
    if (busy && offset) return
    const request = ++serial.current
    setBusy(true)
    setError("")
    try {
      const page = await invoke<Results>("find_messages", {
        query: {
          chat,
          text,
          offset,
          tag:
            mark && chat !== null
              ? { emoji: mark.emoji, custom: mark.custom }
              : null,
        },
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
    const own = ++going.current
    try {
      await command({ kind: "jump", chat: m.chat, id: m.id })
      // By now another window may be open in this place, and that one would be closed.
      if (own === going.current) close()
    } catch {
      if (own === going.current) setError("Не удалось открыть сообщение.")
    }
  }
  return (
    <dialog
      ref={modal}
      onCancel={(e) => {
        // The browser would close it itself, at once.
        e.preventDefault()
        close()
      }}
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
                setTag(undefined)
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
          <button className="primary" disabled={busy || !(input.trim() || tag)}>
            Найти
          </button>
        </div>
        {marked && marks.length > 0 && (
          <div className="find-tags" role="group" aria-label="Метки">
            {marks.map((t) => {
              const on = !!tag && same(tag, t)
              return (
                <button
                  type="button"
                  key={t.emoji + t.custom}
                  aria-pressed={on}
                  title="Нажмите правой кнопкой, чтобы назвать метку"
                  onClick={() => {
                    clear()
                    const next = on ? undefined : t
                    setTag(next)
                    if (next || input.trim()) void search("", next ?? null)
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setNaming(t)
                  }}
                >
                  <SmallFace of={t} />
                  {t.label && <span>{t.label}</span>}
                  <small>{t.count}</small>
                </button>
              )
            })}
          </div>
        )}
        {naming && <Name tag={naming} close={() => setNaming(undefined)} />}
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
