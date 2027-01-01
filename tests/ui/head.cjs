const assert = require("node:assert/strict")
const { file, message } = require("./mock.cjs")

const scroller = "#timeline [data-virtuoso-scroller]"
// Bright and dark in turn, so that whatever is seen of them is seen at once.
const rows = Array.from({ length: 60 }, (_, i) =>
  message(2000 + i, "Запись " + "■ ".repeat(80), [], { date: 1766830000 + i * 400, out: i % 2 === 0, plain: false }),
)

// The largest difference between two pictures. A mask rounds, so one or two mean nothing.
const apart = (p, ...shots) =>
  p.evaluate(async (shots) => {
    const [a, b] = await Promise.all(shots.map(async (s) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: "image/png" }))
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d")
      g.drawImage(bmp, 0, 0)
      return g.getImageData(0, 0, bmp.width, bmp.height).data
    }))
    return a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0)
  }, shots.map((s) => s.toString("base64")))

module.exports = {
  async "head: nothing of the chat is seen between the two plates"(p) {
    for (const width of [1080, 620]) {
      await p.setViewportSize({ width, height: 740 })
      for (const glass of ["", null]) {
        await p.evaluate(({ rows, glass }) => {
          if (glass === null) delete document.documentElement.dataset.glass
          else document.documentElement.dataset.glass = glass
          chats[1] = rows
          bump()
        }, { rows, glass })
        await p.locator('[data-mid^="20"]').first().waitFor()
        await p.waitForTimeout(200)
        const clip = await p.evaluate(() => {
          const [a, b] = [".person", ".head-side:last-child"].map((s) => document.querySelector(".chat-head > " + s).getBoundingClientRect())
          return { x: Math.ceil(a.right) + 1, y: a.top + 2, width: Math.floor(b.left - a.right) - 2, height: a.height - 3 }
        })
        assert.ok(clip.width >= 4, JSON.stringify(clip))
        // The list keeps itself visible whatever is said around it.
        const show = (on) => p.evaluate(({ s, on }) => document.querySelector(s).style.setProperty("opacity", on ? "" : "0", "important"), { s: scroller, on })
        await p.mouse.move(500, 500)
        for (let i = 0; i < 4; i++) {
          await p.mouse.wheel(0, -137)
          await p.waitForTimeout(150)
          const seen = await p.screenshot({ clip })
          await show(false)
          const empty = await p.screenshot({ clip })
          await show(true)
          assert.ok((await apart(p, seen, empty)) < 3, `width ${width}, glass ${glass === ""}, step ${i}`)
        }
      }
    }
  },
  async "head: through the plates the messages are always seen, and they stand still while a chat changes"(p) {
    await p.setViewportSize({ width: 1080, height: 740 })
    await p.evaluate((rows) => {
      document.documentElement.removeAttribute("data-still")
      document.documentElement.dataset.glass = ""
      chats[1] = rows
      chats[2] = rows.map((m) => ({ ...m, id: m.id + 500 }))
      bump()
    }, rows)
    await p.locator('[data-mid^="20"]').first().waitFor()
    await p.waitForTimeout(400)
    // In rest: a bright message under the plate is seen in it from edge to edge.
    await p.addStyleTag({ content: ".bubble { background: #ffe14d !important }" })
    const clip = await p.evaluate(() => {
      const r = document.querySelector(".chat-head > .head-side:last-child").getBoundingClientRect()
      return { x: r.x + 6, y: r.y + 1, width: r.width - 12, height: 6 }
    })
    await p.mouse.move(500, 500)
    let most = 0
    for (let i = 0; i < 4; i++) {
      await p.mouse.wheel(0, -60)
      await p.waitForTimeout(250)
      const seen = await p.screenshot({ clip })
      await p.evaluate((s) => document.querySelector(s).style.setProperty("opacity", "0", "important"), scroller)
      most = Math.max(most, await apart(p, seen, await p.screenshot({ clip })))
      await p.evaluate((s) => document.querySelector(s).style.removeProperty("opacity"), scroller)
    }
    assert.ok(most > 10, "the upper edge of the plate shows " + most)
    await p.waitForTimeout(700)
    // The head goes before the messages do, and they went up by its height: first in the middle
    // of the chat, then at its end, where a taller list is scrolled by itself.
    for (const end of [false, true]) {
      if (end) {
        await p.evaluate(() => document.querySelectorAll(".dialog-row")[0].click())
        await p.waitForTimeout(900)
        await p.locator(scroller).evaluate((e) => (e.scrollTop = e.scrollHeight))
        await p.waitForTimeout(500)
        assert.ok(await p.locator(scroller).evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop < 2))
      }
      const seen = await p.evaluate(async () => {
        const at = (h) => [...h.querySelectorAll(".bubble")].map((e) => Math.round(e.getBoundingClientRect().top)).filter((y) => y > 100).slice(0, 3).join()
        const picture = (h) => getComputedStyle(h.querySelector(".scroll-area")).maskImage
        const old = document.querySelector("#timeline"), was = [at(old), picture(old)], during = []
        document.querySelectorAll(".dialog-row")[1].click()
        for (let i = 0; i < 40; i++) {
          await new Promise(requestAnimationFrame)
          // The chat before stays whole until the next one takes its place in one frame.
          const now = document.querySelector("#timeline")
          if (now === old) during.push([at(now), picture(now)])
        }
        return { was, during, changed: document.querySelector("#timeline") !== old, many: document.querySelectorAll(".conversation").length }
      })
      assert.ok(seen.changed, "the next chat has come")
      assert.equal(seen.many, 1)
      for (const now of seen.during) assert.deepEqual(now, seen.was, end ? "at the end" : "in the middle")
    }
  },
  async "head: the plates are found again when the buttons change"(p) {
    const off = () => p.evaluate(() => {
      const chat = document.querySelector(".conversation"), { left, top } = chat.getBoundingClientRect()
      const svg = decodeURIComponent(chat.style.getPropertyValue("--plates"))
      const all = [...svg.matchAll(/x='([\d.]+)' y='([\d.]+)' width='([\d.]+)' height='([\d.]+)'/g)].map((m) => m.slice(1).map(Number))
      return [".chat-head > .person", ".chat-head > .head-side:last-child"].map((s) => {
        const r = document.querySelector(s).getBoundingClientRect()
        const own = [r.left - left, r.top - top, r.width, r.height]
        return all.some((a) => a.every((v, i) => Math.abs(v - own[i]) <= 1)) ? 0 : 1
      })
    })
    // Sizes are told together with a frame, and on a busy computer it may come late.
    const drawn = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    assert.deepEqual(await off(), [0, 0])
    await p.evaluate(() => (document.querySelector(".head-side:last-child").style.paddingLeft = "60px"))
    await drawn()
    assert.deepEqual(await off(), [0, 0])
    await p.setViewportSize({ width: 640, height: 700 })
    await drawn()
    assert.deepEqual(await off(), [0, 0])
  },
  async "counters are as those of Telegram Desktop"(_, open) {
    const { page: p } = await open([message(1, "Привет")], {
      settings: { theme: "black" },
      dialogs: [
        { id: 1, title: "Открытый" },
        { id: 2, title: "Одно", unread: 1 },
        { id: 3, title: "Два знака", unread: 11 },
        { id: 4, title: "Тихий", unread: 14567, muted: true },
        { id: 5, title: "Отмечен", marked: true },
      ],
    })
    await p.locator(".dialog-row").nth(4).waitFor()
    await p.evaluate(() => document.fonts.ready)
    const seen = await p.locator(".dialog-row .last-words > em").evaluateAll((l) => l.map((e) => {
      const s = getComputedStyle(e), r = e.getBoundingClientRect(), row = e.closest(".dialog-row")
      const time = row.querySelector("time").getBoundingClientRect(), words = row.querySelector(".last-words span span").getBoundingClientRect()
      return { text: e.textContent, width: Math.round(r.width), height: r.height, color: s.backgroundColor, font: s.fontSize + " " + s.fontWeight, right: Math.round(time.right - r.right), line: Math.round(r.top - words.top) }
    }))
    // The colours belong to the theme, a muted one is grey.
    const like = { height: 19, font: "12px 600", right: 0, line: 0 }
    assert.deepEqual(seen, [
      { text: "1", width: 19, color: "rgb(58, 134, 214)", ...like },
      { text: "11", width: 24, color: "rgb(58, 134, 214)", ...like },
      { text: "14567", width: 45, color: "color(srgb 0.284549 0.284549 0.302745)", ...like },
      { text: "", width: 19, color: "rgba(0, 0, 0, 0)", ...like },
    ].map((x) => ({ text: x.text, width: x.width, height: x.height, color: x.color, font: x.font, right: x.right, line: x.line })))
    assert.ok(await p.evaluate(() => document.fonts.check('600 12px "Digits"', "0123456789+")))
  },
  async "a sticker keeps its size on a screen with another scale"(p) {
    const cdp = await p.context().newCDPSession(p)
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1080, height: 740, deviceScaleFactor: 1.25, mobile: false })
    await p.evaluate((a) => (chats[1].push({ ...blank, id: 2100, date: 1766990000, plain: false, text: "Стикер", attachment: a }), bump()), file("tgs", "sticker.tgs", { key: "good" }))
    const canvas = p.locator('[data-mid="2100"] .sticker-art canvas')
    await canvas.waitFor()
    assert.deepEqual(await canvas.evaluate((c) => [c.width, c.offsetWidth, c.offsetHeight, c.closest(".sticker-art").offsetWidth]), [238, 190, 190, 190])
  },
}
