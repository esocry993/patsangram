import test from "node:test"
import assert from "node:assert/strict"
import { counted, often, oftenCustom } from "../src/often.ts"
import { defaults, restore } from "../src/settings.ts"

const use = (s, ...all) =>
  all.reduce((s, e) => ({ ...s, ...counted(s, ...[e].flat()) }), s)
const shown = (s) => often(s.recent, s.used)

test("emoji are sorted by how often they are used, not by when", () => {
  const s = use(defaults, "😀", "😀", "😀", "🔥", "🔥", "👋")
  assert.deepEqual(shown(s), ["😀", "🔥", "👋"])
  // Used last but less often than the first.
  assert.deepEqual(shown(use(s, "👋")), ["😀", "👋", "🔥"])
})

test("the former list of recent emoji is where the counting begins", () => {
  const s = { ...defaults, recent: ["😀", "🔥", "👋"] }
  assert.deepEqual(shown(s), ["😀", "🔥", "👋"])
  assert.deepEqual(shown(use(s, "👋")), ["👋", "😀", "🔥"])
})

test("a custom emoji is counted once, whatever ordinary one it comes with", () => {
  const s = use(defaults, "🔥", ["🙂", "77"], ["😀", "77"], ["🙂", "88"])
  assert.deepEqual(shown(s), ["c:77:😀", "c:88:🙂", "🔥"])
  assert.deepEqual(oftenCustom(s), ["77", "88"])
})

test("counts survive a restart, damaged ones are dropped", () => {
  const s = use(defaults, "😀", "😀", "🔥")
  assert.deepEqual(shown(restore(JSON.stringify(s))), ["😀", "🔥"])
  for (const used of [[1], null, { a: "2" }, { a: -1 }, { a: 1.5 }])
    assert.deepEqual(restore(JSON.stringify({ used })).used, {})
  // Names of built-in properties are only names.
  assert.deepEqual(often(["constructor", "a"], { a: 2 }), ["a", "constructor"])
})

test("the lists do not grow without end and keep what is used most", () => {
  let s = use(defaults, "😀", "😀")
  for (let i = 0; i < 500; i++) s = use(s, "e" + i)
  assert.equal(s.recent.length, 200)
  assert.equal(Object.keys(s.used).length, 200)
  assert.equal(shown(s)[0], "😀")
  assert.ok(s.recent.includes("e499"))
})
