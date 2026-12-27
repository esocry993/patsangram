export type EntityType = {
  "@type": string
  custom_emoji_id?: string
  url?: string
  language?: string
  user_id?: number
}
export type Entity = { offset: number; length: number; type: EntityType }
export type Draft = { text: string; entities: Entity[] }
export const nameOf = (e: Entity) =>
  e.type["@type"].slice("textEntityType".length)
export const endOf = (e: Entity) => e.offset + e.length
// Telegram rejects an edit that changes nothing, so order must not matter.
const key = (list: Entity[]) =>
  list
    .map((e) => JSON.stringify([e.offset, e.length, e.type]))
    .sort()
    .join()
export const sameStyles = (a: Entity[], b: Entity[]) => key(a) === key(b)
const atomic = (e: Entity) =>
  ["CustomEmoji", "MentionName", "DateTime"].includes(nameOf(e))

const low = (s: string, i: number) => /[\uDC00-\uDFFF]/.test(s[i] ?? "")

// Text after the caret is unchanged, so match it first. Matching the prefix first
// would mistake an emoji typed before an identical one for the original.
export function revise(d: Draft, text: string, caret: number): Draft {
  const old = d.text
  if (text === old) return d
  let a = old.length,
    b = text.length
  while (a > 0 && b > caret && old[a - 1] === text[b - 1]) {
    a--
    b--
  }
  // Different emoji may share either half of a surrogate pair.
  if (low(old, a)) {
    a++
    b++
  }
  let start = 0
  while (start < Math.min(a, b) && old[start] === text[start]) start++
  if (low(old, start) || low(text, start)) start--
  const delta = text.length - old.length
  const entities: Entity[] = []
  for (const e of d.entities) {
    const end = endOf(e)
    if (end <= start) entities.push(e)
    else if (e.offset >= a) entities.push({ ...e, offset: e.offset + delta })
    else if (!atomic(e)) {
      // A replacement inside a styled span inherits its formatting.
      const inside = e.offset <= start && end >= a
      const left = e.offset < start ? e.offset : inside ? start : b
      const right = end > a ? end + delta : inside ? b : start
      if (right > left)
        entities.push({ ...e, offset: left, length: right - left })
    }
  }
  return { text, entities }
}

function cut(e: Entity, start: number, end: number): Entity[] {
  if (e.offset >= end || endOf(e) <= start) return [e]
  if (atomic(e)) return []
  const pieces = []
  if (e.offset < start) pieces.push({ ...e, length: start - e.offset })
  if (endOf(e) > end) pieces.push({ ...e, offset: end, length: endOf(e) - end })
  return pieces
}

const codes = ["Code", "Pre", "PreCode"]
const quotes = ["BlockQuote", "ExpandableBlockQuote"]
const family = (kind: string) => (quotes.includes(kind) ? quotes : [kind])

const quote = (e: Entity) => quotes.includes(nameOf(e))

// Emoji, mentions and dates keep their identifiers, so other styles go around them.
const around = (kind: string, e: Entity) =>
  !quotes.includes(kind) &&
  (nameOf(e) === "DateTime" || (kind === "TextUrl" && atomic(e)))

// Adjacent ranges of one style look like a single range.
export function covered(
  d: Draft,
  start: number,
  end: number,
  kind: string,
  url?: string,
) {
  const same = d.entities.filter(
    (e) => family(kind).includes(nameOf(e)) && (!url || url === e.type.url),
  )
  const skipped = d.entities.filter((e) => around(kind, e))
  let at = start
  while (at < end) {
    const next = [...same, ...skipped].find(
      (e) => e.offset <= at && endOf(e) > at,
    )
    if (!next) return false
    at = endOf(next)
  }
  return same.some((e) => e.offset < end && endOf(e) > start)
}

// Nothing but plain styles may cross the edge of a quote.
function settle(entities: Entity[]) {
  const edges = entities.filter(quote).flatMap((e) => [e.offset, endOf(e)])
  return entities.flatMap((e) =>
    [...codes, "TextUrl"].includes(nameOf(e)) || atomic(e)
      ? edges.reduce((parts, at) => parts.flatMap((x) => split(x, at)), [e])
      : [e],
  )
}
function split(e: Entity, at: number): Entity[] {
  if (e.offset >= at || endOf(e) <= at) return [e]
  if (atomic(e)) return []
  return [
    { ...e, length: at - e.offset },
    { ...e, offset: at, length: endOf(e) - at },
  ]
}

// TDLib silently drops conflicting entities (fix_entities in MessageEntity.cpp):
// code fits only inside a quote, a link cannot hold emoji or mentions, and a quote
// cannot cross a link or code. Resolve it here so that the preview stays true.
export function toggle(
  d: Draft,
  start: number,
  end: number,
  kind: string,
  url?: string,
): Draft {
  if (start >= end) return d
  const remove = covered(d, start, end, kind, url)
  const add = !remove && kind !== "Clear"
  const type = { "@type": "textEntityType" + kind, ...(url ? { url } : {}) }
  // Clearing a part and styling it again gives back one range.
  const touching = d.entities.filter(
    (e) =>
      add &&
      e.offset <= end &&
      endOf(e) >= start &&
      JSON.stringify(e.type) === JSON.stringify(type),
  )
  const from = Math.min(start, ...touching.map((e) => e.offset))
  const to = Math.max(end, ...touching.map(endOf))
  let added: Entity[] = add ? [{ offset: from, length: to - from, type }] : []
  const entities = d.entities.flatMap((e) => {
    if (touching.includes(e)) return []
    if (kind === "Clear" || family(kind).includes(nameOf(e)))
      return cut(e, start, end)
    if (!add || quotes.includes(kind)) return [e]
    if (around(kind, e)) {
      added = added.flatMap((x) => cut(x, e.offset, endOf(e)))
      return [e]
    }
    if (quote(e)) {
      const inside = e.offset <= from && endOf(e) >= to
      return inside || ![...codes, "TextUrl"].includes(kind)
        ? [e]
        : cut(e, from, to)
    }
    return codes.includes(kind) || codes.includes(nameOf(e))
      ? cut(e, start, end)
      : [e]
  })
  return { ...d, entities: settle([...entities, ...added]) }
}

export function insertEmoji(
  d: Draft,
  start: number,
  end: number,
  emoji: string,
  id: string,
): Draft {
  const next = revise(
    d,
    d.text.slice(0, start) + emoji + d.text.slice(end),
    start + emoji.length,
  )
  const entities = next.entities.flatMap((e) =>
    ["CustomEmoji", "TextUrl", ...codes].includes(nameOf(e))
      ? cut(e, start, start + emoji.length)
      : [e],
  )
  return {
    ...next,
    entities: [
      ...entities,
      {
        offset: start,
        length: emoji.length,
        type: { "@type": "textEntityTypeCustomEmoji", custom_emoji_id: id },
      },
    ],
  }
}
