// Graphs of Telegram statistics: https://core.telegram.org/api/stats
export type Series = {
  name: string
  color: string
  kind: "line" | "bar" | "area"
  values: number[]
}
export type Plot = {
  x: number[]
  series: Series[]
  stacked: boolean
  percent: boolean
  // Lines whose values can be of a very different size, such as views and shares.
  apart: boolean
  // What the horizontal axis means.
  unit: "day" | "time" | "hour"
}
// Telegram names the lines in English for a part of the graphs.
const words: Record<string, string> = {
  views: "Просмотры",
  shares: "Пересылки",
  reactions: "Реакции",
  "total followers": "Подписчики",
  "total members": "Участники",
  joined: "Пришли",
  left: "Ушли",
  muted: "Выключили звук",
  unmuted: "Включили звук",
  followers: "Подписчики",
  channels: "Каналы",
  groups: "Группы",
  "private chats": "Личные чаты",
  url: "Ссылки",
  search: "Поиск",
  other: "Другое",
}
const DAY = 864e5
export function parse(json: string): Plot | null {
  const d = JSON.parse(json) as {
    columns?: [string, ...number[]][]
    types?: Record<string, string>
    names?: Record<string, string>
    colors?: Record<string, string>
    stacked?: boolean
    percentage?: boolean
    y_scaled?: boolean
  }
  const types = d.types ?? {}
  const column = d.columns?.find(([id]) => (types[id] ?? id) === "x")
  if (!column) return null
  const x = column.slice(1) as number[]
  const series = d.columns!.flatMap(([id, ...values]): Series[] => {
    if (id === column[0] || !values.length) return []
    const name = d.names?.[id] ?? id
    // "BLUE#327FE5": the name of the colour and the colour itself.
    const color = /#[\da-f]{6}$/i.exec(d.colors?.[id] ?? "")?.[0]
    const kind =
      types[id] === "bar" || types[id] === "area" ? types[id] : "line"
    return [
      {
        name: words[name.toLowerCase()] ?? name,
        color: color ?? "",
        kind: kind as Series["kind"],
        values: x.map((_, i) => Number(values[i]) || 0),
      },
    ]
  })
  if (x.length < 2 || !series.length) return null
  const span = x[x.length - 1] - x[0]
  // Views and shares are compared, not added up: they are always plain lines.
  const apart = !!d.y_scaled
  if (apart) for (const s of series) s.kind = "line"
  return {
    x,
    series,
    stacked: !apart && (!!d.stacked || !!d.percentage),
    percent: !apart && !!d.percentage,
    apart,
    unit: x[x.length - 1] <= 2 * DAY ? "hour" : span < 3 * DAY ? "time" : "day",
  }
}

// The marks of the axis: round numbers, whole ones for small counts. A line that never
// comes close to zero starts higher, otherwise its changes could not be seen.
export function ticks(top: number, low = 0): number[] {
  const start = low > top / 2 ? low : 0
  const span = top - start
  if (span <= 1) return [Math.floor(start), Math.floor(start) + 1]
  const rough = span / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(
    1,
    [1, 2, 2.5, 5, 10].map((k) => k * power).find((s) => s >= rough)!,
  )
  const whole = step < 10 ? Math.ceil(step) : step
  const list = [Math.floor(start / whole) * whole]
  while (list[list.length - 1] < top) list.push(list[0] + list.length * whole)
  return list
}
// The same number of round marks for a line with a scale of its own.
export function beside(top: number, count: number): number[] {
  const rough = Math.max(top, 1) / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const nice = [1, 2, 2.5, 5, 10].map((k) => k * power)
  const step = Math.max(1, Math.ceil(nice.find((s) => s >= rough)!))
  return Array.from({ length: count + 1 }, (_, i) => i * step)
}
// Lines that would lie flat beside the first one get their own scale on the right.
export function sides(plot: Plot, series: Series[], from: number, to: number) {
  if (!plot.apart || series.length < 2) return [series, []]
  const high = (s: Series) => Math.max(1, ...s.values.slice(from, to + 1))
  const first = high(series[0])
  const far = (s: Series) => high(s) * 6 < first || high(s) > first * 6
  return [series.filter((s) => !far(s)), series.filter(far)]
}
export const total = (series: Series[], i: number) =>
  series.reduce((n, s) => n + s.values[i], 0)
export function peak(plot: Plot, series: Series[], from: number, to: number) {
  if (plot.percent) return 100
  let top = 0
  for (let i = from; i <= to; i++)
    top = Math.max(
      top,
      plot.stacked
        ? total(series, i)
        : Math.max(...series.map((s) => s.values[i])),
    )
  return top
}

const utc = (at: number, options: Intl.DateTimeFormatOptions) =>
  new Date(at).toLocaleString("ru", options)
export function moment(plot: Plot, i: number, long = false) {
  const at = plot.x[i]
  if (plot.unit === "hour") {
    // Either plain hours or milliseconds from midnight.
    const hour = at < 48 ? at : Math.round(at / 36e5)
    return String(hour % 24).padStart(2, "0") + ":00"
  }
  if (plot.unit === "time")
    return utc(at, {
      ...(long && { day: "numeric", month: "long" }),
      hour: "2-digit",
      minute: "2-digit",
    })
  // Days are counted by the clock of Greenwich.
  return utc(at, {
    day: "numeric",
    month: long ? "long" : "short",
    ...(long && { year: "numeric" }),
    timeZone: "UTC",
  }).replace(/( г)?\.$/, "")
}
export function period(plot: Plot, from: number, to: number) {
  if (plot.unit === "hour") return ""
  const [a, b] = [moment(plot, from, true), moment(plot, to, true)]
  // One year for both dates is enough.
  const year = / \d{4}$/.exec(b)?.[0]
  return `${year && a.endsWith(year) ? a.slice(0, -year.length) : a} — ${b}`
}
export const compact = (n: number) =>
  Math.abs(n) >= 1e6
    ? (n / 1e6).toLocaleString("ru", { maximumFractionDigits: 1 }) + " млн"
    : Math.abs(n) >= 1e4
      ? (n / 1e3).toLocaleString("ru", { maximumFractionDigits: 1 }) + " тыс"
      : n.toLocaleString("ru", { maximumFractionDigits: 1 })
