import type { Paint } from "./Backdrop"
import type { Guest } from "./call/crowd"
import type { Entity } from "./format"
import { invoke, invokeFor } from "./ipc"
import { tellPerks } from "./perks"
import { useEffect, useRef, useState, type RefObject } from "react"
import { group, type Row } from "./rows"
import { plural, type Presence } from "./when"

export interface Dialog {
  thread?: number
  kind: "user" | "group" | "channel"
  peer: number
  online: boolean
  // The emoji status, the badge of Premium and of a verified account.
  emoji: string
  premium: boolean
  verified: boolean
  muted: boolean
  marked: boolean
  write: boolean
  // The chat forbids to copy, to save and to forward what is in it.
  protected?: boolean
  member: boolean
  admin: boolean
  contact: boolean
  blocked: boolean
  avatar: number
  id: number
  title: string
  // Only of channels: the colour of the name and the symbol on replies and links.
  tone?: number
  sign?: string
  date: number
  preview: string
  document?: string
  // Who has written it, only in groups.
  by?: string
  unread: number
  pinned: boolean
  channel: boolean
  saved: boolean
  read: number
  // The state of the last message when it is the own one.
  tick: "" | "clock" | "warn" | "check" | "checks"
  // The message with a tiny picture, 0 without it.
  thumb: number
  archived: boolean
  // Known only from a folder so far.
  apart?: boolean
  // Messages wait there for their time.
  scheduled?: boolean
  // Unread messages that name the user, and new reactions to own ones.
  mentions?: number
  hearts?: number
  // The unfinished message that all devices share.
  draft?: {
    text: string
    entities: Entity[]
    answer: number
    // The chat of the answered message, when it is another one.
    from?: number
    date: number
  }
}
// What stands behind a link of a message. See links.rs.
export type Link = {
  url: string
  site: string
  title: string
  text: string
  large: boolean
  above: boolean
  video: boolean
  duration: number
  photo: import("./Media").Attachment | null
}
// How a message goes out. -1 means when the other side comes online.
// The effect is that of Fx.tsx, by its number.
// With "every" it goes out again after so many seconds.
export type How = {
  silent?: boolean
  at?: number
  effect?: string
  every?: number
  // Headings, lists and tables are made of the marks in the text.
  rich?: boolean
}
// The answered message: of the same chat, or of another one.
export type Answer = number | { chat: number; id: number }
export type Quote = { text: string; entities: Entity[]; position: number }
export type Folder = {
  id: number
  name: { text: string; entities: Entity[] }
  icon: string
  // From 0 to 6, -1 without a colour.
  color: number
  unread: number
  loud: boolean
  more: boolean
  chats: number[]
  pinned: number[]
}
export type Action =
  | { kind: "edit"; text: string; entities: Entity[] }
  | { kind: "delete"; revoke: boolean }
  | { kind: "forward"; target: number }
  | { kind: "react"; emoji: string; custom: string | null; remove: boolean }
  | { kind: "listen" }
  | { kind: "pin"; on: boolean; both: boolean }
  | { kind: "forget" }

// A reaction: a usual emoji or a custom one by its identifier.
export type Emote = { emoji: string; custom: string | null }

export const commentCount = (n: number) =>
  plural(n, "комментарий", "комментария", "комментариев")

