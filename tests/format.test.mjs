import test from "node:test"
import assert from "node:assert/strict"
import {
  revise,
  toggle,
  insertEmoji,
  covered,
  sameStyles,
} from "../src/format.ts"

// Longer than Number.MAX_SAFE_INTEGER, so a numeric round trip would corrupt it.
const id = "5368324170671202286"
const url = "https://example.com/a?b=1#c"
const bold = { "@type": "textEntityTypeBold" }
const custom = { "@type": "textEntityTypeCustomEmoji", custom_emoji_id: id }
const link = { "@type": "textEntityTypeTextUrl", url }
const span = (offset, length, type) => ({ offset, length, type })
const draft = (text, ...entities) => ({ text, entities })
const base = () =>
  draft(
    "Привет 🙂 мир",
    span(0, 6, bold),
    span(7, 2, custom),
    span(10, 3, link),
  )
const plain = (d) =>
  [...d.entities]
    .sort((a, b) => a.offset - b.offset || b.length - a.length)
    .map((e) => [
      e.type["@type"].slice("textEntityType".length),
      d.text.slice(e.offset, e.offset + e.length),
      e.offset,
    ])
// The same rule as messages/format.rs: no empty, outside or split-surrogate ranges.
function valid(d) {
  const edge = (i) =>
    i >= 0 &&
    i <= d.text.length &&
    !(
      /[\uD800-\uDBFF]/.test(d.text[i - 1] ?? "") &&
      /[\uDC00-\uDFFF]/.test(d.text[i] ?? "")
    )
  for (const e of d.entities)
    assert.ok(
      e.length > 0 && edge(e.offset) && edge(e.offset + e.length),
      JSON.stringify([d.text, e]),
    )
}

test("prefix shifts every range and keeps metadata", () => {
  const before = base()
  const next = revise(before, "О! Привет 🙂 мир", 3)
  assert.deepEqual(next.entities, [
    span(3, 6, bold),
    span(10, 2, custom),
    span(13, 3, link),
  ])
  assert.equal(next.entities[1].type.custom_emoji_id, id)
  assert.equal(next.entities[2].type.url, url)
  assert.deepEqual(before, base())
})

test("removing the emoji drops only its entity", () => {
  const next = revise(base(), "Привет  мир", 7)
  assert.deepEqual(next.entities, [span(0, 6, bold), span(8, 3, link)])
})

test("replacement inside a bold word keeps the whole word bold", () => {
  const next = revise(base(), "Приветик 🙂 мир", 8)
  assert.deepEqual(plain(revise(base(), "Прывет 🙂 мир", 3))[0], [
    "Bold",
    "Прывет",
    0,
  ])
  assert.deepEqual(plain(revise(base(), "ПриПРИвет 🙂 мир", 6)), [
    ["Bold", "ПриПРИвет", 0],
    ["CustomEmoji", "🙂", 10],
    ["TextUrl", "мир", 13],
  ])
  valid(next)
})

test("clearing a substring splits the style and nothing else", () => {
  const next = toggle(base(), 2, 4, "Bold")
  assert.deepEqual(plain(next), [
    ["Bold", "Пр", 0],
    ["Bold", "ет", 4],
    ["CustomEmoji", "🙂", 7],
    ["TextUrl", "мир", 10],
  ])
})

test("a second identical emoji at the start keeps both ids", () => {
  const other = "5368324170671202287"
  const next = insertEmoji(base(), 0, 0, "🙂", other)
  assert.equal(next.text, "🙂Привет 🙂 мир")
  assert.deepEqual(plain(next), [
    ["CustomEmoji", "🙂", 0],
    ["Bold", "Привет", 2],
    ["CustomEmoji", "🙂", 9],
    ["TextUrl", "мир", 12],
  ])
  const ids = next.entities
    .filter((e) => e.type.custom_emoji_id)
    .sort((a, b) => a.offset - b.offset)
    .map((e) => e.type.custom_emoji_id)
  assert.deepEqual(ids, [other, id])
})

