import { locale } from "./lang.ts"

export type Presence = {
  kind: string
  at: number
  members: number
  online: number
}
const clock = new Intl.DateTimeFormat("ru", {
  hour: "2-digit",
  minute: "2-digit",
})
const precise = new Intl.DateTimeFormat("ru", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})
export const time = (at: number, seconds = false) =>
  (seconds ? precise : clock).format(at * 1000)
export const full = (at: number) =>
  new Date(at * 1000).toLocaleString("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
const midnight = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
export const daysAgo = (at: number, now = Date.now()) =>
  Math.round((midnight(new Date(now)) - midnight(new Date(at * 1000))) / 864e5)

export function day(at: number, now = Date.now()) {
  const days = daysAgo(at, now)
  if (days === 0) return "Сегодня"
  if (days === 1) return "Вчера"
  if (days === -1) return "Завтра"
  const date = new Date(at * 1000)
  return date.toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === new Date(now).getFullYear()
      ? {}
      : { year: "numeric" }),
  })
}
// The short form in the list of chats.
export function stamp(at: number, now = Date.now()) {
  if (!at) return ""
  const days = daysAgo(at, now)
  const date = new Date(at * 1000)
  if (days <= 0) return time(at)
  if (days < 7) return date.toLocaleDateString("ru", { weekday: "short" })
  return date.toLocaleDateString("ru", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  })
}
const forms = new Intl.PluralRules(locale)
export function plural(n: number, one: string, few: string, many: string) {
  const form = forms.select(n)
  return (
    n.toLocaleString("ru") +
    " " +
    (form === "one" ? one : form === "few" ? few : many)
  )
}
export function status(p: Presence | undefined, now = Date.now()) {
  switch (p?.kind) {
    case "online":
      return "в сети"
    case "offline": {
      if (!p.at) return "был(а) давно"
      const minutes = Math.floor((now / 1000 - p.at) / 60)
      if (minutes < 1) return "был(а) только что"
      if (minutes < 60)
        return `был(а) ${plural(minutes, "минуту", "минуты", "минут")} назад`
      const days = daysAgo(p.at, now)
      if (days === 0) return "был(а) сегодня в " + time(p.at)
      if (days === 1) return "был(а) вчера в " + time(p.at)
      return "был(а) " + day(p.at, now) + " в " + time(p.at)
    }
    case "recently":
      return "был(а) недавно"
    case "week":
      return "был(а) на этой неделе"
    case "month":
      return "был(а) в этом месяце"
    case "long":
      return "был(а) давно"
    case "bot":
      return "бот"
    case "service":
      return "служебные уведомления"
    case "group":
      return (
        (p.members
          ? plural(p.members, "участник", "участника", "участников")
          : "группа") + (p.online > 1 ? `, ${p.online} в сети` : "")
      )
    case "channel":
      return p.members
        ? plural(p.members, "подписчик", "подписчика", "подписчиков")
        : "канал"
  }
  return ""
}
export function length(seconds: number) {
  const s = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  const tail = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${tail}` : `${m}:${tail}`
}
// The length of a call in words.
export function spell(seconds: number) {
  const s = Math.max(0, Math.floor(seconds || 0))
  if (s < 60) return s + " сек"
  const m = Math.floor(s / 60)
  if (m < 60) return m + " мин" + (s % 60 ? ` ${s % 60} сек` : "")
  return Math.floor(m / 60) + " ч" + (m % 60 ? ` ${m % 60} мин` : "")
}
// When a message was read: "сегодня в 02:16".
export function moment(at: number, now = Date.now()) {
  // Only the first letter: months are written with a capital one in English and German.
  const date = day(at, now)
  return date[0].toLowerCase() + date.slice(1) + " в " + time(at)
}
export function size(bytes: number) {
  if (!bytes) return ""
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + " КБ"
  return (
    (bytes / 1048576).toLocaleString("ru", { maximumFractionDigits: 1 }) + " МБ"
  )
}
// What a person types for a time: 19:03, 1903, 9.30 and 9 alone.
export function readClock(text: string) {
  const m = text.trim().match(/^(\d{1,2})(?:[\s:.,-]?(\d{2}))?$/)
  if (!m || +m[1] > 23 || +(m[2] ?? 0) > 59) return ""
  return m[1].padStart(2, "0") + ":" + (m[2] ?? "00")
}