export interface Message {
  comments?: {
    count: number
    unread: boolean
    recent: { id: number; title: string; avatar: number }[]
  }
  entities: Entity[]
  plain: boolean
  // Made of blocks in another program, it cannot be edited here.
  rich?: boolean
  caption: string | null
  reactions: (Emote & {
    paid: boolean
    count: number
    chosen: boolean
    // Who has put it, where only a few people can.
    who?: { id: number; title: string; avatar: number }[]
  })[]
  attachment: import("./Media").Attachment | null
  avatar: number
  reply: number
  id: number
  date: number
  sender: string
  emoji: string
  premium: boolean
  views: number
  // How many times it was forwarded.
  shares: number
  call: Past | null
  gift: Present | null
  poll: Poll | null
  // A list of things to do.
  todo?: Todo
  // The number of the effect that it came with.
  effect?: string
  link?: Link
  // The part of the other message that is answered.
  quote?: string
  // The answered message of another chat. Without its number that chat is out of reach.
  abroad?: { chat: number; id: number; name: string; text: string }
  // What a bot offers to press under its message.
  buttons?: Button[][]
  text: string
  out: boolean
  edited: boolean
  state: "pending" | "sent" | "failed"
  sponsor: string | null
  from: number
  forward: string
  // Where it was written. Nothing for a person who hides behind a name.
  origin?: { chat: number; id: number } | { user: number }
  album: string
  service: boolean
  deleted: number
}
export type Todo = {
  title: string
  entities: Entity[]
  tasks: {
    id: number
    text: string
    entities: Entity[]
    at: number
    by: string
  }[]
  // What this account may do with it.
  add: boolean
  mark: boolean
}
// A gift, its picture is the attachment of the message.
export type Present = {
  kind: "gift" | "unique" | "premium" | "stars"
  title: string
  from: string
  to: string
  note: string
  entities: Entity[]
  stars: number
  months: number
  days: number
  paint: Paint | null
  refunded: boolean
  // Only of a gift that can be looked at closer.
  facts: import("./GiftCard").Facts | null
  giver: import("./GiftCard").Someone
  owner: import("./GiftCard").Someone
  // Of an own gift, what can be done with it.
  own?: import("./GiftCard").Own | null
  // It was changed for stars.
  converted?: boolean
  dropped?: boolean
}
export type Past = {
  video: boolean
  reason: "" | "missed" | "declined" | "lost"
  duration: number
  // With several people at once, only in the list of calls.
  group?: boolean
}
export type Call = {
  id: number
  user: number
  title: string
  avatar: number
  out: boolean
  video: boolean
  state: "calling" | "ringing" | "incoming" | "exchanging" | "ready" | "ended"
  reason: string
  emojis: string[]
}
// A call by a link that the user is in, see RoomView.tsx.
export type Room = {
  id: number
  attempt: number
  link: string
  state: "joining" | "joined" | "again" | "ended"
  owned: boolean
  count: number
  emojis: string[]
  people: Guest[]
}
export type Wall = {
  kind: "image" | "pattern" | "fill"
  key: string
  ready: boolean
  colors: string[]
  angle: number
  blur: boolean
  dim: number
  intensity: number
  inverted: boolean
}
export type DialogAction =
  | { kind: "read" | "archive"; on: boolean }
  // In a folder a chat is pinned apart from the main list.
  | { kind: "pin"; on: boolean; folder?: number }
  | { kind: "mute"; seconds: number }
  | { kind: "clear" | "delete"; revoke: boolean }
  | { kind: "leave" | "join" }
export type Account =
  | { kind: "name"; first: string; last: string }
  | { kind: "username"; name: string }
  | { kind: "bio"; text: string }
  | { kind: "photo"; image: string }
  | { kind: "film"; video: string }
  | { kind: "unphoto"; id: string }
  | { kind: "status"; emoji: string | null }
  | { kind: "birthday"; day: number; month: number; year: number }

