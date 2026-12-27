import { phone } from "./phone"
import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Sheet, type Point } from "./Picker"
import { Rows } from "./Menu"
import { Icon } from "./icons"
import {
  command,
  type Action,
  type Dialog,
  type Emote,
  type Message,
} from "./inbox"
import { PostStats } from "./Stats"
import { CustomEmoji } from "./StickerArt"
import { Stickers } from "./Stickers"
import { act, isSticker, source } from "./Media"
import { copyImage } from "./native"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Shape } from "./Shapes"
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
export type Spot = Point & { picked: string; link?: string; image?: boolean }

export function Actions({
  message: m,
  chat,
  dialogs,
  spot,
  reply,
  edit,
  report,
  reactions,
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
  edit: () => void
  report: (text: string) => void
  reactions: boolean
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
    | "emoji"
    | "stats"
  >("menu")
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
  const react = (e: Emote, remove: boolean) =>
    void apply({ kind: "react", emoji: e.emoji, custom: e.custom, remove })
  const copy = (value: string) =>
    navigator.clipboard
      .writeText(value)
      .catch(() => report("Не удалось скопировать."))
  if (!ready) return null
  if (mode === "forward")
    return (
      <Forward
        dialogs={dialogs}
        close={close}
        pick={(target) => void apply({ kind: "forward", target })}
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
  if (mode === "emoji")
    return (
      <Sheet
        title="Реакция"
        busy={false}
        at={spot}
        kind="status-sheet"
        close={close}
      >
        <div className="status-pick">
          <Stickers
            insert={(_, custom) => react({ emoji: "", custom }, false)}
          />
        </div>
      </Sheet>
    )
  if (mode === "history")
    return <History chat={chat.id} id={id} close={close} />
  // Other messages have only a generated label such as "Стикер".
  const own = m.plain ? m.text : m.caption
  const copied = spot.picked || own
  const allowed = rights?.copy || m.deleted > 0
  const file = m.attachment
  const saved = file && !file.lost && !isSticker(file) && allowed
  const stay = () => {}
  return (
    <Sheet title="Сообщение" at={spot} close={close} busy={false}>
      {(emoji.list.length > 0 || emoji.any) && (
        <Reactions
          allowed={emoji}
          chosen={(e) => m.reactions.some((r) => same(r, e) && r.chosen)}
          pick={react}
          more={() => setMode("emoji")}
        />
      )}
      <Rows
        close={close}
        items={[
          reply && { icon: "reply", label: "Ответить", run: reply },
          rights?.edit &&
            (m.plain || m.caption !== null) && {
              icon: "edit",
              label: "Изменить",
              run: edit,
            },
          // Opens the next step in place of the menu, like the rows below.
          rights?.stats && {
            icon: "stats",
            label: "Статистика",
            stay: true,
            run: () => setMode("stats"),
          },
          pack && { icon: "sticker", label: "Набор стикеров", run: pack },
          allowed &&
            !!copied && {
              icon: "copy",
              label: spot.picked ? "Копировать выделенное" : "Копировать текст",
              run: () => void copy(copied),
            },
          allowed &&
            !!spot.link && {
              icon: "link",
              label: "Копировать ссылку",
              run: () => void copy(spot.link!),
            },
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
          !!saved && {
            icon: "save",
            label: phone ? "Поделиться или сохранить" : "Сохранить как…",
            run: () =>
              void act(chat.id, id, file, "save").catch(() =>
                report("Не удалось сохранить файл. Выберите другое место."),
              ),
          },
        ]}
      />
      {rights?.forward && (
        <button className="row" onClick={() => setMode("forward")}>
          <Icon name="forward" size={20} />
          <span>Переслать</span>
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
      {m.edited && (
        <button className="row" onClick={() => setMode("history")}>
          <Icon name="history" size={20} />
          <span>История правок</span>
        </button>
      )}
      {(rights?.local || rights?.all) && (
        <button className="row danger" onClick={() => setMode("delete")}>
          <Icon name="trash" size={20} />
          <span>Удалить</span>
        </button>
      )}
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
              label: phone ? "Убрать с телефона" : "Убрать с компьютера",
              danger: true,
              run: () => void apply({ kind: "forget" }),
            },
          ]}
        />
      )}
      {!m.deleted && !rights && !reply && (
        <small className="note">Нет доступных действий</small>
      )}
    </Sheet>
  )
}

// Telegram puts the reactions that the user takes most often first.
const FEW = 5
type Allowed = { list: Emote[]; any: boolean }
const same = (a: Emote, b: Emote) =>
  b.custom ? a.custom === b.custom : !a.custom && a.emoji === b.emoji
function Reactions({
  allowed,
  chosen,
  pick,
  more,
}: {
  allowed: Allowed
  chosen: (e: Emote) => boolean
  pick: (e: Emote, chosen: boolean) => void
  // Any custom emoji, where the chat allows it.
  more: () => void
}) {
  const [open, setOpen] = useState(false)
  const one = (e: Emote) => (
    <button
      key={e.custom ?? e.emoji}
      aria-pressed={chosen(e)}
      onClick={() => pick(e, chosen(e))}
    >
      <Face of={e} />
    </button>
  )
  const rest = allowed.list.slice(FEW)
  return (
    <div className="reactions" data-open={open || undefined}>
      <div className="reactions-bar">
        {allowed.list.slice(0, FEW).map(one)}
        {(rest.length > 0 || allowed.any) && (
          <button
            className="reactions-more"
            aria-label={open ? "Свернуть реакции" : "Все реакции"}
            aria-expanded={open}
            onClick={() => (rest.length ? setOpen(!open) : more())}
          >
            <Icon name="chevron" size={17} />
          </button>
        )}
      </div>
      {/* It is always here, so that its height can change smoothly. */}
      <div className="reactions-rest" inert={!open}>
        <div>
          <div className="reactions-bar">{rest.map(one)}</div>
          {allowed.any && (
            <button className="reactions-any" onClick={more}>
              Премиум-смайлики
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
// How a reaction looks.
export function Face({ of }: { of: Emote }) {
  return of.custom ? (
    <CustomEmoji id={of.custom} alt="" still />
  ) : (
    <>{of.emoji}</>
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

function Forward({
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
      <small>
        Своё удалённое исчезнет и из этого чата, и с{" "}
        {phone ? "телефона" : "компьютера"}.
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

type Version = { seq: number; captured: number; content: { text: string } }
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
  useEffect(() => {
    invoke<{ rows: Version[] }>("archive", {
      request: { kind: "history", chat, id, before: null },
    })
      .then((p) => setRows(p.rows))
      .catch(() => setFailed(true))
  }, [])
  return (
    <Sheet title="История правок" busy={false} close={close} kind="light">
      {failed ? (
        <p role="alert">Локальная база недоступна.</p>
      ) : !rows ? (
        <p>Загрузка…</p>
      ) : rows.length < 2 ? (
        <p>
          Прежний текст не сохранён: сообщение изменили до того, как его
          получила программа.
        </p>
      ) : (
        rows.map((r, i) => (
          <article className="version" key={r.seq}>
            <small>
              {i === 0 ? "Сейчас · " : ""}
              {full(r.captured)}
            </small>
            <p dir="auto">{r.content.text}</p>
          </article>
        ))
      )}
    </Sheet>
  )
}
