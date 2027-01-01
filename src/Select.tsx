import { useMemo, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Icon } from "./icons"
import { command, explain, type Dialog, type How, type Message } from "./inbox"
import { HowMenu } from "./Later"
import { useFarewell } from "./motion"
import { inspect } from "./native"
import { Sheet, type Point } from "./Picker"
import { clean } from "./settings"
import { full, plural } from "./when"

type SourceChat = Pick<Dialog, "id" | "title" | "kind" | "saved" | "protected">
type Selected = Pick<Message, "id" | "date" | "text" | "sender" | "out"> &
  Partial<Pick<Message, "deleted" | "caption" | "plain" | "attachment">> & {
    file?: Message["attachment"]
  }

type Rights = { local: boolean; all: boolean; forward: boolean; copy: boolean }
const count = (n: number) => plural(n, "сообщение", "сообщения", "сообщений")

// In place of the message line while messages are being chosen.
export function PickBar({
  chat,
  dialogs,
  picked,
  removed,
  report,
  close,
}: {
  chat: SourceChat
  dialogs: Dialog[]
  picked: Selected[]
  removed?: () => void
  report: (text: string) => void
  close: () => void
}) {
  const [step, setStep] = useState<"share" | "delete">()
  const [rights, setRights] = useState<Rights>()
  const bar = useRef<HTMLDivElement>(null)
  useFarewell(bar)
  const live = picked.filter((m) => !m.deleted)
  const selection = useRef("")
  const locked =
    chat.protected || picked.some((m) => m.attachment?.locked || m.file?.locked)
  selection.current = [chat.id, !!locked, ...picked.map((m) => m.id)].join()
  const words = picked.filter((m) => m.plain || m.caption)
  // What may be done with all of them together.
  async function ask(next: "share" | "delete" | "copy") {
    const requested = selection.current
    const all = await Promise.all(
      live.map((m) =>
        inspect<Rights>({ kind: "properties", chat: chat.id, id: m.id }),
      ),
    ).catch(() => undefined)
    if (selection.current !== requested) return
    if (!all) return report("Telegram не ответил. Повторите попытку.")
    const every = (key: keyof Rights) => all.every((r) => r[key])
    const r = {
      local: every("local"),
      all: every("all"),
      forward: every("forward"),
      copy: every("copy"),
    }
    if (next === "copy") {
      if (!r.copy) return report("Эти сообщения нельзя копировать.")
      return copy()
    }
    if (next === "share" && !r.forward)
      return report("Эти сообщения нельзя переслать.")
    if (next === "delete" && live.length && !r.local && !r.all)
      return report("Не все эти сообщения можно удалить.")
    setRights(r)
    setStep(next)
  }
  function copy() {
    const text = words
      .map((m) =>
        words.length > 1
          ? `${m.out ? "Вы" : m.sender}, [${full(m.date)}]\n${m.caption ?? m.text}`
          : (m.caption ?? m.text),
      )
      .join("\n\n")
    navigator.clipboard
      .writeText(text)
      .then(close)
      .catch(() => report("Не удалось скопировать."))
  }
  return (
    <div
      className="pick-bar"
      ref={bar}
      role="toolbar"
      aria-label="Выбранные сообщения"
    >
      <button className="flat" aria-label="Отменить выбор" onClick={close}>
        <Icon name={removed ? "back" : "close"} size={22} />
      </button>
      <b>{removed ? "Выбрано " + picked.length : count(picked.length)}</b>
      {!removed && (
        <button
          className="flat"
          title="Копировать текст"
          aria-label="Копировать текст"
          disabled={locked || !words.length}
          onClick={() => void ask("copy")}
        >
          <Icon name="copy" size={23} />
        </button>
      )}
      <button
        className="flat danger"
        title="Удалить"
        aria-label="Удалить"
        disabled={!picked.length}
        onClick={() => void ask("delete")}
      >
        <Icon name="trash" size={23} />
      </button>
      <button
        className="flat"
        title="Переслать"
        aria-label="Переслать"
        disabled={locked || !live.length || live.length < picked.length}
        onClick={() => void ask("share")}
      >
        <Icon name="forward" size={24} />
      </button>
      {step === "share" && !locked && (
        <Share
          chat={chat}
          dialogs={dialogs}
          messages={live}
          report={report}
          done={close}
          close={() => setStep(undefined)}
        />
      )}
      {step === "delete" && rights && (
        <RemoveMany
          chat={chat}
          picked={picked}
          rights={live.length ? rights : undefined}
          close={() => setStep(undefined)}
          remove={(revoke) => {
            setStep(undefined)
            command({
              kind: "many",
              chat: chat.id,
              ids: picked.map((m) => m.id),
              action: { kind: "delete", revoke },
            })
              .then(removed ?? close)
              .catch((e) => report(explain(e)))
          }}
        />
      )}
    </div>
  )
}

function RemoveMany({
  chat,
  picked,
  rights,
  remove,
  close,
}: {
  chat: SourceChat
  picked: Selected[]
  // Missing when all of them are left only on this computer.
  rights?: Rights
  remove: (revoke: boolean) => void
  close: () => void
}) {
  const [all, setAll] = useState(!!rights && !rights.local)
  const kept = picked.some((m) => m.deleted)
  return (
    <Sheet
      title={`Удалить ${count(picked.length)}?`}
      busy={false}
      close={close}
      kind="light"
    >
      {rights?.all && rights.local && !chat.saved && (
        <label className="check">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
          />
          {chat.kind === "user"
            ? `Удалить и у собеседника (${chat.title})`
            : "Удалить у всех"}
        </label>
      )}
      <small>
        {kept
          ? "Сохранённые копии исчезнут и с этого компьютера."
          : "Своё удалённое исчезнет и из этого чата, и с компьютера."}
      </small>
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button className="danger" onClick={() => remove(all)}>
          Удалить
        </button>
      </div>
    </Sheet>
  )
}

