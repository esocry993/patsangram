// Edits 19, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message } = require("./mock.cjs")
const rows = (first, n) => Array.from({ length: n }, (_, i) => message(first + i, "Запись " + (first + i), [], { out: false }))
const moving = (p) => p.evaluate(() => document.documentElement.removeAttribute("data-still"))
const kinds = (p, from = 0) => p.evaluate((from) => window.invoked.slice(from).filter(([c]) => c === "messaging").map(([, o]) => o.command.kind + (o.command.chat ? " " + o.command.chat : "")), from)
const list = "#timeline [data-virtuoso-scroller]"
// Two long chats, and the first one is scrolled up with some words in its field.
async function two(p, unread = 0) {
  await moving(p)
  await p.evaluate(([a, b, unread]) => {
    chats[1] = a
    chats[2] = b
    Object.assign(dialogs.find((d) => d.id === 2), { unread, seen: unread ? 260 - unread : 0 })
    bump()
  }, [rows(101, 60), rows(201, 60), unread])
  await p.locator('#timeline [data-mid="160"]').waitFor()
  await p.waitForTimeout(400)
}
const press = async (p, title) => {
  const box = await p.locator(".dialog-row", { hasText: title }).boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  return box
}
module.exports = {
  async "edits19: a press makes the next chat ready, and the click shows it in one frame"(p) {
    await two(p, 3)
    const before = await p.evaluate(() => window.invoked.length)
    await press(p, "Иван")
    await p.waitForFunction(() => document.querySelector("[data-coming] [data-mid]"))
    await p.waitForTimeout(150)
    // It is still the chat before for the eyes, for the list and for the read marks.
    assert.match(await p.locator(".conversation:not([data-coming]) .chat-head").innerText(), /Тест/)
    assert.match(await p.locator('.dialog-row[aria-current="true"]').innerText(), /Тест/)
    assert.equal(await p.locator("#timeline").count(), 1)
    assert.ok(await p.locator('#timeline [data-mid="160"]').count())
    assert.deepEqual((await kinds(p, before)).filter((k) => /^(seen|touch|open)/.test(k)), ["touch 2"])
    const frames = await p.evaluate(() => {
      const look = () => {
        const seen = [...document.querySelectorAll(".conversation")].filter((e) => getComputedStyle(e).opacity === "1")
        // Nothing of it is half transparent or still on its way.
        let k = 1
        for (let e = seen[0].querySelector("[data-virtuoso-scroller]"); e && e !== document.body; e = e.parentElement) k *= getComputedStyle(e).opacity
        const going = document.getAnimations().filter((a) => a.playState === "running" && a.timeline === document.timeline && a.effect?.target && seen[0].contains(a.effect.target)).length
        if (k !== 1 || going) return "half " + k + " " + going
        return [seen.length, seen[0].querySelector(".chat-head").innerText.split("\n").find((t) => /Тест|Иван/.test(t)), !!seen[0].querySelector('[data-mid="260"]'), document.querySelector('.dialog-row[aria-current="true"]')?.innerText.match(/Тест|Иван/)?.[0]].join()
      }
      window.frames = [look()]
      window.addEventListener("click", () => {
        // React hears the click after this one.
        setTimeout(() => {
          frames.push(look())
          const go = () => (frames.push(look()), frames.length < 12 && requestAnimationFrame(go))
          requestAnimationFrame(go)
        })
      }, { capture: true, once: true })
    })
    await p.mouse.up()
    await p.waitForFunction(() => window.frames.length >= 12)
    const all = await p.evaluate(() => window.frames)
    assert.deepEqual([...new Set(all)], ["1,Тест,false,Тест", "1,Иван,true,Иван"], JSON.stringify(all))
    assert.equal(all[1], "1,Иван,true,Иван", "not at once")
    await p.waitForFunction(() => window.invoked.some(([c, o]) => c === "messaging" && o.command.kind === "seen" && o.command.chat === 2))
    const sent = await kinds(p, before)
    assert.ok(sent.indexOf("settle") >= 0 && sent.indexOf("settle") < sent.indexOf("seen 2"), sent.join())
    assert.ok(!sent.includes("open 2"))
    assert.equal(await p.locator(".conversation").count(), 1)
  },
  async "edits19: a press that was not a click gives the chat back as it was"(p) {
    await two(p, 3)
    await p.locator(list).evaluate((e) => (e.scrollTop = e.scrollHeight / 2))
    await p.waitForTimeout(300)
    const field = p.locator("#timeline").locator("xpath=..").locator(".composer textarea")
    await field.fill("Недописанное")
    const mark = () => p.evaluate((list) => {
      const e = document.querySelector(list)
      const was = e.own === 1
      e.own = 1
      return [Math.round(e.scrollTop), document.querySelector(".conversation:not([data-coming]) .composer textarea").value, was, document.activeElement.tagName]
    }, list)
    const [top, words] = await mark()
    // Held until the preview, and then carried away from the row.
    for (const way of ["hold", "drag"]) {
      const before = await p.evaluate(() => window.invoked.length)
      const box = await press(p, "Иван")
      await p.waitForFunction(() => document.querySelector("[data-coming]"))
      if (way === "hold") await p.locator(".peek-list").first().waitFor()
      else await p.mouse.move(box.x + box.width + 300, box.y + 200, { steps: 4 })
      await p.mouse.up()
      await p.locator("[data-coming]").waitFor({ state: "detached" })
      if (way === "hold") {
        await p.keyboard.press("Escape")
        await p.locator(".peek-list").first().waitFor({ state: "detached" })
      }
      await p.waitForTimeout(200)
      const now = await mark()
      assert.deepEqual(now.slice(0, 3), [top, words, true], way)
      assert.match(await p.locator(".chat-head").innerText(), /Тест/)
      const sent = (await kinds(p, before)).filter((k) => /^(seen 2|touch|open|release|settle)/.test(k))
      assert.deepEqual(sent, ["touch 2", "release"], way)
    }
    // And after that an ordinary click works.
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: "Иван" }).waitFor()
    await p.locator(".dialog-row", { hasText: "Тест" }).click()
    await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: "Тест" }).waitFor()
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "Недописанное")
  },
  async "edits19: chats that are pressed one after another end at the last one"(p) {
    await two(p)
    const names = ["Иван", "Тест", "Избранное", "Иван", "Тест", "Иван", "Избранное"]
    await p.evaluate((names) => {
      const at = (name) => [...document.querySelectorAll(".dialog-row")].find((e) => e.textContent.includes(name))
      const tell = (e, type) => e.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerType: "mouse", pointerId: 1 }))
      names.forEach((name, i) => setTimeout(() => {
        const e = at(name)
        tell(e, "pointerdown")
        setTimeout(() => (tell(e, "pointerup"), e.click()), 12)
      }, i * 30))
    }, names)
    await p.waitForTimeout(900)
    assert.equal(await p.locator(".conversation").count(), 1)
    assert.match(await p.locator(".chat-head").innerText(), /Избранное/)
    assert.match(await p.locator('.dialog-row[aria-current="true"]').innerText(), /Избранное/)
    assert.equal(await p.evaluate(() => state.active), await p.evaluate(() => dialogs.find((d) => d.title === "Избранное").id))
  },
  async "edits19: the archive tells how many chats have news"(p) {
    const line = p.locator(".archive-head em")
    await p.evaluate(() => {
      const one = (id, more) => ({ ...dialogs[1], id, peer: id, title: "Старый " + id, archived: true, unread: 0, ...more })
      dialogs.push(one(30, { unread: 23 }), one(31, { unread: 4, muted: true }), one(32, { marked: true }), one(33))
      bump()
    })
    await line.waitFor()
    assert.equal(await line.innerText(), "3")
    // Telegram knows also about those that are not loaded yet.
    await p.evaluate(() => ((state.waits = 11), bump()))
    await p.waitForFunction(() => document.querySelector(".archive-head em")?.textContent === "11")
    await p.evaluate(() => ((state.waits = 0), bump()))
    await line.waitFor({ state: "detached" })
  },
  async "edits19: a reaction is put beside the message, without a menu"(p) {
    await moving(p)
    await p.evaluate((list) => {
      chats[1] = list
      window.reactions = { any: false, list: ["👍", "❤️", "🔥", "😂", "😮", "😢", "👎", "🎉", "🤔", "🤯"].map((emoji) => ({ emoji, custom: null })) }
      bump()
    }, [...rows(101, 12), ...[1, 2].map((i) => message(112 + i, "Своё " + "длинное слово ".repeat(i === 1 ? 40 : 1), [], { out: true }))])
    await p.locator('#timeline [data-mid="114"]').waitFor()
    await p.waitForTimeout(300)
    const pill = p.locator(".quick-moods:not(.leaving)")
    const box = (q) => p.locator(q).boundingBox()
    for (const id of [112, 114, 113]) {
      const own = await box(`.bubble[data-mid="${id}"]`)
      await p.mouse.move(own.x + own.width / 2, own.y + Math.min(20, own.height / 2), { steps: 3 })
      await p.waitForFunction((x) => Math.abs(document.querySelector(".quick-moods:not(.leaving)")?.getBoundingClientRect().left - x) < 90, id === 112 ? own.x + own.width : own.x)
      await p.waitForTimeout(250)
      const now = await pill.boundingBox(), reply = await box(`.bubble[data-mid="${id}"] .quick-reply`), view = await box("#timeline")
      const where = JSON.stringify({ id, own, now, reply })
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/mood-" + id + ".png", clip: { x: 360, y: 400, width: 720, height: 290 } })
      assert.ok(id === 112 ? now.x >= own.x + own.width : now.x + now.width <= own.x, where)
      assert.ok(now.x >= view.x && now.x + now.width <= view.x + view.width, where)
      // It lies neither on the button of the answer nor beyond the message.
      assert.ok(now.x + now.width <= reply.x + 1 || now.x + 1 >= reply.x + reply.width || now.y + now.height <= reply.y + 1, where)
      assert.ok(now.y + now.height <= own.y + own.height + 1, where)
      assert.deepEqual([Math.round(now.width), Math.round(now.height)], [30, 30], where)
    }
    // Under the pointer it grows up from its lower end, and the wheel brings the others.
    const small = await pill.boundingBox()
    await p.mouse.move(small.x + 15, small.y + 15, { steps: 3 })
    await p.waitForFunction(() => document.querySelector(".quick-moods[data-open]")?.offsetHeight > 180)
    const big = await pill.boundingBox()
    assert.ok(Math.abs(big.y + big.height - small.y - small.height) <= 1, JSON.stringify([small, big]))
    assert.ok(Math.abs(big.x + big.width / 2 - small.x - 15) <= 1)
    const seen = () => p.evaluate(() => {
      const r = document.querySelector(".quick-moods:not(.leaving)").getBoundingClientRect()
      return [...document.querySelectorAll(".quick-moods:not(.leaving) button")].filter((b) => { const q = b.getBoundingClientRect(); return q.top >= r.top - 1 && q.bottom <= r.bottom + 1 }).map((b) => b.ariaLabel.split(" ")[1]).reverse()
    })
    assert.deepEqual(await seen(), ["❤️", "👍", "🔥", "😂", "😮"])
    await p.mouse.wheel(0, -400)
    await p.waitForTimeout(400)
    assert.deepEqual(await seen(), ["😢", "👎", "🎉", "🤔", "🤯"])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/moods.png" })
    await pill.getByLabel("Реакция 🎉").click()
    await p.waitForFunction(() => window.calls.some((c) => c.action?.kind === "react"))
    const last = await p.evaluate(() => window.calls.findLast((c) => c.action?.kind === "react"))
    assert.deepEqual([last.id, last.action], [113, { kind: "react", emoji: "🎉", custom: null, remove: false }])
    await p.locator(".quick-moods").waitFor({ state: "detached" })
  },
  async "edits19: the button of reactions keeps away from what it is not for"(p) {
    await moving(p)
    await p.evaluate((list) => {
      chats[1] = list
      bump()
    }, [...rows(101, 30), message(131, "Удалённое", [], { out: false, deleted: 1766000000 }), message(132, "Уходит", [], { out: true, state: "pending" }), ...rows(133, 2)])
    await p.locator('#timeline [data-mid="134"]').waitFor()
    await p.waitForTimeout(300)
    const pill = p.locator(".quick-moods:not(.leaving)")
    const over = async (id) => {
      const own = await p.locator(`.bubble[data-mid="${id}"]`).boundingBox()
      await p.mouse.move(own.x + 20, own.y + own.height / 2, { steps: 2 })
      await p.waitForTimeout(350)
      return own
    }
    await over(134)
    assert.equal(await pill.count(), 1)
    for (const id of [131, 132]) assert.deepEqual([id, (await over(id), await pill.count())], [id, 0])
    // While a text is selected, while the list moves and under a menu it is away.
    const own = await over(133)
    assert.equal(await pill.count(), 1)
    await p.mouse.down()
    await p.mouse.move(own.x + 60, own.y + own.height / 2, { steps: 3 })
    assert.equal(await pill.count(), 0)
    await p.mouse.up()
    await over(133)
    await p.mouse.wheel(0, -300)
    await p.waitForTimeout(60)
    assert.equal(await pill.count(), 0)
    await p.waitForTimeout(500)
    await p.locator('.bubble[data-mid="120"]').click({ button: "right", position: { x: 20, y: 10 } })
    await p.locator(".context").waitFor()
    assert.equal(await pill.count(), 0)
    await p.keyboard.press("Escape")
    await p.locator(".context").waitFor({ state: "detached" })
    // The first message under the head has no room above: the pill grows down.
    await p.locator(list).evaluate((e) => (e.scrollTop = 0))
    await p.waitForTimeout(300)
    await over(101)
    const small = await pill.boundingBox()
    await p.mouse.move(small.x + 15, small.y + 15, { steps: 3 })
    await p.waitForFunction(() => document.querySelector(".quick-moods[data-open]")?.offsetHeight > 180)
    const big = await pill.boundingBox()
    assert.ok(Math.abs(big.y - small.y) <= 1, JSON.stringify([small, big]))
    assert.equal(await pill.locator("button").first().getAttribute("aria-label"), "Реакция ❤️")
    // It can be turned off.
    await p.evaluate(() => localStorage.setItem("potsangram.settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("potsangram.settings")), quickBeside: false })))
    await p.reload()
    await p.locator('#timeline [data-mid="9"]').waitFor({ timeout: 12000 })
    await over(9)
    assert.equal(await pill.count(), 0)
  },
  async "edits19: a reader of a channel answers with a quote in another chat"(p) {
    await p.evaluate((list) => {
      Object.assign(dialogs[0], { kind: "channel", write: false, title: "Новости" })
      // An unfinished message that another device has left there.
      Object.assign(dialogs.find((d) => d.id === 2), { draft: { text: "Смотри", entities: [], answer: 0, date: 1 } })
      chats[1] = list
      chats[2] = [list[0]]
      window.rights = { edit: false, local: false, all: false, pin: false, elsewhere: true }
      bump()
    }, [message(101, "Завтра открывается новая станция метро", [], { out: false, sender: "Новости" })])
    const post = p.locator('#timeline [data-mid="101"]')
    await post.waitFor()
    const mark = () => post.evaluate((e) => {
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      let n
      while ((n = walk.nextNode())) if (n.data.includes("новая станция")) break
      const range = document.createRange(), at = n.data.indexOf("новая станция")
      range.setStart(n, at)
      range.setEnd(n, at + "новая станция".length)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      const box = range.getBoundingClientRect()
      return { x: box.x + 10, y: box.y + box.height / 2 }
    })
    const at = await mark()
    await p.mouse.click(at.x, at.y, { button: "right" })
    await p.locator(".context .row", { hasText: "Ответить в другом чате" }).waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/away-menu.png" })
    await p.locator(".context .row", { hasText: "Ответить на цитату" }).click()
    const sheet = p.locator(".share")
    await sheet.getByLabel("В каком чате").waitFor()
    // Where nothing can be written there is nothing to choose.
    assert.equal(await sheet.locator(".people button", { hasText: "Новости" }).count(), 0)
    if (process.env.SHOTS) await (await p.waitForTimeout(500), p.screenshot({ path: process.env.SHOTS + "/away.png" }))
    await sheet.locator(".people button", { hasText: "Иван" }).click()
    await sheet.waitFor({ state: "detached" })
    await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: "Иван" }).waitFor()
    const line = p.locator(".conversation:not([data-coming]) .composer .context-line").first()
    assert.match(await line.innerText(), /Ответ на цитату[^]*новая станция/)
    const field = p.locator(".conversation:not([data-coming]) .composer textarea")
    assert.equal(await field.inputValue(), "Смотри")
    await p.waitForFunction(() => document.activeElement?.matches(".composer textarea"))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/away-line.png" })
    // The unfinished answer goes to the other devices together with the chat it is about.
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "draft" && c.answer))
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "draft").answer), { chat: 1, id: 101 })
    // It waits in that chat, and not in the channel.
    await p.locator(".dialog-row", { hasText: "Новости" }).click()
    await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: "Новости" }).waitFor()
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: "Иван" }).waitFor()
    await line.waitFor()
    await field.press("Enter")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "send"))
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.deepEqual([sent.chat, sent.text, sent.answer, sent.quote], [2, "Смотри", { chat: 1, id: 101 }, { text: "новая станция", position: 19, entities: [] }])
    await p.waitForFunction(() => !document.querySelector(".composer .context-line"))
    // And so it looks in the chat: the name and the words lead to the post.
    await p.evaluate((m) => (chats[2].push(m), bump()), message(300, "Смотри", [], { out: true, quote: "новая станция", abroad: { chat: 1, id: 101, name: "Новости", text: "новая станция" } }))
    const quoted = p.locator('#timeline [data-mid="300"] .quoted')
    assert.match(await quoted.innerText(), /Новости\s+новая станция/)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/away-sent.png" })
    await quoted.click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "visit"))
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "visit")), { kind: "visit", chat: 1, id: 101 })
  },
  // The open build has other emoji than Telegram, so its reactions are the pictures of Telegram.
  // The own one has the same emoji and asks for nothing. Both are checked: DIST tells which it is.
  async "edits19: reactions look as those of Telegram in every build"(p) {
    await p.evaluate(() => {
      chats[1].at(-1).reactions = [{ emoji: "👍", custom: null, paid: false, count: 3, chosen: false }]
      bump()
    })
    const row = p.locator("#timeline .reaction-row button").first()
    await row.waitFor()
    await p.waitForTimeout(600)
    const asked = await p.evaluate(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "mood").map(([, o]) => o.request.emoji))
    const own = await p.evaluate(() => document.querySelector("#timeline .reaction-row .small-face > i") !== null)
    if (own) return assert.deepEqual(asked, [])
    assert.ok(asked.includes("👍"), asked.join())
    await row.locator(".custom-emoji :is(img, canvas)").waitFor()
    await p.locator('#timeline [data-mid="7"]').click({ button: "right", position: { x: 14, y: 12 } })
    const line = p.locator(".context .reactions-line button")
    await line.first().waitFor()
    await p.waitForFunction(() => document.querySelectorAll(".context .reactions-line button :is(img, canvas)").length >= 10)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/moods-open.png" })
    // The heart goes without its second sign, as Telegram names it, and each is asked for once.
    const all = await p.evaluate(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "mood").map(([, o]) => o.request.emoji))
    assert.ok(all.includes("❤") && !all.some((e) => e.includes("\ufe0f")), all.join())
    assert.equal(new Set(all).size, all.length)
  },
  async "edits19: in a narrow window the button of reactions finds a place of its own"(p) {
    await moving(p)
    await p.evaluate((list) => {
      Object.assign(dialogs[0], { kind: "group" })
      chats[1] = list
      bump()
    }, [...rows(101, 40).map((m) => ({ ...m, sender: "Аня", from: 11 })), message(141, "Строка чуть длиннее прочих, но в одну", [], { out: false, sender: "Аня", from: 11 })])
    await p.setViewportSize({ width: 380, height: 540 })
    await p.locator(list).evaluate((e) => (e.scrollTop = e.scrollHeight))
    await p.locator('#timeline [data-mid="141"]').waitFor()
    await p.waitForTimeout(500)
    const pill = p.locator(".quick-moods:not(.leaving)")
    const over = async (id) => {
      const own = await p.locator(`#timeline .bubble[data-mid="${id}"]`).boundingBox()
      await p.mouse.move(own.x + 30, own.y + own.height / 2, { steps: 2 })
      await p.waitForTimeout(350)
      return own
    }
    await over(141)
    const at = await pill.boundingBox()
    assert.ok(at.x >= 0 && at.x + at.width <= 380, JSON.stringify(at))
    // Away from the end the round arrow stands in the corner: a press on the heart is for the heart.
    await p.locator(list).evaluate((e) => (e.scrollTop -= 300))
    await p.locator(".jump").waitFor()
    await p.waitForTimeout(500)
    const ids = await p.evaluate(() => {
      const arrow = document.querySelector(".jump").getBoundingClientRect()
      return [...document.querySelectorAll("#timeline .bubble")].filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > arrow.top - 40 && r.bottom < arrow.bottom + 8 }).map((b) => +b.dataset.mid)
    })
    assert.ok(ids.length)
    for (const id of ids) {
      await over(id)
      if (!(await pill.count())) continue
      const hit = await pill.evaluate((e) => { const r = e.getBoundingClientRect(); return [[r.left + 2, r.top + 15], [r.right - 2, r.top + 15], [r.left + 15, r.bottom - 2]].every(([x, y]) => e.contains(document.elementFromPoint(x, y))) })
      const clear = await p.evaluate(() => { const a = document.querySelector(".jump").getBoundingClientRect(), b = document.querySelector(".quick-moods:not(.leaving)").getBoundingClientRect(); return b.bottom <= a.top || b.right <= a.left })
      assert.deepEqual([id, hit, clear], [id, true, true])
    }
  },
  async "edits19: the pill goes back into the button together with its row"(p) {
    await two(p)
    const pill = p.locator(".quick-moods:not(.leaving)")
    const own = await p.locator('#timeline .bubble[data-mid="158"]').boundingBox()
    await p.mouse.move(own.x + 20, own.y + 10, { steps: 2 })
    await pill.waitFor()
    await p.waitForTimeout(250)
    const at = await pill.boundingBox()
    await p.mouse.move(at.x + 15, at.y + 15, { steps: 2 })
    await p.waitForFunction(() => document.querySelector(".quick-moods[data-open]")?.offsetHeight > 180)
    await p.mouse.wheel(0, -300)
    await p.waitForTimeout(400)
    const film = p.evaluate(() => new Promise((done) => {
      const line = document.querySelector(".quick-moods:not(.leaving) > div"), all = []
      const go = () => { all.push(Math.round(line.scrollTop)); all.length < 50 ? requestAnimationFrame(go) : done(all) }
      go()
    }))
    await p.mouse.move(own.x + 20, own.y + 10)
    const steps = await film
    const far = steps.at(-1) - steps[0]
    const most = Math.max(...steps.slice(1).map((v, i) => v - steps[i]))
    assert.ok(far > 50 && most < far * 0.7, JSON.stringify(steps))
    await p.waitForFunction(() => { const e = document.querySelector(".quick-moods:not(.leaving)"); return !e || e.offsetHeight === 30 })
  },
  async "edits19: the last chat of the narrow list comes out from under the search"(p) {
    await p.evaluate(() => {
      for (let i = 0; i < 20; i++) dialogs.push({ ...dialogs[1], id: 70 + i, peer: 70 + i, title: "Чат " + i, unread: 3 })
      bump()
    })
    const grip = await p.locator(".grip").boundingBox()
    await p.mouse.move(grip.x + 2, 300)
    await p.mouse.down()
    await p.mouse.move(90, 300, { steps: 6 })
    await p.mouse.up()
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 80)
    await p.waitForFunction(() => !document.querySelector("aside").matches("[data-settling], [data-pulled]"))
    await p.locator("aside > .dialog-list [data-virtuoso-scroller]").evaluate((e) => (e.scrollTop = e.scrollHeight))
    await p.waitForTimeout(300)
    await p.locator("aside > .dialog-list [data-virtuoso-scroller]").evaluate((e) => (e.scrollTop = e.scrollHeight))
    await p.waitForTimeout(200)
    const [last, seek] = await p.evaluate(() => [[...document.querySelectorAll("aside .dialog-row .avatar")].at(-1).getBoundingClientRect().bottom, document.querySelector(".slim-seek").getBoundingClientRect().top])
    assert.ok(last <= seek, [last, seek].join())
  },
}
