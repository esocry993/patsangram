import { useEffect, useState } from "react"
import { onLeave } from "./ipc"
import { command, explain, type Button, type Keyboard } from "./inbox"
import type { Dialog, Message } from "./inbox"
import { Icon } from "./icons"
import { inspect, quietly } from "./native"
import { Sheet, type Point } from "./Picker"
import { PollMaker } from "./Polls"
import { CustomEmoji } from "./StickerArt"

const closed = "Эта кнопка работает только в официальном приложении Telegram"
const Face = ({ icon, text }: { icon: string; text: string }) => (
  <>
    {icon && <CustomEmoji id={icon} alt="" />}
    <span dir="auto">{text}</span>
  </>
)

// The answers that a bot has prepared, under the message line.
export function Keys({
  chat,
  keyboard,
  sent,
  report,
}: {
  chat: Dialog
  keyboard: Keyboard
  sent: () => void
  report: (text: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<[number, number]>()
  const [poll, setPoll] = useState(false)
  function press(row: number, column: number) {
    setAsked(undefined)
    setBusy(true)
    command({ kind: "press", chat: chat.id, row, column })
      .then(sent)
      .catch((e) => report(explain(e)))
      .finally(() => setBusy(false))
  }
  return (
    <div className="keys" role="group" aria-label="Ответы бота">
      {keyboard.rows.map((row, y) => (
        <div key={y}>
          {row.map((k, x) => (
            <button
              key={x}
              type="button"
              className={k.style}
              disabled={busy || k.act === "other"}
              title={k.act === "other" ? closed : undefined}
              onClick={() =>
                k.act === "phone"
                  ? setAsked([y, x])
                  : k.act === "poll"
                    ? setPoll(true)
                    : press(y, x)
              }
            >
              <Face {...k} />
            </button>
          ))}
        </div>
      ))}
      {asked && (
        <Sheet
          title="Отправить номер?"
          busy={false}
          kind="light"
          close={() => setAsked(undefined)}
        >
          <p>Бот «{chat.title}» получит ваш номер телефона и имя из профиля.</p>
          <div className="buttons">
            <button onClick={() => setAsked(undefined)}>Отмена</button>
            <button className="primary" onClick={() => press(...asked)}>
              Отправить
            </button>
          </div>
        </Sheet>
      )}
      {poll && <PollMaker chat={chat} close={() => setPoll(false)} />}
    </div>
  )
}

type Answer = { text: string; alert: boolean; url: string }
// The buttons under a message of a bot.
export function Buttons({
  chat,
  message,
  person,
  report,
}: {
  chat: number
  message: Message
  person: (id: number) => void
  report: (text: string) => void
}) {
  const [busy, setBusy] = useState("")
  const [answer, setAnswer] = useState<Answer>()
  async function press(b: Button, row: number, column: number) {
    if (b.act === "user") return person(b.user!)
    if (b.act === "copy")
      return void navigator.clipboard
        .writeText(b.value!)
        .then(() => report("Скопировано."))
        .catch(() => {})
    const at = row + "/" + column
    setBusy(at)
    try {
      const a = await inspect<Answer>({
        kind: "press",
        chat,
        id: message.id,
        row,
        column,
      })
      if (a.alert || a.url) setAnswer(a)
      else if (a.text) report(a.text)
    } catch {
      report("Бот не ответил.")
    } finally {
      setBusy((now) => (now === at ? "" : now))
    }
  }
  const web = (url: string) => /^https?:\/\//i.test(url)
  return (
    <div className="bot-buttons">
      {message.buttons!.map((row, y) => (
        <div key={y}>
          {row.map((b, x) =>
            b.act === "url" && web(b.value!) ? (
              <a
                key={x}
                className={b.style}
                href={b.value}
                title={b.value}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Face {...b} />
                <Icon name="arrowout" size={13} />
              </a>
            ) : (
              <button
                key={x}
                className={b.style}
                data-busy={busy === y + "/" + x || undefined}
                disabled={b.act === "other"}
                title={b.act === "other" ? closed : undefined}
                onClick={() => void press(b, y, x)}
              >
                <Face {...b} />
              </button>
            ),
          )}
        </div>
      ))}
      {answer && (
        <Sheet
          title={answer.url ? "Бот открывает ссылку" : "Ответ бота"}
          busy={false}
          kind="light"
          close={() => setAnswer(undefined)}
        >
          {answer.text && <p dir="auto">{answer.text}</p>}
          {answer.url && <p className="note">{answer.url}</p>}
          <div className="buttons">
            <button onClick={() => setAnswer(undefined)}>Закрыть</button>
            {web(answer.url) && (
              <a
                className="primary"
                href={answer.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setTimeout(() => setAnswer(undefined))}
              >
                Открыть
              </a>
            )}
          </div>
        </Sheet>
      )}
    </div>
  )
}

type Commands = {
  commands: { name: string; about: string }[]
  button: string
}
const known = new Map<number, Commands>()
onLeave(() => known.clear())
// "Меню" beside the message line: everything that the bot understands.
export function BotMenu({
  chat,
  sent,
  report,
}: {
  chat: Dialog
  sent: () => void
  report: (text: string) => void
}) {
  const [list, setList] = useState(known.get(chat.peer))
  const [at, setAt] = useState<Point>()
  useEffect(() => {
    let live = true
    quietly<Commands>({ kind: "commands", id: chat.peer })
      .then((c) => {
        known.set(chat.peer, c)
        if (live) setList(c)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [chat.peer])
  if (!list?.commands.length) return null
  return (
    <>
      <button
        type="button"
        className="bot-menu"
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setAt({ x: box.left, y: box.top - 8 })
        }}
      >
        Меню
      </button>
      {at && (
        <Sheet
          title="Команды бота"
          busy={false}
          at={at}
          kind="bot-commands"
          close={() => setAt(undefined)}
        >
          {list.commands.map((c) => (
            <button
              key={c.name}
              className="row"
              onClick={() => {
                setAt(undefined)
                command({
                  kind: "send",
                  chat: chat.id,
                  text: "/" + c.name,
                  entities: [],
                })
                  .then(sent)
                  .catch((e) => report(explain(e)))
              }}
            >
              <span dir="auto">{c.about || c.name}</span>
              <small>/{c.name}</small>
            </button>
          ))}
        </Sheet>
      )}
    </>
  )
}