// Where something may be written, the own notes first.
function useWritable(dialogs: Dialog[], query: string) {
  const rows = useMemo(
    () =>
      dialogs
        .filter((d) => d.write)
        .sort((a, b) => Number(b.saved) - Number(a.saved)),
    [dialogs],
  )
  const wanted = query.trim().toLowerCase()
  return rows
    .filter((d) => d.title.toLowerCase().includes(wanted))
    .slice(0, 200)
}
// In which chat a message of another one is answered. One press is enough: the words are
// written there.
export function AnswerIn({
  dialogs,
  pick,
  close,
}: {
  dialogs: Dialog[]
  pick: (to: number) => void
  close: () => void
}) {
  const [query, setQuery] = useState("")
  const list = useWritable(dialogs, query)
  return (
    <Sheet
      title="Ответить в другом чате"
      busy={false}
      close={close}
      kind="light share"
    >
      <input
        autoFocus
        type="search"
        placeholder="В каком чате"
        aria-label="В каком чате"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !query.trim() || !list[0]) return
          e.preventDefault()
          pick(list[0].id)
        }}
      />
      <div className="people">
        {list.map((d) => (
          <button key={d.id} onClick={() => pick(d.id)}>
            <Avatar chat={d} />
            <span className="with-badge">
              <span dir="auto">{clean(d.title) || "Без имени"}</span>
              <Badge who={d} still />
            </span>
          </button>
        ))}
        {!list.length && <small>Нет совпадений в загруженных чатах</small>}
      </div>
    </Sheet>
  )
}
// To whom the messages go. Several chats at once, with words of the own.
export function Share({
  chat,
  dialogs,
  messages,
  report,
  done,
  close,
}: {
  chat: Pick<Dialog, "id">
  dialogs: Dialog[]
  messages: Pick<Selected, "id" | "caption">[]
  report: (text: string) => void
  done: () => void
  close: () => void
}) {
  const [query, setQuery] = useState("")
  const [to, setTo] = useState<number[]>([])
  const [text, setText] = useState("")
  const [copy, setCopy] = useState(false)
  const [bare, setBare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<Point>()
  const wanted = query.trim()
  const list = useWritable(dialogs, query)
  async function send(how?: How) {
    if (!to.length || busy) return
    setBusy(true)
    const results = await Promise.allSettled(
      to.map((target) =>
        command({
          kind: "many",
          chat: chat.id,
          ids: messages.map((m) => m.id),
          action: { kind: "forward", target, text, copy, bare, how },
        }),
      ),
    )
    const failed = results.find((r) => r.status === "rejected")
    if (failed) report(explain(failed.reason))
    else {
      const one = to.length === 1 && dialogs.find((d) => d.id === to[0])
      report(
        how?.at
          ? "Будет отправлено позже."
          : one
            ? `Переслано: ${one.title}`
            : `Переслано в ${plural(to.length, "чат", "чата", "чатов")}.`,
      )
    }
    close()
    done()
  }
  return (
    <Sheet title="Переслать" busy={busy} close={close} kind="light share">
      <input
        autoFocus
        type="search"
        placeholder="Кому"
        aria-label="Кому"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // Enter takes the first one that was found.
          if (e.key !== "Enter" || !list[0]) return
          e.preventDefault()
          if (wanted) {
            if (!to.includes(list[0].id)) setTo([...to, list[0].id])
            setQuery("")
          } else void send()
        }}
      />
      <div className="people">
        {list.map((d) => {
          const on = to.includes(d.id)
          return (
            <button
              key={d.id}
              role="checkbox"
              aria-checked={on}
              onClick={() =>
                setTo(on ? to.filter((id) => id !== d.id) : [...to, d.id])
              }
            >
              <Avatar chat={d} />
              <span className="with-badge">
                <span dir="auto">{clean(d.title) || "Без имени"}</span>
                <Badge who={d} still />
              </span>
              <i className="tick" />
            </button>
          )
        })}
        {!list.length && <small>Нет совпадений в загруженных чатах</small>}
      </div>
      <footer>
        <div className="chips">
          <button aria-pressed={copy} onClick={() => setCopy(!copy)}>
            Без имени автора
          </button>
          {messages.some((m) => m.caption) && (
            <button
              aria-pressed={copy && bare}
              onClick={() => {
                // A caption can only be left out of a copy.
                setBare(!(copy && bare))
                if (!(copy && bare)) setCopy(true)
              }}
            >
              Без подписей
            </button>
          )}
        </div>
        <div className="share-line">
          <input
            placeholder="Добавить слова"
            aria-label="Добавить слова"
            maxLength={4096}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send()
            }}
          />
          <button
            className="primary"
            disabled={!to.length}
            onClick={() => void send()}
            onContextMenu={(e) => {
              e.preventDefault()
              if (to.length) setMenu({ x: e.clientX, y: e.clientY })
            }}
          >
            Переслать{to.length > 1 ? " · " + to.length : ""}
          </button>
        </div>
      </footer>
      {menu && (
        <HowMenu
          at={menu}
          chat={
            to.length === 1 ? dialogs.find((d) => d.id === to[0]) : undefined
          }
          send={(how) => void send(how)}
          close={() => setMenu(undefined)}
        />
      )}
    </Sheet>
  )
}
