import assert from "node:assert/strict"
import test from "node:test"
import { group, head, mosaic } from "../src/rows.ts"

const m = (id, album = "", more) => ({ id, album, out: false, deleted: 0, sponsor: null, caption: null, ...more })

test("photos of one post make one row, and an unchanged row stays the same", () => {
  const all = [m(1), m(2, "a"), m(3, "a", { caption: "Слова" }), m(4, "b"), m(5, "a")]
  const rows = group(all)
  assert.deepEqual(rows.map((r) => r.map((x) => x.id)), [[1], [2, 3], [4], [5]])
  assert.equal(head(rows[1]).id, 3)
  const next = group([...all, m(6, "a")], rows)
  assert.equal(next[1], rows[1])
  assert.notEqual(next[3], rows[3])
  // A deleted photo keeps its own frame.
  assert.equal(group([m(1, "a"), m(2, "a", { deleted: 5 }), m(3, "a")]).length, 3)
  // Telegram never puts more than ten together.
  assert.deepEqual(group(Array.from({ length: 12 }, (_, i) => m(i + 1, "a"))).map((r) => r.length), [10, 2])
})
test("the photos of a post fill the whole width without holes", () => {
  const shapes = [[4, 3], [3, 4], [16, 9], [1, 1], [9, 16], [3, 2], [2, 3], [21, 9], [1, 3], [5, 4]]
  for (let n = 2; n <= 10; n++) {
    const { tiles, height } = mosaic(shapes.slice(0, n).map(([width, height]) => ({ width, height })))
    assert.equal(tiles.length, n)
    const lines = new Map()
    for (const t of tiles) lines.set(t.y, [...(lines.get(t.y) ?? []), t])
    for (const row of lines.values()) {
      assert.ok(Math.abs(row.at(-1).x + row.at(-1).w - 380) < 0.01)
      assert.ok(row.every((t) => t.h === row[0].h && t.h > 55))
    }
    assert.ok(height < 700, n + ": " + height)
  }
  // A photo without known size does not break the others.
  assert.ok(mosaic([{ width: 0, height: 0 }, { width: 100, height: 50 }]).height > 60)
})
