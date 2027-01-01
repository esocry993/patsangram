import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { Virtuoso } from "react-virtuoso"
import { useAccounts } from "./roster"
import { account, onLeave } from "./ipc"
import { command, set, type Dialog, type Folder, type View } from "./inbox"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { remains } from "./flow"
import { Labels, more as moreOf, ranged, Tabs } from "./Folders"
import { perks, usePerks } from "./perks"
import type { Point } from "./Picker"
import { Icon } from "./icons"
import { hold, still } from "./motion"
import { Page } from "./Page"
import { Shape } from "./Shapes"
import { known, profile } from "./Profile"
import { openOwn, Ring } from "./Stories"
import { Update } from "./Update"
import { quietly } from "./native"
import { calm } from "./reel"
import { plural, stamp } from "./when"
import { change, clean, useSettings } from "./settings"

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
const pictures = ["Фото", "Видео", "GIF"].map((word) => word + " · ")
const words = (chat: Dialog) => {
  const kind = chat.thumb && pictures.find((p) => chat.preview.startsWith(p))
  return clean(chat.preview.slice(kind ? kind.length : 0)) || "Нет сообщений"
}

function DocumentName({ name }: { name: string }) {
  // Keep a few characters before the extension when there is room.
  const chars = Array.from(clean(name))
  const dot = chars.lastIndexOf(".")
  const suffix = dot > 0 ? chars.length - dot : 0
  const cut = Math.max(
    1,
    chars.length -
      Math.min(14, Math.max(suffix, Math.min(8, Math.floor(chars.length / 2)))),
  )
  return (
    <span className="document-name" dir="ltr" title={name}>
      <Icon name="file" size={16} />
      <span dir="auto">{chars.slice(0, cut).join("")}</span>
      <span>{chars.slice(cut).join("")}</span>
    </span>
  )
}

type Calls = {
  open: (id: number) => void
  menu: (id: number, at: Point) => void
  peek: (id: number) => void
  warm: (id: number) => void
  touch: (id: number) => void
}
// The height of a row in chat.css.
const ROW = 72
const HOLD = 380
// The list with pictures only, the narrowest one with words and the widest one.
const [SLIM, LEAST, MOST] = [80, 250, 520]
const NONE: View["live"] = [0, 0]
const fold = (width: number) =>
  Math.max(0, Math.min(1, (LEAST - 20 - width) / (LEAST - 20 - SLIM - 30)))
