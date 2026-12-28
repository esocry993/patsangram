import { useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { command, explain, set } from "./inbox"
import { inspect } from "./native"
import { Group } from "./Options"
import { phone, tap } from "./phone"
import { Sheet } from "./Picker"
import { day, time } from "./when"

type Session = {
  id: string
  current: boolean
  app: string
  device: string
  system: string
  // The end of the name of the type in TDLib: Iphone, Windows, Chrome.
  kind?: string
  active: number
  place: string
}
const sign = (s: Session) =>
  /Iphone|Ipad|Android/.test(s.kind ?? "")
    ? "mobile"
    : /Brave|Chrome|Edge|Firefox|Opera|Safari|Vivaldi/.test(s.kind ?? "")
      ? "web"
      : "device"

export function Devices() {
  const [list, setList] = useState<Session[]>()
  const [failed, setFailed] = useState("")
  // The one that is about to be ended, or all of them.
  const [sure, setSure] = useState("")
  const [scan, setScan] = useState(false)
  const load = () =>
    inspect<Session[]>({ kind: "sessions" })
      .then(setList)
      .catch(() => setFailed("Не удалось получить список устройств."))
  useEffect(() => void load(), [])
  const end = (what: Promise<void>) =>
    void what
      .then(() => {
        setFailed("")
        setSure("")
        return load()
      })
      .catch(() => setFailed("Telegram не завершил сеанс. Попробуйте позже."))
  const row = (d: Session) => (
    <article className="session" key={d.id}>
      <Icon name={sign(d)} size={34} />
      <span>
        <b>
          {d.device || d.app}
          {d.current ? " · это устройство" : ""}
        </b>
        <small>
          {d.app} · {d.system}
        </small>
        <small>
          {d.place}
          {d.current ? "" : ` · ${day(d.active)} в ${time(d.active)}`}
        </small>
      </span>
      {!d.current &&
        (sure === d.id ? (
          <button
            className="danger"
            onClick={() => end(command({ kind: "terminate", session: d.id }))}
          >
            Точно завершить
          </button>
        ) : (
          <button onClick={() => setSure(d.id)}>Завершить</button>
        ))}
    </article>
  )
  const others = list?.filter((d) => !d.current) ?? []
  return (
    <>
      {phone && (
        <>
          <Laptop />
          <p className="note top link-note">
            Чтобы войти на компьютере, откройте там вход по QR-коду и наведите
            на него камеру телефона.
          </p>
          <button className="primary wide" onClick={() => setScan(true)}>
            <Icon name="qr" size={20} />
            Подключить компьютер
          </button>
        </>
      )}
      {failed && <p role="alert">{failed}</p>}
      {!list && !failed && <p>Загрузка…</p>}
      {list && (
        <Group>
          {list.filter((d) => d.current).map(row)}
          {others.length > 1 && (
            <button
              className="wide danger"
              onClick={() =>
                sure === "all"
                  ? end(set("terminateAllOtherSessions", {}))
                  : setSure("all")
              }
            >
              {sure === "all"
                ? "Точно завершить все, кроме этого"
                : "Завершить все другие сеансы"}
            </button>
          )}
        </Group>
      )}
      {others.length > 0 && (
        <Group title="Другие сеансы">{others.map(row)}</Group>
      )}
      {scan && (
        <Scan
          close={() => {
            setScan(false)
            void load()
          }}
        />
      )}
    </>
  )
}

// The camera looks for the code that a computer shows while entering.
function Scan({ close }: { close: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<"look" | "found" | "done">("look")
  const [failed, setFailed] = useState("")
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    let timer = 0
    let stream: MediaStream | undefined
    setState("look")
    const stop = () => {
      live = false
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    void (async () => {
      const [{ default: read }, camera] = await Promise.all([
        import("jsqr"),
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }),
      ])
      stream = camera
      if (!live) return stop()
      const eye = video.current!
      eye.srcObject = camera
      await eye.play()
      const canvas = document.createElement("canvas")
      const SIDE = 480
      canvas.width = canvas.height = SIDE
      const g = canvas.getContext("2d", { willReadFrequently: true })!
      const look = () => {
        if (!live) return
        const side = Math.min(eye.videoWidth, eye.videoHeight)
        if (side) {
          const x = (eye.videoWidth - side) / 2
          const y = (eye.videoHeight - side) / 2
          g.drawImage(eye, x, y, side, side, 0, 0, SIDE, SIDE)
          const { data } = g.getImageData(0, 0, SIDE, SIDE)
          const link = read(data, SIDE, SIDE)?.data
          // Any other code is not about entering, and is passed by.
          if (link && /^tg:\/\/login\?token=[\w=-]+$/.test(link)) {
            eye.pause()
            tap()
            setState("found")
            stop()
            set("confirmQrCodeAuthentication", { link }).then(
              () => {
                tap()
                setState("done")
              },
              (e) => setFailed(explain(e)),
            )
            return
          }
        }
        timer = window.setTimeout(look, 120)
      }
      look()
    })().catch(() => {
      if (live)
        setFailed(
          "Камера недоступна. Разрешите её в настройках iPhone, раздел «Поцанграмм».",
        )
    })
    return stop
  }, [again])
  return (
    <Sheet
      title="Подключить компьютер"
      busy={false}
      close={close}
      kind="light scan"
    >
      <figure className="scan-eye" data-state={failed ? "failed" : state}>
        <video ref={video} muted playsInline aria-label="Камера" />
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d="M4 26V12a8 8 0 0 1 8-8h14M74 4h14a8 8 0 0 1 8 8v14M96 74v14a8 8 0 0 1-8 8H74M26 96H12a8 8 0 0 1-8-8V74" />
        </svg>
        {state === "done" && <Icon name="check" size={64} />}
      </figure>
      <p role={failed ? "alert" : "status"}>
        {failed ||
          (state === "done"
            ? "Готово, компьютер вошёл в аккаунт."
            : state === "found"
              ? "Код найден, входим…"
              : "Наведите камеру на QR-код на экране компьютера.")}
      </p>
      {state === "done" ? (
        <button className="primary wide" onClick={close}>
          Готово
        </button>
      ) : (
        failed && (
          <button
            className="primary wide"
            onClick={() => {
              setFailed("")
              setAgain((n) => n + 1)
            }}
          >
            Ещё раз
          </button>
        )
      )}
    </Sheet>
  )
}

