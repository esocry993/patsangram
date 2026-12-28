import { phone, tap } from "./phone"
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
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
import { forget, NumberField } from "./NumberField"
import { qr } from "./qr"

type Props = { view: View; submit: (action: Action) => Promise<void> }

// The way into an account, one question at a time.
export function Login({ view, submit }: Props) {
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
      <section key={letter ? "letter" : step} aria-busy={busy}>
        <Question {...{ view, submit, letter }}>
          <p role="alert" className={say ? "login-error" : "login-error none"}>
            {say}
          </p>
        </Question>
      </section>
      <footer>
        {network === "offline" ? (
          <span className="login-net">Нет сети. Ждём подключения.</span>
        ) : phone ? (
          "Неофициальный клиент Telegram. Сессия хранится на этом iPhone, ключ от неё в Связке ключей."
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
          art={phone && <Bell />}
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
          <NumberField name="value" place={d.country} />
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

// A telephone of somebody's grandmother. It rings once, and again when it is touched.
function Bell() {
  const [turn, setTurn] = useState(0)
  return (
    <button
      type="button"
      className="bell-art"
      aria-hidden
      tabIndex={-1}
      onClick={() => {
        tap()
        setTurn((n) => n + 1)
      }}
    >
      <svg
        key={turn}
        viewBox="0 0 120 100"
        width="108"
        height="90"
        stroke="#17100f"
        strokeWidth="4"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          className="bell-sound"
          d="M8 16 2 9M16 8l-3-7M112 16l6-7M104 8l3-7"
          fill="none"
          stroke="#f3b12f"
        />
        <g className="bell-body">
          <path d="M44 42V32M76 42V32" fill="none" strokeWidth="7" />
          <path
            d="M40 40h40c4 0 6 2 8 5l17 34c4 8 0 15-9 15H24c-9 0-13-7-9-15l17-34c2-3 4-5 8-5Z"
            fill="#b01a2e"
          />
          <path d="M27 84h66" stroke="#5c0d1d" strokeWidth="3" />
          <circle
            cx="60"
            cy="65"
            r="18.500"
            fill="#f6e3bd"
            strokeWidth="3.500"
          />
          {Array.from({ length: 9 }, (_, i) => {
            const a = ((i * 32 - 40) * Math.PI) / 180
            return (
              <circle
                key={i}
                cx={60 - Math.cos(a) * 12.2}
                cy={65 - Math.sin(a) * 12.2}
                r="2.700"
                fill="#17100f"
                stroke="none"
              />
            )
          })}
          <circle cx="60" cy="65" r="5" fill="#f3b12f" strokeWidth="2.500" />
        </g>
        <path
          className="bell-ear"
          d="M10 31C10 17 32 9 60 9s50 8 50 22c0 7-4 11-11 11H88c-6 0-9-3-10-8-1-4-8-6-18-6s-17 2-18 6c-1 5-4 8-10 8H21c-7 0-11-4-11-11Z"
          fill="#d92f43"
        />
      </svg>
    </button>
  )
}

function Form({
  title,
  art,
  about,
  busy,
  send,
  children,
  after,
  more,
}: {
  title: string
  // Instead of the face of the program.
  art?: ReactNode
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
      {art || <img src="/mark.svg" alt="" />}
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
  // A wrong code is typed again from the beginning.
  useEffect(() => {
    if (!error) return
    setValue("")
    input.current?.focus()
  }, [error])
  return (
    <Form
      title="Введите код"
      about={about}
      busy={busy}
      send={() => void send(value)}
      after={children}
      more={more}
    >
      <label className="login-field">
        <input
          ref={input}
          className={words ? "" : "digits"}
          aria-label="Код"
          placeholder={words ? "Текст из SMS" : "•".repeat(d.length || 5)}
          value={value}
          onChange={(e) => {
            const next = words
              ? e.target.value
              : e.target.value.replace(mail ? /\s/g : /\D/g, "")
            setValue(next)
            // The last digit is enough, nothing has to be pressed.
            if (!words && !busy && d.length > 1 && next.length === d.length)
              void send(next)
          }}
          inputMode={words || mail ? "text" : "numeric"}
          maxLength={words ? 128 : d.length || 16}
          autoComplete="one-time-code"
          spellCheck={false}
          required
          autoFocus
        />
      </label>
      {!mail && d.phone && !about.includes(grouped(d.phone)) && (
        <small className="login-to">{grouped(d.phone)}</small>
      )}
    </Form>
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
