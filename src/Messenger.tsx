import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
} from "react"
import { drawAhead } from "./EmojiSearch"
import { column } from "./flow"
import { useFarewell, useVacancy } from "./motion"
import { AccountList, short } from "./AccountList"
import {
  arrived,
  folded,
  keepFolded,
  session,
  useAccounts,
  whyNot,
} from "./roster"
import {
  command,
  commentCount,
  explain,
  useInbox,
  type Message,
  type Quote,
  type View,
} from "./inbox"
import { Avatar, Face } from "./Avatar"
import { Blast } from "./Blast"
import { Archive } from "./Archive"
import { Backdrop } from "./Backdrop"
import { Contacts } from "./Contacts"
import { Badge } from "./Badge"
import { Calls } from "./Calls"
import { CallView } from "./CallView"
import { ChatMenu } from "./ChatMenu"
import { tones, useSign } from "./Backdrop"
import { Manage } from "./Channel"
import { WallSheet } from "./ChatWall"
import { blank, Composer, Silent, type Work, type Drafts } from "./Composer"
import { Contact } from "./Contact"
import { Give, type Someone } from "./GiftCard"
import { SendGift } from "./GiftShop"
import { HeadMenu } from "./HeadMenu"
import { StoryMaker } from "./Channel"
import { TextMenu } from "./TextMenu"
import { Icon } from "./icons"
import { MessageSearch } from "./MessageSearch"
import { Peek } from "./Peek"
import { Fx } from "./Fx"
import { Interpreter, useInterpreter } from "./Interpreter"
import { Pinned } from "./Pinned"
import { PlayerBar } from "./PlayerBar"
import { known, Profile, profile } from "./Profile"
import { Ring } from "./Stories"
import { Fresh } from "./Update"
import { Behind, Sheet, type Point } from "./Picker"
import { account, invoke } from "./ipc"
import { quietly } from "./native"
import { SettingsView, type Section } from "./SettingsView"
import { StarsHome } from "./Ledger"
import { RoomView, Unreachable, type Invited } from "./RoomView"
import { moods } from "./Reactions"
import { Sidebar } from "./Sidebar"
import { Splash } from "./Splash"
import { Coming, Held, useStage } from "./talks"
import { Timeline } from "./Timeline"
import { HANDOVER } from "./Viewer"
import { Follow } from "./Follow"
import { NewChat } from "./NewChat"
import { PickBar } from "./Select"
import { clean, nightly, useSettings } from "./settings"
import { Walls } from "./Wallpaper"
import { status } from "./when"
import { ZoomLayer } from "./Zoom"

const birthday = ({ day, month }: { day: number; month: number }) => {
  const now = new Date()
  return now.getDate() === day && now.getMonth() + 1 === month
}
// Telegram takes no more messages at once.
const MOST = 100
type Props = {
  network: string
  busy: boolean
  authError?: string
}
type Window =
  | { kind: "menu" }
  | { kind: "settings"; section?: Section; listed?: boolean; folder?: number }
  | { kind: "profile"; id: number }
  | { kind: "story" }
  | { kind: "chat"; id: number; at: Point; folder: number }
  | { kind: "peek"; id: number }
  | { kind: "head"; at: Point }
  | { kind: "contact"; user: number }
  | { kind: "unreachable"; user: number; title: string }
  | { kind: "gift"; user: number; title: string; avatar: number }
  | { kind: "wall"; chat: number; title: string }
  | { kind: "manage"; chat: number; of: string; title: string }
  | { kind: "contacts" }
  | { kind: "calls" }
  | { kind: "stars" }
  | { kind: "archive"; here: boolean }
  | { kind: "new"; channel: boolean }
  | { kind: "search"; text: string; here: boolean }

// What was being written and what was chosen to be sent waits for the account to come back.
type Book = { owner: number; work: Record<string, Work>; drafts: Drafts }
const works = new WeakMap<object, Book>()
const emptyBook = (owner: number): Book => ({
  owner,
  work: {},
  drafts: new Map(),
})
// An answer may come when its account is out of sight, or is shown once more.
const books = new Map<object, (patch: (old: Book) => Book) => void>()
function amend(slot: object, patch: (old: Book) => Book) {
  const open = books.get(slot)
  const closed = works.get(slot)
  if (open) open(patch)
  else if (closed) works.set(slot, patch(closed))
}