// The lid opens, the code is read, and there are the chats. Again when it is pressed.
function Laptop() {
  const [turn, setTurn] = useState(0)
  const dots = "1101011 1000101 1011100 0010111 1101001 0100011 1011101".split(
    " ",
  )
  return (
    <button
      className="drawer-art laptop-art"
      aria-hidden
      tabIndex={-1}
      onClick={() => {
        tap()
        setTurn((n) => n + 1)
      }}
    >
      <svg key={turn} viewBox="0 0 150 104" width="150" height="104">
        <g className="lid">
          <rect
            x="25"
            y="6"
            width="100"
            height="72"
            rx="7"
            fill="#39424f"
            stroke="#1d232c"
            strokeWidth="3"
          />
          <rect x="31" y="12" width="88" height="60" rx="3" fill="#f6f8fb" />
          <g className="lid-code" fill="#1d232c">
            {dots.map((line, y) =>
              [...line].map(
                (on, x) =>
                  on === "1" && (
                    <rect
                      key={x + "." + y}
                      x={57.5 + x * 5}
                      y={24.5 + y * 5}
                      width="4.600"
                      height="4.600"
                      rx="1"
                    />
                  ),
              ),
            )}
          </g>
          <g className="lid-chats">
            <rect x="31" y="12" width="88" height="60" rx="3" fill="#a9d2a0" />
            <path
              d="M34 12h23v60H34a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3Z"
              fill="#fff"
            />
            {["#e2574c", "#4b8df0", "#f2b134", "#8b6cf0"].map((tone, i) => (
              <g key={tone}>
                <circle cx="38" cy={20 + i * 14} r="4" fill={tone} />
                <path
                  d={`M45 ${18 + i * 14}h9M45 ${22.5 + i * 14}h6`}
                  stroke="#c3cad3"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </g>
            ))}
            <rect x="62" y="19" width="30" height="10" rx="5" fill="#fff" />
            <rect x="82" y="34" width="32" height="10" rx="5" fill="#e6ffd1" />
            <rect x="62" y="49" width="22" height="10" rx="5" fill="#fff" />
          </g>
        </g>
        <path
          d="M10 80h130l-5 11a6 6 0 0 1-5.500 3.500h-109A6 6 0 0 1 15 91Z"
          fill="#c9d1db"
          stroke="#1d232c"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d="M62 81h26l-2 4H64Z" fill="#8e99a8" />
      </svg>
    </button>
  )
}
