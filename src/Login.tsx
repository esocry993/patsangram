import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { dropAccount, useAccounts } from "./roster"
import {
  again,
  explained,
  grouped,
  lasting,
  sent,
  type Action,
  type View,
} from "./auth"
import { Icon } from "./icons"
import { account } from "./ipc"
import { Tongues } from "./Language"
import { forget, Phone } from "./Phone"
import { qr } from "./qr"
import { isRenewed, Update } from "./Update"

type Props = { view: View; submit: (action: Action) => Promise<void> }

// The way into an account, one question at a time.
export function Login({ view, submit }: Props) {
  // Whoever enters for the first time has no news to read.
  useEffect(() => void isRenewed(), [])
  const { list } = useAccounts()
  const { step, busy, network } = view
  const [stuck, setStuck] = useState("")
  // Somebody who has pressed "Забыли пароль?" and got the letter.
  const letter = step === "password" && !!view.details.mail
  const say = stuck || explained(view)
  useEffect(() => {
    const slot = account()
    return () => forget(slot)
  }, [])
  const others = list.length > 1
  const leave = () =>
    dropAccount(account()).catch((e: unknown) => setStuck(String(e)))
  return (
    <main className="login">
      {others && !["starting", "closing"].includes(step) && (
        <button className="login-back" onClick={leave}>
          <Icon name="back" size={20} />
          Назад
        </button>
      )}
      {["setup", "phone", "qr"].includes(step) && <Tongues />}
      <section key={letter ? "letter" : step} aria-busy={busy}>
        <Question {...{ view, submit, letter }}>
          <p role="alert" className={say ? "login-error" : "login-error none"}>
            {say}
          </p>
        </Question>
      </section>
      {/* A version that cannot let anybody in has to be replaced from here. */}
      <Update report={setStuck} />
      <footer>
        {network === "offline" ? (
          <span className="login-net">Нет сети. Ждём подключения.</span>
        ) : (
          "Неофициальный клиент Telegram. Сессия хранится на этом компьютере и защищена Windows."
        )}
      </footer>
    </main>
  )
}

function Question({
  view,
  submit,
  letter,
  children,
}: Props & { letter: boolean; children: ReactNode }) {
  const { step, busy, details: d } = view
  const number = (
    <button
      type="button"
      className="link"
      onClick={() => void submit({ kind: "restart" })}
    >
      {step === "qr" ? "Войти по номеру телефона" : "Другой номер"}
    </button>
  )
  switch (step) {
    case "setup":
      return (
        <Form
          title="Подключение к Telegram"
          about="Нужно один раз. Создайте приложение на my.telegram.org в разделе API development tools и введите его данные."
          busy={busy}
          send={(data) =>
            submit({
              kind: "setup",
              id: Number(data.get("id")),
              hash: String(data.get("value")).trim(),
            })
          }
          after={children}
        >
          <Field
            name="id"
            label="API ID"
            inputMode="numeric"
            pattern="\d{1,10}"
            title="Только цифры"
            autoFocus
          />
          <Field
            name="value"
            label="API hash"
            type="password"
            pattern="\s*[a-fA-F0-9]{32}\s*"
            title="32 символа: цифры и буквы от a до f"
          />
        </Form>
      )
    case "phone":
      return (
        <Form
          title="Ваш номер телефона"
          about="Тот, к которому привязан Telegram."
          busy={busy}
          send={(data) =>
            submit({ kind: "phone", value: String(data.get("value")) })
          }
          after={children}
          more={
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => void submit({ kind: "qr" })}
            >
              Войти по QR-коду
            </button>
          }
        >
          <Phone name="value" place={d.country} />
        </Form>
      )
    case "qr":
      return (
        <div className="login-body">
          <Matrix text={d.link} />
          <h1>Вход по QR-коду</h1>
          <ol>
            <li>Откройте Telegram на телефоне.</li>
            <li>Настройки → Устройства → Подключить устройство.</li>
            <li>Наведите камеру на этот код.</li>
          </ol>
          {children}
          {number}
        </div>
      )
    case "code":
    case "emailCode":
      return (
        <Code
          key={d.way + d.next}
          {...{ view, submit }}
          more={
            <>
              <Again {...{ view, submit }} />
              {number}
            </>
          }
        >
          {children}
        </Code>
      )
    case "email":
      return (
        <Form
          title="Ваша почта"
          about="Telegram просит почту для входа. На неё придёт код."
          busy={busy}
          send={(data) =>
            submit({ kind: "email", value: String(data.get("value")).trim() })
          }
          after={children}
          more={number}
        >
          <Field name="value" label="Почта" type="email" autoFocus />
        </Form>
      )
    case "password":
      return letter ? (
        <Form
          title="Новый пароль"
          about={`Код для сброса отправлен на ${d.mail}. Новый пароль заменит прежний.`}
          busy={busy}
          send={(data) =>
            submit({
              kind: "renew",
              code: String(data.get("code")).trim(),
              value: String(data.get("value")),
              hint: String(data.get("hint")).trim(),
            })
          }
          after={children}
          more={number}
        >
          <Field name="code" label="Код из письма" autoFocus />
          <Field name="value" label="Новый пароль" type="password" />
          <Field name="hint" label="Подсказка, если нужна" optional />
        </Form>
      ) : (
        <Form
          title="Облачный пароль"
          about="У этого аккаунта включена двухэтапная проверка."
          busy={busy}
          send={(data) =>
            submit({ kind: "password", value: String(data.get("value")) })
          }
          after={children}
          more={
            <>
              {d.recover && (
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => void submit({ kind: "recover" })}
                >
                  Забыли пароль?
                </button>
              )}
              {number}
            </>
          }
        >
          <Field
            name="value"
            label="Пароль"
            type="password"
            note={d.hint && "Подсказка: " + d.hint}
            autoFocus
          />
        </Form>
      )
    case "unregistered":
      return (
        <Words
          title="Аккаунта с этим номером нет"
          about="Новый аккаунт можно создать только в официальном приложении Telegram. Создайте его там и возвращайтесь."
        >
          {children}
          {number}
        </Words>
      )
    case "closing":
    case "closed":
      return (
        <Words title="Выходим из аккаунта" about="Это займёт пару секунд." />
      )
    case "failed":
      return (
        <Words
          title="Не удалось открыть аккаунт"
          about="Перезапустите программу. Если не поможет, переустановите её: переписка от этого не пропадёт."
        >
          {children}
        </Words>
      )
    default:
      return (
        <Words
          title="Нужен другой способ входа"
          about="Telegram попросил шаг, который доступен только в официальном приложении. Войдите сначала там, потом здесь по QR-коду."
        >
          {children}
          {number}
        </Words>
      )
  }
}

