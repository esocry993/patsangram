import { useEffect, useState, useRef } from "react"
import { command, explain, useInbox, type Message } from "./inbox"
import { Avatar } from "./Avatar"
import { Archive } from "./Archive"
import { Backdrop } from "./Backdrop"
import { Badge } from "./Badge"
import { CallView } from "./CallView"
import { ChatMenu } from "./ChatMenu"
import { ChatWall, WallSheet } from "./ChatWall"
import { blank, Composer, Silent, type Work } from "./Composer"
import { Contact } from "./Contact"
import { SendGift } from "./Gifts"
import { HeadMenu } from "./HeadMenu"
import { StoryMaker } from "./Channel"
import { TextMenu } from "./TextMenu"
import { Icon } from "./icons"
import { MessageSearch } from "./MessageSearch"
import { Peek } from "./Peek"
import { leave, phone, useSwipeBack } from "./phone"
import { Pinned } from "./Pinned"
import { known, Profile, profile } from "./Profile"
import { Sheet, type Point } from "./Picker"
import { quietly } from "./native"
import { SettingsView, type Section } from "./SettingsView"
import { StarsHome } from "./Ledger"
import { Sidebar } from "./Sidebar"
import { Splash } from "./Splash"
import { Timeline } from "./Timeline"
import { HANDOVER, Viewer } from "./Viewer"
import { clean, useSettings } from "./settings"
import { doodles, wallpaper } from "./walls"
import { status } from "./when"
import { ZoomLayer } from "./Zoom"

const birthday = ({ day, month }: { day: number; month: number }) => {
  const now = new Date()
  return now.getDate() === day && now.getMonth() + 1 === month
}
type Props = {
  network: string
  logout: () => void
  busy: boolean
  authError?: string
}
type Window =
  | { kind: "menu" }
  | { kind: "settings"; section?: Section; listed?: boolean }
  // What was open before comes back when the profile is closed.
  | { kind: "profile"; id: number; back?: Window }
  | { kind: "story" }
  | { kind: "chat"; id: number; at: Point }
  | { kind: "peek"; id: number }
  | { kind: "head"; at: Point }
  | { kind: "contact"; user: number }
  | { kind: "gift"; user: number; title: string }
  | { kind: "wall"; chat: number; title: string }
  | { kind: "contacts" }
  | { kind: "stars" }
  | { kind: "archive"; here: boolean }
  | { kind: "search"; text: string; here: boolean }