export interface Inbox {
  discussion?: {
    channel: number
    post: number
    id: number
    count: number
    roots: number[]
  } | null
  wall: Wall | null
  call: Call | null
  room?: Room | null
  // Nothing until Telegram has told the number.
  stars: number | null
  // The quick reaction of the account, the same on all of its devices.
  quick: Emote | null
  // Whether a gift is offered beside the message field, and the birthday.
  giving: { button: boolean; day: number; month: number } | null
  me: number
  // Own stories of the last day: how many there are and how many of them were seen.
  live: [number, number]
  presence: Presence
  typing: { name: string; action: string } | null
  alerts_ready: boolean | null
  current: Dialog | null
  anchor: number
  // What had been read last when the chat was opened: the unread begins after it.
  mark?: number
  perks?: import("./perks").Perks
  revision: number
  dialogs: Dialog[]
  folders: Folder[]
  active: number
  loading: boolean
  more: boolean
  failed: boolean
  messages: Message[]
  ads: Message[]
  fetching: boolean
  older: boolean
  // After a jump to an old message: the end of the chat is not loaded yet.
  newer: boolean
  leading: boolean
  problem: boolean
  // Whether there may be more archived chats.
  stowed: boolean
  // How many of them have something unread, nothing until Telegram has told it.
  stowed_unread?: number | null
  // Pinned messages of the open chat, the newest first.
  pins: Pin[]
  // The keyboard of a bot under the message line.
  keyboard: Keyboard | null
}
// See bots.rs. The icon is a custom emoji.
type Look = { text: string; icon: string; style: string }
export type Key = Look & { act: "text" | "phone" | "poll" | "other" }
export type Keyboard = {
  id: number
  rows: Key[][]
  // It goes away after the first press.
  once: boolean
  // The next message has to be an answer to this one.
  force: boolean
  hint: string
}
export type Button = Look & {
  act: "call" | "url" | "copy" | "user" | "other"
  value?: string
  user?: number
}
export type NewPoll = {
  question: string
  options: string[]
  anonymous: boolean
  multiple: boolean
  right: number | null
}
export type Poll = {
  question: string
  options: {
    text: string
    votes: number
    percent: number
    chosen: boolean
    busy: boolean
    right: boolean
  }[]
  total: number
  anonymous: boolean
  multiple: boolean
  quiz: boolean
  again: boolean
  closed: boolean
  seen: boolean
  note: string
}
export type Pin = { id: number; text: string; mini: string }
type Command =
  | { kind: "act"; chat: number; id: number; action: Action }
  | {
      kind: "sticker"
      thread?: number
      chat: number
      file: number
      answer?: Answer
    }
  | {
      kind: "voice"
      thread?: number
      chat: number
      audio: string
      duration: number
      waveform: string
      answer?: Answer
    }
  | {
      kind: "round"
      thread?: number
      chat: number
      video: string
      duration: number
      length: number
      answer?: Answer
    }
  | { kind: "dialog"; chat: number; action: DialogAction }
  | { kind: "press"; chat: number; row: number; column: number }
  | { kind: "unkey"; chat: number }
  | { kind: "folder"; id: number }
  | { kind: "song"; key: string; on: boolean }
  | {
      kind: "contact"
      user: number
      first: string
      last: string
      phone: string
      share: boolean
    }
  | { kind: "uncontact"; user: number }
  | { kind: "block"; user: number; on: boolean }
  | ({ kind: "quick" } & Emote)
  | {
      kind: "gift"
      user: number
      gift: string
      stars: number
      text: string
      private: boolean
    }
  | {
      kind: "resold"
      user: number
      name: string
      stars: number
      text: string
      private: boolean
    }
  | { kind: "account"; edit: Account }
  | {
      kind: "wall"
      chat: number
      image: string | null
      // The background of a theme instead of a picture, only in channels and big groups.
      theme?: string
      blur: boolean
      dim: number
      both: boolean
    }
  | {
      kind: "call"
      action:
        | { kind: "start"; user: number; video: boolean }
        | { kind: "accept"; call: number }
        | { kind: "signal"; call: number; data: string }
        | {
            kind: "end"
            call: number
            duration: number
            video: boolean
            lost: boolean
          }
        | { kind: "clear" }
    }
  | {
      kind: "room"
      action:
        | { kind: "mute"; attempt: number; on: boolean }
        | { kind: "leave"; attempt: number; whole: boolean }
        | { kind: "clear"; attempt: number }
    }
  | { kind: "comments"; chat: number; id: number }
  | { kind: "leaveComments"; channel: number; post: number }
  | { kind: "locateComment"; chat: number; thread: number; id: number }
  | { kind: "jump"; chat: number; id: number }
  | { kind: "fetch"; chat: number; id: number; key: string }
  | { kind: "cancel"; key: string }
  | { kind: "pack"; id: string; on: boolean }
  | { kind: "favorite"; file: number; on: boolean }
  | { kind: "gif"; thread?: number; chat: number; key: string; answer?: Answer }
  | { kind: "saveGif"; key: string; on: boolean }
  | { kind: "more" | "back" | "stowed" }
  // One of the methods listed in manage.rs.
  | { kind: "set"; name: string; args: object }
  | { kind: "sellGift"; id: string; stars: number }
  | { kind: "dropGift"; id: string }
  | { kind: "chatPhoto"; chat: number; image: string | null }
  | {
      kind: "story"
      // Who will see it, for the own stories.
      who?: "all" | "contacts" | "close" | "chosen"
      // Those who are chosen, or those who will not see it.
      people?: number[]
      chat: number
      image: string
      caption: string
      hours: number
      keep: boolean
    }
  | { kind: "poll"; chat: number; poll: NewPoll }
  | {
      kind: "checklist"
      chat: number
      list: { title: string; tasks: string[]; add: boolean; mark: boolean }
    }
  | {
      kind: "tick"
      chat: number
      id: number
      done?: number[]
      undone?: number[]
      add?: string[]
    }
  // Also a chat that is not in the list, at one of its messages.
  | { kind: "visit"; chat: number; id?: number }
  | { kind: "chat"; user: number }
  | { kind: "terminate"; session: string }
  | { kind: "open" | "older" | "newer" | "warm" | "touch"; chat: number }
  // What the press on a chat has turned out to be, see talks.tsx.
  | { kind: "settle" | "release" }
  | {
      kind: "send"
      thread?: number
      entities: Entity[]
      chat: number
      text: string
      answer?: Answer
      quote?: Quote
      // Staged files in their order.
      attachments?: string[]
      // Without compression; every file in its own message; without a link preview.
      raw?: boolean
      apart?: boolean
      plain?: boolean
      how?: How
    }
  | {
      kind: "many"
      chat: number
      ids: number[]
      action:
        | { kind: "delete"; revoke: boolean }
        | {
            kind: "forward"
            target: number
            text?: string
            copy?: boolean
            bare?: boolean
            how?: How
          }
    }
  // A message that waits for its time.
  | {
      kind: "planned"
      chat: number
      id: number
      action: { kind: "now" | "delete" } | { kind: "at"; at: number }
    }
  | {
      kind: "draft"
      thread?: number
      chat: number
      text: string
      entities: Entity[]
      answer?: Answer
    }
  | {
      kind: "create"
      title: string
      about: string
      channel: boolean
      users: number[]
    }
  | { kind: "join"; link: string }
  | { kind: "discard"; chat: number; token?: string }
  | { kind: "seen"; chat: number; ids: number[] }
  | { kind: "sponsor"; chat: number; id: number }

