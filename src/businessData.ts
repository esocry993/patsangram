import { revise, type Entity } from "./format"
import type { Interval } from "./hours"
import { set } from "./inbox"
import { get, quietly } from "./native"
import type { Sticker } from "./Stickers"

export type Recipients = {
  chat_ids: number[]
  excluded_chat_ids: number[]
  exclude_selected: boolean
  select_existing_chats: boolean
  select_new_chats: boolean
  select_contacts: boolean
  select_non_contacts: boolean
}
export const everyone: Recipients = {
  chat_ids: [],
  excluded_chat_ids: [],
  exclude_selected: true,
  select_existing_chats: false,
  select_new_chats: false,
  select_contacts: false,
  select_non_contacts: false,
}
export type Bot = {
  bot_user_id: number
  rights: Record<string, boolean>
  recipients: Recipients
}
type Automatic = { shortcut_id: number; recipients: Recipients }
type Hours = { time_zone_id: string; opening_hours: Interval[] }
export type Point = { latitude: number; longitude: number }
export type BusinessInfo = {
  location?: { address: string; location?: Point | null } | null
  opening_hours?: Hours | null
  local_opening_hours?: Hours | null
  next_open_in?: number
  next_close_in?: number
  greeting_message_settings?: (Automatic & { inactivity_days: number }) | null
  away_message_settings?:
    | (Automatic & {
        schedule: { "@type": string; start_date?: number; end_date?: number }
        offline_only: boolean
      })
    | null
  start_page?: {
    title: string
    message: string
    sticker?: Sticker | null
  } | null
}
type Text = { text: string; entities?: Entity[] }
export type Link = {
  link: string
  title: string
  text: Text
  view_count: number
}
export type Message = Text & {
  id: number
  plain: boolean
  editable: boolean
  pending: boolean
}
export type Reply = {
  id: number
  name: string
  text: string
  count: number
  first: Message
}
export const regular = (r: Reply) =>
  !["hello", "away"].includes(r.name.toLowerCase())
export const replies = () => quietly<Reply[]>({ kind: "replies" })
export const messages = (shortcut_id: number) =>
  get<Message[]>("loadQuickReplyShortcutMessages", { shortcut_id })
export const links = () =>
  get<{ links: Link[] }>("getBusinessChatLinks").then((r) => r.links)
export const connected = () => get<Bot>("getBusinessConnectedBot")
export const formatted = (text: string, old?: Text) => {
  let caret = text.length
  if (old) {
    let end = old.text.length
    while (caret && end && text[caret - 1] === old.text[end - 1]) {
      caret--
      end--
    }
  }
  return {
    "@type": "formattedText",
    text,
    entities: old?.entities?.length
      ? revise(
          { text: old.text, entities: old.entities },
          text,
          caret,
        ).entities.map((e) => ({ ...e, "@type": "textEntity" }))
      : [],
  }
}
const input = (text: string, old?: Text) => ({
  "@type": "inputMessageText",
  text: formatted(text, old),
  clear_draft: false,
})
export const edit = (shortcut_id: number, m: Message, value: string) =>
  set("editQuickReplyMessage", {
    shortcut_id,
    message_id: m.id,
    input_message_content: input(value, m),
  })
export const add = (shortcut_name: string, value: string) =>
  set("addQuickReplyShortcutMessage", {
    shortcut_name,
    reply_to_message_id: 0,
    input_message_content: input(value),
  })
export async function confirmed(name: string) {
  for (let i = 0; i < 20; i++) {
    const found = (await replies()).find((r) => r.name === name)
    if (
      found &&
      found.id > 0 &&
      found.id < 2_000_000_000 &&
      !found.first?.pending
    )
      return found
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
  throw "limit"
}