test("deleting one of two identical emoji follows the caret", () => {
  const second = { ...custom, custom_emoji_id: "2" }
  const pair = () => draft("🙂🙂", span(0, 2, custom), span(2, 2, second))
  assert.deepEqual(revise(pair(), "🙂", 2).entities, [span(0, 2, custom)])
  assert.deepEqual(revise(pair(), "🙂", 0).entities, [span(0, 2, second)])
})

test("emoji sharing a surrogate never leaves half a pair styled", () => {
  // Same high surrogate, then the same low surrogate with the caret before it.
  const high = revise(draft("a🙂", span(0, 3, bold)), "a😂", 3)
  assert.deepEqual(plain(high), [["Bold", "a😂", 0]])
  const low = revise(draft("ab🙂", span(1, 3, bold)), "c🩂", 0)
  valid(low)
})

test("styling only changes entities", () => {
  const next = toggle(base(), 10, 13, "Italic")
  assert.equal(next.text, base().text)
  assert.deepEqual(plain(next).slice(2), [
    ["TextUrl", "мир", 10],
    ["Italic", "мир", 10],
  ])
  assert.deepEqual(toggle(next, 10, 13, "Italic").entities, base().entities)
})

test("link can be replaced, removed and keeps its address on edit", () => {
  const next = toggle(base(), 10, 13, "TextUrl", "https://t.me/")
  assert.deepEqual(
    next.entities.filter((e) => e.type.url).map((e) => e.type.url),
    ["https://t.me/"],
  )
  assert.equal(
    toggle(base(), 10, 13, "TextUrl", url).entities.some((e) => e.type.url),
    false,
  )
  assert.equal(revise(base(), "Привет 🙂 миир", 12).entities[2].type.url, url)
})

test("unknown metadata survives splitting and shifting", () => {
  const pre = { "@type": "textEntityTypePreCode", language: "rust" }
  const d = draft("let a = 1", span(0, 9, pre))
  assert.deepEqual(revise(d, "> let a = 1", 2).entities, [span(2, 9, pre)])
  assert.deepEqual(
    toggle(d, 3, 5, "Clear").entities.map((e) => e.type),
    [pre, pre],
  )
})

test("code inside a quote does not break the quote", () => {
  const quote = { "@type": "textEntityTypeBlockQuote" }
  const next = toggle(draft("run cargo now", span(0, 13, quote)), 4, 9, "Code")
  assert.deepEqual(plain(next), [
    ["BlockQuote", "run cargo now", 0],
    ["Code", "cargo", 4],
  ])
})

test("style spanning adjacent ranges is treated as one", () => {
  const d = draft("abcdef", span(0, 3, bold), span(3, 3, bold))
  assert.deepEqual(toggle(d, 0, 6, "Bold").entities, [])
})

test("typing an emoji before a custom one keeps the custom id", () => {
  // Most emoji share the high surrogate D83D, and identical ones share both halves.
  for (const typed of ["😂", "🙂", "🩂", "a"]) {
    const d = draft("🙂 мир", span(0, 2, custom), span(3, 3, link))
    const next = revise(d, typed + d.text, typed.length)
    assert.deepEqual(next.entities, [
      span(typed.length, 2, custom),
      span(typed.length + 3, 3, link),
    ])
  }
})

// TDLib drops one of the conflicting entities, so the editor must not create them.
test("link and custom emoji do not overlap", () => {
  const over = toggle(draft("ab🙂cd", span(2, 2, custom)), 0, 6, "TextUrl", url)
  const expected = [
    ["TextUrl", "ab", 0],
    ["CustomEmoji", "🙂", 2],
    ["TextUrl", "cd", 4],
  ]
  assert.deepEqual(plain(over), expected)
  // The same selection must be able to take the link away again.
  assert.equal(covered(over, 0, 6, "TextUrl", url), true)
  assert.deepEqual(plain(toggle(over, 0, 6, "TextUrl", url)), [expected[1]])
  const into = insertEmoji(draft("abcd", span(0, 4, link)), 2, 2, "🙂", id)
  assert.deepEqual(plain(into), expected)
})