// What puts a message of the user into the open chat.
const sends = [
  "send",
  "sticker",
  "voice",
  "round",
  "gif",
  "poll",
  "many",
  "planned",
  "press",
]
let sent = -Infinity
// The user can write on another device too, and that does not move the chat here.
export const sentHere = () => performance.now() - sent < 15_000
const noted = (command: Command) => {
  if (
    sends.includes(command.kind) ||
    (command.kind === "set" &&
      command.name === "sendQuickReplyShortcutMessages")
  )
    sent = performance.now()
  return { command }
}
export const command = (command: Command) =>
  invoke<void>("messaging", noted(command))
// For what has to be finished even when another account is shown by then.
export const commandOf = (owner: number, command: Command) =>
  invokeFor<void>(owner, "messaging", noted(command))

export const set = (name: string, args: object) =>
  command({ kind: "set", name, args })

// What to say when Telegram refuses.
const reasons: Record<string, string> = {
  limit: "Telegram просит подождать. Попробуйте позже.",
  premium: "Для этого нужен Telegram Premium.",
  boosts: "Не хватает бустов: нужен уровень выше.",
  privacy: "Не разрешено настройками приватности этого человека.",
  refused:
    "Добавлены не все: кому-то это запрещено их приватностью. Отправьте ссылку-приглашение.",
  occupied: "Это имя уже занято.",
  name: "Такое имя не подходит.",
  stars: "Не хватает звёзд.",
  sold: "Этот подарок уже раскупили.",
  price: "Цена выросла, подарок не куплен. Список обновлён.",
  invalid: "Действие сейчас недоступно.",
  busy: "Сначала завершите текущий звонок.",
  discussion:
    "Обсуждение недоступно. Возможно, публикацию удалили или доступ к группе закрыт.",
  closed: "Этот канал закрыт, его видят только участники.",
  requested: "Заявка отправлена. Администраторы её рассмотрят.",
}
export const explain = (e: unknown) =>
  reasons[String(e)] ?? "Telegram не подтвердил действие. Проверьте соединение."

