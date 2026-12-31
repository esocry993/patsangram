import { Avatar } from "./Avatar"
import { quietly } from "./native"
import { invoke } from "./ipc"
import { useEffect, useRef, useState } from "react"
import type { Dialog } from "./inbox"
import { Icon } from "./icons"
import { useFlow } from "./flow"
import { arrive, useFarewell } from "./motion"
import { beside } from "./Picker"

type Author = {
  id: number
  title: string
  avatar: number
  status?: { kind: string }
}
interface Entry {
  chat: number
  id: number
  seq: number
  sent: number
  received: number
  deleted: number | null
  captured: number
  count: number
  content: {
    title: string
    sender: string
    text: string
    raw?: {
      sender_id?: { user_id?: number; chat_id?: number }
      is_outgoing?: boolean
    }
  }
}
interface Page<T = Entry> {
  enabled: boolean
  failed: boolean
  rows: T[]
}
const views = [
  ["deleted", "Удалённые"],
  ["edited", "Изменённые"],
  ["all", "Все"],
] as const
type Scope = {
  chat: number | null
  view: (typeof views)[number][0]
  item?: Entry
}
const date = (n: number) => new Date(n * 1000).toLocaleString("ru")
const request = (request: object) => invoke<Page>("archive", { request })
// TDLib file numbers belong to this session. Resolve a page of senders from
// the current account's directory, keeping the archived name as a fallback.
async function authors(rows: Entry[]) {
  const ids = rows.map(
    ({ content: { raw } }) =>
      raw?.sender_id?.user_id ?? raw?.sender_id?.chat_id ?? 0,
  )
  const unique = [...new Set(ids.filter(Boolean))]
  const people = unique.length
    ? await quietly<Author[]>({ kind: "names", ids: unique }).catch(() => [])
    : []
  const byId = new Map(people.map((person) => [person.id, person]))
  return rows.map((row, i) => {
    const id = ids[i]
    const person = byId.get(id)
    const { raw, sender, title } = row.content
    const author = {
      id: id || row.chat,
      title:
        raw?.is_outgoing && !raw.sender_id?.chat_id
          ? "Вы"
          : person?.title || sender || title,
      avatar: person?.avatar ?? 0,
      status: person?.status,
    }
    return { ...row, author }
  })
}
export function Archive({
  selected,
  close,
}: {
  selected?: Dialog
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  useFarewell(modal)
  useFlow(modal)
  const [scope, setScope] = useState<Scope>({
    chat: selected?.id ?? null,
    view: "deleted",
  })
  const [page, setPage] = useState<Page<Entry & { author: Author }>>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState(false)
  // The record whose removal has to be pressed once more.
  const [doomed, setDoomed] = useState(0)
  const [more, setMore] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const version = useRef(0)
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    arrive(el)
    return () => el.close()
  }, [])
  async function load(before?: number) {
    const seq = ++version.current
    setBusy(true)
    setFailed(false)
    setConfirm(false)
    try {
      const res = await request(
        scope.item
          ? {
              kind: "history",
              chat: scope.item.chat,
              id: scope.item.id,
              before,
            }
          : { kind: "list", chat: scope.chat, view: scope.view, before },
      )
      if (seq !== version.current) return
      const rows = await authors(res.rows)
      if (seq !== version.current) return
      setMore(res.rows.length === 30)
      setPage((prev) => ({
        ...res,
        rows: before ? [...(prev?.rows ?? []), ...rows] : rows,
      }))
    } catch {
      if (seq === version.current) setFailed(true)
    } finally {
      if (seq === version.current) setBusy(false)
    }
  }
  useEffect(() => {
    setDoomed(0)
    setPage(undefined)
    void load()
  }, [scope, refresh])
  async function forget(r: Entry) {
    setDoomed(0)
    try {
      await request({ kind: "forget", chat: r.chat, id: r.id })
      setPage(
        (p) =>
          p && {
            ...p,
            rows: p.rows.filter((x) => x.chat !== r.chat || x.id !== r.id),
          },
      )
    } catch {
      setFailed(true)
    }
  }
  async function update(action: object) {
    setBusy(true)
    try {
      await request(action)
      setRefresh((v) => v + 1)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <dialog
      className="sheet box records-box"
      ref={modal}
      onCancel={(e) => {
        // The browser would close it itself, at once.
        e.preventDefault()
        close()
      }}
      aria-label="Удалённые сообщения"
      onMouseDown={(e) => beside(e) && close()}
    >
      <header>
        <strong>
          {scope.item ? "Версии сообщения" : "Удалённые сообщения"}
        </strong>
        <button className="flat" onClick={close} aria-label="Закрыть">
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className="archive-top">
        {scope.item ? (
          <button onClick={() => setScope({ ...scope, item: undefined })}>
            К списку
          </button>
        ) : (
          <div className="archive-actions">
            <select
              value={scope.chat ?? ""}
              onChange={(e) =>
                setScope({
                  ...scope,
                  chat: e.target.value ? Number(e.target.value) : null,
                })
              }
              disabled={busy}
            >
              <option value="">Все диалоги</option>
              {selected && (
                <option value={selected.id}>{selected.title}</option>
              )}
              {scope.chat && scope.chat !== selected?.id && (
                <option value={scope.chat}>Выбранный диалог</option>
              )}
            </select>
            <div className="tabs">
              {views.map(([view, label]) => (
                <button
                  key={view}
                  aria-pressed={scope.view === view}
                  onClick={() => setScope({ ...scope, view })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div
        className="records"
        key={scope.item?.seq ?? scope.view + (scope.chat ?? "")}
      >
        {failed && (
          <p role="alert">
            Локальная база недоступна.{" "}
            <button onClick={() => void load()}>Повторить</button>
          </p>
        )}
        {page?.failed && (
          <p role="alert">Часть записей не удалось сохранить.</p>
        )}
        {page?.rows.map((r) => (
          <article key={r.seq}>
            <div className="record-author">
              <Avatar chat={r.author} />
              <div>
                <b dir="auto">
                  {r.author.status?.kind === "channel" && (
                    <i aria-label="Канал" role="img">
                      <Icon name="horn" size={16} />
                    </i>
                  )}
                  {r.author.title}
                </b>
                {r.content.title !== r.author.title && (
                  <span dir="auto">{r.content.title}</span>
                )}
              </div>
              <div className="record-dates">
                <small
                  title={`Отправлено ${date(r.sent)} · Получено ${date(r.received)}`}
                >
                  {date(r.sent)}
                </small>
                {r.deleted && !scope.item && (
                  <small className="deleted">
                    <Icon name="trash" size={14} /> {date(r.deleted)}
                  </small>
                )}
              </div>
            </div>
            <p dir="auto">{r.content.text}</p>
            {scope.item ? (
              <small>Версия получена {date(r.captured)}</small>
            ) : (
              <div className="record-buttons">
                {r.count > 1 && (
                  <button onClick={() => setScope({ ...scope, item: r })}>
                    Все версии ({r.count})
                  </button>
                )}
                {scope.chat === null && (
                  <button onClick={() => setScope({ ...scope, chat: r.chat })}>
                    Только этот диалог
                  </button>
                )}
                <button
                  className={doomed === r.seq ? "danger" : undefined}
                  onBlur={() => setDoomed(0)}
                  onClick={() =>
                    doomed === r.seq ? void forget(r) : setDoomed(r.seq)
                  }
                >
                  {doomed === r.seq ? "Точно убрать?" : "Убрать"}
                </button>
              </div>
            )}
          </article>
        ))}
        {busy ? (
          <p>Загрузка…</p>
        ) : page && !page.rows.length ? (
          <p>
            {scope.view === "deleted"
              ? "Удалённых сообщений нет"
              : scope.view === "edited"
                ? "Изменённых сообщений нет"
                : "Записей пока нет"}
          </p>
        ) : (
          more &&
          page && (
            <button onClick={() => void load(page.rows.at(-1)?.seq)}>
              Показать ещё
            </button>
          )
        )}
      </div>
      {!scope.item && (
        <footer>
          {confirm ? (
            <>
              <span>
                {scope.chat
                  ? "Стереть сохранённое в этом чате?"
                  : "Стереть всю локальную базу?"}
              </span>
              <button disabled={busy} onClick={() => setConfirm(false)}>
                Отмена
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => void update({ kind: "clear", chat: scope.chat })}
              >
                Удалить
              </button>
            </>
          ) : (
            <button
              disabled={busy || !page}
              onClick={() => setConfirm(true)}
              className="danger"
            >
              {scope.chat ? "Стереть в этом чате" : "Стереть всё"}
            </button>
          )}
        </footer>
      )}
    </dialog>
  )
}