export function Messenger({ network, logout, authError }: Props) {
  const { data, error, act } = useInbox()
  const s = useSettings()
  const [work, setWork] = useState<Record<number, Work>>({})
  const [window_, show] = useState<Window>()
  const [notice, setNotice] = useState("")
  const [seek, setSeek] = useState<{ id: number; time: number }>()
  const chat = data?.active ?? 0
  const selected = data?.current ?? undefined
  const change = (id: number) => (patch: (old: Work) => Work) =>
    setWork((old) => ({ ...old, [id]: patch(old[id] ?? blank) }))
  const open = (id: number) => {
    if (chat !== id || data?.anchor) act({ kind: "open", chat: id })
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return
      if (e.ctrlKey && e.code === "KeyF") {
        e.preventDefault()
        show({ kind: "search", text: "", here: true })
      } else if (e.key === "Escape" && chat && !e.defaultPrevented)
        act({ kind: "back" })
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [chat])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 6000)
    return () => clearTimeout(timer)
  }, [notice])
  function edit(m: Message) {
    change(chat)((old) => ({
      ...old,
      editing: {
        id: m.id,
        draft: { text: m.caption ?? m.text, entities: m.entities ?? [] },
      },
    }))
  }
  // A photo that was drawn on in its own window waits for a caption here.
  const latest = useRef({ chat, change })
  latest.current = { chat, change }
  useEffect(() => {
    const channel = new BroadcastChannel(HANDOVER)
    channel.onmessage = ({ data }) => {
      const { chat, change } = latest.current
      if (data.chat === chat)
        change(chat)((old) => ({ ...old, file: data.file, editing: undefined }))
    }
    return () => channel.close()
  }, [])
  const close = () => show(undefined)
  const layer = useRef<HTMLDivElement>(null)
  const back = () => act({ kind: "back" })
  useSwipeBack(layer, chat, back)
  // On the computer photos have a window of their own.
  const [look, setLook] = useState("")
  useEffect(() => {
    const open = (e: Event) => setLook((e as CustomEvent<string>).detail)
    window.addEventListener("look", open)
    return () => window.removeEventListener("look", open)
  }, [])
  const call = (user: number, video: boolean) => {
    close()
    command({ kind: "call", action: { kind: "start", user, video } }).catch(
      (e) => setNotice(explain(e)),
    )
  }
  const write = (user: number) => {
    close()
    command({ kind: "chat", user }).catch(() =>
      setNotice("Не удалось открыть чат с этим человеком."),
    )
  }
  const jump = (to: number, id: number) => {
    close()
    act({ kind: "jump", chat: to, id })
  }
  const wall = s.chatWalls && data?.wall?.ready ? data.wall : undefined
  const picked =
    window_?.kind === "chat" || window_?.kind === "peek"
      ? data?.dialogs.find((d) => d.id === window_.id)
      : undefined
  if (!data && !error) return <Splash />
  return (
    <main className={"messenger" + (selected ? " opened" : "")}>
      <Sidebar
        data={data}
        network={network}
        open={open}
        menu={() => show({ kind: "menu" })}
        story={() => show({ kind: "story" })}
        context={(id, at) => show({ kind: "chat", id, at })}
        peek={(id) => show({ kind: "peek", id })}
        stowed={() => void command({ kind: "stowed" }).catch(() => {})}
        find={(text) => show({ kind: "search", text, here: false })}
        more={() => act({ kind: "more" })}
        report={setNotice}
      />
      {data && selected ? (
        <div className="conversation" key={phone ? chat : 0} ref={layer}>
          {wall ? (
            <ChatWall wall={wall} />
          ) : (
            <>
              <div
                className="wall"
                aria-hidden
                style={{
                  background: wallpaper(s),
                  filter: s.blur ? `blur(${s.blur}px)` : undefined,
                  inset: s.blur ? -s.blur * 2 : 0,
                }}
              />
              <div
                className="wall shade"
                aria-hidden
                style={{ backgroundColor: `rgb(0 0 0 / ${s.dim}%)` }}
              />
              {s.pattern && (
                <div
                  className="wall doodles"
                  aria-hidden
                  style={{ backgroundImage: doodles }}
                />
              )}
            </>
          )}
          <header className="chat-head">
            <button
              className="flat back"
              onClick={() => leave(layer.current, back)}
              aria-label="К списку чатов"
            >
              <Icon name="back" />
            </button>
            <button
              className="person"
              aria-label="Открыть профиль"
              onClick={() => show({ kind: "profile", id: selected.id })}
            >
              <Avatar chat={selected} />
              <span className="detail">
                <b dir="auto" className="with-badge">
                  <span>{clean(selected.title) || "Без имени"}</span>
                  <Badge who={selected} />
                </b>
                <Status
                  network={network}
                  saved={selected.saved}
                  presence={data.presence}
                  typing={data.typing}
                />
              </span>
            </button>
            {selected.kind === "user" &&
              !selected.saved &&
              data.presence.kind !== "bot" &&
              data.presence.kind !== "service" && (
                <button
                  className="flat"
                  title="Позвонить"
                  aria-label="Позвонить"
                  onClick={() => call(selected.peer, false)}
                >
                  <Icon name="phone" />
                </button>
              )}
            <button
              className="flat"
              title="Поиск в чате (Ctrl+F)"
              aria-label="Поиск в чате"
              onClick={() => show({ kind: "search", text: "", here: true })}
            >
              <Icon name="search" />
            </button>
            <button
              className="flat"
              title="Действия с чатом"
              aria-label="Действия с чатом"
              aria-haspopup="menu"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                show({
                  kind: "head",
                  at: { x: box.right - 250, y: box.bottom + 4 },
                })
              }}
            >
              <Icon name="dots3" />
            </button>
          </header>
          {data.pins.length > 0 && (
            <Pinned
              // Not the same key as the text field below: React would keep every old bar.
              key={"pins" + chat}
              pins={data.pins}
              show={(id) => setSeek({ id, time: Date.now() })}
            />
          )}
          <Timeline
            key={chat + "/" + data.anchor}
            data={data}
            chat={selected}
            reply={(id) =>
              change(chat)((old) => ({
                ...old,
                answer: id,
                editing: undefined,
              }))
            }
            edit={edit}
            person={(id) => show({ kind: "profile", id })}
            jump={(id) => act({ kind: "jump", chat, id })}
            call={(video) => call(selected.peer, video)}
            report={setNotice}
            seek={seek}
            older={() => act({ kind: "older", chat })}
            newer={() => act({ kind: "newer", chat })}
          />
          {!selected.write ? (
            <Silent chat={selected} report={setNotice} />
          ) : (
            <Composer
              key={chat}
              chat={selected}
              work={work[chat] ?? blank}
              change={change(chat)}
              messages={data.messages}
              sent={() => {
                if (data.newer) act({ kind: "jump", chat, id: 0 })
              }}
              gift={
                data.giving && (data.giving.button || birthday(data.giving))
                  ? () =>
                      show({
                        kind: "gift",
                        user: selected.peer,
                        title: selected.title,
                      })
                  : undefined
              }
            />
          )}
        </div>
      ) : (
        <div className="empty">
          <span className="pill">Выберите, кому хотели бы написать</span>
        </div>
      )}
      {window_?.kind === "menu" && data && (
        <Drawer
          me={data.me}
          stars={data.stars}
          close={close}
          saved={() => {
            const own = data.dialogs.find((d) => d.saved)
            if (own) open(own.id)
          }}
          go={show}
        />
      )}
      {window_?.kind === "settings" && data && (
        <SettingsView
          me={data.me}
          section={window_.section}
          listed={window_.listed}
          person={(id) =>
            show({
              kind: "profile",
              id,
              back: { kind: "settings", section: "privacy", listed: true },
            })
          }
          balance={data.stars}
          stars={() => show({ kind: "stars" })}
          logout={logout}
          alerts={data.alerts_ready !== false}
          archive={() => show({ kind: "archive", here: false })}
          close={close}
        />
      )}
      {window_?.kind === "chat" && picked && (
        <ChatMenu
          chat={picked}
          at={window_.at}
          open={() => open(picked.id)}
          peek={() => show({ kind: "peek", id: picked.id })}
          profile={() => show({ kind: "profile", id: picked.id })}
          call={(video) => call(picked.peer, video)}
          contact={() => show({ kind: "contact", user: picked.peer })}
          gift={() =>
            show({ kind: "gift", user: picked.peer, title: picked.title })
          }
          wall={() =>
            show({ kind: "wall", chat: picked.id, title: picked.title })
          }
          report={setNotice}
          close={close}
        />
      )}
      {window_?.kind === "peek" && picked && (
        <Peek chat={picked} open={() => open(picked.id)} close={close} />
      )}
      {window_?.kind === "head" && selected && (
        <HeadMenu
          key={selected.id}
          chat={selected}
          at={window_.at}
          info={() => show({ kind: "profile", id: selected.id })}
          call={() => call(selected.peer, true)}
          contact={() => show({ kind: "contact", user: selected.peer })}
          gift={() =>
            show({ kind: "gift", user: selected.peer, title: selected.title })
          }
          wall={() =>
            show({ kind: "wall", chat: selected.id, title: selected.title })
          }
          kept={() => show({ kind: "archive", here: true })}
          report={setNotice}
          close={close}
        />
      )}
      {window_?.kind === "contact" && (
        <Contact user={window_.user} report={setNotice} close={close} />
      )}
      {window_?.kind === "story" && data && (
        <StoryMaker
          chat={{ id: data.me, kind: "user", title: "" }}
          report={setNotice}
          close={close}
        />
      )}
      {window_?.kind === "contacts" && <Contacts pick={write} close={close} />}
      {window_?.kind === "stars" && (
        <StarsHome
          balance={data?.stars ?? 0}
          person={(id) =>
            show({ kind: "profile", id, back: { kind: "stars" } })
          }
          close={close}
        />
      )}
      {window_?.kind === "gift" && (
        <SendGift
          user={window_.user}
          title={window_.title}
          balance={data?.stars ?? 0}
          report={setNotice}
          close={close}
        />
      )}
      {window_?.kind === "wall" && (
        <WallSheet
          chat={{ id: window_.chat, title: window_.title }}
          current={window_.chat !== chat || !!data?.wall}
          report={setNotice}
          close={close}
        />
      )}
      {window_?.kind === "profile" && (
        <Profile
          id={window_.id}
          chat={data?.dialogs.find((d) => d.id === window_.id)}
          open={(id) => show({ kind: "profile", id })}
          go={(id) => jump(id, 0)}
          call={(video) => call(window_.id, video)}
          contact={() => show({ kind: "contact", user: window_.id })}
          gift={(title) => show({ kind: "gift", user: window_.id, title })}
          wall={() =>
            show({
              kind: "wall",
              chat: window_.id,
              title:
                data?.dialogs.find((d) => d.id === window_.id)?.title ?? "чат",
            })
          }
          search={
            window_.id === chat
              ? () => show({ kind: "search", text: "", here: true })
              : undefined
          }
          jump={jump}
          edit={() => show({ kind: "settings", section: "account" })}
          story={() => show({ kind: "story" })}
          report={setNotice}
          write={window_.id === chat ? undefined : write}
          archive={
            window_.id === chat
              ? () => show({ kind: "archive", here: true })
              : undefined
          }
          close={() => show(window_.back)}
        />
      )}
      {window_?.kind === "archive" && (
        <Archive selected={window_.here ? selected : undefined} close={close} />
      )}
      {window_?.kind === "search" && (
        <MessageSearch
          current={selected}
          local={window_.here}
          text={window_.text}
          close={close}
        />
      )}
      {data?.call && (
        <CallView key={data.call.id} call={data.call} report={setNotice} />
      )}
      <TextMenu />
      {look && <Viewer first={look} done={() => setLook("")} />}
      <ZoomLayer />
      {(notice || error || authError) && (
        <div className="notice" role="alert">
          {notice || error || authError}
        </div>
      )}
    </main>
  )
}

