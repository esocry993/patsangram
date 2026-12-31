import { useState } from "react"
import { Icon } from "./icons"
import { command, explain, type Message } from "./inbox"
import { Switch } from "./Options"
import { Sheet } from "./Picker"
import { usePerks } from "./perks"
import { RichText } from "./RichText"

// A list of things to do in a message. Everybody sees it, those with the subscription tick.
export function TodoView({
  message: m,
  chat,
  still,
  person,
}: {
  message: Message
  chat: number
  // A chat that is only looked at.
  still?: boolean
  person: (id: number) => void
}) {
  const list = m.todo!
  const { premium } = usePerks()
  const [error, setError] = useState("")
  const [line, setLine] = useState<string>()
  // What was pressed is shown at once, Telegram confirms it with the message itself.
  const [soon, setSoon] = useState<Record<number, boolean>>({})
  const live = !still && premium && m.state === "sent" && !m.deleted
  const done = (t: (typeof list.tasks)[number]) => soon[t.id] ?? t.at > 0
  const send = (change: { done?: number[]; undone?: number[]; add?: string[] }) => {
    setError("")
    return command({ kind: "tick", chat, id: m.id, ...change })
  }
  const all = list.tasks.filter(done).length
  return (
    <div className="todo">
      <b dir="auto">
        <RichText person={person} value={{ text: list.title, entities: list.entities }} />
      </b>
      <small>Список дел</small>
      {list.tasks.map((t) => {
        const on = done(t)
        return (
          <button
            key={t.id}
            role="checkbox"
            aria-checked={on}
            disabled={!live || !list.mark}
            onClick={() => {
              setSoon((old) => ({ ...old, [t.id]: !on }))
              void send(on ? { undone: [t.id] } : { done: [t.id] })
                .catch((e) => setError(explain(e)))
                .finally(() =>
                  setTimeout(
                    () =>
                      setSoon((old) => {
                        const next = { ...old }
                        delete next[t.id]
                        return next
                      }),
                    1500,
                  ),
                )
            }}
          >
            <i data-on={on || undefined}>
              <Icon name="check" size={13} />
            </i>
            <span dir="auto">
              <RichText person={person} value={{ text: t.text, entities: t.entities }} />
              {on && t.by && <small>{t.by}</small>}
            </span>
          </button>
        )
      })}
      {live && list.add && list.tasks.length < 30 && (
        <form
          className="todo-new"
          onSubmit={(e) => {
            e.preventDefault()
            const text = line?.trim()
            if (!text) return
            void send({ add: [text] })
              .then(() => setLine(undefined))
              .catch((x) => setError(explain(x)))
          }}
        >
          {line === undefined ? (
            <button type="button" onClick={() => setLine("")}>
              <Icon name="plus" size={15} />
              Добавить дело
            </button>
          ) : (
            <input
              autoFocus
              maxLength={100}
              placeholder="Новое дело"
              aria-label="Новое дело"
              value={line}
              onChange={(e) => setLine(e.target.value)}
              onBlur={() => !line.trim() && setLine(undefined)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === "Escape") setLine(undefined)
              }}
            />
          )}
        </form>
      )}
      {error && <small role="alert">{error}</small>}
      <small className="todo-total">
        Сделано {all} из {list.tasks.length}
      </small>
    </div>
  )
}

export function TodoMaker({ chat, close }: { chat: number; close: () => void }) {
  const [title, setTitle] = useState("")
  const [tasks, setTasks] = useState([""])
  const [add, setAdd] = useState(true)
  const [mark, setMark] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const filled = tasks.map((t) => t.trim()).filter(Boolean)
  const ready = !!title.trim() && filled.length > 0
  const write = (i: number, text: string) =>
    setTasks((old) => {
      const next = old.map((t, k) => (k === i ? text : t))
      // The next empty line appears by itself.
      return next.at(-1)!.trim() && next.length < 30 ? [...next, ""] : next
    })
  return (
    <Sheet title="Новый список дел" busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready) return
          setBusy(true)
          command({ kind: "checklist", chat, list: { title, tasks: filled, add, mark } })
            .then(close)
            .catch((x) => {
              setError(explain(x))
              setBusy(false)
            })
        }}
      >
        <label>
          Название
          <input autoFocus maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="poll-options">
          <small>Дела</small>
          {tasks.map((t, i) => (
            <span key={i}>
              <input
                aria-label={"Дело " + (i + 1)}
                placeholder={i ? "Ещё дело" : "Дело"}
                maxLength={100}
                value={t}
                onChange={(e) => write(i, e.target.value)}
              />
            </span>
          ))}
        </div>
        <Switch label="Другие могут отмечать" on={mark} set={setMark} />
        <Switch label="Другие могут добавлять" on={add} set={setAdd} />
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={!ready}>
            Отправить
          </button>
        </div>
      </form>
    </Sheet>
  )
}