const Words = ({
  title,
  about,
  children,
}: {
  title: string
  about: string
  children?: ReactNode
}) => (
  <div className="login-body">
    <img src="/mark.svg" alt="" />
    <h1>{title}</h1>
    <p>{about}</p>
    {children}
  </div>
)

function Form({
  title,
  about,
  busy,
  send,
  children,
  after,
  more,
}: {
  title: string
  about: string
  busy: boolean
  send: (data: FormData) => void
  children: ReactNode
  after: ReactNode
  more?: ReactNode
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!busy) send(new FormData(e.currentTarget))
  }
  return (
    <form className="login-body" onSubmit={submit} autoComplete="off">
      <img src="/mark.svg" alt="" />
      <h1>{title}</h1>
      <p>{about}</p>
      {children}
      {after}
      <button className="go" disabled={busy}>
        <span>Продолжить</span>
        {busy && <i className="wheel" aria-label="Подождите" />}
      </button>
      {more && <div className="login-more">{more}</div>}
    </form>
  )
}

function Field({
  label,
  note,
  optional,
  ...rest
}: {
  label: string
  note?: string
  optional?: boolean
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="login-field">
      <input
        aria-label={label}
        placeholder={label}
        required={!optional}
        autoComplete={rest.type === "password" ? "new-password" : "off"}
        spellCheck={false}
        {...rest}
      />
      {note && <small dir="auto">{note}</small>}
    </label>
  )
}

function Code({
  view,
  submit,
  more,
  children,
}: Props & { more: ReactNode; children: ReactNode }) {
  const { step, busy, error, details: d } = view
  const [value, setValue] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const mail = step === "emailCode"
  const words = d.way === "word" || d.way === "phrase"
  const about = mail
    ? `Код отправлен на почту${d.mail && " " + d.mail}.`
    : sent(d)
  const send = (value: string) =>
    submit({ kind: mail ? "emailCode" : "code", value: value.trim() })
  const cells = !words && d.length > 1 && d.length <= 10
  // The digits that were wrong shake for a moment and go, new ones may be typed at once.
  const [wrong, setWrong] = useState("")
  // A wrong code is typed again from the beginning.
  useEffect(() => {
    if (!error) return
    setWrong(value)
    setValue("")
    input.current?.focus()
    const timer = setTimeout(() => setWrong(""), 520)
    return () => clearTimeout(timer)
  }, [error, view.revision])
  const type = (text: string) => {
    const next = words ? text : text.replace(mail ? /\s/g : /\D/g, "")
    setWrong("")
    setValue(next)
    // The last digit is enough, nothing has to be pressed.
    if (!words && !busy && d.length > 1 && next.length === d.length)
      void send(next)
  }
  return (
    <Form
      title="Введите код"
      about={about}
      busy={busy}
      send={() => void send(value)}
      after={children}
      more={more}
    >
      {cells ? (
        <Cells
          input={input}
          size={d.length}
          text={value}
          wrong={wrong}
          busy={busy}
          inputMode={mail ? "text" : "numeric"}
          type={type}
        />
      ) : (
        <label className="login-field">
          <input
            ref={input}
            className={words ? "" : "digits"}
            aria-label="Код"
            placeholder={words ? "Текст из SMS" : "Код"}
            value={value}
            onChange={(e) => type(e.target.value)}
            inputMode={words || mail ? "text" : "numeric"}
            maxLength={words ? 128 : 16}
            autoComplete="one-time-code"
            spellCheck={false}
            required
            autoFocus
          />
        </label>
      )}
      {!mail && d.phone && !about.includes(grouped(d.phone)) && (
        <small className="login-to">{grouped(d.phone)}</small>
      )}
    </Form>
  )
}

