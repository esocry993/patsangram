// Minutes from Monday. A short tail after midnight stays with the previous day.
export type Interval = { start_minute: number; end_minute: number }
export type Range = { from: number; to: number }
export type Day = Range[]
const DAY = 1440
export const names = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
]
export function toWeek(intervals: Interval[]): Day[] {
  const week: Day[] = Array.from({ length: 7 }, () => [])
  for (const { start_minute: start, end_minute: stop } of intervals) {
    for (let at = start; at < stop;) {
      const day = Math.floor(at / DAY)
      const next = (day + 1) * DAY
      const end = stop - next <= 360 ? stop : next
      week[day % 7].push({ from: at % DAY, to: end - day * DAY })
      at = end
    }
  }
  return week.map((day) => day.sort((a, b) => a.from - b.from))
}
export function toIntervals(week: Day[]): Interval[] {
  return week
    .flatMap((day, i) =>
      day.map(({ from, to }) => ({
        start_minute: i * DAY + from,
        end_minute: i * DAY + to,
      })),
    )
    .sort((a, b) => a.start_minute - b.start_minute)
}
export function overlap(week: Day[]) {
  const all = toIntervals(week)
  return all.some(
    (r, i) =>
      r.end_minute >
      (all[i + 1]?.start_minute ?? all[0].start_minute + 7 * DAY),
  )
}
export const clock = (minutes: number) => {
  const m = minutes % DAY
  return (
    String(Math.floor(m / 60)).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0")
  )
}
export function minutes(text: string) {
  const [h, m] = text.split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}
export const span = (from: string, to: string): Range => {
  const [a, b] = [minutes(from), minutes(to)]
  return { from: a, to: b <= a ? b + DAY : b }
}
export function describe(day: Day) {
  return (
    day
      .map(({ from, to }) =>
        from === 0 && to === DAY
          ? "Круглосуточно"
          : clock(from) + "–" + clock(to) + (to > DAY ? " (+1)" : ""),
      )
      .join(", ") || "Закрыто"
  )
}
export function openNow(hours: Interval[], now = new Date(), zone?: string) {
  let minute =
    ((now.getDay() + 6) % 7) * DAY + now.getHours() * 60 + now.getMinutes()
  if (zone) {
    try {
      const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
      const parts = Object.fromEntries(
        formatter.formatToParts(now).map(({ type, value }) => [type, value]),
      )
      minute =
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(
          parts.weekday,
        ) *
          DAY +
        Number(parts.hour) * 60 +
        Number(parts.minute)
    } catch {
      // An older WebView may not know a recently added time zone.
    }
  }
  return hours.some(({ start_minute: a, end_minute: b }) =>
    [minute, minute + 7 * DAY].some((m) => a <= m && m < b),
  )
}
