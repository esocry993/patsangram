import test from "node:test"
import assert from "node:assert/strict"
import { bars } from "../src/wave.ts"
import { length, plural, readClock, size, stamp, status, day } from "../src/when.ts"
import { clean, defaults, restore } from "../src/settings.ts"

const now = new Date(2026, 11, 27, 15, 0).getTime()
const ago = (minutes) => now / 1000 - minutes * 60

test("last seen is worded like in Telegram", () => {
  const seen = (minutes) => status({ kind: "offline", at: ago(minutes) }, now)
  assert.equal(status({ kind: "online" }, now), "в сети")
  assert.equal(seen(0.5), "был(а) только что")
  assert.equal(seen(1), "был(а) 1 минуту назад")
  assert.equal(seen(3), "был(а) 3 минуты назад")
  assert.equal(seen(11), "был(а) 11 минут назад")
  assert.equal(seen(120), "был(а) сегодня в 13:00")
  assert.equal(seen(24 * 60), "был(а) вчера в 15:00")
  assert.equal(seen(3 * 24 * 60), "был(а) 24 декабря в 15:00")
  assert.equal(status({ kind: "recently" }, now), "был(а) недавно")
  assert.equal(
    status({ kind: "group", members: 22, online: 3 }, now),
    "22 участника, 3 в сети",
  )
  assert.equal(
    status({ kind: "group", members: 1, online: 1 }, now),
    "1 участник",
  )
  assert.equal(
    status({ kind: "channel", members: 1005 }, now),
    "1 005 подписчиков".replace(" ", "\u00a0"),
  )
  assert.equal(status(undefined, now), "")
})

test("dates, lengths and sizes", () => {
  assert.equal(day(ago(60), now), "Сегодня")
  assert.equal(day(ago(20 * 60), now), "Вчера")
  assert.equal(
    day(new Date(2025, 2, 5).getTime() / 1000, now),
    "5 марта 2025 г.",
  )
  assert.equal(stamp(ago(60), now), "14:00")
  assert.equal(stamp(0, now), "")
  assert.equal(length(7), "0:07")
  assert.equal(length(3725), "1:02:05")
  assert.equal(length(NaN), "0:00")
  assert.equal(size(2048), "2 КБ")
  assert.equal(plural(21, "а", "б", "в"), "21 а")
  assert.equal(plural(112, "а", "б", "в"), "112 в")
})

test("voice picture is unpacked from five-bit values", () => {
  // The same packing as in opus.ts: the least significant bit first.
  const bytes = new Uint8Array(63)
  const values = Array.from({ length: 100 }, (_, i) => i % 32)
  values.forEach((v, i) => {
    const bit = i * 5
    const shifted = v << (bit % 8)
    bytes[bit >> 3] |= shifted
    if (bit % 8 > 3) bytes[(bit >> 3) + 1] |= shifted >> 8
  })
  const raw = btoa(String.fromCharCode(...bytes))
  assert.deepEqual(
    bars(raw, 100).map((x) => Math.round(x * 31)),
    values,
  )
  assert.equal(bars(raw, 40).length, 40)
  assert.deepEqual(bars("", 3), [0, 0, 0])
  assert.deepEqual(bars("не base64", 2), [0, 0])
})

test("damaged settings fall back to the defaults field by field", () => {
  assert.deepEqual(restore(null), defaults)
  assert.deepEqual(restore("{broken"), defaults)
  // The wallpaper that nobody has chosen follows the design, a chosen one stays.
  const older = (wallpaper, dim) => {
    const s = restore(JSON.stringify({ wallpaper, dim }))
    return [s.wallpaper, s.dim, s.look]
  }
  assert.deepEqual(older("night", 20), ["auto", 0, 5])
  assert.deepEqual(older("sea", 20), ["sea", 20, 5])
  assert.equal(restore('{"wallpaper":"night","look":2}').wallpaper, "night")
  // The glass of the list of chats came later than the rest, once it is turned on for everybody.
  assert.equal(restore('{"glassSide":false,"look":2}').glassSide, true)
  assert.equal(restore('{"glassSide":false,"look":3}').glassSide, false)
  assert.equal(restore('{"solid":3}').solid, 40)
  assert.equal(restore('{"solid":400,"look":4}').solid, 100)
  assert.equal(restore('{"solid":88}').solid, 88)
  // One glass everywhere: whoever had almost closed it sees it once, and may close it again.
  assert.equal(restore('{"solid":99,"look":3}').solid, 76)
  assert.equal(restore('{"solid":99,"look":4}').solid, 99)
  assert.equal(restore('{"glass":false,"look":3}').glass, false)
  // The words became smaller for whoever had not chosen their size.
  assert.equal(restore('{"font":15,"look":4}').font, 13)
  assert.equal(restore('{"font":17,"look":4}').font, 17)
  assert.equal(restore('{"font":15,"look":5}').font, 15)
  const s = restore(
    JSON.stringify({
      theme: "light",
      font: "20",
      recent: [1],
      extra: 1,
      blur: 4,
    }),
  )
  assert.equal(s.theme, "light")
  assert.equal(s.blur, 4)
  assert.equal(s.font, defaults.font)
  assert.deepEqual(s.recent, [])
  assert.equal("extra" in s, false)
})

test("stacks of marks are trimmed, ordinary accents stay", () => {
  const messy = "п" + "\u0300\u0301\u0302\u0303\u0304\u0305"
  assert.equal(clean(messy), "п\u0300\u0301")
  assert.equal(clean("й café ё"), "й café ё")
})

test("a time is read the way people type it", () => {
  const said = ["19:03", "1903", "903", "9.30", "9", " 7:05 ", "24:00", "12:60", "", "abc", "12:3"]
  assert.deepEqual(said.map(readClock), ["19:03", "19:03", "09:03", "09:30", "09:00", "07:05", "", "", "", "", ""])
})
