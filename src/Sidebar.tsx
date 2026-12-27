import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Virtuoso } from "react-virtuoso"
import type { Dialog, View } from "./inbox"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import type { Point } from "./Picker"
import { Icon } from "./icons"
import { Shape } from "./Shapes"
import { quietly } from "./native"
import { stamp } from "./when"
import { change, clean, settings } from "./settings"

// Tiny pictures come with the messages, so they are at hand at once.
const shots = new Map<string, string>()
function Shot({ chat }: { chat: Dialog }) {
  const key = chat.id + "/" + chat.thumb
  const [, seen] = useState("")
  useEffect(() => {
    if (shots.has(key)) return
    let live = true
    quietly<string>({ kind: "thumb", chat: chat.id })
      .then((data) => {
        if (shots.size > 400) shots.clear()
        shots.set(key, data)
        if (live) seen(key)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [key])
  const data = shots.get(key)
  return data ? (
    <img className="shot" src={`data:image/jpeg;base64,${data}`} alt="" />
  ) : null
}

const HOLD = 380
function DialogRow({
  chat,
  selected,
  open,
  menu,
  peek,
}: {
  chat: Dialog
  selected: boolean
  open: () => void
  menu: (at: Point) => void
  peek: () => void
}) {
  // The status is animated only under the pointer, a long list stays quiet.
  const [hover, setHover] = useState(false)
  const [held, setHeld] = useState(false)
  const hold = useRef<{ timer: number; x: number; y: number }>(undefined)
  const used = useRef(false)
  const release = () => {
    clearTimeout(hold.current?.timer)
    hold.current = undefined
    setHeld(false)
  }
  useEffect(() => release, [])
  return (
    <button
      className="dialog-row"
      data-held={held || undefined}
      aria-current={selected}
      onClick={() => {
        // The press that has shown the preview must not open the chat.
        if (!used.current) open()
        used.current = false
      }}
      onPointerDown={(e) => {
        used.current = false
        if (e.button !== 0) return
        setHeld(true)
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: window.setTimeout(() => {
            used.current = true
            release()
            peek()
          }, HOLD),
        }
      }}
      onPointerMove={(e) => {
        const from = hold.current
        if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8)
          release()
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false)
        release()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        menu({ x: e.clientX, y: e.clientY })
      }}
    >
      <Avatar chat={chat} online={chat.online} />
      <span className="detail">
        <span className="row-line">
          <b dir="auto">
            {chat.kind !== "user" && (
              <Shape
                name={chat.kind === "group" ? "users" : "horn"}
                size={17}
              />
            )}
            <span>{clean(chat.title) || "Без имени"}</span>
            <Badge key={String(hover)} who={chat} still={!hover} size={17} />
            {chat.muted && !chat.saved && <Icon name="mute" size={14} />}
          </b>
          <span className="sent">
            {chat.tick && (
              <Icon name={chat.tick} size={chat.tick === "clock" ? 14 : 17} />
            )}
            <time>{stamp(chat.date)}</time>
          </span>
        </span>
        <span className="row-line">
          <span dir="auto">
            {chat.thumb > 0 && <Shot chat={chat} />}
            {clean(chat.preview) || "Нет сообщений"}
          </span>
          {chat.unread > 0 || chat.marked ? (
            <em className={chat.muted ? "quiet" : undefined}>
              {chat.unread > 999 ? "999+" : chat.unread || ""}
            </em>
          ) : chat.pinned ? (
            <Shape name="pin" size={17} />
          ) : null}
        </span>
      </span>
    </button>
  )
}
// The way to the archived chats looks the same as the way back.
function ArchiveRow({ chats, open }: { chats: Dialog[]; open: () => void }) {
  const unread = chats.reduce((n, d) => n + d.unread, 0)
  return (
    <button className="archive-head" onClick={open}>
      <Icon name="box" />
      <b>Архив чатов</b>
      {unread > 0 && <em>{unread > 999 ? "999+" : unread}</em>}
    </button>
  )
}

// A new version waits in its folder until this button is pressed.
function Update({ report }: { report: (text: string) => void }) {
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (ready) return
    const look = () =>
      void invoke<boolean>("update_ready")
        .then((yes) => setReady(yes === true))
        .catch(() => {})
    look()
    const timer = setInterval(look, 10_000)
    window.addEventListener("focus", look)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", look)
    }
  }, [ready])
  if (!ready) return null
  return (
    <button
      className="update"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        invoke("update").catch(() => {
          setBusy(false)
          report(
            "Не удалось обновиться. Выйдите через значок у часов и откройте программу снова.",
          )
        })
      }}
    >
      <Icon name="save" size={20} />
      {busy ? "Обновляем…" : "Обновить Телеграм"}
    </button>
  )
}

