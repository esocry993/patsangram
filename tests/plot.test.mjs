import test from "node:test"
import assert from "node:assert/strict"
import {
  beside,
  moment,
  parse,
  peak,
  period,
  sides,
  ticks,
  total,
} from "../src/plot.ts"

const DAY = 864e5
const start = Date.UTC(2026, 10, 24)
const days = (n) => Array.from({ length: n }, (_, i) => start + i * DAY)
const graph = (more) =>
  JSON.stringify({
    columns: [
      ["x", ...days(4)],
      ["y0", 2, 0, 1, 4],
      ["y1", 1, 1, 0, 0],
    ],
    types: { x: "x", y0: "line", y1: "line" },
    names: { y0: "Views", y1: "Shares" },
    colors: { y0: "BLUE#327FE5", y1: "bad" },
    ...more,
  })

test("a graph of Telegram is read", () => {
  const plot = parse(graph())
  assert.deepEqual(
    plot.series.map((s) => [s.name, s.color, s.kind]),
    [
      ["Просмотры", "#327FE5", "line"],
      ["Пересылки", "", "line"],
    ],
  )
  assert.equal(plot.unit, "day")
  assert.equal(peak(plot, plot.series, 0, 3), 4)
  assert.equal(peak(plot, plot.series, 0, 2), 2)
  assert.equal(moment(plot, 0), "24 нояб")
  assert.equal(moment(plot, 0, true), "24 ноября 2026")
  assert.equal(period(plot, 0, 3), "24 ноября — 27 ноября 2026")
  // Parts stand on each other, a share is always out of a hundred.
  const parts = parse(graph({ stacked: true }))
  assert.equal(peak(parts, parts.series, 0, 1), 3)
  assert.equal(total(parts.series, 0), 3)
  const shares = parse(graph({ percentage: true }))
  assert.ok(shares.stacked && peak(shares, shares.series, 0, 3) === 100)
  // Views and shares are plain lines, whatever Telegram says about them.
  const two = parse(
    graph({
      y_scaled: true,
      stacked: true,
      types: { x: "x", y0: "area", y1: "area" },
    }),
  )
  assert.ok(two.apart && !two.stacked)
  assert.deepEqual(
    two.series.map((s) => s.kind),
    ["line", "line"],
  )
  // Values of one size share the axis, a line that would lie flat has its own.
  const names = (list) => list.map((side) => side.map((s) => s.name))
  assert.deepEqual(names(sides(two, two.series, 0, 3)), [
    ["Просмотры", "Пересылки"],
    [],
  ])
  two.series[0].values = [400, 10, 20, 30]
  assert.deepEqual(names(sides(two, two.series, 0, 3)), [
    ["Просмотры"],
    ["Пересылки"],
  ])
  assert.deepEqual(names(sides(two, two.series, 1, 3))[1], ["Пересылки"])
})

test("hours and empty graphs", () => {
  const hours = parse(
    JSON.stringify({
      columns: [
        ["x", ...Array.from({ length: 24 }, (_, i) => i * 36e5)],
        ["y0", ...Array(24).fill(1)],
      ],
      types: { x: "x", y0: "line" },
    }),
  )
  assert.equal(hours.unit, "hour")
  assert.equal(moment(hours, 7), "07:00")
  assert.equal(period(hours, 0, 23), "")
  assert.equal(parse("{}"), null)
  assert.equal(parse('{"columns":[["x",1],["y0",1]]}'), null)
})

test("the axis has round numbers", () => {
  assert.deepEqual(ticks(0), [0, 1])
  assert.deepEqual(ticks(2), [0, 1, 2])
  assert.deepEqual(ticks(9), [0, 5, 10])
  assert.deepEqual(ticks(455), [0, 200, 400, 600])
  // Followers change little, so their line does not start from zero.
  assert.deepEqual(ticks(1238, 1173), [1150, 1175, 1200, 1225, 1250])
  assert.deepEqual(ticks(5, 5), [5, 6])
  // The second scale has as many marks as the first one.
  assert.deepEqual(beside(1, 2), [0, 1, 2])
  assert.deepEqual(beside(7, 3), [0, 3, 6, 9])
  assert.deepEqual(beside(0, 4), [0, 1, 2, 3, 4])
})
