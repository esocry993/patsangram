// Edits 16, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")
const rows = (first, n) => Array.from({ length: n }, (_, i) => message(first + i, "Запись " + (first + i), [], { out: false }))
const give = (p, list, chat = {}) => p.evaluate(([list, chat]) => {
  Object.assign(dialogs[0], chat)
  chats[1] = list
  bump()
}, [list, chat])
const moving = async (p) => {
  await p.evaluate(() => {
    const key = "potsangram.settings"
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), animations: true }))
  })
  await p.reload()
  await p.locator('[data-mid="9"]').waitFor({ timeout: 12000 })
  await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
  await p.waitForFunction(() => getComputedStyle(document.querySelector("#timeline .scroll-area")).opacity === "1")
}
// The departing chat loses its data-mid attributes. Look for the words on both lists,
// including the one on its way out, and skip the rows mounted outside the viewport.
const film = (button, selector = ".history .bubble") => button.evaluate(async (button, selector) => {
  const frame = () => [...document.querySelectorAll(selector)].flatMap((row) => {
    if (!row.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return []
    const box = row.getBoundingClientRect()
    const view = row.closest(".history, .dialog-list").getBoundingClientRect()
    const clip = row.closest("[data-virtuoso-scroller]").getBoundingClientRect()
    if (box.bottom <= Math.max(view.top, clip.top) || box.top >= Math.min(view.bottom, clip.bottom)) return []
    return [{ text: row.textContent, y: Math.round(box.top) }]
  })
  const frames = [frame()]
  button.click()
  for (const end = performance.now() + 850; performance.now() < end; ) {
    await new Promise(requestAnimationFrame)
    frames.push(frame())
  }
  return frames
}, selector)

module.exports = {
  async "edits17: another chat is there at once, as in Telegram Desktop"(p) {
    await moving(p)
    await give(p, [message(11, "Прежний чат")])
    await p.evaluate((list) => {
      chats[2] = list
      // The bar under the head belongs to its chat too.
      window.pinned = true
    }, [message(21, "Следующий чат")])
    await p.locator('[data-mid="11"]').waitFor()
    const look = (name) => p.locator(".dialog-row", { hasText: name }).evaluate(async (button) => {
      const frame = () => {
        const words = [...document.querySelectorAll(".conversation:not([data-coming]) .history .bubble")].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => e.textContent.match(/Прежний чат|Следующий чат/)?.[0])
        // How much of the list is seen, with everything it lies in.
        const list = [...document.querySelectorAll(".conversation:not([data-coming]) .history")].map((h) => {
          let k = 1
          for (let e = h.querySelector("[data-virtuoso-scroller]"); e && e !== document.body; e = e.parentElement) k *= getComputedStyle(e).opacity
          return k
        })
        const moves = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest(".conversation:not([data-coming]), .dialog-row")).map((a) => a.effect.target.outerHTML.slice(0, 90) + " in " + a.effect.target.parentElement.className + "/" + (a.animationName ?? a.transitionProperty ?? "js"))
        const row = [...document.querySelectorAll('.dialog-row[aria-current="true"]')].map((e) => e.querySelector(".with-badge, b").textContent.trim()).join()
        return { row, words, head: [...document.querySelectorAll(".conversation:not([data-coming]) .chat-head")].filter((e) => e.checkVisibility({ opacityProperty: true })).map((e) => e.querySelector(".detail b").textContent).join(), seen: Math.max(...list), moves }
      }
      const frames = [frame()]
      button.click()
      for (const end = performance.now() + 700; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        frames.push(frame())
      }
      return frames
    })
    for (const [name, old, next] of [["Иван", "Прежний чат", "Следующий чат"], ["Тест", "Следующий чат", "Прежний чат"], ["Иван", "Прежний чат", "Следующий чат"]]) {
      const frames = await look(name)
      assert.deepEqual(frames[0].words, [old])
      assert.deepEqual(frames.at(-1).words, [next])
      // Never both, never an empty or a half transparent one, and nothing slides or fades.
      const wrong = frames.filter((f) => f.words.length !== 1 || f.seen !== 1)
      assert.deepEqual(wrong.slice(0, 3), [], name + " " + wrong.length)
      const moves = [...new Set(frames.flatMap((f) => f.moves))]
      assert.deepEqual(moves, [], name)
      const head = frames.findIndex((f) => f.head !== frames[0].head), words = frames.findIndex((f) => f.words[0] === next)
      assert.equal(words, head, "the messages and the name of the chat change in different frames")
      assert.equal(frames.findIndex((f) => f.row !== frames[0].row), words, "the row of the chat changes in another frame: " + [...new Set(frames.map((f) => f.row))])
      assert.equal(frames.filter((f) => f.head.includes(",") || !f.head).length, 0, "two names or none")
    }
  },
  async "edits16: the heart disappears after a new reaction on an already seen message"(p) {
    await give(p, [message(31, "Встречаемся здесь")])
    // The mock records seen in invoked, but leaves it out of calls.
    const seen = (n) => p.waitForFunction((n) => invoked.filter(([cmd, o]) =>
      cmd === "messaging" && o.command.kind === "seen" && o.command.chat === 1 && o.command.ids.includes(31)).length >= n, n)
    await seen(1)
    await p.evaluate(() => {
      chats[1][0].reactions = [{ emoji: "❤️", count: 1, chosen: false, paid: false, custom: null }]
      dialogs[0].hearts = 1
      bump()
    })
    const heart = p.getByLabel("К новой реакции")
    await heart.getByText("1", { exact: true }).waitFor()
    await seen(2)
    // Telegram acknowledges the second receipt.
    await p.evaluate(() => (dialogs[0].hearts = 0, bump()))
    await heart.waitFor({ state: "detached" })
  },
  async "edits16: a reply to a photo shows a thumbnail of that photo"(p) {
    const photo = file("photo", "photo1.jpg", { width: 1280, height: 860 })
    await give(p, [message(41, "Фото", [], { plain: false, caption: "", attachment: photo }), message(42, "Красиво", [], { reply: 41 })])
    const img = p.locator('[data-mid="42"] .quoted img')
    await img.evaluate((e) => e.decode())
    assert.ok((await img.getAttribute("src")).endsWith(photo.key))
    const { width, height } = await img.boundingBox()
    assert.ok(width >= 20 && width <= 48 && height === width, [width, height].join())
  },
  async "edits16: a sticker has no background and no name, and a text name stays inside the bubble"(p) {
    await give(p, [
      message(51, "Стикер", [], { plain: false, caption: "", attachment: file("sticker", "ava1.png"), out: false, sender: "Аня", from: 11 }),
      message(52, "Привет", [], { out: false, sender: "Вера", from: 12 }),
    ], { kind: "group" })
    await p.locator('[data-mid="51"] .sticker-art').waitFor()
    const clear = (el) => getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)" && getComputedStyle(el).backgroundImage === "none"
    const sticker = p.locator('[data-mid="51"]')
    assert.ok(await sticker.evaluate(clear))
    assert.equal(await sticker.locator(".name").count(), 0)
    assert.equal(await sticker.locator(".author .avatar").count(), 1)
    const words = p.locator('[data-mid="52"]')
    assert.ok(!await words.evaluate(clear))
    const b = await words.boundingBox()
    const n = await words.locator(".name").boundingBox()
    assert.ok(n.x >= b.x && n.y >= b.y && n.x + n.width <= b.x + b.width && n.y + n.height <= b.y + b.height)
  },
  async "edits16: one emoji follows the large emoji setting"(p) {
    await give(p, [message(81, "🙂", [], { attachment: file("tgs", "x", { key: "good" }) })])
    const bubble = p.locator('[data-mid="81"]')
    assert.ok((await bubble.locator("canvas").boundingBox()).height > 64)
    await p.getByLabel("Меню").click()
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
    await p.getByRole("tab", { name: "Сообщения" }).click()
    await p.getByRole("switch", { name: "Большие эмодзи с движением" }).uncheck()
    await p.getByLabel("Закрыть").last().click()
    await bubble.getByText("🙂").waitFor()
    assert.equal(await bubble.locator("canvas").count(), 0)
    assert.ok((await bubble.boundingBox()).height < 60)
  },
  async "edits16: a channel opens at its first unread post"(p) {
    await p.evaluate((list) => {
      Object.assign(dialogs[1], { kind: "channel", channel: true, write: false, seen: 120, unread: 60 })
      chats[2] = list
      bump()
    }, rows(101, 80))
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    const first = p.locator('#timeline .scroll-area.shown .entry:has(.unread-line) [data-mid="121"]')
    await first.waitFor()
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const top = await p.locator(".chat-head").boundingBox()
    const gap = (await first.boundingBox()).y - top.y - top.height
    assert.ok(gap >= 0 && gap < 100, "first unread below header: " + gap)
  },
  async "edits16: older pages that come while a chat opens do not move the place of reading"(p) {
    // What is kept ends far below what comes from Telegram a moment later.
    for (const [wait, unread] of [[0, 3], [40, 3], [120, 30], [400, 30]]) {
      await p.evaluate(([part, unread]) => {
        Object.assign(dialogs[1], { kind: "group", write: true, seen: 180 - unread, unread })
        chats[2] = part
        bump()
      }, [rows(141, 40), unread])
      await p.evaluate(([list, wait]) => {
        const row = [...document.querySelectorAll(".dialog-row")].find((e) => e.textContent.includes("Иван"))
        row.click()
        setTimeout(() => ((chats[2] = list), bump()), wait)
      }, [rows(61, 120), wait])
      await p.waitForTimeout(1500)
      const seen = await p.evaluate(() => {
        const line = document.querySelector("#timeline .scroll-area.shown .unread-line")
        const list = line?.closest("[data-virtuoso-scroller]")
        const box = list?.getBoundingClientRect()
        const at = line?.getBoundingClientRect()
        return line && { id: Number(line.closest(".entry").querySelector("[data-mid]").dataset.mid), inside: at.top >= box.top && at.bottom <= box.bottom, end: list.scrollHeight - list.clientHeight - list.scrollTop }
      })
      assert.ok(seen?.inside && seen.id === 181 - unread, JSON.stringify([wait, unread, seen]))
      if (unread < 5) assert.ok(seen.end < 2, "the last ones are not seen: " + seen.end)
      await p.locator(".dialog-row", { hasText: "Тест" }).click()
      await p.waitForTimeout(300)
    }
  },
  async "edits16: the down arrow reaches the unloaded last message without blank frames"(p) {
    await moving(p)
    await p.evaluate(([part, last]) => {
      chats[1] = part
      window.ahead = [last]
      Object.assign(state, { anchor: 220, newer: true })
      bump()
    }, [rows(201, 80), rows(901, 60)])
    await p.locator('.entry.matched [data-mid="220"]').waitFor()
    await p.locator(".history.past").waitFor({ state: "detached" })
    const frames = await film(p.getByTitle("К последнему сообщению"))
    assert.ok(frames[0].some((r) => r.text.includes("Запись 220")))
    assert.match(frames.at(-1).at(-1).text, /Запись 960/)
    assert.equal(frames.filter((f) => !f.length).length, 0)
    const end = frames.flat().filter((r) => r.text.includes("Запись 960"))
    assert.ok(new Set(end.map((r) => r.y)).size > 1, "last message appeared instantly")
    await p.getByTitle("К последнему сообщению").waitFor({ state: "detached" })
  },
  async "edits16: leaving the archive keeps the first chat at the same height"(p) {
    await moving(p)
    await p.evaluate(() => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Старое", archived: true })
      bump()
    })
    const line = p.locator(".archive-head")
    await line.waitFor()
    const first = p.locator(".dialog-row").first()
    const y = Math.round((await first.boundingBox()).y)
    await line.click()
    await p.locator(".dialog-row", { hasText: "Старое" }).waitFor()
    await p.locator(".turned").waitFor({ state: "detached" })
    const frames = await film(line, ".dialog-row")
    assert.match(frames[0][0].text, /Старое/)
    assert.match(frames.at(-1)[0].text, /Тест/)
    const tops = frames.flat().filter((r) => /Старое|Тест/.test(r.text)).map((r) => r.y)
    assert.ok(tops.every((t) => Math.abs(t - y) <= 1), [y, ...new Set(tops)].join())
  },
}