function Status({
  network,
  saved,
  presence,
  typing,
}: {
  network: string
  saved: boolean
  presence: Parameters<typeof status>[0]
  typing: { name: string; action: string } | null
}) {
  const [, tick] = useState(0)
  useEffect(() => {
    // "5 минут назад" has to grow by itself.
    const timer = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  if (network !== "online")
    return (
      <small>{network === "offline" ? "ожидание сети…" : "соединение…"}</small>
    )
  if (typing)
    return (
      <small className="online typing">
        {typing.name ? typing.name + " " : ""}
        {typing.action}
        <i />
        <i />
        <i />
      </small>
    )
  if (saved) return <small>видно только вам</small>
  return <small className={presence?.kind}>{status(presence)}</small>
}

function Drawer({
  me,
  stars,
  saved,
  go,
  close,
}: {
  me: number
  stars: number
  saved: () => void
  go: (w: Window) => void
  close: () => void
}) {
  const [card, setCard] = useState(known(me))
  useEffect(() => {
    profile(me)
      .then(setCard)
      .catch(() => {})
  }, [me])
  const rows: [string, string, () => void][] = [
    ["me", "Мой профиль", () => go({ kind: "profile", id: me })],
    ["user", "Контакты", () => go({ kind: "contacts" })],
    [
      "bookmark",
      "Избранное",
      () => {
        close()
        saved()
      },
    ],
    ["outline-star", "Звёзды", () => go({ kind: "stars" })],
    [
      "trash",
      "Удалённые сообщения",
      () => go({ kind: "archive", here: false }),
    ],
    ["gear", "Настройки", () => go({ kind: "settings" })],
  ]
  return (
    <Sheet title="Меню" busy={false} close={close} kind="light drawer">
      <button
        className={"drawer-head" + (card?.paint ? " painted" : "")}
        onClick={() => go({ kind: "profile", id: me })}
      >
        {card?.paint && (
          <Backdrop paint={card.paint} unit={42} middle={59} left={56} />
        )}
        <Avatar
          chat={{
            id: me,
            title: card?.title ?? "",
            avatar: card?.avatar ?? 0,
          }}
        />
        <span>
          <b dir="auto" className="with-badge">
            <span>{card?.title}</span>
            {card && <Badge who={card} size={19} />}
          </b>
          <small>
            {card?.phone
              ? "+" + card.phone
              : card?.username
                ? "@" + card.username
                : ""}
          </small>
        </span>
      </button>
      <nav>
        {rows.map(([icon, label, run]) => (
          <button className="row" key={label} onClick={run}>
            <Icon name={icon} size={25} />
            <span>{label}</span>
            {icon === "outline-star" && <em>{stars.toLocaleString("ru")}</em>}
          </button>
        ))}
      </nav>
    </Sheet>
  )
}

type Person = {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  username: string
  status: NonNullable<Parameters<typeof status>[0]>
}
function Contacts({
  pick,
  close,
}: {
  pick: (id: number) => void
  close: () => void
}) {
  const [list, setList] = useState<Person[]>()
  const [query, setQuery] = useState("")
  useEffect(() => {
    quietly<Person[]>({ kind: "contacts" })
      .then(setList)
      .catch(() => setList([]))
  }, [])
  const shown = list?.filter((p) =>
    p.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Sheet title="Контакты" busy={false} close={close} kind="light card">
      <input
        type="search"
        placeholder="Поиск"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="people">
        {!shown ? (
          <p>Загрузка…</p>
        ) : !shown.length ? (
          <p>Никого нет</p>
        ) : (
          shown.map((p) => (
            <button key={p.id} onClick={() => pick(p.id)}>
              <Avatar chat={p} />
              <span>
                <span className="with-badge">
                  {p.title}
                  <Badge who={p} still size={16} />
                </span>
                <small className={p.status.kind}>
                  {p.username && <span>@{p.username} · </span>}
                  {status(p.status)}
                </small>
              </span>
            </button>
          ))
        )}
      </div>
    </Sheet>
  )
}
