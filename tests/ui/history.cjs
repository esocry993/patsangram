const assert = require("node:assert/strict")
const { file, message } = require("./mock.cjs")

const words = "Прогулка по набережной, встреча у моста, потом чай с пирогом. "
// Rows of very different heights: nothing about them can be guessed.
const long = (count, first = 1000) =>
  Array.from({ length: count }, (_, i) => {
    const id = first + i
    const photo = i % 7 === 3 || i % 11 < 3
    return message(id, "Запись " + id + ". " + words.repeat((i * 7) % 9), [], {
      date: 1766830000 + i * 400,
      out: i % 5 === 0,
      plain: !photo,
      album: i % 11 < 3 ? "a" + (i - (i % 11)) : "",
      caption: photo && i % 7 === 3 ? words.repeat(i % 4) : null,
      attachment: photo
        ? file("photo", "photo1.jpg", { width: [1280, 420, 751][i % 3], height: [713, 890, 521][i % 3] })
        : null,
    })
  })
const scroller = "#timeline [data-virtuoso-scroller]"
// What stands at the upper edge in every frame, and how far the end is. It is looked at as the
// last thing before the frame is painted: until then rows are measured and the list is put in
// its place, and right after it the wheel moves the list already for the next frame.
const watch = (p) =>
  p.evaluate((selector) => {
    window.trace = []
    let n = 0
    const probe = document.createElement("div")
    probe.style.cssText = "position:fixed;top:0;visibility:hidden"
    document.body.append(probe)
    const look = new ResizeObserver(() => {
      const s = document.querySelector(selector)
      if (!s) return
      const top = s.getBoundingClientRect().top + 60
      let id = 0
      for (const m of s.querySelectorAll("[data-mid]")) {
        const r = m.getBoundingClientRect()
        if (r.bottom > top) {
          id = Number(m.dataset.mid)
          break
        }
      }
      window.trace[n] = { id, gap: s.scrollHeight - s.clientHeight - s.scrollTop, rows: chats[1].length }
    })
    look.observe(probe)
    look.observe(document.querySelector(selector + ' [data-testid="virtuoso-item-list"]'))
    const frame = () => {
      probe.style.width = 1 + (++n % 2) + "px"
      window.tracing = requestAnimationFrame(frame)
    }
    frame()
  }, scroller)
const told = (p) => p.evaluate(() => (cancelAnimationFrame(window.tracing), window.trace.filter(Boolean)))
// A jump towards the end of the chat, in messages, larger than an album.
const thrown = (trace) => {
  const back = []
  for (let i = 1; i < trace.length; i++)
    if (trace[i].id && trace[i - 1].id && trace[i].id > trace[i - 1].id + 4) back.push([i, trace[i - 1], trace[i]])
  return back
}
async function begin(open, { rows, shown, page = 50, lag = 150, more = {} }) {
  const { page: p, errors } = await open([message(9, "Последний")], { settings: { animations: true }, args: ["--enable-smooth-scrolling"], ...more })
  await p.locator('[data-mid="9"]').waitFor({ timeout: 12000 })
  await p.evaluate(
    ({ rows, shown, page, lag }) => {
      window.lag = lag
      window.behind = []
      for (let at = rows.length - shown; at > 0; at -= page) window.behind.unshift(rows.slice(Math.max(0, at - page), at))
      chats[1] = rows.slice(-shown)
      bump()
    },
    { rows, shown, page, lag },
  )
  await p.locator(`[data-mid="${rows.at(-1).id}"]`).first().waitFor()
  await p.waitForTimeout(500)
  const box = await p.locator(scroller).boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  return { p, errors }
}

