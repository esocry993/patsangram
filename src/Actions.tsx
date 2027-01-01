import { useEffect, useState } from "react"
import { invoke } from "./ipc"
import { Sheet, type Point } from "./Picker"
import { Rows } from "./Menu"
import { Icon } from "./icons"
import {
  command,
  explain,
  type Action,
  type Dialog,
  type Emote,
  type Message,
} from "./inbox"
import { PostStats } from "./Stats"
import { react, Reactions, same, type Allowed } from "./Reactions"
import { act, isSticker, source } from "./Media"
import { copyImage } from "./native"
import { AnswerIn, Share } from "./Select"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Shape } from "./Shapes"
import { back, foreign, isTranslated, translate, translated } from "./translate"
import { full, moment, plural } from "./when"

const inspect = <T,>(request: object) => invoke<T>("inspect", { request })

type Rights = {
  edit: boolean
  copy: boolean
  forward: boolean
  local: boolean
  all: boolean
  // Telegram can tell when this message was read.
  read: boolean
  pin: boolean
  // An own post in a channel.
  stats: boolean
  // It can be answered in another chat.
  elsewhere: boolean
}
type Reader = {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  at: number
}
type Seen = { at?: number; why?: string; viewers?: Reader[] }
const reasons: Record<string, string> = {
  theirs: "Прочитано, собеседник скрыл время",
  mine: "Прочитано. Время не видно, пока скрыто ваше время захода",
  old: "Прочитано больше недели назад",
  unread: "Ещё не прочитано",
}
// What was under the pointer when the menu was opened.
export type Spot = Point & {
  picked: string
  link?: string
  image?: boolean
  // The part of a post that was pressed.
  id?: number
}