type Top = { chats: Dialog[]; open: () => void } | undefined
const top = {
  Header: ({ context }: { context?: Top }) =>
    context ? <ArchiveRow {...context} /> : null,
}

export function Sidebar({
  data,
  network,
  open,
  menu,
  story,
  context,
  peek,
  find,
  more,
  stowed,
  report,
}: {
  data: View | null
  network: string
  open: (id: number) => void
  menu: () => void
  story: () => void
  context: (chat: number, at: Point) => void
  peek: (chat: number) => void
  find: (text: string) => void
  more: () => void
  // Brings the next archived chats.
  stowed: () => void
  report: (text: string) => void
}) {
  const [query, setQuery] = useState("")
  const text = query.trim()
  const [archive, setArchive] = useState(false)
  const [came, setCame] = useState("")
  const inside = archive && !text
  const put = data?.dialogs.filter((d) => d.archived) ?? []
  // A search looks through the archive as well.
  const list = text
    ? (data?.dialogs.filter((d) =>
        d.title.toLowerCase().includes(text.toLowerCase()),
      ) ?? [])
    : inside
      ? put
      : (data?.dialogs.filter((d) => !d.archived) ?? [])
  const turn = (to: boolean) => {
    setArchive(to)
    setCame(to ? " page-in" : " page-back")
  }
  const side = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(settings().side)
  useEffect(() => {
    // Scrolling near the end brings the next chats by itself.
    if (
      data &&
      !text &&
      !inside &&
      data.more &&
      !data.loading &&
      !data.failed &&
      list.length < 12
    )
      more()
    if (inside && data?.stowed && list.length < 12) stowed()
  }, [data?.dialogs.length, data?.loading, text, inside])
  // Whether there is an archive at all is asked once, an empty one has no button.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || !data?.dialogs.length || !data.stowed) return
    asked.current = true
    if (!put.length) stowed()
  }, [data?.dialogs.length])
  return (
    <aside ref={side} style={{ width }}>
      <header>
        <button className="flat" aria-label="Меню" onClick={menu}>
          <Icon name="menu" size={24} />
        </button>
        <input
          type="search"
          placeholder="Поиск"
          aria-label="Поиск по чатам"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text) find(text)
            if (e.key === "Escape") setQuery("")
          }}
        />
        <button
          className="flat"
          title="Новая история"
          aria-label="Новая история"
          disabled={!data}
          onClick={story}
        >
          <Icon name="story" size={23} />
        </button>
      </header>
      {network !== "online" && (
        <div className="network">
          {network === "offline" ? "Ожидание сети…" : "Соединение…"}
        </div>
      )}
      {inside && (
        <button className="archive-head" onClick={() => turn(false)}>
          <Icon name="back" />
          <b>Архив чатов</b>
        </button>
      )}
      {text && (
        <button className="find-more" onClick={() => find(text)}>
          <Icon name="search" size={18} />
          Искать «{text}» в сообщениях
        </button>
      )}
      <div className={"dialog-list" + came} key={String(inside)}>
        <Virtuoso
          data={list}
          context={
            text || inside || !(put.length || data?.stowed)
              ? undefined
              : { chats: put, open: () => turn(true) }
          }
          components={top}
          computeItemKey={(_, d) => d.id}
          endReached={() => {
            if (text || !data) return
            if (inside) data.stowed && stowed()
            else if (data.more && !data.loading && !data.failed) more()
          }}
          itemContent={(_, d) => (
            <DialogRow
              chat={d}
              selected={data?.active === d.id}
              open={() => open(d.id)}
              menu={(at) => context(d.id, at)}
              peek={() => peek(d.id)}
            />
          )}
        />
      </div>
      {(!list.length || data?.failed) && (
        <small className="hint">
          {data?.failed && !inside ? (
            <button onClick={more}>Не загрузилось. Повторить</button>
          ) : !data || (data.loading && !inside) ? (
            "Загружаем чаты…"
          ) : text ? (
            "Среди загруженных чатов такого нет"
          ) : inside ? (
            "В архиве пусто"
          ) : (
            "Чатов пока нет"
          )}
        </small>
      )}
      <Update report={report} />
      <div
        className="grip"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина списка чатов"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.buttons !== 1) return
          const left = side.current!.getBoundingClientRect().left
          setWidth(Math.min(520, Math.max(250, Math.round(e.clientX - left))))
        }}
        onPointerUp={() => change({ side: width })}
      />
    </aside>
  )
}
