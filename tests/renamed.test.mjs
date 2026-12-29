import assert from "node:assert/strict"
import { test } from "node:test"
import { takeAlong } from "../src/renamed.ts"

// As the storage of a browser: the values are its own keys.
function store(values) {
  const own = { ...values }
  return Object.defineProperties(own, {
    getItem: { value: (k) => own[k] ?? null },
    setItem: { value: (k, v) => void (own[k] = String(v)) },
    removeItem: { value: (k) => void delete own[k] },
  })
}

test("what the page has kept under the former name is taken along once", () => {
  const s = store({
    "rustgram.settings": "{}",
    "rustgram.settings.2": '{"theme":"day"}',
    "rustgram.met": "1",
    "potsangram.met": "2",
    fresh: "kept",
  })
  takeAlong(s)
  const wanted = {
    "potsangram.settings": "{}",
    "potsangram.settings.2": '{"theme":"day"}',
    // What was kept by the new version is newer.
    "potsangram.met": "2",
    fresh: "kept",
  }
  assert.deepEqual({ ...s }, wanted)
  takeAlong(s)
  assert.deepEqual({ ...s }, wanted)
})
