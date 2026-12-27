import { invoke } from "@tauri-apps/api/core"
import { useEffect, useRef, useState } from "react"
import type { Dialog } from "./inbox"
import { Icon } from "./icons"
import { beside } from "./Picker"

interface Entry {
  chat: number
  id: number
  seq: number
  sent: number
  received: number
  deleted: number | null
  captured: number
  count: number
  content: { title: string; sender: string; text: string }
}
interface Page {
  enabled: boolean
  failed: boolean
  rows: Entry[]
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
export function Archive({
  selected,
  close,
}: {
  selected?: Dialog
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [scope, setScope] = useState<Scope>({
    chat: selected?.id ?? null,
    view: "deleted",
  })
  const [page, setPage] = useState<Page>()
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
      setMore(res.rows.length === 30)
      setPage((prev) =>
        before ? { ...res, rows: [...(prev?.rows ?? []), ...res.rows] } : res,
      )
    } catch {
      if (seq === version.current) setFailed(true)
    } finally {
      if (seq === version.current) setBusy(false)
    }
  }
  useEffect(() => {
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
      onCancel={close}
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
            <b>
              {r.content.title} · {r.content.sender}
            </b>
            <small>
              Отправлено {date(r.sent)} · Получено {date(r.received)}
            </small>
            {r.deleted && (
              <small className="deleted">
                <Icon name="trash" size={14} /> {date(r.deleted)}
              </small>
            )}
            <p dir="auto">{r.content.text}</p>
            {scope.item ? (
              <small>Версия получена {date(r.captured)}</small>
            ) : (
              <>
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
              </>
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