const REST = 120
// Drawn again only when something in this very chat changes.
const DialogRow = memo(function DialogRow({
  chat,
  selected,
  pinned,
  slim,
  calls,
  labels,
}: {
  chat: Dialog
  selected: boolean
  pinned: boolean
  slim: boolean
  calls: Calls
  // Changes at midnight, the times are written anew then.
  today: string
  // The folders in which the chat is, when their names are shown.
  labels?: Folder[]
}) {
  // The status moves only when the pointer comes to rest here: a long list stays quiet, and
  // the rows that fly past the pointer start nothing. Once started, it plays to its end.
  const [lively, setLively] = useState(false)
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
      data-of={chat.id}
      title={slim ? clean(chat.title) : undefined}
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
        // A finger may only be going to scroll the list.
        if (!selected)
          calls[e.pointerType === "mouse" ? "touch" : "warm"](chat.id)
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
          if (chat.emoji && !calm()) setLively(true)
        }, REST)
      }}
      onPointerLeave={() => {
        clearTimeout(rest.current)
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
            <Badge
              who={chat}
              still
              played={lively ? () => setLively(false) : undefined}
              size={17}
            />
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
        <span
          className="row-line last-words"
          data-labels={!!labels || undefined}
        >
          {chat.draft && !selected ? (
            <span dir="auto">
              <i className="draft">Черновик</i>
              <span>{chat.draft.text || "Ответ"}</span>
            </span>
          ) : (
            <span dir="auto">
              {chat.by && <i>{clean(chat.by)}</i>}
              {chat.document ? (
                <DocumentName name={chat.document} />
              ) : (
                <span>
                  {chat.thumb > 0 && <Shot chat={chat} />}
                  {words(chat)}
                </span>
              )}
            </span>
          )}
          {labels && <Labels of={labels} />}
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
                  {chat.unread || ""}
                </em>
              )}
            </Sign>
          ) : pinned ? (
            <Shape name="pin" size={16} />
          ) : null}
        </span>
      </span>
      {/* Seen only while there is no room for the words. */}
      {(chat.unread > 0 || chat.marked || !!chat.hearts || !!chat.mentions) && (
        <span
          className={
            "spot" +
            (chat.muted && !chat.mentions && !chat.hearts ? " quiet" : "")
          }
          aria-hidden
        >
          {chat.mentions ? (
            <Icon name="at" size={13} />
          ) : chat.unread > 0 ? (
            chat.unread
          ) : chat.hearts ? (
            <Icon name="heart" size={12} />
          ) : null}
        </span>
      )}
    </button>
  )
})
// The way to the archived chats and the way back are one row for the eyes: its words stand in
// their place, only the sign before them changes.
function ArchiveRow({
  chats,
  waits,
  open,
  inside,
}: {
  chats: Dialog[]
  waits?: number | null
  open: () => void
  inside?: boolean
}) {
  // How many have written, not how much: as in Telegram, a muted chat counts too.
  const unread = waits ?? chats.filter((d) => d.unread > 0 || d.marked).length
  return (
    <button
      className="archive-head"
      title={inside ? undefined : "Архив чатов"}
      data-in={inside || undefined}
      onClick={open}
    >
      <span className="archive-sign">
        <Icon name="box" />
        <Icon name="back" />
      </span>
      <b>Архив чатов</b>
      {unread > 0 && <em aria-hidden={inside}>{unread}</em>}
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
      archive?: {
        chats: Dialog[]
        waits?: number | null
        open: () => void
      }
      found?: { rows: Found[]; open: (f: Found) => void }
    }
  | undefined
const top = {
  Header: ({ context }: { context?: Top }) =>
    context?.archive ? <ArchiveRow {...context.archive} /> : null,
  // What the whole Telegram knows under this name.
  Footer: ({ context }: { context?: Top }) => (
    <>
      {found(context)}
      {/* The last chat of the narrow list comes out from under the button of the search. */}
      <div className="list-end" />
    </>
  ),
}
const found = (context?: Top) =>
  context?.found?.rows.length ? (
    <div className="found">
      <h4>Найдено в Telegram</h4>
      {context.found.rows.map((f) => (
        <button
          className="dialog-row"
          key={f.id}
          onClick={() => context.found!.open(f)}
        >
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
  ) : null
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
  shown: seen,
  network,
  open,
  touch,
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
  // The chat that is seen, the next one may be on its way.
  shown: number
  network: string
  open: (id: number) => void
  // The button went down on it.
  touch: (id: number) => void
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
  const inside = archive && !text
  const all = data?.dialogs
  const [tab, setTab] = useState(0)
  const folder = data?.folders?.find((f) => f.id === tab)
  const chats = folder?.chats
  const pinned = useMemo(() => new Set(folder?.pinned), [folder?.pinned])
  const { labels: shown } = usePerks()
  // The folder that is open is not named once more.
  const labels = useMemo(() => {
    const all = new Map<number, Folder[]>()
    if (shown)
      for (const f of data?.folders ?? [])
        if (f.id !== folder?.id)
          for (const id of f.chats) all.set(id, [...(all.get(id) ?? []), f])
    return all
  }, [shown, data?.folders, folder?.id])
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
  const now = useRef({ open, touch, menu: context, peek, tab })
  now.current = { open, touch, menu: context, peek, tab }
  const calls = useMemo<Calls>(
    () => ({
      open: (id) => now.current.open(id),
      menu: (id, at) => now.current.menu(id, at, now.current.tab),
      peek: (id) => now.current.peek(id),
      warm: (id) => void command({ kind: "warm", chat: id }).catch(() => {}),
      touch: (id) => now.current.touch(id),
    }),
    [],
  )
  // The way back stays where it is until the list with the way in has come under it. When there
  // is no such row in the next list, it goes away with the archive.
  const [parting, setParting] = useState<"stays" | "goes">()
  const part = (next: number) =>
    setParting(
      !inside || still()
        ? undefined
        : !next && (put.length || data?.stowed)
          ? "stays"
          : "goes",
    )
  const way = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!parting) return
    let live = true
    const end = () => live && setParting(undefined)
    // The next list has to stand, or its own row would be seen on its way.
    const moves =
      parting === "stays"
        ? box.current!.getAnimations()
        : way.current!.getAnimations({ subtree: true })
    void Promise.allSettled(moves.map((a) => a.finished)).then(end)
    const timer = setTimeout(end, 1500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [parting])
  // The list may have been scrolled a little: the row comes from where it was pressed.
  const slip = useRef(0)
  const scrolled = () =>
    box.current?.querySelector("[data-virtuoso-scroller]")?.scrollTop ?? 0
  const turn = (to: boolean) => {
    hold(box.current)
    part(0)
    if (to) slip.current = scrolled()
    setArchive(to)
    setCame(to ? " page-in" : " page-back")
  }
  useLayoutEffect(() => {
    const from = slip.current
    slip.current = 0
    if (!inside || !from || still()) return
    way.current?.firstElementChild?.animate(
      { transform: [`translateY(${-from}px)`, "none"] },
      { duration: 240, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    )
  }, [inside])
  // The last chat has left the archive: there is nothing to look at any more.
  const stocked = useRef(false)
  useEffect(() => {
    if (inside && stocked.current && !put.length) turn(false)
    stocked.current = inside && put.length > 0
  }, [inside, put.length])
  const go = (id: number) => {
    if (id === tab && !archive)
      return void box.current
        ?.querySelector("[data-virtuoso-scroller]")
        ?.scrollTo({ top: 0, behavior: "smooth" })
    const row = ranged(data?.folders.map((f) => f.id) ?? [], perks().home)
    const place = (i: number) => row.indexOf(i)
    setCame(place(id) > place(tab) ? " page-in" : " page-back")
    hold(box.current)
    part(id)
    setArchive(false)
    setTab(id)
  }
  const today = new Date().toDateString()
  const side = useRef<HTMLElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // The chats give their place to what was found softly, and come back the same way. What is
  // above the list is of another height then, so the list goes up or down by that much.
  const stood = useRef<number>(undefined)
  const above = () => [
    ...side.current!.querySelectorAll<HTMLElement>(
      ":scope > :is(.folders, .find-more, .archive-way, .hint):not(.ebbing)",
    ),
  ]
  const rows = () =>
    box.current?.querySelector<HTMLElement>("[data-virtuoso-scroller]")
  const sift = (next: string) => {
    if (!!next.trim() !== !!text && !still()) {
      // Where it is seen now, a movement that is not over yet included.
      stood.current = rows()?.getBoundingClientRect().top
      remains(side.current, [box.current!, ...above()])
    }
    setQuery(next)
  }
  useLayoutEffect(() => {
    const list = rows()
    // What was found is read from its beginning.
    if (list?.scrollTop) list.scrollTop = 0
    const from = stood.current
    stood.current = undefined
    if (from === undefined || !list) return
    for (const el of [list, ...above()])
      el.getAnimations().forEach((a) => a.cancel())
    const way = from - list.getBoundingClientRect().top
    const glide = { duration: 300, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
    if (way) {
      // The place of the list has edges, so no row is seen over what is around it.
      list.animate({ translate: [`0 ${way}px`, "0 0"] }, glide)
      side.current!.querySelector(":scope > .dialog-list.ebbing")?.animate(
        {
          translate: ["0 0", `0 ${-way}px`],
          clipPath: ["inset(0)", `inset(0 0 ${Math.max(0, -way)}px)`],
        },
        glide,
      )
    }
    // The former list has a ground and melts over the next one, which would only darken the
    // rows for a moment by fading as well. Glass has no ground, there both of them fade.
    const glass = "glassSide" in document.documentElement.dataset
    const fade = (el: HTMLElement, delay: number) =>
      el.animate(
        { opacity: [0, 1] },
        { duration: 200, delay, easing: "ease-out", fill: "backwards" },
      )
    if (glass) fade(list, 0)
    // First the former words above the list go, then the next ones come.
    for (const el of above()) fade(el, 60)
  }, [text])
  const { side: width, slim: folded } = useSettings()
  // At this breakpoint the list occupies the entire window. Keep its desktop
  // preference untouched so widening the window brings the avatars back.
  const single = useMemo(() => matchMedia("(max-width: 720px)"), [])
  const [alone, setAlone] = useState(single.matches)
  useEffect(() => {
    const resize = () => setAlone(single.matches)
    single.addEventListener("change", resize)
    resize()
    return () => single.removeEventListener("change", resize)
  }, [single])
  const slim = folded && !alone
  // While it is dragged the width follows the pointer past React, so nothing is late.
  const lay = (to: number) => {
    const { style } = side.current!
    style.width = to + "px"
    style.setProperty("--fold", String(fold(to)))
  }
  const settling = useRef(0)
  const settle = (to: { side?: number; slim: boolean }) => {
    const own = side.current!
    const turn = ++settling.current
    own.dataset.settling = ""
    if (to.slim) sift("")
    lay(to.slim ? SLIM : (to.side ?? width))
    change(to)
    // Follow the actual width transition, including a reversal or reduced motion.
    const transitions = own
      .getAnimations()
      .filter(
        (a) => a instanceof CSSTransition && a.transitionProperty === "width",
      )
    void Promise.allSettled(transitions.map((a) => a.finished)).then(() => {
      if (turn !== settling.current || !own.isConnected) return
      delete own.dataset.settling
      if (!pull.current) delete own.dataset.pulled
      own
        .querySelector(".folders [aria-current]")
        ?.scrollIntoView({ block: "nearest", inline: "center" })
    })
  }
  const seek = useRef<HTMLInputElement>(null)
  const me = data?.me ?? 0
  const mine = data?.live ?? NONE
  const [own, setOwn] = useState(known(me))
  // Telegram tells about stories only after their list was asked for.
  useEffect(() => {
    if (me)
      void set("loadActiveStories", {
        story_list: { "@type": "storyListMain" },
      }).catch(() => {})
  }, [me])
  useEffect(() => {
    if (me && mine[0])
      void profile(me)
        .then(setOwn)
        .catch(() => {})
  }, [me, mine[0]])
  const pull = useRef<{ from: number; width: number; to: number }>(undefined)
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
    if (inside && data?.stowed && list.length < 12) stowed()
  }, [data?.dialogs.length, data?.loading, text, inside, folder])
  // Whether there is an archive at all is asked once, an empty one has no button.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || !data?.dialogs.length || !data.stowed) return
    asked.current = true
    if (!put.length) stowed()
  }, [data?.dialogs.length])
  return (
    <aside
      ref={side}
      data-slim={slim || undefined}
      style={
        {
          width: slim ? SLIM : width,
          "--fold": slim ? 1 : 0,
        } as React.CSSProperties
      }
    >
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
        <span className="seeker" inert={slim}>
          <input
            ref={seek}
            type="search"
            // The word is beside it: one of the field could only jump from place to place.
            placeholder=" "
            aria-label="Поиск по чатам"
            value={query}
            onChange={(e) => sift(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text) find(text)
              // The first press only ends the search, the open chat stays.
              if (e.key === "Escape" && query) {
                e.preventDefault()
                sift("")
              }
            }}
          />
          <span className="rest" aria-hidden="true">
            <span>
              <Icon name="search" size={17} />
              Поиск
            </span>
          </span>
        </span>
        {mine[0] > 0 && (
          <button
            className="flat own-live"
            inert={slim}
            aria-label="Моя история"
            onClick={() => openOwn(me)}
          >
            <Ring live={mine} me={me}>
              <Avatar
                chat={{
                  id: me,
                  title: own?.title ?? "",
                  avatar: own?.avatar ?? 0,
                }}
              />
            </Ring>
          </button>
        )}
        <button
          className="flat"
          title="Новая история"
          aria-label="Новая история"
          inert={slim}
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
      {data && data.folders?.length > 0 && !text && (
        <Tabs
          folders={data.folders}
          at={folder ? tab : 0}
          go={go}
          edit={folders}
          report={report}
        />
      )}
      {(inside || parting) && !text && (
        <div className="archive-way" data-parting-way={parting} ref={way}>
          <ArchiveRow
            chats={put}
            waits={data?.stowed_unread}
            inside={inside || parting === "goes"}
            open={() => turn(!inside)}
          />
        </div>
      )}
      {text && (
        <button className="find-more" onClick={() => find(text)}>
          <Icon name="search" size={18} />
          <span>Искать «{text}» в сообщениях</span>
        </button>
      )}
      <Page
        name="dialog-list"
        came={came}
        // A search in the archive is no other page, it has its own way to come.
        key={archive + "/" + (folder ? tab : 0)}
        box={box}
      >
        <Virtuoso
          data={list}
          context={
            text
              ? { found: { rows: found, open: (f) => person(f.id) } }
              : inside || folder || !(put.length || data?.stowed)
                ? undefined
                : {
                    archive: {
                      chats: put,
                      waits: data?.stowed_unread,
                      open: () => turn(true),
                    },
                  }
          }
          components={top}
          computeItemKey={(_, d) => d.id}
          // Every row is equally high, so nothing has to be measured on the way.
          fixedItemHeight={ROW}
          // New rows come in groups of ten and before they are seen.
          increaseViewportBy={ROW * 4}
          overscan={{ main: ROW * 10, reverse: ROW * 2 }}
          isScrolling={(moving) => {
            box.current?.toggleAttribute("data-moving", moving)
            // The row of the list goes with the list.
            if (parting && moving && scrolled()) setParting(undefined)
          }}
          endReached={() => {
            if (text || !data) return
            if (folder) return void (folder.more && moreOf(folder.id))
            if (inside) data.stowed && stowed()
            else if (data.more && !data.loading && !data.failed) more()
          }}
          itemContent={(_, d) => (
            <DialogRow
              chat={d}
              selected={seen === d.id}
              pinned={folder && !text ? pinned.has(d.id) : d.pinned}
              slim={slim}
              calls={calls}
              today={today}
              labels={labels.get(d.id)}
            />
          )}
        />
      </Page>
      {((!list.length && !(text && found.length)) || data?.failed) && (
        <small className="hint" data-empty={!list.length || undefined}>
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
      <button
        className="slim-seek"
        title="Поиск"
        aria-label="Развернуть список и искать"
        inert={!slim}
        onClick={() => {
          settle({ slim: false })
          requestAnimationFrame(() => seek.current?.focus())
        }}
      >
        <Icon name="search" size={19} />
      </button>
      <Update report={report} />
      <div
        className="grip"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина списка чатов"
        title={slim ? "Потяните, чтобы развернуть" : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const own = side.current!
          pull.current = {
            from: e.clientX,
            width: own.offsetWidth,
            to: own.offsetWidth,
          }
        }}
        onPointerMove={(e) => {
          const p = pull.current
          if (!p) return
          if (side.current?.hasAttribute("data-settling")) {
            ++settling.current
            delete side.current.dataset.settling
          }
          p.to = Math.min(
            MOST,
            Math.max(SLIM, Math.round(p.width + e.clientX - p.from)),
          )
          // The marks of the rows go the same way there and back.
          side.current!.dataset.pulled = ""
          lay(p.to)
        }}
        onLostPointerCapture={() => {
          const p = pull.current
          pull.current = undefined
          if (!p || p.to === p.width) {
            delete side.current!.dataset.pulled
            return
          }
          // It gives way at different places there and back, so it never trembles between.
          const narrow = p.to < (slim ? SLIM + 45 : LEAST - 70)
          settle(
            narrow
              ? { slim: true }
              : { slim: false, side: Math.max(LEAST, p.to) },
          )
        }}
        onDoubleClick={() => settle({ slim: !slim })}
      />
    </aside>
  )
}