module.exports = {
  async "history: fast scrolling up never throws back while pages and new messages come"(_, open) {
    const rows = long(900)
    const { p, errors } = await begin(open, { rows, shown: 50 })
    await watch(p)
    await p.evaluate(() => {
      // Somebody writes all the time, reactions and photos come too.
      let id = 5000
      window.writing = setInterval(() => {
        chats[1].push({ ...blank, id: id++, out: false, text: "Свежее сообщение " + id })
        const m = chats[1][chats[1].length - 12]
        m.reactions = [{ emoji: "❤", count: id % 5 + 1, chosen: false }]
        bump()
      }, 170)
    })
    for (let i = 0; i < 90; i++) {
      await p.mouse.wheel(0, -900)
      await p.waitForTimeout(i % 10 === 9 ? 260 : 35)
    }
    await p.waitForTimeout(700)
    await p.evaluate(() => clearInterval(window.writing))
    const trace = await told(p)
    assert.deepEqual(thrown(trace).slice(0, 3), [])
    const last = trace.at(-1)
    assert.ok(last.gap > 20000, JSON.stringify(last))
    assert.deepEqual(errors, [])
  },
  async "history: a new message leaves the place where the chat is read"(_, open) {
    const rows = long(300)
    const { p, errors } = await begin(open, { rows, shown: 120 })
    for (const by of [-60, -400, -2500]) {
      await p.mouse.wheel(0, by)
      await p.waitForTimeout(700)
      const place = () =>
        p.locator(scroller).evaluate((s) => {
          const line = s.getBoundingClientRect().top + 200
          const m = [...s.querySelectorAll("[data-mid]")].find((m) => m.getBoundingClientRect().bottom > line)
          return { id: m.dataset.mid, top: Math.round(m.getBoundingClientRect().top) }
        })
      const was = await place()
      // From somebody, from the user on another device, and a photo.
      for (const kind of ["in", "out", "photo"]) {
        await p.evaluate((kind) => {
          const id = Math.max(...chats[1].map((m) => m.id)) + 1
          chats[1].push({ ...blank, id, out: kind === "out", plain: kind !== "photo", text: "Пришло " + id, attachment: kind === "photo" ? structuredClone(chats[1].find((m) => m.attachment).attachment) : null })
          bump()
        }, kind)
        await p.waitForTimeout(500)
        const now = await place()
        assert.ok(now.id === was.id && Math.abs(now.top - was.top) < 2, kind + by + JSON.stringify([was, now]))
      }
    }
    // At the end the list follows what comes.
    await p.locator(".jump").click()
    await p.waitForTimeout(900)
    await p.evaluate(() => {
      chats[1].push({ ...blank, id: 9000, out: false, text: "Последнее " + "слово ".repeat(60) })
      bump()
    })
    await p.waitForTimeout(700)
    assert.ok((await p.locator(scroller).evaluate((s) => s.scrollHeight - s.clientHeight - s.scrollTop)) < 2)
    assert.deepEqual(errors, [])
  },
  async "history: rows that leave above do not move what is read"(_, open) {
    const rows = long(200)
    const { p, errors } = await begin(open, { rows, shown: 200 })
    await p.mouse.wheel(0, -3000)
    // The wheel goes on by itself for a while, on a busy machine for longer.
    await p.waitForTimeout(500)
    await p.locator(scroller).evaluate(async (s) => {
      for (let still = 0, last = NaN; still < 20; ) {
        await new Promise(requestAnimationFrame)
        still = s.scrollTop === last ? still + 1 : 0
        last = s.scrollTop
      }
    })
    const place = () =>
      p.locator(scroller).evaluate((s) => {
        const m = [...s.querySelectorAll("[data-mid]")].find((m) => m.getBoundingClientRect().top > s.getBoundingClientRect().top + 100)
        return { id: m.dataset.mid, top: Math.round(m.getBoundingClientRect().top) }
      })
    const was = await place()
    await p.evaluate(() => {
      chats[1].splice(0, 40)
      bump()
    })
    await p.waitForTimeout(500)
    const now = await place()
    assert.ok(now.id === was.id && Math.abs(now.top - was.top) < 2, JSON.stringify([was, now]))
    assert.deepEqual(errors, [])
  },
  async "history: older pages come before the upper edge is reached"(_, open) {
    const rows = long(700)
    const { p, errors } = await begin(open, { rows, shown: 50, lag: 250 })
    // Calm reading, about a screen in a second: the edge is never seen.
    await p.evaluate((selector) => {
      window.edge = 0
      const look = () => {
        const s = document.querySelector(selector)
        if (s && s.scrollTop < 40 && window.behind.length) window.edge++
        requestAnimationFrame(look)
      }
      look()
    }, scroller)
    for (let i = 0; i < 60; i++) {
      await p.mouse.wheel(0, -240)
      await p.waitForTimeout(120)
    }
    assert.equal(await p.evaluate(() => window.edge), 0)
    assert.deepEqual(errors, [])
  },
}