// Every answer brings everything. What has not changed keeps its old object,
// so that only the changed rows are drawn again.
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a, b] as Record<string, unknown>[]
  const keys = Object.keys(y)
  return (
    Object.keys(x).length === keys.length &&
    keys.every((key) => same(x[key], y[key]))
  )
}
export function keep<T extends { id: number }>(old: T[], next: T[]): T[] {
  const known = new Map(old.map((d) => [d.id, d]))
  const list = next.map((d) => {
    const was = known.get(d.id)
    return was && same(was, d) ? was : d
  })
  return list.length === old.length && list.every((d, i) => d === old[i])
    ? old
    : list
}

// Photos of one post are one row.
export type View = Inbox & {
  first: number
  rows: Row[]
  // The chat that was left last. A press that was no click comes back to it.
  before?: View
}
// The list grows upwards, so its first index has to move back with every older page, and
// forward when the rows above go: a row that stays keeps its number.
export function merge(whole: View | null, next: Inbox): View {
  const is = (v?: View | null) =>
    v?.active === next.active && v?.discussion?.id === next.discussion?.id
  // What is not of one chat is compared with the last answer, the chat with its own last one.
  const old = whole && !is(whole) && is(whole.before) ? whole.before! : whole
  const here = is(old)
  const before = is(whole)
    ? whole!.before
    : whole?.active
      ? { ...whole, before: undefined }
      : undefined
  if (next.current && next.discussion)
    next.current = { ...next.current, thread: next.discussion.id }
  const messages = here ? keep(old!.messages, next.messages) : next.messages
  // Until older pages reach the post, show it in the bar above the list.
  // A permanent first row would make prepended comments move the viewport.
  const roots = next.discussion?.roots
  const rows =
    here && messages === old!.messages && (!roots || old!.older === next.older)
      ? old!.rows
      : group(
          roots && next.older
            ? messages.filter((m) => !roots.includes(m.id))
            : messages,
          here ? old!.rows : [],
        )
  let first = 1_000_000
  if (
    old &&
    here &&
    old.anchor === next.anchor &&
    old.mark === next.mark &&
    old.messages.length
  ) {
    first = old.first
    if (rows !== old.rows) {
      const places = new Map(rows.flatMap((r, i) => r.map((m) => [m.id, i])))
      const stayed = old.rows.findIndex((r) => r.some((m) => places.has(m.id)))
      const kept = old.rows[stayed]?.find((m) => places.has(m.id))
      if (kept) first += stayed - places.get(kept.id)!
    }
  }
  if (!old || !whole) return { ...next, first, rows }
  return {
    ...next,
    first,
    before,
    dialogs: keep(whole.dialogs, next.dialogs),
    current: same(old.current, next.current) ? old.current : next.current,
    quick: same(whole.quick, next.quick) ? whole.quick : next.quick,
    messages,
    rows,
    folders: same(whole.folders, next.folders) ? whole.folders : next.folders,
    ads: keep(old.ads, next.ads),
    pins: keep(old.pins, next.pins),
  }
}
export function useInbox() {
  const [data, setData] = useState<View | null>(null)
  const [error, setError] = useState("")
  const [ticket, setTicket] = useState<number>()
  const disconnected = () =>
    setError("Связь с приложением прервана. Перезапустите программу.")
  useEffect(() => {
    const reader = invoke<number>("watch", { peek: false })
    reader.then(setTicket).catch(disconnected)
    return () => {
      void reader.then((ticket) => invoke("unveil", { ticket })).catch(() => {})
    }
  }, [])
  // Poll after the previous snapshot is on screen. This also acknowledges when
  // the last protected chat has been replaced.
  useEffect(() => {
    if (ticket === undefined) return
    let live = true
    invoke<Inbox>("inbox", { after: data?.revision ?? null, ticket })
      .then((next) => {
        if (!live) return
        tellPerks(next.perks)
        setData((old) => merge(old, next))
      })
      .catch(() => live && disconnected())
    return () => {
      live = false
    }
  }, [ticket, data?.revision])
  function act(action: Command) {
    setError("")
    command(action).catch(() =>
      setError("Не удалось выполнить действие. Повторите попытку."),
    )
  }
  return { data, error, act }
}

