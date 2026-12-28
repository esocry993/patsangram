import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"

const text = (file) => readFileSync(new URL("../src/" + file, import.meta.url), "utf8")
const files = readdirSync(new URL("../src", import.meta.url), { recursive: true })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => /\.tsx?$/.test(f))

test("every icon that is used is drawn", () => {
  const drawn = [...text("icons.tsx").matchAll(/^\s+"?([\w-]+)"?:/gm), ...text("Shapes.tsx").matchAll(/^\s+"?([\w-]+)"?:/gm)].map((m) => m[1])
  const known = new Set([...drawn, "send", "views"])
  const lost = []
  for (const f of files) {
    const code = text(f)
    for (const [, name] of code.matchAll(/(?:<(?:Icon|Shape)\s+[^>]*?name|\bicon)[=:]\s*\{?"([\w-]+)"/g)) if (!known.has(name)) lost.push(f + ": " + name)
    for (const [, choice] of code.matchAll(/<(?:Icon|Shape)\s+[^>]*?name=\{([^}\n]*)\}/g))
      for (const [, name] of choice.matchAll(/[?:]\s*"([\w-]+)"/g)) if (!known.has(name)) lost.push(f + ": " + name)
  }
  assert.deepEqual(lost, [])
})

test("no variable of the styles has two meanings", () => {
  const own = {}
  for (const f of ["style.css", "chat.css", "parts.css", "glass.css"])
    for (const [, name, value] of text(f).matchAll(/^\s+(--[\w-]+):\s*([^;]+);/gm)) (own[name] ??= new Set()).add(/^[\d.]+m?s$/.test(value) ? "time" : "other")
  assert.deepEqual(Object.keys(own).filter((n) => own[n].size > 1), [])
})