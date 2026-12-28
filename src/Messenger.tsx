import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useFarewell } from "./motion"
import { AccountList, short } from "./AccountList"
import { arrived, folded, keepFolded, useAccounts } from "./roster"
import { command, explain, useInbox, type Message } from "./inbox"
import { Avatar, Face } from "./Avatar"
import { Blast } from "./Blast"
import { Archive } from "./Archive"
import { Backdrop } from "./Backdrop"
import { Contacts } from "./Contacts"
import { Badge } from "./Badge"
import { CallView } from "./CallView"
import { ChatMenu } from "./ChatMenu"
import { tones, useSign } from "./Backdrop"
import { Manage } from "./Channel"
import { WallSheet } from "./ChatWall"
import { blank, Composer, Silent, type Work } from "./Composer"
import { Contact } from "./Contact"
import { SendGift } from "./Gifts"
import { HeadMenu } from "./HeadMenu"
import { StoryMaker } from "./Channel"
import { TextMenu } from "./TextMenu"
import { Icon } from "./icons"
import { MessageSearch } from "./MessageSearch"
import { Peek } from "./Peek"
import { goBack, useLayer } from "./layers"
import { phone } from "./phone"
import { Pinned } from "./Pinned"
import { PlayerBar } from "./PlayerBar"
import { known, Profile, profile } from "./Profile"
import { Sheet, type Point } from "./Picker"
import { account } from "./ipc"
import { quietly } from "./native"
import { SettingsView, type Section } from "./SettingsView"
import { StarsHome } from "./Ledger"
import { Sidebar } from "./Sidebar"
import { Home, type Tab } from "./Home"
import { Splash } from "./Splash"
import { Timeline } from "./Timeline"
import { HANDOVER, Viewer } from "./Viewer"
import { Follow } from "./Follow"
import { NewChat } from "./NewChat"
import { PickBar } from "./Select"
import { clean, useSettings } from "./settings"
import { Walls } from "./Wallpaper"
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
  | { kind: "settings"; section?: Section; listed?: boolean; folder?: number }
  // What was open before comes back when the profile is closed.
  | { kind: "profile"; id: number; back?: Window }
  | { kind: "story" }
  | { kind: "chat"; id: number; at: Point; folder: number }
  | { kind: "peek"; id: number }
  | { kind: "head"; at: Point }
  | { kind: "contact"; user: number }
  | { kind: "gift"; user: number; title: string }
  | { kind: "wall"; chat: number; title: string }
  | { kind: "manage"; chat: number; of: string; title: string; back: Window }
  | { kind: "contacts" }
  | { kind: "stars" }
  | { kind: "archive"; here: boolean }
  | { kind: "new"; channel: boolean }
  | { kind: "search"; text: string; here: boolean }
  // Only on the phone: whom to write to, and the accounts under a long press.
  | { kind: "compose" }
  | { kind: "accounts"; at: Point }
// A menu goes away when the window that it leads to is opened.
const passing = (w: Window) =>
  ["menu", "chat", "head", "compose", "accounts"].includes(w.kind)

// What was being written and what was chosen to be sent waits for the account to come back.
const works = new Map<number, Record<number, Work>>()

