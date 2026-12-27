import type { Message } from "./inbox"

// One line of a chat: a message, or photos and files that were sent as one post.
export type Row = Message[]
const together = (a: Message, b: Message) =>
  !!a.album &&
  a.album === b.album &&
  a.out === b.out &&
  !a.deleted &&
  !b.deleted &&
  a.sponsor === null &&
  b.sponsor === null

// Rows that have not changed stay the same objects, so they are not drawn again.
export function group(messages: Message[], old: Row[] = []): Row[] {
  const known = new Map(old.map((r) => [r[0].id, r]))
  const rows: Row[] = []
  for (const m of messages) {
    const last = rows.at(-1)
    if (last && together(last.at(-1)!, m) && last.length < 10) last.push(m)
    else rows.push([m])
  }
  return rows.map((r) => {
    const was = known.get(r[0].id)
    return was?.length === r.length && was.every((m, i) => m === r[i]) ? was : r
  })
}
// The message that speaks for the whole post: its words, its answer, its reactions.
export const head = (row: Row) => row.find((m) => m.caption) ?? row[0]

export type Tile = { x: number; y: number; w: number; h: number }
// Photos of one post lie in even rows, as wide as the message. The heights of the rows
// follow from the shapes of the photos: every way to cut them into rows is compared.
export function mosaic(
  sizes: { width: number; height: number }[],
  width = 380,
  gap = 2,
): { tiles: Tile[]; height: number } {
  const n = sizes.length
  const shape = sizes.map((s) =>
    Math.min(2.4, Math.max(0.55, (s.width || 4) / (s.height || 3))),
  )
  const wish = n < 3 ? 260 : n < 5 ? 190 : 140
  let best = Infinity
  let rows: number[][] = []
  for (let cuts = 0; cuts < 1 << (n - 1); cuts++) {
    const now: number[][] = [[0]]
    for (let i = 1; i < n; i++)
      if (cuts & (1 << (i - 1))) now.push([i])
      else now.at(-1)!.push(i)
    if (now.some((r) => r.length > 4)) continue
    let cost = 0
    let high = 0
    for (const r of now) {
      const h =
        (width - gap * (r.length - 1)) / r.reduce((s, i) => s + shape[i], 0)
      cost += Math.log(h / wish) ** 2 + (h < 70 ? 4 : 0)
      high += h
    }
    cost = cost / now.length + Math.max(0, high / 470 - 1) * 6
    if (cost < best) [best, rows] = [cost, now]
  }
  const tiles: Tile[] = []
  let y = 0
  for (const r of rows) {
    const h =
      (width - gap * (r.length - 1)) / r.reduce((s, i) => s + shape[i], 0)
    let x = 0
    for (const i of r) {
      tiles.push({ x, y, w: h * shape[i], h })
      x += h * shape[i] + gap
    }
    y += h + gap
  }
  return { tiles, height: y - gap }
}
