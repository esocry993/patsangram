// Opening hours of a business: Telegram counts minutes from the start of Monday.
export type Interval = { start_minute: number; end_minute: number }
// The hours of one day; a closed day has none.
export type Day = { from: number; to: number } | null
const DAY = 1440

// Every day keeps one interval, a night one may end after midnight.
export function toWeek(intervals: Interval[]): Day[] {
  const week: Day[] = Array.from({ length: 7 }, () => null)
  for (const { start_minute: a, end_minute: b } of intervals) {
    // One interval may cover several days in a row.
    for (let at = a; at < b;) {
      const i = Math.floor(at / DAY) % 7
      const next = (Math.floor(at / DAY) + 1) * DAY
      // The rest after midnight belongs to the day before, if it is short.
      const end = b - next <= 360 && b > next ? b : Math.min(b, next)
      const day = { from: at % DAY, to: end - Math.floor(at / DAY) * DAY }
      const old = week[i]
      week[i] = old
        ? { from: Math.min(old.from, day.from), to: Math.max(old.to, day.to) }
        : day
      at = end
    }
  }
  return week
}
export function toIntervals(week: Day[]): Interval[] {
  return week.flatMap((d, i) =>
    d && d.to > d.from
      ? [{ start_minute: i * DAY + d.from, end_minute: i * DAY + d.to }]
      : [],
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
// The end that is not later than the start means the next day.
export const span = (from: string, to: string): Day => {
  const [a, b] = [minutes(from), minutes(to)]
  return { from: a, to: b <= a ? b + DAY : b }
}
