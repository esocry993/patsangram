import test from "node:test"
import assert from "node:assert/strict"
import { base, compose, people } from "../src/rules.ts"
import { clock, span, toIntervals, toWeek, overlap, openNow } from "../src/hours.ts"
import { dress, page, pageName } from "../src/history.ts"

const rule = (name, more) => ({
  "@type": "userPrivacySettingRule" + name,
  ...more,
})

test("a privacy rule is read and written without losing other exceptions", () => {
  const old = [
    rule("RestrictUsers", { user_ids: [5] }),
    rule("AllowUsers", { user_ids: [1, 2] }),
    rule("AllowChatMembers", { chat_ids: [-9] }),
    rule("AllowContacts"),
  ]
  assert.equal(base(old), "contacts")
  assert.deepEqual(people(old, true), [1, 2])
  assert.deepEqual(people(old, false), [5])
  // Nothing was changed: nothing changes for Telegram either.
  assert.deepEqual(compose(old, "contacts", [1, 2], [5]), old)
  assert.deepEqual(compose(old, "nobody", [1], []), [
    rule("AllowUsers", { user_ids: [1] }),
    rule("AllowChatMembers", { chat_ids: [-9] }),
    rule("RestrictAll"),
  ])
  // Without any rule Telegram shows it to nobody.
  assert.equal(base([]), "nobody")
  assert.equal(base([rule("AllowAll")]), "all")
})

test("opening hours survive the way to Telegram and back", () => {
  const week = [
    [span("09:00", "12:00"), span("13:00", "18:00")],
    [],
    [{ from: 0, to: 1440 }],
    [span("20:00", "02:00")],
    [],
    [],
    [span("10:00", "11:00"), span("22:00", "02:00")],
  ]
  assert.deepEqual(toWeek(toIntervals(week)), week)
  const whole = toWeek([{ start_minute: 0, end_minute: 7 * 1440 }])
  assert.ok(whole.every(([d]) => d.from === 0 && d.to === 1440))
  assert.equal(overlap(week), false)
  assert.equal(openNow(toIntervals(week), new Date("2026-01-05T08:30Z"), "Europe/Zurich"), true)
  assert.equal(openNow(toIntervals(week), new Date(2026, 0, 5, 1)), true)
  assert.equal(openNow(toIntervals(week), new Date(2026, 0, 5, 2)), false)
  assert.equal(openNow(toIntervals(week), new Date(2026, 0, 5, 12, 15)), false)
  week[0].unshift(span("01:00", "03:00"))
  assert.equal(overlap(week), true)
  assert.equal(clock(1560), "02:00")
  assert.deepEqual(span("20:00", "02:00"), { from: 1200, to: 1560 })
  assert.deepEqual(span("09:00", "18:00"), { from: 540, to: 1080 })
})

const style = (offset, length, name, more) => ({
  offset,
  length,
  type: { "@type": "textEntityType" + name, ...more },
})
test("the saved history shows text as text", () => {
  assert.equal(
    dress("<b>1</b> & 2\n3", []),
    "&lt;b&gt;1&lt;/b&gt; &amp; 2<br>3",
  )
  assert.equal(
    dress("абвг", [style(0, 3, "Bold"), style(1, 3, "Italic")]),
    "<b>а</b><i><b>бв</b></i><i>г</i>",
  )
  const link = (url) => dress("тут", [style(0, 3, "TextUrl", { url })])
  assert.match(link('https://a.b/?q="'), /href="https:\/\/a\.b\/\?q=&quot;"/)
  // A link that would run something in the browser stays plain text.
  assert.equal(link("javascript:alert(1)"), "тут")
})

test("the saved history has days, files and links between the pages", () => {
  const message = (id, more) => ({
    id,
    date: 1766800000 + id * 86400,
    text: "Привет",
    caption: null,
    plain: true,
    entities: [],
    sender: "<Аня>",
    out: false,
    service: false,
    attachment: null,
    ...more,
  })
  const photo = message(2, {
    plain: false,
    text: "Фото",
    caption: "Подпись",
    attachment: { kind: "photo", name: "a.jpg" },
  })
  const lost = message(3, {
    plain: false,
    text: "Голосовое сообщение",
    attachment: { kind: "voice", name: "v.ogg" },
  })
  const html = page(
    "Чат <1>",
    [message(1), photo, lost],
    new Map([[2, "2 a#.jpg"]]),
    1,
    3,
  )
  assert.equal(html.match(/class="day"/g).length, 3)
  assert.match(html, /<title>Чат &lt;1&gt;<\/title>/)
  assert.match(html, /<b>&lt;Аня&gt;<\/b>Привет/)
  assert.match(html, /<img src="files\/2%20a%23\.jpg" alt=""><\/a>Подпись/)
  assert.match(html, /<i>Голосовое сообщение<\/i>/)
  assert.match(html, /href="messages\.html".*href="messages3\.html"/)
  assert.doesNotMatch(html, /<script/)
  assert.equal(pageName(1), "messages2.html")
})