test("a quote splits a link that crosses its edge", () => {
  const next = toggle(draft("abcdef", span(0, 4, link)), 2, 6, "BlockQuote")
  assert.deepEqual(plain(next), [
    ["TextUrl", "ab", 0],
    ["BlockQuote", "cdef", 2],
    ["TextUrl", "cd", 2],
  ])
  assert.ok(
    next.entities.filter((e) => e.type.url).every((e) => e.type === link),
  )
})

test("removing a part of a quote does not leave code across its edge", () => {
  const quote = { "@type": "textEntityTypeBlockQuote" }
  const pre = { "@type": "textEntityTypePreCode", language: "rust" }
  const d = draft("abcdefgh", span(0, 8, quote), span(2, 4, pre))
  const next = toggle(d, 0, 4, "BlockQuote")
  assert.deepEqual(plain(next), [
    ["PreCode", "cd", 2],
    ["BlockQuote", "efgh", 4],
    ["PreCode", "ef", 4],
  ])
  assert.ok(next.entities.every((e) => e.type === pre || e.type === quote))
})

test("a style goes around a date and keeps its metadata", () => {
  const date = { "@type": "textEntityTypeDateTime", unix_time: 1700000000 }
  const next = toggle(draft("ab cd ef", span(3, 2, date)), 0, 8, "Bold")
  assert.deepEqual(plain(next), [
    ["Bold", "ab ", 0],
    ["DateTime", "cd", 3],
    ["Bold", " ef", 5],
  ])
  assert.deepEqual(toggle(next, 0, 8, "Bold").entities, [span(3, 2, date)])
})

test("quotes are never nested", () => {
  const long = { "@type": "textEntityTypeExpandableBlockQuote" }
  const d = draft("abcdef", span(0, 6, long))
  assert.equal(covered(d, 1, 3, "BlockQuote"), true)
  assert.deepEqual(toggle(d, 0, 6, "BlockQuote").entities, [])
})

test("restoring a cleared part is not a change", () => {
  const before = base()
  const cleared = toggle(before, 2, 4, "Bold")
  assert.equal(sameStyles(cleared.entities, before.entities), false)
  const again = toggle(cleared, 2, 4, "Bold")
  assert.equal(sameStyles(again.entities, before.entities), true)
})

test("random edits keep ranges valid and untouched emoji intact", () => {
  let seed = 7
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n
  const alphabet = ["a", "я", " ", "🙂", "😂", "🩂", "👨‍👩‍👧"]
  const kinds = ["Bold", "Italic", "Code", "BlockQuote", "Spoiler", "Clear"]
  const edges = (t) => {
    const list = [0]
    for (const c of t) list.push(list.at(-1) + c.length)
    return list
  }
  for (let run = 0; run < 300; run++) {
    let d = draft("")
    for (let step = 0; step < 25; step++) {
      const points = edges(d.text)
      const [a, b] = [rnd(points.length), rnd(points.length)]
        .map((i) => points[i])
        .sort((x, y) => x - y)
      const piece = alphabet[rnd(alphabet.length)]
      const action = rnd(4)
      if (action === 0) d = toggle(d, a, b, kinds[rnd(kinds.length)])
      else if (action === 1)
        d = insertEmoji(d, a, b, piece, String(run * 100 + step + 1))
      else {
        const text = d.text.slice(0, a) + piece + d.text.slice(b)
        // An undo may report the start of the restored selection as the caret.
        const caret = action === 2 ? a + piece.length : a
        const outside = d.entities.filter(
          (e) =>
            e.type.custom_emoji_id &&
            (e.offset + e.length <= a || e.offset >= b),
        )
        d = revise(d, text, caret)
        if (action === 2)
          for (const e of outside)
            assert.ok(
              d.entities.some(
                (x) => x.type.custom_emoji_id === e.type.custom_emoji_id,
              ),
              "lost emoji in " + text,
            )
      }
      valid(d)
    }
  }
})
