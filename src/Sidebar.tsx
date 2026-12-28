import { phone } from "./phone"
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { Virtuoso } from "react-virtuoso"
import { useAccounts } from "./roster"
import { account, onLeave } from "./ipc"
import {
  command,
  explain,
  type Dialog,
  type DialogAction,
  type View,
} from "./inbox"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { more as moreOf, Tabs } from "./Folders"
import { Inline, Sheet, type Point } from "./Picker"
import { Icon } from "./icons"
import { Shape } from "./Shapes"
import { Swipes, type Deed } from "./Swipes"
import { Confirm, type Ask } from "./ChatMenu"
import { StripFew, StripRow, useStrips } from "./Strips"
import { Update } from "./Update"
import { quietly } from "./native"
import { plural, stamp } from "./when"
import { change, clean, settings } from "./settings"

// Tiny pictures come with the messages, so they are at hand at once.
const shots = new Map<string, string>()
onLeave(() => shots.clear())
export function Shot({ chat }: { chat: { id: number; thumb: number } }) {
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

// A small sign moves into its place when it appears in a row that is already here.
// A row that has come by scrolling brings its signs with it.
function Sign({
  row,
  children,
}: {
  row: RefObject<boolean>
  children: (name: string | undefined) => ReactNode
}) {
  const [name] = useState(row.current ? "new" : undefined)
  return children(name)
}

// Beside a tiny picture nobody has to be told that it is one.
const words = (chat: Dialog) =>
  clean(
    chat.thumb
      ? chat.preview.replace(/^(Фото|Видео|GIF) · /, "")
      : chat.preview,
  ) || "Нет сообщений"

type Calls = {
  open: (id: number) => void
  menu: (id: number, at: Point) => void
  peek: (id: number) => void
  warm: (id: number) => void
}
// The height of a row in chat.css.
const ROW = 72
const HOLD = 380
const REST = 120
// Drawn again only when something in this very chat changes.
const DialogRow = memo(function DialogRow({
  chat,
  selected,
  pinned,
  calls,
}: {
  chat: Dialog
  selected: boolean
  pinned: boolean
  calls: Calls
  // Changes at midnight, the times are written anew then.
  today: string
}) {
  // The status is animated only under a resting pointer: a long list stays quiet,
  // and the rows that fly past the pointer start nothing.
  const [hover, setHover] = useState(false)
  const rest = useRef(0)
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => clearTimeout(rest.current)
  }, [])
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
      data-id={chat.id}
      data-held={held || undefined}
      aria-current={selected}
      onClick={() => {
        // The press that has shown the preview must not open the chat.
        if (!used.current) calls.open(chat.id)
        used.current = false
      }}
      onPointerDown={(e) => {
        used.current = false
        if (e.button !== 0) return
        if (!selected) calls.warm(chat.id)
        // On the phone a long press opens the menu, see phone.ts.
        if (phone) return
        setHeld(true)
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: window.setTimeout(() => {
            used.current = true
            release()
            calls.peek(chat.id)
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
      onPointerEnter={() => {
        // A chat under a resting pointer is likely to be opened: its end is read beforehand.
        rest.current = window.setTimeout(() => {
          if (!selected) calls.warm(chat.id)
          if (chat.emoji) setHover(true)
        }, REST)
      }}
      onPointerLeave={() => {
        clearTimeout(rest.current)
        setHover(false)
        release()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        calls.menu(chat.id, { x: e.clientX, y: e.clientY })
      }}
    >
      <Avatar chat={chat} online={chat.online} />
      <span className="detail">
        <span className="row-line">
          <b dir="auto">
            <span>{clean(chat.title) || "Без имени"}</span>
            <Badge key={String(hover)} who={chat} still={!hover} size={17} />
            {chat.muted && !chat.saved && <Icon name="mute" size={14} />}
          </b>
          <span className="sent">
            {chat.tick && (
              <Sign key={chat.tick} row={here}>
                {(name) => (
                  <span className={name}>
                    <Icon
                      name={chat.tick}
                      size={chat.tick === "clock" ? 14 : 17}
                    />
                  </span>
                )}
              </Sign>
            )}
            <time>{stamp(chat.date)}</time>
          </span>
        </span>
        <span className="row-line last-words">
          {chat.draft && !selected ? (
            <span dir="auto">
              <i className="draft">Черновик</i>
              <span>{chat.draft.text || "Ответ"}</span>
            </span>
          ) : (
            <span dir="auto">
              {chat.by && <i>{clean(chat.by)}</i>}
              <span>
                {chat.thumb > 0 && <Shot chat={chat} />}
                {words(chat)}
              </span>
            </span>
          )}
          {!!chat.hearts && (
            <em className="sign" title="Новая реакция">
              <Icon name="heart" size={13} />
            </em>
          )}
          {!!chat.mentions && (
            <em className="sign" title="Вас упомянули">
              <Icon name="at" size={14} />
            </em>
          )}
          {chat.unread > 0 || chat.marked ? (
            <Sign row={here}>
              {(name) => (
                <em className={(name ?? "") + (chat.muted ? " quiet" : "")}>
                  {chat.unread > 999 ? "999+" : chat.unread || ""}
                </em>
              )}
            </Sign>
          ) : pinned ? (
            <Shape name="pin" size={16} />
          ) : null}
        </span>
      </span>
    </button>
  )
})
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

// The chats of a folder in their own order.
function among(all: Dialog[], ids: number[]) {
  const known = new Map(all.map((d) => [d.id, d]))
  return ids.flatMap((id) => known.get(id) ?? [])
}
type Top =
  | {
      search?: ReactNode
      archive?: { chats: Dialog[]; open: () => void }
      found?: { rows: Found[]; open: (f: Found) => void }
    }
  | undefined
const top = {
  Header: ({ context }: { context?: Top }) => (
    <>
      {context?.search}
      {context?.archive && <ArchiveRow {...context.archive} />}
    </>
  ),
  // What the whole Telegram knows under this name.
  Footer: ({ context }: { context?: Top }) => (
    <>
      {context?.found?.rows.length ? <Strangers {...context.found} /> : null}
      {phone && <Space />}
    </>
  ),
}
function Strangers({
  rows,
  open,
}: {
  rows: Found[]
  open: (f: Found) => void
}) {
  return (
    <div className="found">
      <h4>Найдено в Telegram</h4>
      {rows.map((f) => (
        <button className="dialog-row" key={f.id} onClick={() => open(f)}>
          <Avatar chat={f} />
          <span className="detail">
            <span className="row-line">
              <b dir="auto">
                <span>{clean(f.title) || "Без имени"}</span>
                <Badge who={f} still size={17} />
              </b>
            </span>
            <span className="row-line last-words">
              <span dir="auto">
                {f.username ? "@" + f.username : ""}
                {f.status?.members
                  ? (f.username ? ", " : "") +
                    plural(
                      f.status.members,
                      "участник",
                      "участника",
                      "участников",
                    )
                  : ""}
              </span>
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
// On the phone the lists go on under the bars.
const Space = () => <div className="list-end" />
const blank = { Header: () => <div className="list-start" />, Footer: Space }
type Found = {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  verified: boolean
  username: string
  status?: { members?: number }
}
// Asks Telegram a little after the last letter.
function useFound(text: string, known: Dialog[]) {
  const [found, setFound] = useState<{ text: string; rows: Found[] }>()
  useEffect(() => {
    if (text.length < 3) return setFound(undefined)
    let live = true
    const timer = setTimeout(
      () =>
        quietly<Found[]>({ kind: "find", query: text })
          .then((rows) => live && setFound({ text, rows }))
          .catch(() => {}),
      350,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text])
  return useMemo(() => {
    const here = new Set(known.map((d) => d.id))
    return (found?.text === text ? found.rows : []).filter(
      (f) => !here.has(f.id),
    )
  }, [found, known, text])
}

export function Sidebar({
  data,
  network,
  open,
  menu,
  opened,
  story,
  context,
  peek,
  find,
  more,
  stowed,
  folders,
  person,
  report,
}: {
  data: View | null
  network: string
  open: (id: number) => void
  menu: () => void
  // The menu hangs under its button now.
  opened: boolean
  story: () => void
  // The folder is that of the list where the chat was pressed.
  context: (chat: number, at: Point, folder: number) => void
  peek: (chat: number) => void
  find: (text: string) => void
  more: () => void
  // Brings the next archived chats.
  stowed: () => void
  // Opens the settings of a folder.
  folders: (id: number) => void
  // Opens somebody who is not in the list.
  person: (id: number) => void
  report: (text: string) => void
}) {
  const [query, setQuery] = useState("")
  const text = query.trim()
  const [archive, setArchive] = useState(false)
  const [came, setCame] = useState("")
  // On the phone the archive is a page of its own over the list.
  const inside = archive && !text && !phone
  const all = data?.dialogs
  const [tab, setTab] = useState(0)
  const folder = data?.folders?.find((f) => f.id === tab)
  const chats = folder?.chats
  const pinned = useMemo(() => new Set(folder?.pinned), [folder?.pinned])
  const put = useMemo(() => all?.filter((d) => d.archived) ?? [], [all])
  // A search looks through the archive as well.
  const list = useMemo(
    () =>
      text
        ? (all?.filter((d) =>
            d.title.toLowerCase().includes(text.toLowerCase()),
          ) ?? [])
        : chats
          ? among(all ?? [], chats)
          : inside
            ? put
            : (all?.filter((d) => !d.archived && !d.apart) ?? []),
    [all, put, text, inside, chats],
  )
  const found = useFound(text, list)
  // Something new has come to an account that is not shown.
  const elsewhere = useAccounts().list.some(
    (a) => a.unread > 0 && a.slot !== account(),
  )
  // The rows get functions that never change, the newest ones stand behind them.
  const now = useRef({ open, menu: context, peek, tab })
  now.current = { open, menu: context, peek, tab }
  const calls = useMemo<Calls>(
    () => ({
      open: (id) => now.current.open(id),
      menu: (id, at) => now.current.menu(id, at, now.current.tab),
      peek: (id) => now.current.peek(id),
      warm: (id) => void command({ kind: "warm", chat: id }).catch(() => {}),
    }),
    [],
  )
  const turn = (to: boolean) => {
    setArchive(to)
    setCame(to ? " page-in" : " page-back")
  }
  const go = (id: number) => {
    if (id === tab && !archive)
      return void box.current
        ?.querySelector("[data-virtuoso-scroller]")
        ?.scrollTo({ top: 0, behavior: "smooth" })
    const place = (i: number) =>
      data?.folders.findIndex((f) => f.id === i) ?? -1
    setCame(place(id) > place(tab) ? " page-in" : " page-back")
    setArchive(false)
    setTab(id)
  }
  const today = new Date().toDateString()
  const side = useRef<HTMLElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const away = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(settings().side)
  // The phone gives the whole screen to the search while it is used.
  const [seeking, setSeeking] = useState(false)
  const stopSeeking = () => {
    setQuery("")
    setSeeking(false)
    ;(document.activeElement as HTMLElement | null)?.blur()
  }
  useEffect(() => {
    // Scrolling near the end brings the next chats by itself.
    if (folder) {
      if (folder.more && list.length < 12) moreOf(folder.id)
      return
    }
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
    if (archive && data?.stowed && put.length < 12) stowed()
  }, [data?.dialogs.length, data?.loading, text, archive, folder])
  // Whether there is an archive at all is asked once, an empty one has no button.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || !data?.dialogs.length || !data.stowed) return
    asked.current = true
    if (!put.length) stowed()
  }, [data?.dialogs.length])
  const [asking, setAsking] = useState<{ chat: Dialog; ask: Ask }>()
  const deeds = (id: number, side: 1 | -1): Deed[] => {
    const chat = data?.dialogs.find((d) => d.id === id)
    if (!chat) return []
    const act = (action: DialogAction) => () =>
      void command({ kind: "dialog", chat: id, action }).catch((e) =>
        report(explain(e)),
      )
    const unread = chat.unread > 0 || chat.marked
    const kept = folder ? pinned.has(id) : chat.pinned
    if (side > 0)
      return [
        {
          icon: "pin",
          label: kept ? "Открепить" : "Закрепить",
          tone: "#2f9e63",
          run: act({ kind: "pin", on: !kept, folder: folder?.id }),
        },
        {
          icon: unread ? "checks" : "chat",
          label: unread ? "Прочитано" : "Не прочит.",
          tone: "#2f7de1",
          run: act({ kind: "read", on: unread }),
        },
      ]
    const ask = chat.kind === "user" ? "delete" : "leave"
    const erase: Deed = {
      icon: ask === "delete" ? "trash" : "logout",
      label: ask === "delete" ? "Удалить" : "Выйти",
      tone: "#e0453c",
      run: () => setAsking({ chat, ask }),
    }
    if (chat.saved) return []
    return [
      {
        icon: chat.muted ? "volume" : "mute",
        label: chat.muted ? "Со звуком" : "Без звука",
        tone: "#d98324",
        run: act({ kind: "mute", seconds: chat.muted ? 0 : 2147483647 }),
      },
      erase,
      {
        icon: "box",
        label: chat.archived ? "Вернуть" : "В архив",
        tone: "#66727f",
        leaves: true,
        run: act({ kind: "archive", on: !chat.archived }),
      },
    ]
  }
  const row = (d: Dialog) => (
    <DialogRow
      chat={d}
      selected={data?.active === d.id}
      pinned={folder && !text ? pinned.has(d.id) : d.pinned}
      calls={calls}
      today={today}
    />
  )
  const field = (
    <span className="seeker">
      <input
        type="search"
        enterKeyHint="search"
        placeholder="Поиск"
        aria-label="Поиск по чатам"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => {
          if (!phone) return
          setSeeking(true)
          box.current
            ?.querySelector("[data-virtuoso-scroller]")
            ?.scrollTo({ top: 0 })
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text) find(text)
          if (e.key === "Escape") setQuery("")
        }}
      />
      <Icon name="search" size={17} />
    </span>
  )
  const bySearch = text && (
    <button className="find-more" onClick={() => find(text)}>
      <Icon name="search" size={18} />
      Искать «{text}» в сообщениях
    </button>
  )
  const strips = (phone && data?.strips) || []
  const stories = useStrips(side, strips.length > 0, seeking)
  const waiting = network === "offline" ? "Ожидание сети…" : "Соединение…"
  const tabbed = !!data && data.folders?.length > 0 && !text
  return (
    <aside
      ref={side}
      style={phone ? undefined : { width }}
      data-tabbed={(phone && !!data?.folders?.length) || undefined}
      data-seeking={(phone && seeking) || undefined}
    >
      {phone && <i className="home-shade" />}
      {strips.length > 0 && (
        <StripRow
          of={strips}
          me={data!.me}
          open={stories.open}
          report={report}
        />
      )}
      {phone && (
        <header className="home-head">
          <button
            className="flat"
            aria-label="Новая история"
            disabled={!data}
            onClick={story}
          >
            <Icon name="story" size={24} />
          </button>
          <span className="home-title">
            {strips.length > 0 && (
              <StripFew
                of={strips}
                open={() => stories.go(stories.open ? 0 : 1)}
              />
            )}
            <strong
              role="status"
              data-waiting={network !== "online" || undefined}
            >
              {network === "online" ? "Чаты" : waiting}
            </strong>
          </span>
          <button
            className="flat"
            aria-label="Новое сообщение"
            disabled={!data}
            onClick={menu}
          >
            <Icon name="compose" size={24} />
          </button>
        </header>
      )}
      {!phone && (
        <header>
          <button
            className="flat"
            aria-label="Меню"
            aria-expanded={opened}
            onClick={menu}
          >
            <Icon name="menu" size={24} />
            {elsewhere && (
              <i className="dot" aria-label="Новое в другом аккаунте" />
            )}
          </button>
          {field}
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
      )}
      {!phone && network !== "online" && (
        <div className="network">{waiting}</div>
      )}
      {tabbed && (
        <Tabs
          folders={data.folders}
          at={folder ? tab : 0}
          go={go}
          edit={folders}
          report={report}
        />
      )}
      {inside && !folder && (
        <button className="archive-head" onClick={() => turn(false)}>
          <Icon name="back" />
          <b>Архив чатов</b>
        </button>
      )}
      {!phone && bySearch}
      <div
        className={"dialog-list" + came}
        key={inside + "/" + (folder ? tab : 0)}
        ref={box}
      >
        {phone && <Swipes box={box} deeds={deeds} />}
        <Virtuoso
          data={list}
          context={{
            search: phone && (
              <div className="list-find">
                {field}
                <button className="flat" onClick={stopSeeking}>
                  Отмена
                </button>
                {bySearch}
              </div>
            ),
            found: text
              ? { rows: found, open: (f) => person(f.id) }
              : undefined,
            archive:
              text || inside || folder || !(put.length || data?.stowed)
                ? undefined
                : { chats: put, open: () => turn(true) },
          }}
          components={top}
          computeItemKey={(_, d) => d.id}
          // Every row is equally high, so nothing has to be measured on the way.
          fixedItemHeight={ROW}
          // New rows come in groups of ten and before they are seen.
          increaseViewportBy={ROW * 4}
          overscan={{ main: ROW * 10, reverse: ROW * 2 }}
          isScrolling={(moving) =>
            void box.current?.toggleAttribute("data-moving", moving)
          }
          endReached={() => {
            if (text || !data) return
            if (folder) return void (folder.more && moreOf(folder.id))
            if (inside) data.stowed && stowed()
            else if (data.more && !data.loading && !data.failed) more()
          }}
          itemContent={(_, d) => row(d)}
        />
      </div>
      {phone && archive && (
        <Inline.Provider value={false}>
          <Sheet
            title="Архив чатов"
            busy={false}
            close={() => setArchive(false)}
            kind="page stowed"
          >
            {put.length ? (
              <div className="stowed-rows" ref={away}>
                <Swipes box={away} deeds={deeds} />
                <Virtuoso
                  data={put}
                  components={blank}
                  computeItemKey={(_, d) => d.id}
                  fixedItemHeight={ROW}
                  increaseViewportBy={ROW * 4}
                  endReached={() => data?.stowed && stowed()}
                  itemContent={(_, d) => row(d)}
                />
              </div>
            ) : (
              <p className="hint">
                {data?.stowed ? "Загружаем чаты…" : "В архиве пусто"}
              </p>
            )}
          </Sheet>
        </Inline.Provider>
      )}
      {asking && (
        <Confirm
          {...asking}
          report={report}
          close={() => setAsking(undefined)}
        />
      )}
      {((!list.length && !(text && found.length)) || data?.failed) && (
        <small className="hint">
          {data?.failed && !inside ? (
            <button onClick={more}>Не загрузилось. Повторить</button>
          ) : !data || (data.loading && !inside) ? (
            "Загружаем чаты…"
          ) : text ? (
            "Среди загруженных чатов такого нет"
          ) : folder ? (
            folder.more ? (
              "Загружаем чаты…"
            ) : (
              "В этой папке пока пусто"
            )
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
