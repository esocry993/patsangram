import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { pack, unpack } from "../src/frames.ts"
import { stage } from "../src/reel.ts"
import { film, whole } from "../src/webm.ts"

test("frames of a sticker come back as they were", () => {
  const size = 65 * 65
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647)
  const frames = []
  let now = new Uint32Array(size)
  for (let i = 0; i < 12; i++) {
    now = now.slice()
    // An even figure, single points, noise, and one frame that does not change at all.
    if (i !== 5) {
      now.fill(0xff00aaff + i, 400 + i * 65, 900 + i * 65)
      for (let k = 0; k < 90; k++) now[next() % size] = next()
      if (i === 8) for (let k = 0; k < size; k++) now[k] = next()
    }
    frames.push(now)
  }
  const packed = frames.map((f, i) => pack(f, frames[i - 1]))
  const seen = new Uint32Array(size)
  packed.forEach((p, i) => {
    unpack(p, seen)
    assert.deepEqual(seen, frames[i], "frame " + i)
  })
  assert.equal(packed[5].length, 1)
  assert.ok(packed[1].length < size / 8, "an even frame is small")
  assert.ok(packed[8].length < size * 1.01, "noise is not larger than itself")
})

test("the worst pictures fit too", () => {
  // Runs that are just too short or just long enough.
  for (const step of [1, 2, 3, 4]) {
    const before = new Uint32Array(1000).map((_, i) => i % 3)
    const now = before.map((v, i) => (i % (step * 2) < step ? v : 9 + (i >> 2)))
    const seen = before.slice()
    unpack(pack(now, before), seen)
    assert.deepEqual(seen, now)
  }
})

test("a video sticker is taken apart", () => {
  const { webm } = JSON.parse(readFileSync(new URL("ui/fixtures.json", import.meta.url)))
  const { codec, width, height, shots } = film(Uint8Array.from(Buffer.from(webm.slice(5), "base64")))
  assert.match(codec, /^V_VP[89]$/)
  assert.ok(width > 0 && height > 0 && shots.length > 1)
  assert.ok(whole(codec, shots[0].data), "the first frame stands alone")
  assert.ok(shots.every((s, i) => !i || s.time > shots[i - 1].time))
  assert.throws(() => film(new Uint8Array(40)))
  assert.throws(() => film(Uint8Array.from(Buffer.from("not a video at all"))))
})

test("a still band and a late preview need no canvas or worker", () => {
  // Even measuring this band would be unnecessary.
  const box = { get offsetWidth() { assert.fail("opened a canvas") } }
  const band = stage(box, 25)
  band.close()
  const stop = band.show({}, "tgs:late", { x: 0, y: 0, width: 64, height: 64 }, { fail: assert.fail })
  stop()
})