export function Messenger({ network, logout, authError }: Props) {
  const [notice, setNotice] = useState("")
  const { data, error, act } = useInbox(setNotice)
  const s = useSettings()
  const [work, setWork] = useState(() => works.get(account()) ?? {})
  const writing = useRef(work)
  writing.current = work
  useEffect(() => {
    const slot = account()
    return () => void works.set(slot, writing.current)
  }, [])
  // The other account may step back now, see roster.ts.
  const there = !!data
  useLayoutEffect(() => {
    if (there) arrived()
  }, [there])
  // On the phone windows lie on each other, on the computer there is one at a time.
  const [windows, setWindows] = useState<Window[]>([])
  const show = (next?: Window) =>
    setWindows((old) =>
      !next ? [] : phone ? [...old.filter((w) => !passing(w)), next] : [next],
    )
  const [tab, setTab] = useState<Tab>("chats")
  const [seek, setSeek] = useState<{ id: number; time: number }>()
  const chat = data?.active ?? 0
  // The messages that are being chosen, only in the open chat.
  const [picks, setPicks] = useState<Set<number>>()
  useEffect(() => setPicks(undefined), [chat])
  // Another chat comes over the windows that led to it, and they go in the same step.
  const [before, setBefore] = useState(chat)
  if (before !== chat) {
    setBefore(chat)
    if (phone && chat && windows.length) setWindows([])
  }
  const selected = data?.current ?? undefined
  // A channel has a colour of its own.
  const tone = selected?.kind === "channel" ? selected.tone : undefined
  const sign = useSign(selected?.sign, tone ?? 0)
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
      } else if (e.key === "Escape" && chat && !e.defaultPrevented) {
        if (picks) setPicks(undefined)
        else act({ kind: "back" })
      }
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [chat, picks])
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
        change(chat)((old) => ({
          ...old,
          files: [data.file],
          editing: undefined,
        }))
    }
    return () => channel.close()
  }, [])
  const close = () => show(undefined)
  // The phone keeps them until the chat is there.
  const leave = (to?: number) => {
    if (!phone || to === chat) close()
  }
  const back = () => act({ kind: "back" })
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
    leave()
    command({ kind: "chat", user }).catch(() =>
      setNotice("Не удалось открыть чат с этим человеком."),
    )
  }
  const jump = (to: number, id: number) => {
    leave(to)
    act({ kind: "jump", chat: to, id })
  }
  const wall = s.chatWalls && data?.wall?.ready ? data.wall : undefined
  if (!data && !error) return <Splash />
  const settings = (window_?: Window & { kind: "settings" }) =>
    data && (
      <SettingsView
        me={data.me}
        report={setNotice}
        section={window_?.section}
        listed={window_?.listed}
        folder={window_?.folder}
        folders={data.folders ?? []}
        dialogs={data.dialogs}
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
        profile={() => show({ kind: "profile", id: data.me })}
        saved={() => {
          const own = data.dialogs.find((d) => d.saved)
          if (own) open(own.id)
        }}
        close={() =>
          window_ && phone
            ? setWindows((old) => old.filter((w) => w !== window_))
            : close()
        }
      />
    )
  const unread = (data?.dialogs ?? []).reduce(
    (n, d) => n + (d.muted || d.archived || d.apart ? 0 : d.unread),
    0,
  )
  const side = (
    <Sidebar
      data={data}
      network={network}
      open={open}
      menu={() => show({ kind: phone ? "compose" : "menu" })}
      opened={windows[0]?.kind === "menu"}
      story={() => show({ kind: "story" })}
      context={(id, at, folder) => show({ kind: "chat", id, at, folder })}
      folders={(id) =>
        show({ kind: "settings", section: "folders", folder: id })
      }
      person={(id) =>
        // A person has a profile, a group or a channel is opened at once.
        id > 0
          ? show({ kind: "profile", id })
          : act({ kind: "visit", chat: id })
      }
      peek={(id) => show({ kind: "peek", id })}
      stowed={() => void command({ kind: "stowed" }).catch(() => {})}
      find={(text) => show({ kind: "search", text, here: false })}
      more={() => act({ kind: "more" })}
      report={setNotice}
    />
  )
  return (
    <main className={"messenger" + (selected ? " opened" : "")}>
      {phone ? (
        <Home
          tab={tab}
          go={setTab}
          unread={unread}
          write={write}
          call={call}
          person={(id) => show({ kind: "profile", id })}
          accounts={(at) => show({ kind: "accounts", at })}
          chats={side}
          settings={settings()}
        />
      ) : (
        side
      )}
      {data && selected ? (
        <Conversation
          key={phone ? chat : 0}
          back={back}
          className={"conversation" + (tone === undefined ? "" : " tinted")}
          style={
            tone === undefined
              ? undefined
              : ({
                  "--tone": tones[tone],
                  "--sign": sign && `url("${sign}")`,
                } as React.CSSProperties)
          }
        >
          <Walls own={wall} />
          <Walls own={wall} edge />
          <header className="chat-head">
            <span className="head-side">
              <button
                className="flat back"
                onClick={(e) =>
                  goBack(e.currentTarget.closest(".conversation"), back)
                }
                aria-label="К списку чатов"
              >
                <Icon name="back" />
              </button>
              {phone && (
                <button
                  className="head-face"
                  aria-label="Фото профиля"
                  onClick={() => show({ kind: "profile", id: selected.id })}
                >
                  <Avatar chat={selected} />
                </button>
              )}
            </span>
            <button
              className="person"
              aria-label="Открыть профиль"
              onClick={() => show({ kind: "profile", id: selected.id })}
            >
              {!phone && <Avatar chat={selected} />}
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
            <span className="head-side">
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
            </span>
          </header>
          <PlayerBar jump={jump} />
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
            reply={(id, quote) =>
              change(chat)((old) => ({
                ...old,
                answer: id,
                quote,
                editing: undefined,
              }))
            }
            picks={picks}
            pick={(ids, on) =>
              setPicks((old) => {
                const next = new Set(old)
                for (const id of ids) on ? next.add(id) : next.delete(id)
                return next
              })
            }
            edit={edit}
            person={(id) => show({ kind: "profile", id })}
            jump={(id) => act({ kind: "jump", chat, id })}
            call={(video) => call(selected.peer, video)}
            report={setNotice}
            seek={seek}
            open={open}
            older={() => act({ kind: "older", chat })}
            newer={() => act({ kind: "newer", chat })}
          />
          {picks ? (
            <PickBar
              chat={selected}
              dialogs={data.dialogs}
              picked={data.messages.filter((m) => picks.has(m.id))}
              report={setNotice}
              close={() => setPicks(undefined)}
            />
          ) : !selected.write ? (
            <Silent chat={selected} report={setNotice} />
          ) : (
            <Composer
              key={chat}
              chat={selected}
              work={work[chat] ?? blank}
              change={change(chat)}
              messages={data.messages}
              bot={selected.kind === "user" && data.presence.kind === "bot"}
              keyboard={data.keyboard}
              report={setNotice}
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
        </Conversation>
      ) : (
        <div className="empty">
          <Walls />
          <PlayerBar jump={jump} />
          <span className="pill">Выберите, кому хотели бы написать</span>
        </div>
      )}
      {windows.map((window_, i) => {
        const picked =
          window_.kind === "chat" || window_.kind === "peek"
            ? data?.dialogs.find((d) => d.id === window_.id)
            : undefined
        const pop = () => setWindows((old) => old.filter((w) => w !== window_))
        const close = phone ? pop : () => show(undefined)
        const step = () =>
          phone ? pop() : show("back" in window_ ? window_.back : undefined)
        return (
          <Fragment key={i}>
            {window_.kind === "menu" && data && (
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
            {window_.kind === "settings" && settings(window_)}
            {window_.kind === "chat" && picked && (
              <ChatMenu
                chat={picked}
                at={window_.at}
                folder={window_.folder}
                folders={data?.folders ?? []}
                open={() => open(picked.id)}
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
            {window_.kind === "peek" && picked && (
              <Peek chat={picked} open={() => open(picked.id)} close={close} />
            )}
            {window_.kind === "head" && selected && (
              <HeadMenu
                key={selected.id}
                chat={selected}
                at={window_.at}
                info={() => show({ kind: "profile", id: selected.id })}
                call={() => call(selected.peer, true)}
                contact={() => show({ kind: "contact", user: selected.peer })}
                gift={() =>
                  show({
                    kind: "gift",
                    user: selected.peer,
                    title: selected.title,
                  })
                }
                wall={() =>
                  show({
                    kind: "wall",
                    chat: selected.id,
                    title: selected.title,
                  })
                }
                kept={() => show({ kind: "archive", here: true })}
                profile={(id) => show({ kind: "profile", id })}
                report={setNotice}
                close={close}
              />
            )}
            {window_.kind === "contact" && (
              <Contact user={window_.user} report={setNotice} close={close} />
            )}
            {window_.kind === "story" && data && (
              <StoryMaker
                chat={{ id: data.me, kind: "user", title: "" }}
                report={setNotice}
                close={close}
              />
            )}
            {window_.kind === "contacts" && (
              <Contacts pick={write} close={close} />
            )}
            {window_.kind === "compose" && (
              <Contacts title="Новое сообщение" pick={write} close={close}>
                <button
                  className="row"
                  onClick={() => show({ kind: "new", channel: false })}
                >
                  <Icon name="users" size={25} />
                  <span>Создать группу</span>
                </button>
                <button
                  className="row"
                  onClick={() => show({ kind: "new", channel: true })}
                >
                  <Icon name="horn" size={25} />
                  <span>Создать канал</span>
                </button>
              </Contacts>
            )}
            {window_.kind === "accounts" && (
              <Sheet
                title="Аккаунты"
                at={window_.at}
                busy={false}
                close={close}
              >
                <AccountList close={close} />
              </Sheet>
            )}
            {window_.kind === "stars" && (
              <StarsHome
                balance={data?.stars ?? 0}
                person={(id) =>
                  show({ kind: "profile", id, back: { kind: "stars" } })
                }
                close={close}
              />
            )}
            {window_.kind === "gift" && (
              <SendGift
                user={window_.user}
                title={window_.title}
                balance={data?.stars ?? 0}
                report={setNotice}
                close={close}
              />
            )}
            {window_.kind === "wall" && (
              <WallSheet
                chat={{ id: window_.chat, title: window_.title }}
                current={window_.chat !== chat || !!data?.wall}
                report={setNotice}
                close={close}
              />
            )}
            {window_.kind === "manage" && (
              <Manage
                chat={{
                  id: window_.chat,
                  kind: window_.of,
                  title: window_.title,
                }}
                person={(id) => show({ kind: "profile", id })}
                report={setNotice}
                close={() => step()}
              />
            )}
            {window_.kind === "profile" && (
              <Profile
                id={window_.id}
                chat={data?.dialogs.find((d) => d.id === window_.id)}
                open={(id) => show({ kind: "profile", id })}
                go={(id) => jump(id, 0)}
                call={(video) => call(window_.id, video)}
                contact={() => show({ kind: "contact", user: window_.id })}
                gift={(title) =>
                  show({ kind: "gift", user: window_.id, title })
                }
                wall={() =>
                  show({
                    kind: "wall",
                    chat: window_.id,
                    title:
                      data?.dialogs.find((d) => d.id === window_.id)?.title ??
                      "чат",
                  })
                }
                manage={(of, title) =>
                  show({
                    kind: "manage",
                    chat: window_.id,
                    of,
                    title,
                    back: window_,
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
                close={() => step()}
              />
            )}
            {window_.kind === "new" && (
              <NewChat
                key={String(window_.channel)}
                channel={window_.channel}
                report={setNotice}
                close={close}
              />
            )}
            {window_.kind === "archive" && (
              <Archive
                selected={window_.here ? selected : undefined}
                close={close}
              />
            )}
            {window_.kind === "search" && (
              <MessageSearch
                current={selected}
                local={window_.here}
                text={window_.text}
                close={close}
              />
            )}
          </Fragment>
        )
      })}
      {data?.call && (
        <CallView key={data.call.id} call={data.call} report={setNotice} />
      )}
      <Follow
        chat={selected}
        dialogs={data?.dialogs ?? []}
        person={(id) => show({ kind: "profile", id })}
        search={(text) => show({ kind: "search", text, here: true })}
        report={setNotice}
      />
      <TextMenu />
      {look && (
        <Over close={() => setLook("")}>
          <Viewer first={look} done={() => setLook("")} />
        </Over>
      )}
      <Blast />
      <ZoomLayer />
      {(notice || error || authError) && (
        <Notice
          text={notice || error || authError || ""}
          close={() => setNotice("")}
        />
      )}
    </main>
  )
}

// Above everything that is open, windows too: it often says why one of them did nothing.
function Notice({ text, close }: { text: string; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useFarewell(box)
  useLayoutEffect(() => {
    const el = box.current!
    // The one that was shown last is the upper one.
    if (el.matches(":popover-open")) el.hidePopover()
    el.showPopover()
  }, [text])
  return (
    <div
      className="notice"
      role="alert"
      popover="manual"
      ref={box}
      onClick={close}
    >
      {text}
    </div>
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
  const { list } = useAccounts()
  // One account needs no list, only a way to add another. With several the last choice stays.
  const several = list.length > 1
  const [unfolded, unfold] = useState(several && !folded())
  const others = list.filter((a) => a.slot !== account())
  const news = others.reduce((n, a) => n + a.unread, 0)
  function turn() {
    unfold(!unfolded)
    if (several) keepFolded(unfolded)
  }
  useEffect(() => {
    profile(me)
      .then(setCard)
      .catch(() => {})
  }, [me])
  const rows: [string, string, () => void][] = [
    ["me", "Мой профиль", () => go({ kind: "profile", id: me })],
    ["users", "Создать группу", () => go({ kind: "new", channel: false })],
    ["horn", "Создать канал", () => go({ kind: "new", channel: true })],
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
        aria-label="Аккаунты"
        aria-expanded={unfolded}
        aria-controls="accounts"
        onClick={turn}
      >
        {card?.paint && (
          <Backdrop paint={card.paint} unit={42} middle={59} left={56} whole />
        )}
        <Avatar
          chat={{
            id: me,
            title: card?.title ?? "",
            avatar: card?.avatar ?? 0,
          }}
        />
        <span className="drawer-who">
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
        <span className="drawer-turn" data-open={unfolded || undefined}>
          {others.slice(0, 3).map((a) => (
            <Face
              key={a.slot}
              slot={a.slot}
              id={a.id}
              title={a.name}
              photo={a.photo}
            />
          ))}
          {news > 0 && <em className="count">{short(news)}</em>}
          <Icon name="chevron" size={20} />
        </span>
      </button>
      <div
        id="accounts"
        className="fold"
        data-open={unfolded || undefined}
        inert={!unfolded}
      >
        <AccountList close={close} />
      </div>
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

// A photo lies over everything, also over the open profile that it was pressed in.
function Over({ close, children }: { close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={box}
      className="photo-layer"
      onCancel={(e) => {
        if (e.target !== box.current) return
        e.preventDefault()
        close()
      }}
    >
      {children}
    </dialog>
  )
}

// On the phone the chat comes over the list and is taken away by a finger.
function Conversation({
  back,
  ...rest
}: { back: () => void } & React.ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null)
  useLayer(ref, phone ? "page" : undefined, back)
  return <div ref={ref} {...rest} />
}
