import { useEffect, useRef, useSyncExternalStore } from "react"
import type { Entity } from "./format"
import type { Message } from "./inbox"
import { onLeave } from "./ipc"
import { lang, locale } from "./lang"
import { inspect } from "./native"
import { perks, watchPerks } from "./perks"
import { change, settings, watch } from "./settings"
import { tongue, wordy } from "./tongue"

// Messages in the language of the reader. Telegram translates, here it is remembered what has
// come and which chats are read this way.
export type Said = {
  state: "wait" | "done" | "fail"
  text: string
  entities: Entity[]
}
type Kept = Said & { to: string; source: string }
type Answer = { text: string; entities: Entity[] } | { error: string }

export const target = () => settings().translateTo || lang
let names: Intl.DisplayNames | undefined
export const nameOf = (code: string) =>
  (names ??= new Intl.DisplayNames([locale], { type: "language" })).of(code) ??
  code
// The languages that are offered, the own ones first.
export const tongues =
  "ru en uk de es fr it pt pl tr nl cs ro be kk ka hy az uz ar he fa hi zh ja ko id vi th el bg sr fi sv no da hu".split(
    " ",
  )

const kept = new Map<string, Kept>()
// Single messages that were translated by hand.
const single = new Set<string>()
// And those that are shown as they were, while the rest of the chat is translated.
const hidden = new Set<string>()
const listeners = new Set<(key: string) => void>()
const tell = (key: string) => listeners.forEach((f) => f(key))
const named = (chat: number, id: number) => chat + "/" + id
// Answers for the account that was left never come, so its places are free at once.
let turn = 0
onLeave(() => {
  turn++
  kept.clear()
  single.clear()
  hidden.clear()
  queue.length = running = rest = 0
})

export const original = (m: Message) => m.caption ?? m.text
// What can be translated: words of a person in a language that is not the own one.
export function foreign(m: Message) {
  if (!(m.plain || m.caption) || m.service || m.deleted > 0) return false
  const text = original(m)
  if (!wordy(text)) return false
  const from = tongue(text)
  return from !== target() && !settings().understood.includes(from)
}
// A whole chat only with the subscription, one message for everybody.
export const isRead = (chat: number) =>
  perks().premium && settings().translated.includes(String(chat))
export function readAll(chat: number, on: boolean) {
  const rest = settings().translated.filter((c) => c !== String(chat))
  change({ translated: on ? [...rest, String(chat)].slice(-200) : rest })
  // The whole chat goes over at once, also what was turned back by hand.
  for (const list of on ? [hidden] : [single, hidden])
    for (const key of [...list])
      if (key.startsWith(chat + "/")) list.delete(key)
  tell("")
}

// Not more than a few at once, those that are seen now go first.
const queue: (() => Promise<void>)[] = []
let running = 0
function run() {
  while (running < 4 && queue.length) {
    running++
    const mine = turn
    void queue.pop()!().finally(() => {
      if (mine !== turn) return
      running--
      run()
    })
  }
}
let rest = 0
function ask(chat: number, m: Message): Promise<string> {
  const key = named(chat, m.id)
  const source = original(m)
  const to = target()
  const old = kept.get(key)
  if (old && old.source === source && old.to === to && old.state !== "fail")
    return Promise.resolve("")
  let last: Kept | undefined
  const put = (said: Said) => {
    // The words were changed meanwhile, or another language was chosen: a newer one is asked.
    if (kept.get(key) !== last) return
    kept.set(key, (last = { ...said, to, source }))
    tell(key)
  }
  last = old
  put({ state: "wait", text: "", entities: [] })
  const mine = turn
  return new Promise((ok) => {
    queue.push(async () => {
      const pause = rest - Date.now()
      if (pause > 0) await new Promise((next) => setTimeout(next, pause))
      if (mine !== turn) return
      const a: Answer = await inspect<Answer>({
        kind: "translate",
        chat,
        id: m.id,
        to,
      }).catch(() => ({ error: "failed" }))
      if ("error" in a) {
        if (a.error === "wait") rest = Date.now() + 5000
        put({ state: "fail", text: "", entities: [] })
        return ok(a.error)
      }
      put({ state: "done", ...a })
      ok("")
    })
    run()
  })
}
// One message by its menu. The answer is why it did not work, or nothing.
export function translate(chat: number, m: Message) {
  hidden.delete(named(chat, m.id))
  single.add(named(chat, m.id))
  tell(named(chat, m.id))
  return ask(chat, m)
}
export function back(chat: number, id: number) {
  single.delete(named(chat, id))
  hidden.add(named(chat, id))
  tell(named(chat, id))
}
export const isTranslated = (chat: number, m: Message) => {
  const key = named(chat, m.id)
  return (
    (single.has(key) || (isRead(chat) && !hidden.has(key))) &&
    kept.get(key)?.to === target() &&
    kept.get(key)?.source === original(m) &&
    kept.get(key)?.state === "done"
  )
}

export const translated = (chat: number, m: Message) =>
  kept.get(named(chat, m.id))?.text ?? ""

// The words of a message as they are shown now. Its frame goes over to the new size smoothly.
export function useSaid(
  chat: number,
  m: Message,
  frame?: React.RefObject<HTMLElement | null>,
) {
  const key = named(chat, m.id)
  const size = useRef<DOMRect>(undefined)
  const shown = () =>
    single.has(key) || (isRead(chat) && !hidden.has(key))
      ? kept.get(key)
      : undefined
  const said = useSyncExternalStore((f) => {
    const hear = (one: string) => {
      if (one && one !== key) return
      size.current = frame?.current?.getBoundingClientRect()
      f()
    }
    listeners.add(hear)
    return () => void listeners.delete(hear)
  }, shown)
  const all = useSyncExternalStore(
    (f) => {
      const hear = (one: string) => one || f()
      listeners.add(hear)
      const stop = watchPerks(f)
      return () => (listeners.delete(hear), stop())
    },
    () => isRead(chat),
  )
  const to = useSyncExternalStore(watch, target)
  const source = original(m)
  useEffect(() => {
    if (
      single.has(key)
        ? kept.has(key)
        : all && !m.out && !hidden.has(key) && foreign(m)
    )
      void ask(chat, m)
  }, [all, source, to])
  return {
    said: said?.source === source || said?.state === "wait" ? said : undefined,
    before: size,
  }
}
