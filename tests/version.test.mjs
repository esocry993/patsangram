import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { called } from "../scripts/version.mjs"

const names = [
  ["0.9.2", "0.9.2"],
  ["0.9.201", "0.9.2.1"],
  ["0.9.212", "0.9.2.12"],
  ["0.9.300", "0.9.3"],
  ["0.10.0", "0.10.0"],
  ["0.10.101", "0.10.1.1"],
]
test("the fourth number of a version lives inside the third", () => {
  for (const [inner, shown] of names) assert.equal(called(inner), shown)
  // Copies that are out already compare three numbers, each next one has to be greater.
  const order = ["0.9.2", "0.9.201", "0.9.212", "0.9.300", "0.10.0", "0.10.101"]
  const great = order.map((v) => v.split(".").reduce((n, x) => n * 100000 + Number(x), 0))
  assert.deepEqual(great, [...great].sort((a, b) => a - b))
})
test("the page and the program call a version by the same rule", () => {
  const body = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").split("export function called")[1].split("\n}")[0].replace(/: string|\r/g, "")
  assert.equal(body("src/version.ts"), body("scripts/version.mjs"))
})
