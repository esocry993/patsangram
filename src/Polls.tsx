import { useState } from "react"
import { Icon } from "./icons"
import { command, explain, set, type Message } from "./inbox"
import { Switch } from "./Options"
import { Sheet } from "./Picker"
import { clean } from "./settings"
import { plural } from "./when"

// A poll in the chat. One press votes, several answers are chosen first and then sent.
export function PollView({
  message: m,
  chat,
  still,
}: {
  message: Message
  chat: number
  // A chat that is only looked at.
  still?: boolean
}) {
  const p = m.poll!
  const [marked, setMarked] = useState<number[]>([])
  const [error, setError] = useState("")
  const voted = p.options.some((o) => o.chosen)
  // Some polls keep the numbers secret until the end.
  const results = p.closed || p.seen
  const open = !still && !p.closed && !voted && m.state === "sent"
  const vote = (ids: number[]) => {
    setError("")
    set("setPollAnswer", { chat_id: chat, message_id: m.id, option_ids: ids })
      .then(() => setMarked([]))
      .catch((e) => setError(explain(e)))
  }
  return (
    <div className="poll">
      <b dir="auto">{clean(p.question)}</b>
      <small>
        {p.closed
          ? "Опрос завершён"
          : p.quiz
            ? p.anonymous
              ? "Анонимная викторина"
              : "Викторина"
            : p.anonymous
              ? "Анонимный опрос"
              : "Открытый опрос"}
      </small>
      {p.options.map((o, i) => (
        <button
          key={i}
          disabled={!open}
          data-chosen={o.chosen || undefined}
          data-right={(p.quiz && results && o.right) || undefined}
          data-wrong={(p.quiz && o.chosen && !o.right) || undefined}
          onClick={() =>
            p.multiple
              ? setMarked((old) =>
                  old.includes(i) ? old.filter((x) => x !== i) : [...old, i],
                )
              : vote([i])
          }
        >
          {results ? (
            <em>{o.percent}%</em>
          ) : (
            <i
              data-on={marked.includes(i) || o.busy || o.chosen || undefined}
            />
          )}
          <span dir="auto">
            {clean(o.text)}
            {results && (
              <u aria-hidden>
                <s style={{ width: `${Math.max(o.percent, 1)}%` }} />
              </u>
            )}
          </span>
          {o.chosen && <Icon name="check" size={15} />}
        </button>
      ))}
      {results && p.note && <small dir="auto">{clean(p.note)}</small>}
      {error && <small role="alert">{error}</small>}
      {marked.length > 0 ? (
        <button className="poll-vote" onClick={() => vote(marked)}>
          Голосовать
        </button>
      ) : (
        <small className="poll-total">
          {p.total
            ? plural(p.total, "голос", "голоса", "голосов")
            : "Пока нет голосов"}
          {voted && p.again && !p.closed && !still && (
            <button className="link" onClick={() => vote([])}>
              Отменить голос
            </button>
          )}
        </small>
      )}
    </div>
  )
}

export function PollMaker({
  chat,
  close,
}: {
  chat: { id: number; kind: string }
  close: () => void
}) {
  const [question, setQuestion] = useState("")
  const [options, setOptions] = useState(["", ""])
  const [anonymous, setAnonymous] = useState(true)
  const [multiple, setMultiple] = useState(false)
  const [right, setRight] = useState<number>()
  const [quiz, setQuiz] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const filled = options.map((o) => o.trim()).filter(Boolean)
  const ready =
    !!question.trim() &&
    filled.length > 1 &&
    (!quiz || (right !== undefined && !!options[right]?.trim()))
  const write = (i: number, text: string) =>
    setOptions((old) => {
      const next = old.map((o, k) => (k === i ? text : o))
      // The next empty line appears by itself.
      return next.at(-1)!.trim() && next.length < 12 ? [...next, ""] : next
    })
  return (
    <Sheet title="Новый опрос" busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready) return
          setBusy(true)
          command({
            kind: "poll",
            chat: chat.id,
            poll: {
              question,
              options: filled,
              anonymous: anonymous || chat.kind === "channel",
              multiple: multiple && !quiz,
              // Empty lines are left out, so the number is counted again.
              right: quiz
                ? options.slice(0, right).filter((o) => o.trim()).length
                : null,
            },
          })
            .then(close)
            .catch((x) => {
              setError(explain(x))
              setBusy(false)
            })
        }}
      >
        <label>
          Вопрос
          <input
            autoFocus
            maxLength={255}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        <div className="poll-options">
          <small>Ответы</small>
          {options.map((o, i) => (
            <span key={i}>
              {quiz && (
                <input
                  type="radio"
                  name="right"
                  aria-label={"Верный ответ " + (i + 1)}
                  checked={right === i}
                  onChange={() => setRight(i)}
                />
              )}
              <input
                aria-label={"Ответ " + (i + 1)}
                placeholder={i > 1 ? "Ещё ответ" : "Ответ¦опрос"}
                maxLength={100}
                value={o}
                onChange={(e) => write(i, e.target.value)}
              />
            </span>
          ))}
        </div>
        {chat.kind !== "channel" && (
          <Switch label="Анонимно" on={anonymous} set={setAnonymous} />
        )}
        <Switch
          label="Несколько ответов"
          on={multiple && !quiz}
          disabled={quiz}
          set={setMultiple}
        />
        <Switch
          label="Викторина"
          note="Отметьте верный ответ"
          on={quiz}
          set={setQuiz}
        />
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={!ready}>
            Создать
          </button>
        </div>
      </form>
    </Sheet>
  )
}
