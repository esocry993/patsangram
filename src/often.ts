import type { Settings } from "./settings"

// How often each emoji was used is counted here and never leaves this computer.
type Counted = Pick<Settings, "recent" | "recentCustom" | "used">
const LIMIT = 200

// Ordinary and custom emoji are remembered together: "c:<id>:<emoji>" is a custom one.
export const token = (emoji: string, id?: string | null) =>
  id ? `c:${id}:${emoji}` : emoji
export function parse(item: string): { emoji: string; id?: string } {
  const [, id, emoji] = item.match(/^c:(\d+):(.*)$/s) ?? []
  return id ? { emoji: emoji || "🙂", id } : { emoji: item }
}
// The same custom emoji can come with different ordinary ones.
const name = (item: string) => {
  const { id } = parse(item)
  return id ? "c:" + id : item
}
// What was used before the counting began counts as used once.
const times = (used: Counted["used"], key: string) =>
  Object.hasOwn(used, key) ? used[key] : 1

// The most used first. Among equals the one that was used later is first.
export const often = (list: string[], used: Counted["used"], key = name) =>
  [...list].sort((a, b) => times(used, key(b)) - times(used, key(a)))
const custom = (id: string) => "c:" + id
export const oftenCustom = ({ recentCustom, used }: Counted) =>
  often(recentCustom, used, custom)

export function counted(
  s: Counted,
  emoji: string,
  id?: string | null,
): Counted {
  const item = token(emoji, id)
  const key = name(item)
  const known =
    s.recent.some((x) => name(x) === key) ||
    (!!id && s.recentCustom.includes(id))
  // The lists keep the order of use, the least used ones fall out of them.
  const cut = (
    list: string[],
    of: (x: string) => string,
    used: Counted["used"],
  ) => {
    if (list.length <= LIMIT) return list
    const [first, ...rest] = list
    const stay = new Set([first, ...often(rest, used, of).slice(0, LIMIT - 1)])
    return list.filter((x) => stay.has(x))
  }
  const all = { ...s.used, [key]: known ? times(s.used, key) + 1 : 1 }
  const recent = cut(
    [item, ...s.recent.filter((x) => name(x) !== key)],
    name,
    all,
  )
  const recentCustom = id
    ? cut([id, ...s.recentCustom.filter((x) => x !== id)], custom, all)
    : s.recentCustom
  const kept = new Set([...recent.map(name), ...recentCustom.map(custom)])
  const used = Object.fromEntries(
    Object.entries(all).filter(([k]) => kept.has(k)),
  )
  return { recent, recentCustom, used }
}
