import { ChannelBox } from "./ChannelBox"
import { useEffect, useState, type ReactNode } from "react"
import { command, explain, type Account as Edit } from "./inbox"
import { LeaveRow } from "./AccountList"
import { Avatar } from "./Avatar"
import { Appearance } from "./Appearance"
import { Backdrop } from "./Backdrop"
import { Badge } from "./Badge"
import { Icon } from "./icons"
import { quietly } from "./native"
import { Sheet, type Point } from "./Picker"
import { chooseFace, Crop } from "./PicturePick"
import { born, photos, profile, type Card } from "./Profile"
import { Stickers } from "./Stickers"
import { Shape } from "./Shapes"
import { status } from "./when"

const answers: Record<string, string> = {
  ok: "Имя свободно",
  occupied: "Имя уже занято",
  invalid: "Нужно от 5 символов: латиница, цифры и _",
  sale: "Это имя продаётся на Fragment",
  limit: "Слишком много публичных имён",
}
// Telegram tells about a change a moment later.
const later = (reload: () => void) => setTimeout(reload, 500)

type Face = { src: string; film: boolean }
function Photo({
  src: { src, film },
  close,
  done,
}: {
  src: Face
  close: () => void
  done: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => () => URL.revokeObjectURL(src), [src])
  return (
    <Sheet
      title={film ? "Видео профиля" : "Фото профиля"}
      busy={busy}
      close={close}
    >
      {error && <p role="alert">{error}</p>}
      <Crop
        src={src}
        film={film}
        busy={busy}
        cancel={close}
        save={(image) => {
          setBusy(true)
          command({
            kind: "account",
            edit: film
              ? { kind: "film", video: image }
              : { kind: "photo", image },
          })
            .then(() => {
              done()
              close()
            })
            .catch((e) => {
              setError(explain(e))
              setBusy(false)
            })
        }}
      />
    </Sheet>
  )
}
// The emoji beside the own name. A press on it chooses another one, as in Telegram.
export function OwnBadge({
  card,
  size,
  reload,
}: {
  card: Card
  size: number
  reload: () => void
}) {
  const [at, setAt] = useState<Point>()
  const [error, setError] = useState("")
  if (!card.premium) return <Badge who={card} size={size} />
  const close = () => {
    setAt(undefined)
    setError("")
  }
  const set = (emoji: string | null) =>
    void command({ kind: "account", edit: { kind: "status", emoji } })
      .then(() => {
        later(reload)
        close()
      })
      .catch((e) => setError(explain(e)))
  return (
    <>
      <button
        className="own-badge"
        title="Сменить смайлик"
        aria-label="Сменить смайлик"
        aria-haspopup="dialog"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const wide = Math.min(360, window.innerWidth - 24)
          setAt({
            x: Math.max(
              12,
              Math.min(
                box.x + box.width / 2 - wide / 2,
                window.innerWidth - wide - 12,
              ),
            ),
            y: Math.min(box.bottom + 8, window.innerHeight / 2),
          })
        }}
      >
        <Badge who={card} size={size} />
      </button>
      {at && (
        <Sheet
          title="Смайлик"
          busy={false}
          at={at}
          kind="status-sheet"
          close={close}
        >
          {error && <p role="alert">{error}</p>}
          <div className="status-pick">
            <Stickers insert={(_, id) => id && set(id)} />
          </div>
          {card.emoji && (
            <button className="row danger" onClick={() => set(null)}>
              <Icon name="close" size={20} />
              <span>Убрать смайлик</span>
            </button>
          )}
        </Sheet>
      )}
    </>
  )
}

// The buttons of the own profile.
export function OwnActions({
  card,
  reload,
  edit,
  story,
}: {
  card: Card
  reload: () => void
  edit: () => void
  // Makes a new own story.
  story: () => void
}) {
  const [source, setSource] = useState<Face>()
  return (
    <div className="card-actions">
      <button
        onClick={() =>
          void chooseFace().then((face) => face && setSource(face))
        }
      >
        <Shape name="camera" size={22} />
        Новое фото
      </button>
      <button onClick={story}>
        <Icon name="story" size={22} />
        История
      </button>
      <button onClick={edit}>
        <Icon name="pencil" size={22} />
        Изменить
      </button>
      {source && (
        <Photo
          src={source}
          close={() => setSource(undefined)}
          done={() => later(reload)}
        />
      )}
    </div>
  )
}

