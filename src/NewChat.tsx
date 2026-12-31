import { invoke } from "./ipc"
import { useEffect, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Icon } from "./icons"
import { command, explain } from "./inbox"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { choosePicture, Crop } from "./PicturePick"
import { clean } from "./settings"
import { plural, status, type Presence } from "./when"

export type Contact = {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  username: string
  status: Presence
}
// People of the address book, several of them at once.
export function PeoplePick({
  title,
  action,
  without,
  busy,
  past,
  close,
  done,
}: {
  title: string
  action: (n: number) => string
  // Telegram can give the last words of a small group to those who come.
  past?: boolean
  // Those who are there already.
  without?: number[]
  busy?: boolean
  close: () => void
  done: (ids: number[], past: boolean) => void
}) {
  const [given, setGiven] = useState(true)
  const [all, setAll] = useState<Contact[]>()
  const [ids, setIds] = useState<number[]>([])
  const [query, setQuery] = useState("")
  useEffect(() => {
    quietly<Contact[]>({ kind: "contacts" })
      .then(setAll)
      .catch(() => setAll([]))
  }, [])
  const word = query.trim().toLowerCase()
  const rows = all?.filter(
    (p) =>
      !without?.includes(p.id) &&
      (p.title + " @" + p.username).toLowerCase().includes(word),
  )
  return (
    <Sheet title={title} busy={!!busy} close={close} kind="light share">
      <input
        autoFocus
        type="search"
        placeholder="Имя"
        aria-label="Имя"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="people">
        {!all && <small>Загружаем контакты…</small>}
        {rows?.map((p) => {
          const on = ids.includes(p.id)
          return (
            <button
              key={p.id}
              role="checkbox"
              aria-checked={on}
              onClick={() =>
                setIds(on ? ids.filter((i) => i !== p.id) : [...ids, p.id])
              }
            >
              <Avatar chat={p} online={p.status.kind === "online"} />
              <span>
                <span className="with-badge">
                  <span dir="auto">{clean(p.title)}</span>
                  <Badge who={p} still size={16} />
                </span>
                <small>{status(p.status)}</small>
              </span>
              <i className="tick" />
            </button>
          )
        })}
        {rows && !rows.length && <small>Никого не нашлось</small>}
      </div>
      <footer>
        {past && (
          <label className="check">
            <input
              type="checkbox"
              checked={given}
              onChange={(e) => setGiven(e.target.checked)}
            />
            Показать последние 100 сообщений
          </label>
        )}
        <div className="buttons">
          <button onClick={close}>Отмена</button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => done(ids, !!past && given)}
          >
            {action(ids.length)}
          </button>
        </div>
      </footer>
    </Sheet>
  )
}

// A new group or a new channel.
export function NewChat({
  channel,
  report,
  close,
}: {
  channel: boolean
  report: (text: string) => void
  close: () => void
}) {
  const [users, setUsers] = useState<number[] | undefined>(
    channel ? [] : undefined,
  )
  const [title, setTitle] = useState("")
  const [about, setAbout] = useState("")
  const [photo, setPhoto] = useState("")
  const [picked, setPicked] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!users)
    return (
      <PeoplePick
        title="Новая группа"
        action={(n) => (n ? "Дальше · " + n : "Дальше без участников")}
        close={close}
        done={setUsers}
      />
    )
  async function create() {
    setBusy(true)
    setError("")
    try {
      await command({ kind: "create", title, about, channel, users: users! })
    } catch (e) {
      setBusy(false)
      return setError(explain(e))
    }
    close()
    if (!photo) return
    // The new chat is open by now, its picture goes there.
    try {
      const active = await invoke<number>("active_chat")
      await command({ kind: "chatPhoto", chat: active, image: photo })
    } catch {
      report("Чат создан, но фото поставить не удалось.")
    }
  }
  return (
    <Sheet
      title={channel ? "Новый канал" : "Новая группа"}
      busy={busy}
      close={close}
      kind="card new-chat"
    >
      {picked && (
        <Crop
          src={picked}
          busy={false}
          save={(image) => {
            setPhoto(image)
            setPicked("")
          }}
          cancel={() => setPicked("")}
        />
      )}
      <form
        className="stack"
        hidden={!!picked}
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <div className="new-head">
          <button
            type="button"
            className="new-photo"
            aria-label="Выбрать фото"
            title="Выбрать фото"
            onClick={() =>
              void choosePicture().then((src) => src && setPicked(src))
            }
            style={
              photo
                ? { backgroundImage: `url("data:image/jpeg;base64,${photo}")` }
                : undefined
            }
          >
            {!photo && <Icon name="camera" size={28} />}
          </button>
          <input
            autoFocus
            maxLength={128}
            placeholder={channel ? "Название канала" : "Название группы"}
            aria-label="Название"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        {channel ? (
          <>
            <textarea
              rows={3}
              maxLength={255}
              placeholder="Описание, не обязательно"
              aria-label="Описание"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
            />
            <small>
              Канал закрытый: в него входят по ссылке. Имя для всех ставится
              потом, в управлении каналом.
            </small>
          </>
        ) : (
          users.length > 0 && (
            <small>
              С вами будет{" "}
              {plural(users.length, "человек", "человека", "человек")}
            </small>
          )
        )}
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={busy || !title.trim()}>
            Создать
          </button>
        </div>
      </form>
    </Sheet>
  )
}