export function Actions({
  message: m,
  chat,
  dialogs,
  spot,
  reply,
  quote,
  elsewhere,
  select,
  edit,
  report,
  reactions,
  quick,
  pinned,
  person,
  pack,
  close,
}: {
  message: Message
  chat: Dialog
  dialogs: Dialog[]
  spot: Spot
  reply?: () => void
  // An answer to the marked words only.
  quote?: (part: string) => void
  // The same in another chat, where nothing can be written here.
  elsewhere?: (to: number, part: string) => void
  // Begins to choose several messages.
  select: () => void
  edit: () => void
  report: (text: string) => void
  reactions: boolean
  quick: Emote | null
  pinned: boolean
  person: (id: number) => void
  // The set of a sticker.
  pack?: () => void
  close: () => void
}) {
  const [rights, setRights] = useState<Rights>()
  const [emoji, setEmoji] = useState<Allowed>({ list: [], any: false })
  const [ready, setReady] = useState(m.deleted > 0)
  const [seen, setSeen] = useState<Seen>()
  const [mode, setMode] = useState<
    | "menu"
    | "forward"
    | "delete"
    | "history"
    | "readers"
    | "pin"
    | "stats"
    | "answer"
    | "quote"
  >("menu")
  // All the reactions are shown, the actions wait.
  const [wide, setWide] = useState(false)
  const id = m.id
  useEffect(() => {
    if (m.deleted) return
    let live = true
    const wait: Promise<unknown>[] = [
      inspect<Rights>({ kind: "properties", chat: chat.id, id }).then((r) => {
        if (!live) return
        setRights(r)
        if (r.read)
          inspect<Seen>({ kind: "read", chat: chat.id, id })
            .then((s) => live && setSeen(s))
            .catch(() => live && setSeen({}))
      }),
    ]
    if (m.state === "sent" && reactions)
      wait.push(
        inspect<Allowed>({ kind: "reactions", chat: chat.id, id }).then(
          (r) => live && setEmoji(r),
        ),
      )
    // The menu appears complete, so that its rows do not jump under the pointer.
    const timer = setTimeout(() => setReady(true), 500)
    void Promise.allSettled(wait).then(() => {
      clearTimeout(timer)
      if (live) setReady(true)
    })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [chat.id, id, m.state])
  async function apply(action: Action) {
    close()
    try {
      await command({ kind: "act", chat: chat.id, id, action })
    } catch {
      report("Telegram не подтвердил действие. Проверьте права и соединение.")
    }
  }
  const chosen = (e: Emote) => m.reactions.some((r) => same(r, e) && r.chosen)
  const copy = (value: string) =>
    navigator.clipboard
      .writeText(value)
      .catch(() => report("Не удалось скопировать."))
  if (!ready) return null
  const locked = chat.protected || m.attachment?.locked
  if (mode === "forward" && !locked)
    return (
      <Share
        chat={chat}
        dialogs={dialogs}
        messages={[m]}
        report={report}
        done={() => {}}
        close={close}
      />
    )
  if (elsewhere && (mode === "answer" || mode === "quote"))
    return (
      <AnswerIn
        dialogs={dialogs}
        pick={(to) => {
          close()
          elsewhere(to, mode === "quote" ? spot.picked : "")
        }}
        close={close}
      />
    )
  if (mode === "delete")
    return (
      <Remove
        chat={chat}
        rights={rights!}
        close={close}
        remove={(revoke) => void apply({ kind: "delete", revoke })}
      />
    )
  if (mode === "readers")
    return <Readers list={seen?.viewers ?? []} person={person} close={close} />
  if (mode === "pin")
    return (
      <PinSheet
        chat={chat}
        close={close}
        pin={(both) => void apply({ kind: "pin", on: true, both })}
      />
    )
  if (mode === "stats")
    return <PostStats chat={chat} post={m} report={report} close={close} />
  if (mode === "history")
    return <History chat={chat.id} id={id} close={close} />
  // Other messages have only a generated label such as "Стикер".
  const own = m.plain ? m.text : m.caption
  const read = isTranslated(chat.id, m)
  const copied = spot.picked || (read ? translated(chat.id, m) : own)
  const allowed = !locked && (rights?.copy || m.deleted > 0)
  const file = m.attachment
  const saved = file && !file.lost && !isSticker(file) && allowed
  const stay = () => {}
  const part = !!spot.picked && !!own?.includes(spot.picked)
  // A chat where the user only reads: the answer goes where he chooses.
  const away = !reply && !locked && !!elsewhere && !!rights?.elsewhere
  return (
    <Sheet title="Сообщение" at={spot} close={close} busy={false}>
      {(emoji.list.length > 0 || emoji.any) && (
        <Reactions
          allowed={emoji}
          quick={quick}
          chosen={chosen}
          opened={setWide}
          pick={(e) => {
            close()
            react(chat.id, id, e, chosen(e)).catch(() =>
              report("Telegram не принял эту реакцию."),
            )
          }}
        />
      )}
      <div className="menu-fold" data-away={wide || undefined} inert={wide}>
        <div>
          <Rows
            close={close}
            items={[
              reply && { icon: "reply", label: "Ответить", run: reply },
              !!quote &&
                part && {
                  icon: "quote",
                  label: "Ответить на цитату",
                  run: () => quote(spot.picked),
                },
              rights?.edit &&
                !m.rich &&
                (m.plain || m.caption !== null) && {
                  icon: "edit",
                  label: "Изменить",
                  run: edit,
                },
            ]}
          />
          {away && (
            <button className="row" onClick={() => setMode("answer")}>
              <Icon name="reply" size={20} />
              <span>Ответить в другом чате</span>
            </button>
          )}
          {away && part && (
            <button className="row" onClick={() => setMode("quote")}>
              <Icon name="quote" size={20} />
              <span>Ответить на цитату</span>
            </button>
          )}
          {rights?.pin && (
            <button
              className="row"
              onClick={() =>
                pinned
                  ? void apply({ kind: "pin", on: false, both: true })
                  : setMode("pin")
              }
            >
              <Shape name="pin" size={20} />
              <span>{pinned ? "Открепить" : "Закрепить"}</span>
            </button>
          )}
          <Rows
            close={close}
            items={[
              pack && { icon: "sticker", label: "Набор стикеров", run: pack },
              !!saved &&
                file.kind === "photo" &&
                file.ready && {
                  icon: "photo",
                  label: "Копировать изображение",
                  run: () =>
                    void copyImage(source(file.key)).catch(() =>
                      report("Не удалось скопировать."),
                    ),
                },
              !!saved &&
                !!file.song && {
                  icon: "music",
                  label: "Добавить в профиль",
                  run: () =>
                    void command({ kind: "song", key: file.key, on: true })
                      .then(() => report("Трек теперь в вашем профиле."))
                      .catch((e) => report(explain(e))),
                },
              !!saved &&
                file.kind === "gif" && {
                  icon: "gif",
                  label: "Сохранить GIF",
                  run: () =>
                    void command({ kind: "saveGif", key: file.key, on: true })
                      .then(() => report("GIF теперь среди ваших."))
                      .catch((e) => report(explain(e))),
                },
              !!saved && {
                icon: "save",
                label: "Сохранить как…",
                run: () =>
                  void act(chat.id, id, file, "save").catch(() =>
                    report("Не удалось сохранить файл. Выберите другое место."),
                  ),
              },
              read && {
                icon: "translate",
                label: "Показать оригинал",
                run: () => back(chat.id, m.id),
              },
              !read &&
                m.state === "sent" &&
                foreign(m) && {
                  icon: "translate",
                  label: "Перевести",
                  run: () =>
                    void translate(chat.id, m).then(
                      (why) =>
                        why &&
                        report(
                          why === "wait"
                            ? "Telegram просит подождать с переводом. Попробуйте чуть позже."
                            : "Не удалось перевести сообщение.",
                        ),
                    ),
                },
              allowed &&
                !!copied && {
                  icon: "copy",
                  label: spot.picked
                    ? "Копировать выделенное"
                    : "Копировать текст",
                  run: () => void copy(copied),
                },
              allowed &&
                !!spot.link && {
                  icon: "link",
                  label: "Копировать ссылку",
                  run: () => void copy(spot.link!),
                },
            ]}
          />
          {!locked && rights?.forward && (
            <button className="row" onClick={() => setMode("forward")}>
              <Icon name="forward" size={20} />
              <span>Переслать</span>
            </button>
          )}
          {(rights?.local || rights?.all) && (
            <button className="row danger" onClick={() => setMode("delete")}>
              <Icon name="trash" size={20} />
              <span>Удалить</span>
            </button>
          )}
          {m.state !== "pending" && (
            <button
              className="row"
              onClick={() => {
                close()
                select()
              }}
            >
              <Icon name="checkbox" size={20} />
              <span>Выбрать</span>
            </button>
          )}
          {m.edited && (
            <button className="row" onClick={() => setMode("history")}>
              <Icon name="history" size={20} />
              <span>История правок</span>
            </button>
          )}
          <Rows
            close={close}
            items={[
              // Opens the next step in place of the menu, like the rows below.
              rights?.stats && {
                icon: "stats",
                label: "Статистика",
                stay: true,
                run: () => setMode("stats"),
              },
            ]}
          />
          {rights?.read && (
            <ReadLine
              seen={seen}
              unread={m.id > chat.read}
              open={() => setMode("readers")}
            />
          )}
          {m.deleted > 0 && (
            <Rows
              close={stay}
              items={[
                {
                  icon: "trash",
                  label: "Убрать с компьютера",
                  danger: true,
                  run: () => void apply({ kind: "forget" }),
                },
              ]}
            />
          )}
          {!m.deleted && !rights && !reply && (
            <small className="note">Нет доступных действий</small>
          )}
        </div>
      </div>
    </Sheet>
  )
}

function PinSheet({
  chat,
  pin,
  close,
}: {
  chat: Dialog
  pin: (both: boolean) => void
  close: () => void
}) {
  const [both, setBoth] = useState(true)
  const two = chat.kind === "user" && !chat.saved
  return (
    <Sheet title="Закрепить сообщение?" busy={false} close={close} kind="light">
      {two && (
        <label className="check">
          <input
            type="checkbox"
            checked={both}
            onChange={(e) => setBoth(e.target.checked)}
          />
          Закрепить и у собеседника ({chat.title})
        </label>
      )}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button className="primary" onClick={() => pin(both || !two)}>
          Закрепить
        </button>
      </div>
    </Sheet>
  )
}

// The last line of the menu keeps its place while Telegram answers.
function ReadLine({
  seen,
  unread,
  open,
}: {
  seen?: Seen
  unread: boolean
  open: () => void
}) {
  const people = seen?.viewers
  if (people?.length)
    return (
      <button className="row read-line" onClick={open}>
        <Icon name="checks" size={20} />
        <span>
          {plural(people.length, "просмотр", "просмотра", "просмотров")}
        </span>
        <i className="faces">
          {people.slice(0, 3).map((p) => (
            <Avatar key={p.id} chat={p} />
          ))}
        </i>
      </button>
    )
  return (
    <div className="row read-line" role="status">
      <Icon name={unread && !seen?.at ? "check" : "checks"} size={20} />
      <span>
        {seen?.at
          ? "Прочитано " + moment(seen.at)
          : people
            ? "Пока никто не прочитал"
            : seen
              ? (reasons[seen.why ?? ""] ??
                (unread ? "Ещё не прочитано" : "Время прочтения недоступно"))
              : "…"}
      </span>
    </div>
  )
}
function Readers({
  list,
  person,
  close,
}: {
  list: Reader[]
  person: (id: number) => void
  close: () => void
}) {
  return (
    <Sheet title="Прочитали" busy={false} close={close} kind="light card">
      <div className="people">
        {list.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              close()
              person(p.id)
            }}
          >
            <Avatar chat={p} />
            <span>
              <span className="with-badge">
                {p.title}
                <Badge who={p} still size={16} />
              </span>
              <small>{p.at ? moment(p.at) : ""}</small>
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

export function Forward({
  dialogs,
  pick,
  close,
}: {
  dialogs: Dialog[]
  pick: (id: number) => void
  close: () => void
}) {
  const [query, setQuery] = useState("")
  const list = dialogs
    .filter(
      (d) =>
        d.write && d.title.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.saved) - Number(a.saved))
  return (
    <Sheet title="Переслать" busy={false} close={close} kind="light">
      <input
        autoFocus
        type="search"
        placeholder="Кому"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="people">
        {list.map((d) => (
          <button key={d.id} onClick={() => pick(d.id)}>
            <Avatar chat={d} />
            <span>{d.title || "Без имени"}</span>
          </button>
        ))}
        {!list.length && <small>Нет совпадений в загруженных чатах</small>}
      </div>
    </Sheet>
  )
}

function Remove({
  chat,
  rights,
  remove,
  close,
}: {
  chat: Dialog
  rights: Rights
  remove: (revoke: boolean) => void
  close: () => void
}) {
  const [all, setAll] = useState(!rights.local)
  return (
    <Sheet title="Удалить сообщение?" busy={false} close={close} kind="light">
      {rights.all && rights.local && (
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
      <small>Своё удалённое исчезнет и из этого чата, и с компьютера.</small>
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button className="danger" onClick={() => remove(all)}>
          Удалить
        </button>
      </div>
    </Sheet>
  )
}

type Version = {
  seq: number
  captured: number
  deleted: number | null
  content: { text: string }
}
export function History({
  chat,
  id,
  close,
}: {
  chat: number
  id: number
  close: () => void
}) {
  const [rows, setRows] = useState<Version[]>()
  const [failed, setFailed] = useState(false)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  async function load(before: number | null) {
    setFailed(false)
    setLoading(true)
    try {
      const page = await invoke<{ rows: Version[] }>("archive", {
        request: { kind: "history", chat, id, before },
      })
      setMore(page.rows.length === 30)
      setRows((previous) =>
        before ? [...(previous ?? []), ...page.rows] : page.rows,
      )
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load(null)
  }, [])
  return (
    <Sheet title="История правок" busy={false} close={close} kind="light">
      {!rows ? (
        failed ? null : (
          <p>Загрузка…</p>
        )
      ) : rows.length < 2 ? (
        <p>
          Прежний текст не сохранён: сообщение изменили до того, как его
          получила программа.
        </p>
      ) : (
        rows.map((r, i) => (
          <article className="version" key={r.seq}>
            <small>
              {i === 0 ? (r.deleted ? "Последняя версия · " : "Сейчас · ") : ""}
              {full(r.captured)}
            </small>
            <p dir="auto">{r.content.text}</p>
          </article>
        ))
      )}
      {failed && <p role="alert">Локальная база недоступна.</p>}
      {(more || failed) && (
        <button
          disabled={loading}
          onClick={() => void load(rows?.at(-1)?.seq ?? null)}
        >
          {failed ? "Повторить" : "Показать ещё"}
        </button>
      )}
    </Sheet>
  )
}