// Only report messages actually visible in a focused window, including after Alt+Tab.
// `news` counts what came to messages that were seen before: a reaction, a mention. Telegram
// takes it for seen only when the message is reported once more.
export function useReadReceipts(
  box: RefObject<HTMLElement | null>,
  chat: number,
  news = 0,
  // The chat is not seen yet.
  off = false,
) {
  const again = useRef(() => {})
  useEffect(() => {
    if (news) again.current()
  }, [news])
  useEffect(() => {
    if (off) return
    const seen = new Set<number>()
    const visible = new Set<number>()
    let timer: number | undefined
    function flush() {
      if (
        document.hidden ||
        !document.hasFocus() ||
        document.querySelector("dialog[open]")
      )
        return
      const ids = [...visible].filter((id) => !seen.has(id)).slice(0, 100)
      if (!ids.length) return
      ids.forEach((id) => seen.add(id))
      command({ kind: "seen", chat, ids }).catch(() =>
        ids.forEach((id) => seen.delete(id)),
      )
    }
    function schedule() {
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 180)
    }
    again.current = () => {
      seen.clear()
      schedule()
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = Number((entry.target as HTMLElement).dataset.mid)
          const ad = entry.target.hasAttribute("data-ad")
          if (entry.isIntersecting && (!ad || entry.intersectionRatio >= 0.999))
            visible.add(id)
          else visible.delete(id)
        }
        schedule()
      },
      { threshold: [0, 0.999, 1] },
    )
    const root = box.current!
    function visit(node: Node, add: boolean) {
      // The chat before may lie over this one for a moment: its messages are not seen here.
      if (!(node instanceof HTMLElement) || node.closest(".cover")) return
      const handle = (el: HTMLElement) => {
        if (el.closest(".cover")) return
        if (add) observer.observe(el)
        else {
          observer.unobserve(el)
          visible.delete(Number(el.dataset.mid))
        }
      }
      if (node.matches("[data-mid]")) handle(node)
      node.querySelectorAll<HTMLElement>("[data-mid]").forEach(handle)
    }
    visit(root, true)
    const changes = new MutationObserver((records) => {
      records.forEach((record) => {
        record.removedNodes.forEach((n) => visit(n, false))
        record.addedNodes.forEach((n) => visit(n, true))
      })
    })
    changes.observe(root, { childList: true, subtree: true })
    window.addEventListener("focus", schedule)
    document.addEventListener("visibilitychange", schedule)
    return () => {
      observer.disconnect()
      changes.disconnect()
      window.clearTimeout(timer)
      window.removeEventListener("focus", schedule)
      document.removeEventListener("visibilitychange", schedule)
    }
  }, [chat, off])
}