// One change in a small window, as in Telegram.
function Box({
  title,
  ready,
  edit,
  close,
  done,
  children,
}: {
  title: string
  ready: boolean
  edit: Edit
  close: () => void
  done: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <Sheet title={title} busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready) return
          setBusy(true)
          setError("")
          command({ kind: "account", edit })
            .then(() => {
              done()
              close()
            })
            .catch((x) => {
              setError(explain(x))
              setBusy(false)
            })
        }}
      >
        {children}
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={!ready || busy}>
            Сохранить
          </button>
        </div>
      </form>
    </Sheet>
  )
}
type Props = { card: Card; close: () => void; done: () => void }
function NameBox({ card, ...rest }: Props) {
  const [first, setFirst] = useState(card.first ?? "")
  const [last, setLast] = useState(card.last ?? "")
  return (
    <Box
      title="Имя"
      ready={!!first.trim()}
      edit={{ kind: "name", first, last }}
      {...rest}
    >
      <label>
        Имя
        <input
          autoFocus
          maxLength={64}
          value={first}
          onChange={(e) => setFirst(e.target.value)}
        />
      </label>
      <label>
        Фамилия, если нужна
        <input
          maxLength={64}
          value={last}
          onChange={(e) => setLast(e.target.value)}
        />
      </label>
    </Box>
  )
}
function HandleBox({ card, ...rest }: Props) {
  const [name, setName] = useState(card.username)
  const [check, setCheck] = useState("")
  useEffect(() => {
    setCheck("")
    if (!name || name === card.username) return
    let live = true
    const timer = setTimeout(() => {
      quietly<string>({ kind: "username", name })
        .then((r) => live && setCheck(r))
        .catch(() => {})
    }, 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [name])
  return (
    <Box
      title="Имя пользователя"
      ready={name !== card.username && (!check || check === "ok")}
      edit={{ kind: "username", name }}
      {...rest}
    >
      <label>
        По нему вас найдут в Telegram
        <input
          autoFocus
          aria-label="Имя пользователя"
          maxLength={32}
          spellCheck={false}
          value={name}
          onChange={(e) =>
            setName(e.target.value.replace(/^@|[^A-Za-z0-9_]/g, ""))
          }
        />
        {check && (
          <small className={check === "ok" ? "good" : "bad"}>
            {answers[check] ?? ""}
          </small>
        )}
      </label>
    </Box>
  )
}
function BioBox({ card, ...rest }: Props) {
  const [text, setText] = useState(card.about)
  const room = card.premium ? 140 : 70
  return (
    <Box
      title="О себе"
      ready={text.trim() !== card.about}
      edit={{ kind: "bio", text }}
      {...rest}
    >
      <label>
        <textarea
          autoFocus
          aria-label="О себе"
          rows={3}
          maxLength={room}
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
        />
        <small>
          {text.length} из {room}
        </small>
      </label>
    </Box>
  )
}
const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1)
    .toLocaleDateString("ru", { day: "numeric", month: "long" })
    .replace(/^1\s/, ""),
)
function BirthdayBox({ card, ...rest }: Props) {
  const [day, setDay] = useState(card.birthdate?.day ?? 0)
  const [month, setMonth] = useState(card.birthdate?.month ?? 0)
  const [year, setYear] = useState(card.birthdate?.year ?? 0)
  const now = new Date().getFullYear()
  const none = !day && !month
  // 29 February exists only in some years; without a year it is allowed.
  const exists =
    day > 0 &&
    month > 0 &&
    new Date(year || 2000, month - 1, day).getMonth() === month - 1
  return (
    <Box
      title="День рождения"
      ready={exists || (none && !!card.birthdate)}
      edit={{
        kind: "birthday",
        day,
        month,
        year: none ? 0 : year,
      }}
      {...rest}
    >
      <div className="birthday">
        <select
          aria-label="День"
          value={day}
          onChange={(e) => setDay(Number(e.target.value))}
        >
          <option value={0}>День</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
        <select
          aria-label="Месяц"
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
        >
          <option value={0}>Месяц</option>
          {months.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Год"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          <option value={0}>Без года</option>
          {Array.from({ length: 110 }, (_, i) => (
            <option key={i}>{now - i}</option>
          ))}
        </select>
      </div>
    </Box>
  )
}

// The own account in the settings: every line opens its own small window.
export function Account({ me }: { me: number }) {
  const [card, setCard] = useState<Card>()
  const [failed, setFailed] = useState(false)
  const [source, setSource] = useState<Face>()
  const [error, setError] = useState("")
  const [box, setBox] = useState<
    "name" | "handle" | "bio" | "birthday" | "channel" | "colours"
  >()
  const [told, setTold] = useState("")
  const load = () =>
    void profile(me)
      .then(setCard)
      .catch(() => setFailed(true))
  useEffect(load, [me])
  if (failed) return <p role="alert">Профиль сейчас недоступен.</p>
  if (!card) return <p>Загрузка…</p>
  const rows: [string, string, string, (() => void) | undefined][] = [
    ["user", "Имя", card.title, () => setBox("name")],
    ["phone", "Телефон", card.phone ? "+" + card.phone : "", undefined],
    [
      "at",
      "Имя пользователя",
      card.username ? "@" + card.username : "Добавить",
      () => setBox("handle"),
    ],
    ["info", "О себе", card.about || "Добавить", () => setBox("bio")],
    [
      "gift",
      "День рождения",
      card.birthdate ? born(card.birthdate) : "Добавить",
      () => setBox("birthday"),
    ],
    [
      "horn",
      "Канал в профиле",
      card.personal?.title ?? "Добавить",
      () => setBox("channel"),
    ],
  ]
  if (card.premium)
    rows.push(["palette", "Цвета имени и профиля", "", () => setBox("colours")])
  const picture = (card.big || card.avatar) > 0
  const props = {
    card,
    close: () => setBox(undefined),
    done: () => later(load),
  }
  return (
    <>
      <div className={"own-photo" + (card.paint ? " painted" : "")}>
        {card.paint && (
          <Backdrop paint={card.paint} unit={58} middle={128} round />
        )}
        <button
          aria-label="Новое фото"
          title="Новое фото"
          onClick={() =>
            void chooseFace().then((face) => face && setSource(face))
          }
        >
          <Avatar
            large
            chat={{
              id: me,
              title: card.title,
              avatar: card.big || card.avatar,
            }}
          />
          <i>
            <Shape name="camera" size={20} />
          </i>
        </button>
        <b dir="auto" className="with-badge">
          <span>{card.title}</span>
          <OwnBadge card={card} size={20} reload={load} />
        </b>
        <small>{card.username ? "@" + card.username : "в сети"}</small>
        {picture && (
          <button
            className="link"
            onClick={() =>
              void photos(me)
                .then(
                  ([now]) =>
                    now &&
                    command({
                      kind: "account",
                      edit: { kind: "unphoto", id: now.id },
                    }),
                )
                .then(() => later(load))
                .catch((e) => setError(explain(e)))
            }
          >
            Убрать фото
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="part">
        {rows.map(([icon, label, value, run]) => (
          <button className="row" key={label} disabled={!run} onClick={run}>
            <Icon name={icon} size={24} />
            <span>{label}</span>
            <em dir="auto">{value}</em>
            {run && <Icon name="right" size={17} />}
          </button>
        ))}
      </div>
      <LeaveRow />
      {source && (
        <Photo
          src={source}
          close={() => setSource(undefined)}
          done={() => later(load)}
        />
      )}
      {box === "colours" && (
        <Sheet
          title="Мои цвета"
          busy={false}
          close={() => setBox(undefined)}
          kind="manage"
        >
          <Appearance
            chat={{ id: me, kind: "me", title: card.title }}
            report={(text) => {
              setTold(text)
              setTimeout(() => setTold(""), 2500)
              later(load)
            }}
          />
          {told && <p role="status">{told}</p>}
        </Sheet>
      )}
      {box === "name" && <NameBox {...props} />}
      {box === "handle" && <HandleBox {...props} />}
      {box === "bio" && <BioBox {...props} />}
      {box === "birthday" && <BirthdayBox {...props} />}
      {box === "channel" && <ChannelBox {...props} />}
    </>
  )
}