export function Messenger({ network, authError }: Props) {
  const { data, error, act } = useInbox()
  const s = useSettings()
  const [slot] = useState(session)
  const [book, setBook] = useState(() => works.get(slot) ?? emptyBook(0))
  // The inbox may learn who entered before the list of accounts does.
  // Nobody is there while the program connects again, and what was written stays.
  if (data?.me && data.me !== book.owner)
    setBook(book.owner ? emptyBook(data.me) : { ...book, owner: data.me })
  const { work, drafts } = book
  const [incoming, offer] = useState<{
    chat: number
    draft: string
    entities?: import("./format").Entity[]
  }>()
  useLayoutEffect(() => {
    if (book.owner) works.set(slot, book)
  }, [slot, book])
  useLayoutEffect(() => {
    books.set(slot, setBook)
    return () => void books.delete(slot)
  }, [slot])
  // The other account may step back now, see roster.ts.
  const there = !!data
  useLayoutEffect(() => {
    if (there) arrived()
  }, [there])
  useEffect(() => (there ? drawAhead() : undefined), [there])
  // The window of photos takes long to start: it does so while nothing else is asked for.
  useEffect(() => {
    if (!there) return
    const timer = setTimeout(() => {
      invoke("ready_viewer").catch(() => {})
    }, 2500)
    return () => clearTimeout(timer)
  }, [there])
  const [screens, setScreens] = useState<Window[]>([])
  const window_ = screens.at(-1)
  const show = (screen?: Window) => setScreens(screen ? [screen] : [])
  const push = (screen: Window) => setScreens((old) => [...old, screen])
  const person = (id: number) => push({ kind: "profile", id })
  const back = () => setScreens((old) => old.slice(0, -1))
  const [notice, setNotice] = useState("")
  const [seek, setSeek] = useState<{ id: number; time: number }>()
  const chat = data?.active ?? 0
  const thread = data?.discussion
  const key = thread ? chat + "/" + thread.id : String(chat)
  const [opening, setOpening] = useState<{ channel: number; post: number }>()
  const place = useRef<{ channel: number; id: number; top: number }>(undefined)
  const pending = opening?.channel === chat ? opening : undefined
  const discussion = thread ?? pending
  function comments(id: number, target: HTMLElement) {
    if (pending?.post === id) return
    const request = { channel: chat, post: id }
    const row = target.closest(".entry")!
    const list = row.closest("[data-virtuoso-scroller]")!
    place.current = {
      channel: chat,
      id,
      top: row.getBoundingClientRect().top - list.getBoundingClientRect().top,
    }
    setOpening(request)
    command({ kind: "comments", chat, id }).catch((error) => {
      if (error !== "cancelled") setNotice(explain(error))
      setOpening((old) => (old === request ? undefined : old))
    })
  }
  const leave = () => {
    if (!discussion) return act({ kind: "back" })
    const { channel, post } = discussion
    setOpening(undefined)
    act({ kind: "leaveComments", channel, post })
  }
  const locate = (id: number) =>
    thread
      ? act({ kind: "locateComment", chat, thread: thread.id, id })
      : act({ kind: "jump", chat, id })
  useLayoutEffect(() => {
    if (thread || opening?.channel !== chat) setOpening(undefined)
    if (!thread && !pending) place.current = undefined
  }, [chat, thread?.id, pending])
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => {
      leave()
      setNotice(
        "Не удалось открыть обсуждение. Проверьте соединение и попробуйте снова.",
      )
    }, 15000)
    return () => clearTimeout(timer)
  }, [pending])
  // The pictures of the reactions come while nobody waits for them.
  const here = !!data?.me
  useEffect(() => {
    if (!here) return
    const timer = setTimeout(() => void moods(), 4000)
    return () => clearTimeout(timer)
  }, [here])
  // The messages that are being chosen, only in the open chat.
  const [picks, setPicks] = useState<Set<number>>()
  useEffect(() => setPicks(undefined), [key])
  // The last of them was deleted, here or on another device.
  const chosen = picks && !!data?.messages.some((m) => picks.has(m.id))
  useEffect(() => {
    if (chosen === false) setPicks(undefined)
  }, [chosen])
  const selected = data?.current ?? undefined
  // The chat of the list: the comments under a post belong to its channel.
  const listed = useRef(0)
  if (!discussion) listed.current = chat
  const now = data && selected ? listed.current : 0
  // See talks.tsx. What is being chosen or may not be copied stays alone.
  const stage = useStage(now, !discussion && !picks && !selected?.protected)
  const coming = stage.front !== now
  const tongue = useInterpreter(selected, data?.messages ?? [])
  // A channel has a colour of its own.
  const tone = selected?.kind === "channel" ? selected.tone : undefined
  const sign = useSign(selected?.sign, tone ?? 0)
  const change = (id: string) => (patch: (old: Work) => Work) =>
    amend(slot, (old) =>
      old.owner === book.owner
        ? {
            ...old,
            work: { ...old.work, [id]: patch(old.work[id] ?? blank) },
          }
        : old,
    )
  // A chat outside the list may bring a draft with its first snapshot.
  useEffect(() => {
    if (!incoming) return
    if (selected?.id !== incoming.chat || thread) {
      const timer = setTimeout(() => offer(undefined), 15000)
      return () => clearTimeout(timer)
    }
    offer(undefined)
    if (!incoming.draft || selected.draft?.text || selected.draft?.answer)
      return
    change(key)((old) =>
      old.draft.text || old.answer || old.editing || old.files?.length
        ? old
        : {
            ...old,
            draft: { text: incoming.draft, entities: incoming.entities ?? [] },
          },
    )
  }, [incoming, key, selected?.id])
  const open = (id: number) => {
    if (discussion && id === discussion.channel) return leave()
    if (stage.settle(id)) return
    if (thread || chat !== id || data?.anchor) act({ kind: "open", chat: id })
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return
      if (e.ctrlKey && e.code === "KeyF") {
        e.preventDefault()
        show({ kind: "search", text: "", here: true })
      } else if (e.key === "Escape" && chat && !e.defaultPrevented) {
        if (picks) setPicks(undefined)
        else leave()
      }
    }
    function mouse(e: MouseEvent) {
      if (
        e.button !== 3 ||
        !discussion ||
        document.querySelector("dialog[open]")
      )
        return
      e.preventDefault()
      if (e.type === "mouseup") leave()
    }
    window.addEventListener("keydown", keys)
    window.addEventListener("mousedown", mouse)
    window.addEventListener("mouseup", mouse)
    return () => {
      window.removeEventListener("keydown", keys)
      window.removeEventListener("mousedown", mouse)
      window.removeEventListener("mouseup", mouse)
    }
  }, [chat, picks, discussion])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 6000)
    return () => clearTimeout(timer)
  }, [notice])
  // The menu near the clock could not change the account, for example during a call.
  useEffect(() => {
    const hear = (e: Event) => setNotice(whyNot((e as CustomEvent).detail))
    window.addEventListener("trouble", hear)
    return () => window.removeEventListener("trouble", hear)
  }, [])
  function edit(m: Message) {
    change(key)((old) => ({
      ...old,
      editing: {
        id: m.id,
        draft: { text: m.caption ?? m.text, entities: m.entities ?? [] },
      },
    }))
  }
  // A photo that was drawn on in its own window waits for a caption here.
  const latest = useRef({ chat, change, key })
  latest.current = { chat, change, key }
  useEffect(() => {
    const channel = new BroadcastChannel(HANDOVER)
    channel.onmessage = ({ data }) => {
      const { chat, change, key } = latest.current
      if (data.chat === chat)
        change(key)((old) => ({
          ...old,
          files: [data.file],
          editing: undefined,
        }))
    }
    return () => channel.close()
  }, [])
  const close = () => show(undefined)
  // A call by a link: made here, or opened from a message.
  const [invited, setInvited] = useState<Invited>()
  const unreachable = (user: number, title?: string) =>
    show({
      kind: "unreachable",
      user,
      title: title ?? data?.dialogs.find((d) => d.peer === user)?.title ?? "",
    })
  const refused =
    data?.call?.state === "ended" && data.call.reason === "privacy"
  useEffect(() => {
    if (refused) unreachable(data!.call!.user, data!.call!.title)
  }, [refused])
  const call = (user: number, video: boolean) => {
    close()
    command({ kind: "call", action: { kind: "start", user, video } }).catch(
      (e) => (e === "privacy" ? unreachable(user) : setNotice(explain(e))),
    )
  }
  // The answer to a message of this chat is written in another one.
  const answerIn = (to: number, id: number, quote?: Quote) => {
    const theirs = data?.dialogs.find((d) => d.id === to)?.draft
    change(String(to))((old) => ({
      ...old,
      // A chat that was not opened yet may have an unfinished message too.
      draft:
        work[to] || !theirs
          ? old.draft
          : { text: theirs.text, entities: theirs.entities },
      answer: id,
      from: to === chat ? undefined : chat,
      quote,
      editing: undefined,
    }))
    open(to)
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
  const give = useCallback(
    (who: NonNullable<Someone>) =>
      show({
        kind: "gift",
        user: who.id,
        title: who.name,
        avatar: who.avatar ?? 0,
      }),
    [],
  )
  const root =
    thread &&
    data?.older &&
    data.messages.find((m) => thread.roots.includes(m.id))
  const wall = s.chatWalls && data?.wall?.ready ? data.wall : undefined
  // That of the chat that is seen.
  const behind = useRef(wall)
  if (!coming) behind.current = wall
  const picked =
    window_?.kind === "chat" || window_?.kind === "peek"
      ? data?.dialogs.find((d) => d.id === window_.id)
      : undefined
  if (!data && !error) return <Splash />
  return (
    <Give value={give}>
      <main className={"messenger" + (selected ? " opened" : "")}>
        <Sidebar
          data={data}
          network={network}
          shown={stage.front}
          open={open}
          touch={stage.touch}
          menu={() => show({ kind: "menu" })}
          opened={window_?.kind === "menu"}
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
          peek={(id) => {
            stage.release()
            show({ kind: "peek", id })
          }}
          stowed={() => void command({ kind: "stowed" }).catch(() => {})}
          find={(text) => show({ kind: "search", text, here: false })}
          more={() => act({ kind: "more" })}
          report={setNotice}
        />
        {data && selected ? (
          <div className="talks">
            <Walls own={behind.current} chat={stage.front} />
            <Walls own={behind.current} chat={stage.front} edge />
            {coming && <Held key={stage.front} frozen />}
            <Held key={now}>
              <Coming value={coming}>
                <div
                  ref={column}
                  data-chat={now}
                  data-coming={coming || undefined}
                  className={
                    "conversation" + (tone === undefined ? "" : " tinted")
                  }
                  style={
                    tone === undefined
                      ? undefined
                      : ({
                          "--tone": tones[tone],
                          "--sign": sign && `url("${sign}")`,
                        } as React.CSSProperties)
                  }
                >
                  {discussion ? (
                    // Another head, not the same one with other words in it: they change places.
                    <header key="talk" className="chat-head discussion-head">
                      <button
                        className="person"
                        aria-label="Назад в канал"
                        onClick={leave}
                      >
                        <Icon name="back" />
                        <span className="detail">
                          <b>Комментарии</b>
                          <small>
                            {!thread
                              ? "Открываем обсуждение…"
                              : data.typing
                                ? [data.typing.name, data.typing.action].join(
                                    " ",
                                  )
                                : commentCount(thread.count)}
                          </small>
                        </span>
                      </button>
                    </header>
                  ) : (
                    <header key={"head" + listed.current} className="chat-head">
                      <span className="head-side">
                        <button
                          className="flat back"
                          onClick={() => act({ kind: "back" })}
                          aria-label="К списку чатов"
                        >
                          <Icon name="back" />
                        </button>
                      </span>
                      <button
                        key={selected.id}
                        className="person"
                        aria-label="Открыть профиль"
                        onClick={() =>
                          show({ kind: "profile", id: selected.id })
                        }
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
                      <span className="head-side">
                        <button
                          className="flat"
                          title="Поиск в чате (Ctrl+F)"
                          aria-label="Поиск в чате"
                          onClick={() =>
                            show({ kind: "search", text: "", here: true })
                          }
                        >
                          <Icon name="search" />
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
                  )}
                  <PlayerBar jump={jump} />
                  {thread && root && (
                    <div className="pinned">
                      <button
                        className="pin-main"
                        onClick={() => locate(thread.id)}
                      >
                        <span className="pin-text">
                          <b>
                            {clean(root.forward || root.sender) || "Публикация"}
                          </b>
                          <small dir="auto">
                            {clean(root.caption || root.text)}
                          </small>
                        </span>
                      </button>
                    </div>
                  )}
                  {data.pins.length > 0 && (
                    <Pinned
                      // Not the same key as the text field below: React would keep every old bar.
                      key={"pins" + chat}
                      pins={data.pins}
                      show={(id) => setSeek({ id, time: Date.now() })}
                    />
                  )}
                  {tongue && selected && (
                    <Interpreter
                      key={"tongue" + chat}
                      chat={selected}
                      from={tongue}
                    />
                  )}
                  <Timeline
                    key={[key, data.anchor, data.mark ?? 0].join("/")}
                    laid={() => stage.laid(now)}
                    comments={comments}
                    restore={
                      place.current?.channel === chat
                        ? place.current
                        : undefined
                    }
                    data={data}
                    chat={selected}
                    reply={(id, quote) =>
                      change(key)((old) => ({
                        ...old,
                        answer: id,
                        from: undefined,
                        quote,
                        editing: undefined,
                      }))
                    }
                    elsewhere={answerIn}
                    picks={picks}
                    pick={(ids, on, base) =>
                      setPicks((old) => {
                        const next = new Set(base ?? old)
                        for (const id of ids)
                          if (!on) next.delete(id)
                          else if (next.size < MOST) next.add(id)
                        return next.size ? next : undefined
                      })
                    }
                    edit={edit}
                    person={(id) => show({ kind: "profile", id })}
                    jump={locate}
                    call={(video) => call(selected.peer, video)}
                    report={setNotice}
                    seek={seek}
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
                      key={book.owner + "/" + key}
                      chat={selected}
                      work={work[key] ?? blank}
                      drafts={drafts}
                      change={change(key)}
                      messages={data.messages}
                      bot={
                        selected.kind === "user" && data.presence.kind === "bot"
                      }
                      keyboard={data.keyboard}
                      report={setNotice}
                      sent={() => {
                        if (data.newer) locate(0)
                      }}
                      gift={
                        data.giving &&
                        (data.giving.button || birthday(data.giving))
                          ? () =>
                              show({
                                kind: "gift",
                                user: selected.peer,
                                title: selected.title,
                                avatar: selected.avatar,
                              })
                          : undefined
                      }
                    />
                  )}
                </div>
              </Coming>
            </Held>
          </div>
        ) : (
          <Vacant>
            <PlayerBar jump={jump} />
          </Vacant>
        )}
        {window_?.kind === "menu" && data && (
          <Drawer
            me={data.me}
            live={data.live}
            stars={data.stars}
            close={close}
            saved={() => {
              const own = data.dialogs.find((d) => d.saved)
              if (own) open(own.id)
            }}
            go={show}
          />
        )}
        {screens.map((window_, index) => (
          <Behind key={index} value={index < screens.length - 1}>
            {window_?.kind === "settings" && data && (
              <SettingsView
                me={data.me}
                section={window_.section}
                listed={window_.listed}
                folder={window_.folder}
                folders={data.folders ?? []}
                dialogs={data.dialogs}
                person={person}
                write={write}
                balance={data.stars}
                quick={data.quick}
                stars={() => show({ kind: "stars" })}
                alerts={data.alerts_ready !== false}
                archive={() => show({ kind: "archive", here: false })}
                close={close}
              />
            )}
            {window_?.kind === "chat" && picked && (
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
                  show({
                    kind: "gift",
                    user: picked.peer,
                    title: picked.title,
                    avatar: picked.avatar,
                  })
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
                  show({
                    kind: "gift",
                    user: selected.peer,
                    title: selected.title,
                    avatar: selected.avatar,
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
                profile={person}
                report={setNotice}
                close={close}
              />
            )}
            {window_?.kind === "contact" && (
              <Contact
                user={window_.user}
                report={setNotice}
                close={close}
                back={index ? back : undefined}
              />
            )}
            {window_?.kind === "story" && data && (
              <StoryMaker
                chat={{ id: data.me, kind: "user", title: "" }}
                report={setNotice}
                close={close}
              />
            )}
            {window_?.kind === "calls" && (
              <Calls
                jump={(to, id) => {
                  close()
                  jump(to, id)
                }}
                call={call}
                begin={(link) => {
                  close()
                  setInvited({ link })
                }}
                close={close}
              />
            )}
            {window_?.kind === "contacts" && (
              <Contacts pick={write} close={close} />
            )}
            {window_?.kind === "stars" && (
              <StarsHome
                balance={data?.stars ?? null}
                person={person}
                close={close}
              />
            )}
            {window_?.kind === "gift" && (
              <SendGift
                user={window_.user}
                title={window_.title}
                avatar={window_.avatar}
                balance={data?.stars ?? null}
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
            {window_?.kind === "manage" && (
              <Manage
                chat={{
                  id: window_.chat,
                  kind: window_.of,
                  title: window_.title,
                }}
                person={person}
                report={setNotice}
                back={back}
                close={close}
              />
            )}
            {window_?.kind === "profile" && (
              <Profile
                id={window_.id}
                lives={window_.id === data?.me ? data.live.join() : undefined}
                chat={data?.dialogs.find((d) => d.id === window_.id)}
                dialogs={data?.dialogs ?? []}
                open={person}
                back={index ? back : undefined}
                go={(id) => {
                  close()
                  act({ kind: "visit", chat: id })
                }}
                call={(video) => call(window_.id, video)}
                unreachable={(title) => unreachable(window_.id, title)}
                contact={() => push({ kind: "contact", user: window_.id })}
                gift={(title, avatar) =>
                  show({ kind: "gift", user: window_.id, title, avatar })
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
                  push({
                    kind: "manage",
                    chat: window_.id,
                    of,
                    title,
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
                close={close}
              />
            )}
          </Behind>
        ))}
        {window_?.kind === "new" && (
          <NewChat
            key={String(window_.channel)}
            channel={window_.channel}
            report={setNotice}
            close={close}
          />
        )}
        {window_?.kind === "archive" && (
          <Archive
            selected={window_.here ? selected : undefined}
            close={close}
          />
        )}
        {window_?.kind === "search" && (
          <MessageSearch
            current={selected}
            local={window_.here}
            text={window_.text}
            close={close}
          />
        )}
        {window_?.kind === "unreachable" && (
          <Unreachable
            title={window_.title}
            begin={(link) => {
              close()
              setInvited({
                link,
                to: { id: window_.user, title: window_.title },
              })
            }}
            close={close}
          />
        )}
        {invited && (
          <RoomView
            key={invited.link}
            invited={invited}
            room={data?.room ?? null}
            aside={!!data?.call}
            share={(user, link) => {
              // A chat that was not opened yet may have an unfinished message too.
              const kept = work[user]
              const theirs = data?.dialogs.find((d) => d.id === user)?.draft
              const begun = kept?.draft ?? theirs
              change(String(user))((old) => ({
                ...old,
                answer: kept ? kept.answer : theirs?.answer || undefined,
                from: kept ? kept.from : theirs?.from || undefined,
                draft: {
                  text: [begun?.text, link].filter(Boolean).join(" "),
                  entities: begun?.entities ?? [],
                },
              }))
              write(user)
              // The chat may only be opening: the cursor waits for the field with the link.
              const seek = (tries: number) => {
                const field =
                  document.querySelector<HTMLTextAreaElement>(
                    ".composer textarea",
                  )
                if (field?.value.includes(link)) field.focus()
                else if (tries) requestAnimationFrame(() => seek(tries - 1))
              }
              seek(120)
            }}
            report={setNotice}
            close={() => setInvited(undefined)}
          />
        )}
        {data?.call && (
          <CallView
            key={data.call.id}
            call={data.call}
            grouped={!!data.room}
            report={setNotice}
          />
        )}
        <Follow
          business={(link) => {
            offer(link)
            write(link.chat)
          }}
          chat={selected}
          dialogs={data?.dialogs ?? []}
          person={(id) => show({ kind: "profile", id })}
          search={(text) => show({ kind: "search", text, here: true })}
          room={(link) => !data?.room && setInvited({ link })}
          report={setNotice}
        />
        <Fx />
        <TextMenu />
        <Blast />
        <Fresh />
        <ZoomLayer />
        {(notice || error || authError) && (
          <Notice key={notice || error || authError}>
            {notice || error || authError}
          </Notice>
        )}
      </main>
    </Give>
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
      <small key="typing" className="online typing">
        {typing.name ? typing.name + " " : ""}
        {typing.action}
        <i />
        <i />
        <i />
      </small>
    )
  if (saved) return <small key="saved">видно только вам</small>
  return (
    <small key={presence?.kind} className={presence?.kind}>
      {status(presence)}
    </small>
  )
}

function Drawer({
  me,
  live,
  stars,
  saved,
  go,
  close,
}: {
  me: number
  live: View["live"]
  stars: number | null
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
  const { theme } = useSettings()
  // The order of Telegram Desktop. What only Potsangram has follows under a line.
  const rows: [string, string, () => void][] = [
    ["me", "Мой профиль", () => go({ kind: "profile", id: me })],
    ["users", "Создать группу", () => go({ kind: "new", channel: false })],
    ["horn", "Создать канал", () => go({ kind: "new", channel: true })],
    ["user", "Контакты", () => go({ kind: "contacts" })],
    ["phone", "Звонки", () => go({ kind: "calls" })],
    [
      "bookmark",
      "Избранное",
      () => {
        close()
        saved()
      },
    ],
    ["gear", "Настройки", () => go({ kind: "settings" })],
    ["moon", "Ночной режим", () => nightly(theme === "light")],
    ["outline-star", "Звёзды", () => go({ kind: "stars" })],
    [
      "trash",
      "Удалённые сообщения",
      () => go({ kind: "archive", here: false }),
    ],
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
        <Ring live={live} me={me}>
          <Avatar
            chat={{
              id: me,
              title: card?.title ?? "",
              avatar: card?.avatar ?? 0,
            }}
          />
        </Ring>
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
          <button
            className={"row" + (icon === "outline-star" ? " own" : "")}
            key={label}
            role={icon === "moon" ? "switch" : undefined}
            aria-checked={icon === "moon" ? theme !== "light" : undefined}
            onClick={run}
          >
            <Icon name={icon} size={25} />
            <span>{label}</span>
            {icon === "outline-star" && stars !== null && (
              <em>{stars.toLocaleString("ru")}</em>
            )}
            {icon === "moon" && <i className="toggle" />}
          </button>
        ))}
      </nav>
    </Sheet>
  )
}
function Notice({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useFarewell(ref)
  return (
    <div className="notice" role="alert" ref={ref}>
      {children}
    </div>
  )
}
// No chat is open.
function Vacant({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useVacancy(ref)
  return (
    <div className="empty" ref={ref}>
      <Walls />
      {children}
      <span className="pill">Выберите, кому хотели бы написать</span>
    </div>
  )
}