// A cell for every digit. Under them lies one real field, so a paste, the keyboard and the
// hints of the system work as they do everywhere. The digit under the caret is always chosen:
// what is typed next takes its place.
function Cells({
  input,
  size,
  text,
  wrong,
  busy,
  inputMode,
  type,
}: {
  input: RefObject<HTMLInputElement | null>
  size: number
  text: string
  wrong: string
  busy: boolean
  inputMode: "text" | "numeric"
  type: (text: string) => void
}) {
  // Nothing while the field is not in use.
  const [at, setAt] = useState<number>()
  const go = (to: number) => {
    const own = input.current!
    const from = Math.max(0, Math.min(to, own.value.length))
    own.setSelectionRange(from, Math.min(from + 1, own.value.length))
    setAt(Math.min(from, size - 1))
  }
  const look = () => {
    const own = input.current
    if (!own || document.activeElement !== own) return
    const [from, to] = [own.selectionStart ?? 0, own.selectionEnd ?? 0]
    if (from === to && from < own.value.length) return go(from)
    setAt(Math.min(from, size - 1))
  }
  useEffect(look, [text])
  return (
    <label
      className="login-cells"
      data-wrong={!!wrong || undefined}
      data-busy={busy || undefined}
    >
      <input
        ref={input}
        aria-label="Код"
        value={text}
        maxLength={size}
        inputMode={inputMode}
        autoComplete="one-time-code"
        spellCheck={false}
        required
        autoFocus
        onChange={(e) => type(e.target.value)}
        // A code is often copied with spaces, and the length of the field would cut it.
        onPaste={(e) => {
          e.preventDefault()
          const all = e.clipboardData.getData("text").replace(/[\s-]/g, "")
          const own = e.currentTarget
          const from = all.length >= size ? 0 : (own.selectionStart ?? 0)
          type((text.slice(0, from) + all).slice(0, size))
        }}
        onSelect={look}
        onFocus={look}
        onBlur={() => setAt(undefined)}
        onKeyDown={(e) => {
          if (e.shiftKey || e.ctrlKey || e.altKey) return
          const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
          if (!by) return
          e.preventDefault()
          go((e.currentTarget.selectionStart ?? 0) + by)
        }}
        onPointerDown={(e) => {
          e.preventDefault()
          const own = e.currentTarget
          const box = own.getBoundingClientRect()
          own.focus()
          go(Math.floor(((e.clientX - box.left) / box.width) * size))
        }}
      />
      {Array.from({ length: size }, (_, i) => {
        const sign = (text || wrong)[i]
        return (
          <span key={i} aria-hidden data-on={at === i || undefined}>
            {sign ? <b key={sign}>{sign}</b> : null}
          </span>
        )
      })}
    </label>
  )
}

// Telegram allows the next code only after a while.
function Again({ view, submit }: Props) {
  const { step, busy, details: d } = view
  const [left, setLeft] = useState(d.wait)
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [left])
  if (step === "code" && !d.next) return null
  return (
    <button
      type="button"
      className="link"
      disabled={busy || left > 0}
      onClick={() => void submit({ kind: "resend" })}
    >
      {again(d.next)}
      {left > 0 && " через " + lasting(left)}
    </button>
  )
}

// Always dark on white, in every theme: this is what a camera reads best.
function Matrix({ text }: { text: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current
    if (!c || !text) return
    let m: boolean[][]
    try {
      m = qr(text)
    } catch {
      return
    }
    const dot = 8
    c.width = c.height = m.length * dot
    const g = c.getContext("2d")!
    g.fillStyle = "#fff"
    g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = "#0e1621"
    m.forEach((row, y) =>
      row.forEach((on, x) => on && g.fillRect(x * dot, y * dot, dot, dot)),
    )
  }, [text])
  return (
    <figure className="login-qr">
      <canvas ref={canvas} aria-label="QR-код для входа" />
      <img src="/mini.svg" alt="" />
    </figure>
  )
}
