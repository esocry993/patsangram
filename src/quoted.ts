import { useEffect, useState } from "react"
import { onLeave } from "./ipc"
import { endOf, nameOf } from "./format"
import type { Message, Quote } from "./inbox"
import { quietly } from "./native"

export type Quoted = {
  text: string
  sender: string
  out: boolean
  mini?: string
}
type Post = Quoted & { id: number }
// Answered messages that are not loaded. They are asked for together, a screen at a time.
const found = new Map<string, Quoted | null>()
const wanted = new Map<number, Map<number, (() => void)[]>>()
onLeave(() => {
  found.clear()
  wanted.clear()
})
function ask(chat: number, id: number, done: () => void) {
  if (!wanted.size)
    setTimeout(() => {
      const all = [...wanted]
      wanted.clear()
      for (const [chat, ids] of all)
        quietly<Post[]>({
          kind: "posts",
          chat,
          ids: [...ids.keys()].slice(0, 100),
        })
          .catch(() => undefined)
          .then((posts) => {
            for (const [id, calls] of ids) {
              if (posts) {
                if (found.size > 2000) found.clear()
                found.set(
                  chat + "/" + id,
                  posts.find((p) => p.id === id) ?? null,
                )
              }
              calls.forEach((call) => call())
            }
          })
    }, 30)
  const ids = wanted.get(chat) ?? new Map<number, (() => void)[]>()
  wanted.set(chat, ids.set(id, [...(ids.get(id) ?? []), done]))
}
// undefined while it is not known, null when it is gone.
export function useQuoted(
  chat: number,
  id: number,
  here?: Message[] | Message,
): Quoted | Message | null | undefined {
  const loaded = Array.isArray(here) ? here.find((m) => m.id === id) : here
  const key = chat + "/" + id
  const [, again] = useState(0)
  useEffect(() => {
    if (!id || loaded || found.has(key)) return
    let live = true
    ask(chat, id, () => live && again((n) => n + 1))
    return () => {
      live = false
    }
  }, [key, !loaded])
  return id ? (loaded ?? found.get(key)) : undefined
}

const kept = ["Bold", "Italic", "Underline", "Strikethrough", "Spoiler"]
// The marked words of a message as Telegram wants to have them.
export function quoteOf(m: Message, part: string): Quote | undefined {
  const text = m.caption ?? m.text
  const position = text.indexOf(part)
  if (position < 0 || !part) return
  const end = position + part.length
  return {
    text: part,
    position,
    entities: (m.entities ?? []).flatMap((e) => {
      const from = Math.max(e.offset, position)
      const to = Math.min(endOf(e), end)
      const whole = from === e.offset && to === endOf(e)
      const good =
        kept.includes(nameOf(e)) || (nameOf(e) === "CustomEmoji" && whole)
      return good && to > from
        ? [{ ...e, offset: from - position, length: to - from }]
        : []
    }),
  }
}
