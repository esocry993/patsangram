// The way to new reactions, Premium and the members of a group, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message } = require("./mock.cjs")
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const click = (p, name) => p.getByRole("button", { name, exact: true }).last().click()
const sheet = (p) => p.locator("dialog[open]").last()
const sets = (p, name) => p.evaluate((n) => window.calls.filter((c) => c.kind === "set" && c.name === n).map((c) => c.args), name)
const settings = async (p, name) => {
  await p.getByLabel("Меню", { exact: true }).click()
  await click(p, "Настройки")
  await p.locator(".settings .row", { hasText: name }).first().click()
}

module.exports = {
  async "long names of the members leave room for the titles and the button"(p) {
    await p.setViewportSize({ width: 760, height: 560 })
    const long = "Александр".repeat(7)
    await p.evaluate((long) => {
      Object.assign(dialogs[0], { kind: "group", title: "Поход", admin: true })
      window.crowd = [
        { id: 31, title: long, role: "admin", tag: "главный по кострам и палаткам", kick: true },
        { id: 32, title: long, kick: true, tag: "я" },
        { id: 33, title: long, kick: true },
        { id: 34, title: "Мира", role: "owner" },
      ].map((m) => ({ avatar: 0, tag: "", role: "member", kick: false, status: { kind: "recently", at: 0 }, ...m }))
      Object.defineProperty(window, "card", { configurable: true, get: () => ({ kind: "group", members: window.crowd }) })
      bump()
    }, long)
    await p.getByRole("button", { name: "Открыть профиль" }).click()
    const rows = p.locator(".crewman")
    await rows.nth(3).waitFor()
    for (const i of [0, 1, 2]) {
      await rows.nth(i).hover()
      await p.waitForTimeout(260)
      const at = await rows.nth(i).evaluate((e) => {
        const box = (x) => x && x.getBoundingClientRect()
        const [line, name, role, kick, list] = [box(e), box(e.querySelector(".with-badge")), box(e.querySelector(".role")), box(e.querySelector(".kick")), box(e.closest(".people"))]
        return { fits: line.right <= list.right + 1, name: name.right, role: role ? role.left : null, end: role ? role.right : null, line: line.right, kick: [kick.left, kick.right, getComputedStyle(e.querySelector(".kick")).opacity] }
      })
      assert.ok(at.fits && at.name <= at.kick[0] && at.kick[1] <= at.line && at.kick[2] === "1", i + JSON.stringify(at))
      if (at.role !== null) assert.ok(at.name <= at.role && at.end <= at.line, i + JSON.stringify(at))
    }
    await shot(p, "crew-long")
    // The whole name is read before it is confirmed.
    await rows.nth(2).locator(".kick").click()
    const words = sheet(p).locator("p.whole")
    await words.waitFor()
    assert.ok(await words.evaluate((e) => e.scrollWidth <= e.clientWidth && e.innerText.length > 63))
    await shot(p, "crew-long-ask")
  },
  async "the heart does not jump when the mentions are over"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      Object.assign(dialogs[0], { hearts: 1, mentions: 1 })
      bump()
    })
    const heart = p.getByLabel("К новой реакции")
    await p.getByLabel("К упоминанию").waitFor()
    // The first frames of a new browser may take a second.
    await p.waitForFunction(() => [...document.querySelectorAll(".ways-up .jump")].every((b) => !b.getAnimations().length))
    // Its place in every frame while the lower button goes away, and while it comes back.
    for (const [n, way] of [[0, 52], [2, -52]]) {
      const seen = await p.evaluate(async (n) => {
        const at = () => document.querySelector('[aria-label="К новой реакции"]').getBoundingClientRect().top
        const seen = [at()]
        dialogs[0].mentions = n
        bump()
        const from = performance.now()
        while (performance.now() - from < 700) {
          await new Promise(requestAnimationFrame)
          seen.push(at())
        }
        return seen
      }, n)
      const steps = seen.slice(1).map((y, i) => y - seen[i])
      assert.equal(Math.round(seen.at(-1) - seen[0]), way)
      assert.ok(Math.max(...steps.map(Math.abs)) < 30 && steps.filter((s) => Math.abs(s) > 0.5).length >= 4, n + " " + steps.map(Math.round).join())
    }
    assert.equal(await heart.count(), 1)
  },
  async "the way to new reactions stands in the corner"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { hearts: 3, mentions: 0 })
      bump()
    })
    const heart = p.getByLabel("К новой реакции")
    await heart.waitFor()
    await p.waitForTimeout(400)
    // How far the button is from the right side of the chat and from the message line.
    const place = async () => {
      const [b, line, chat] = [await heart.boundingBox(), await p.locator(".composer").boundingBox(), await p.locator(".conversation").boundingBox()]
      return [chat.x + chat.width - b.x - b.width, line.y - b.y - b.height, b.width].map(Math.round)
    }
    const [right, low, width] = await place()
    assert.ok(right >= 8 && right <= 24 && low >= 4 && low <= 24 && width === 40, [right, low, width].join())
    await shot(p, "hearts")
    // It stays there when the window changes its size.
    for (const size of [{ width: 760, height: 560 }, { width: 1500, height: 900 }]) {
      await p.setViewportSize(size)
      await p.waitForTimeout(350)
      const [r, l] = await place()
      assert.ok(Math.abs(r - right) <= 1 && Math.abs(l - low) <= 1, JSON.stringify([size, r, l]))
    }
    // Over the round arrow and not on it, also together with a mention.
    await p.evaluate(() => {
      state.newer = true
      dialogs[0].mentions = 2
      bump()
    })
    await p.getByTitle("К последнему сообщению").waitFor()
    await p.waitForTimeout(500)
    const boxes = await Promise.all([heart, p.getByLabel("К упоминанию"), p.getByTitle("К последнему сообщению")].map((b) => b.boundingBox()))
    for (let i = 1; i < 3; i++) {
      assert.ok(boxes[i].y >= boxes[i - 1].y + boxes[i - 1].height, JSON.stringify(boxes))
      assert.ok(Math.abs(boxes[i].x - boxes[0].x) < 1)
    }
    await shot(p, "hearts-raised")
    // A press leads to the message, and without news the button fades away.
    await p.evaluate(() => (window.told = { unseen: () => 3 }))
    await heart.click()
    await p.locator(".entry.matched", { has: p.locator('.bubble[data-mid="3"]') }).waitFor()
    await p.evaluate(() => {
      dialogs[0].hearts = 0
      bump()
    })
    await p.waitForFunction(() => document.querySelector('[aria-label="К новой реакции"]')?.disabled)
    await heart.waitFor({ state: "detached" })
    assert.equal(await p.getByLabel("К упоминанию").count(), 1)
  },
  async "the star of Premium is as alive as the star of the stars"(p, open) {
    const { page: q, errors } = await open([message(9, "Привет")], { settings: { animations: true } })
    await settings(q, "Telegram Premium")
    const star = q.locator(".big-star[data-premium] canvas")
    await star.waitFor()
    const look = async () => (await star.screenshot()).toString("base64")
    await q.mouse.move(5, 5)
    await q.waitForTimeout(3500)
    const straight = await look()
    await shot(q, "premium-star")
    const { x, y, width, height } = await star.boundingBox()
    await q.mouse.move(x + width + 100, y + 140)
    await q.waitForTimeout(1500)
    assert.notEqual(await look(), straight, "it looks after the cursor")
    // The colours of Premium, not the gold of the stars.
    const middle = await star.evaluate((c) => new Promise((done) => {
      const gl = c.getContext("webgl")
      const draw = gl.drawElements
      gl.drawElements = function (...a) {
        draw.apply(this, a)
        const px = new Uint8Array(4)
        this.readPixels(c.width / 2, c.height / 2, 1, 1, this.RGBA, this.UNSIGNED_BYTE, px)
        done([...px])
      }
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 10 }))
    }))
    assert.ok(middle[2] > 170 && middle[2] > middle[1] + 40, middle.join())
    await q.mouse.move(x + width / 2, y + height / 2)
    await q.mouse.down()
    await q.mouse.move(x + width / 2 + 70, y + height / 2, { steps: 5 })
    await q.waitForTimeout(200)
    await shot(q, "premium-turned")
    await q.mouse.up()
    assert.deepEqual(errors, [])
  },
  async "Premium shows its state and the way to the bot"(p) {
    await p.evaluate(() => {
      window.card = { premium: true }
      window.told = {
        premium: { text: "Ваша подписка активна. Дата следующего платежа: 05.06.2027. Управляйте подпиской в чате с Premium Bot.", entities: [], options: [{ months: 12, currency: "EUR", amount: 2999, discount: 40, now: false, change: true, way: "invoice", name: "year" }, { months: 6, currency: "EUR", amount: 1999, discount: 20, now: false, change: false, way: "invoice", name: "half" }, { months: 1, currency: "EUR", amount: 499, discount: 0, now: true, change: false, way: "", name: "" }] },
        follow: () => ({ kind: "chat", chat: 2 }),
      }
    })
    await settings(p, "Telegram Premium")
    await p.locator(".big-star[data-premium] canvas").waitFor()
    await shot(p, "premium")
    // Only what Telegram lets change is offered over an active subscription.
    const offers = await sheet(p).locator("button.row.plain", { hasText: "мес." }).allInnerTexts()
    assert.equal(offers.length, 1)
    assert.match(offers[0], /Перейти на 12 мес\.\s+Скидка 40%/)
    await sheet(p).getByText("Сейчас: 1 мес.").waitFor()
    // The words stand in the middle under the name, a sentence in a line, and there is no
    // button for the bot: its name in the words is the link. It opens the chat, not a profile.
    const words = sheet(p).locator(".premium-head p")
    assert.deepEqual((await words.innerText()).split("\n"), ["Ваша подписка активна.", "Дата следующего платежа: 05.06.2027.", "Управляйте подпиской в чате с Premium Bot."])
    // A link is a link by its colour, and the title stands over the star.
    const colours = await words.evaluate((e) => [e, e.querySelector("a")].map((x) => getComputedStyle(x).color))
    assert.notEqual(colours[0], colours[1])
    const middles = await p.evaluate(() => {
      const mid = (e) => (e.getBoundingClientRect().left + e.getBoundingClientRect().right) / 2
      const range = document.createRange()
      const text = document.querySelector(".premium-head p")
      range.selectNodeContents(text)
      const lines = [...range.getClientRects()]
      const rows = [...new Set(lines.map((r) => Math.round(r.top)))].map((y) => lines.filter((r) => Math.round(r.top) === y))
      return [mid(document.querySelector(".premium-head")), mid(document.querySelector(".big-star")), mid(document.querySelector(".premium-head b")), ...rows.map((l) => (Math.min(...l.map((r) => r.left)) + Math.max(...l.map((r) => r.right))) / 2)]
    })
    assert.ok(middles.length === 6 && middles.every((x) => Math.abs(x - middles[0]) < 2), middles.join())
    assert.equal(await sheet(p).getByRole("button", { name: /PremiumBot|Premium Bot/ }).count(), 0)
    await words.locator("a", { hasText: "Premium Bot" }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "chat" && c.user === 2))
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    assert.equal((await sets(p, "sendBotStartMessage")).length, 0)
  },
  async "Premium is bought with the invoice of Telegram"(p) {
    await p.evaluate(() => {
      window.card = { premium: false }
      window.told = {
        premium: () => ({ text: "", entities: [], options: [{ months: 12, currency: "EUR", amount: 2999, discount: 40, now: false, change: false, way: "invoice", name: "year" }, { months: 6, currency: "EUR", amount: 1999, discount: 0, now: false, change: false, way: "bot", name: "half" }, { months: 1, currency: "EUR", amount: 499, discount: 0, now: false, change: false, way: "", name: "" }] }),
        subscribe: (r) => (window.asked = r) && { id: "78", currency: "EUR", total: 2999, provider: { kind: "smart", token: "pub", url: "", test: false }, seller: "Smart Glocal", pages: [], cards: [{ id: "c1", title: "Visa *4242" }], save: false, terms: "", renews: "https://telegram.org/tos", test: false },
        follow: () => ({ kind: "chat", chat: 2 }),
        pay: (r) => (window.paidWith = r) && { done: true },
      }
    })
    await settings(p, "Telegram Premium")
    await sheet(p).getByText("Premium пока не подключён.").waitFor()
    await sheet(p).locator(".premium-head a", { hasText: "Premium Bot" }).waitFor()
    assert.equal(await sheet(p).locator(".option", { hasText: "На 1 мес." }).count(), 1)
    await shot(p, "premium-none")
    await sheet(p).locator("button.row", { hasText: "Подключить на 12 мес." }).click()
    await sheet(p).getByText("Premium на 12 мес.").waitFor()
    assert.deepEqual(await p.evaluate(() => window.asked), { kind: "subscribe", name: "year" })
    // Nothing is paid before the user agrees that the subscription goes on by itself.
    const pay = sheet(p).getByRole("button", { name: /^Заплатить/ })
    assert.equal(await pay.isDisabled(), true)
    await sheet(p).getByText("подписка продлевается сама").waitFor()
    await shot(p, "premium-bill")
    await sheet(p).locator(".check input").last().check()
    await pay.click()
    await sheet(p).getByText("Подписка оплачена").waitFor()
    assert.deepEqual(await p.evaluate(() => [window.paidWith.form, window.paidWith.saved]), ["78", "c1"])
    await click(p, "Готово")
    // The other term is paid in the chat with the bot, which is told what is wanted.
    await sheet(p).locator("button.row", { hasText: "Подключить на 6 мес." }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "sendBotStartMessage"))
    assert.deepEqual(await sets(p, "sendBotStartMessage"), [{ bot_user_id: 2, chat_id: 2, parameter: "half" }])
  },
  async "titles of the members and removing with the cursor"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "group", title: "Клуб" })
      const one = (id, title, role, tag, kick) => ({ id, title, avatar: id === 31 ? 501 : 0, status: { kind: "recently", at: 0 }, role, tag, kick })
      window.crowd = [one(7, "Вы", "admin", "", false), one(33, "Главный", "owner", "", false), one(31, "Аня", "admin", "главная по чаю", true), one(32, "Пётр", "member", "", true), one(34, "Олег", "member", "тихий", true)]
      Object.defineProperty(window, "card", { configurable: true, get: () => ({ kind: "group", members: window.crowd }) })
      bump()
    })
    await p.getByRole("button", { name: "Открыть профиль" }).click()
    const line = (name) => p.locator(".profile .crewman", { hasText: name })
    await line("Аня").waitFor()
    await line("Олег").scrollIntoViewIfNeeded()
    await p.waitForTimeout(400)
    assert.deepEqual(await p.locator(".profile .crewman .role").allInnerTexts(), ["админ", "владелец", "главная по чаю", "тихий"])
    const paint = (name) => line(name).locator(".role").evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor])
    const [boss, admin, plain] = [await paint("Главный"), await paint("Аня"), await paint("Олег")]
    assert.equal(new Set([boss[0], admin[0], plain[0]]).size, 3)
    // Only where Telegram allows it there is a button at all.
    assert.deepEqual(await p.locator(".profile .crewman .kick").evaluateAll((l) => l.map((e) => e.getAttribute("aria-label"))), ["Удалить: Аня", "Удалить: Пётр", "Удалить: Олег"])
    const boxes = () => p.locator(".profile .crewman").evaluateAll((l) => l.map((e) => [e.getBoundingClientRect().y, e.getBoundingClientRect().height].join()))
    const before = await boxes()
    const kick = line("Аня").locator(".kick")
    assert.equal(await kick.evaluate((e) => getComputedStyle(e).opacity), "0")
    await line("Аня").hover()
    await p.waitForFunction(() => getComputedStyle([...document.querySelectorAll(".crewman")].find((e) => e.innerText.includes("Аня")).querySelector(".kick")).opacity === "1")
    await p.waitForTimeout(250)
    await shot(p, "crew")
    assert.deepEqual(await boxes(), before)
    // The title is still seen, under the button and not beneath it.
    const [top, low, row] = [await kick.boundingBox(), await line("Аня").locator(".role").boundingBox(), await line("Аня").boundingBox()]
    assert.ok(top.y + top.height <= low.y + 1 && top.y >= row.y && low.y + low.height <= row.y + row.height, JSON.stringify([top, low, row]))
    await kick.click()
    await sheet(p).getByText("Права администратора тоже пропадут").waitFor()
    await shot(p, "crew-ask")
    await click(p, "Отмена")
    assert.equal((await sets(p, "setChatMemberStatus")).length, 0)
    await line("Пётр").hover()
    await line("Пётр").locator(".kick").click()
    await p.evaluate(() => (window.crowd = window.crowd.filter((m) => m.id !== 32)))
    await sheet(p).locator("button.danger").click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setChatMemberStatus"))
    const [sent] = await sets(p, "setChatMemberStatus")
    assert.deepEqual([sent.member_id.user_id, sent.status["@type"]], [32, "chatMemberStatusLeft"])
    await line("Пётр").waitFor({ state: "detached" })
    // A title that was changed elsewhere comes by itself when the window is in use again.
    await p.evaluate(() => {
      window.crowd = window.crowd.map((m) => (m.id === 31 ? { ...m, tag: "просто Аня" } : m))
      window.dispatchEvent(new Event("focus"))
    })
    await p.locator(".role", { hasText: "просто Аня" }).waitFor()
  },
  async "the menu near the clock knows the theme and is heard by the page"(p) {
    // Its colours are parts of one, as the program draws it without the page.
    await p.waitForFunction(() => window.trayLook)
    const look = () => p.evaluate(() => window.trayLook)
    const first = await look()
    assert.deepEqual(first.menu.map((n) => Math.round(n * 255)), [0x1e, 0x28, 0x33, 255])
    const glass = await p.evaluate(() => document.documentElement.hasAttribute("data-glass"))
    assert.deepEqual([first.line[3].toFixed(2), first.glass, first.square], ["0.11", glass, false])
    for (const name of ["menu", "text", "dim", "line", "press", "accent", "count"])
      assert.ok(first[name].length === 4 && first[name].every((n) => n >= 0 && n <= 1), name)
    await settings(p, "Кастомизация")
    await p.getByText("Светлая", { exact: true }).click()
    await p.waitForFunction(() => window.trayLook.menu[0] === 1)
    assert.ok((await look()).text[0] < 0.1)
    assert.equal(first.indicator, "number")
    await p.getByRole("tab", { name: "Вид", exact: true }).click()
    for (const mode of ["dot", "off", "number"]) {
      await p.getByLabel("Индикатор непрочитанных").selectOption(mode)
      await p.waitForFunction(m => window.trayLook.indicator === m, mode)
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).indicator), mode)
    }
    await p.keyboard.press("Escape")
    // The switch in the open settings follows what was pressed in the menu.
    await settings(p, "Уведомления")
    const on = p.getByRole("switch", { name: /^Уведомления/ })
    const state = () => on.evaluate((e) => (e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true"))
    await p.waitForTimeout(200)
    assert.equal(await state(), true)
    await p.evaluate(() => {
      window.silenced = true
      window.dispatchEvent(new CustomEvent("alerts", { detail: "" }))
    })
    await p.waitForTimeout(200)
    assert.equal(await state(), false)
    // Another account cannot be opened during a call: the window says why.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent("trouble", { detail: "call" })))
    await p.getByText("Сначала закончите звонок.").waitFor()
  },
  async "the head of a chat lights up under the mouse and keeps its size"(_p, open) {
    for (const [theme, glass] of [["telegram", true], ["violet", false], ["black", true], ["light", true], ["light", false]]) {
      const { page: p } = await open([], { settings: { theme, glass } })
      await p.evaluate(() => ((state.pins = { 1: [{ id: 7, text: "Встретимся в восемь", mini: "" }] }), bump()))
      await p.locator(".pinned").waitFor()
      const look = (where) => p.locator(where).evaluate((e) => [getComputedStyle(e).backgroundColor, JSON.stringify(e.getBoundingClientRect())])
      for (const where of [".chat-head > .person", ".head-side:last-child", ".pinned"]) {
        await p.mouse.move(700, 500)
        const [plain, place] = await look(where)
        await p.locator(where).hover()
        const [lit, after] = await look(where)
        assert.notEqual(lit, plain, [theme, glass, where].join(" "))
        assert.equal(after, place)
        await p.mouse.move(700, 500)
        assert.equal((await look(where))[0], plain)
      }
      await p.locator(".chat-head > .person").hover()
      await shot(p, "head-lit-" + theme + (glass ? "" : "-plain"))
      await p.close()
    }
  },
  async "the name of the window is read on any wallpaper"(_p, open) {
    const names = ["auto", "none", "night", "meadow", "violet", "aurora", "sunset", "forest", "sea", "graphite", "morning", "own:1"]
    const seen = new Set()
    for (const [theme, wallpaper, dim, size] of [
      ...names.flatMap((w) => [["telegram", w, 0], ["light", w, 0]]),
      ["telegram", "own:1", 70], ["telegram", "morning", 60], ["light", "own:1", 0, [420, 800]], ["telegram", "own:1", 0, [1500, 560]],
    ]) {
      const { page: p } = await open([], { settings: { theme, wallpaper, dim, glass: true, glassSide: true, pattern: false } })
      if (size) await p.setViewportSize({ width: size[0], height: size[1] })
      await p.waitForFunction(() => document.documentElement.dataset.top)
      await p.waitForTimeout(size ? 450 : 150)
      const name = p.locator(".frame b"), box = await name.boundingBox()
      const colour = await name.evaluate((e) => getComputedStyle(e).color.match(/[\d.]+/g).map(Number))
      // What is really painted there, without the words.
      await name.evaluate((e) => (e.style.visibility = "hidden"))
      const shot = (await p.screenshot({ clip: box })).toString("base64")
      const contrast = await p.evaluate(async ([shot, [r, g, b, a = 1]]) => {
        const image = new Image()
        image.src = "data:image/png;base64," + shot
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height), c = canvas.getContext("2d")
        c.drawImage(image, 0, 0)
        const { data } = c.getImageData(0, 0, image.width, image.height)
        const lum = (all) => { const [x, y, z] = all.map((v) => ((v /= 255), v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return x * 0.2126 + y * 0.7152 + z * 0.0722 }
        const ratios = []
        for (let i = 0; i < data.length; i += 4) {
          const under = [data[i], data[i + 1], data[i + 2]], [x, y] = [lum(under), lum([r, g, b].map((v, k) => v * a + under[k] * (1 - a)))]
          ratios.push((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))
        }
        ratios.sort((x, y) => x - y)
        return ratios[Math.floor(ratios.length * 0.1)]
      }, [shot, colour])
      seen.add(colour[0])
      if (process.env.SHOTS) console.log(theme, wallpaper, dim, colour.join(), contrast.toFixed(1))
      assert.ok(contrast >= 4.5, [theme, wallpaper, dim, colour.join(), contrast.toFixed(2)].join(" "))
      await p.close()
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [0, 255])
  },
  async "customization: the glass has a slider, the sample shows it and it is kept"(_p, open) {
    const { page: p } = await open([], { settings: { glass: true, glassSide: true } })
    await settings(p, "Кастомизация")
    const alpha = (where) => p.locator(where).first().evaluate((e) => Number(/(?:\/ |rgba\(.*, )([\d.]+)\)$/.exec(getComputedStyle(e).backgroundColor)?.[1] ?? 1))
    await p.getByRole("tab", { name: "Стекло" }).click()
    const slider = p.getByLabel("Непрозрачность")
    assert.equal(await slider.inputValue(), "76")
    const places = [".sheet.settings", "aside", ".sample-side", ".sample .person"]
    const usual = await Promise.all(places.map(alpha))
    await shot(p, "look-glass")
    await slider.fill("60")
    const clear = await Promise.all(places.map(alpha))
    await shot(p, "look-glass-60")
    assert.ok(clear.every((x, i) => x < usual[i]), JSON.stringify([usual, clear]))
    // To the left the glass gets thinner and blurs less. A dark wallpaper is not made darker for
    // it, a bright one is, or the words on it are lost.
    const filter = () => p.locator("aside").evaluate((e) => {
      const f = getComputedStyle(e).backdropFilter
      return [/blur\(([\d.]+)/, /brightness\(([\d.]+)/].map((r) => Number(r.exec(f)[1]))
    })
    await slider.fill("40")
    const [thin, night] = await filter()
    await slider.fill("76")
    const [thick, plain] = await filter()
    assert.ok(thin < thick / 2 && night === 1 && plain === 1, JSON.stringify([thin, thick, night, plain]))
    await p.getByRole("tab", { name: "Обои" }).click()
    await p.getByRole("button", { name: "Утро" }).click()
    await p.waitForFunction(() => Number(document.documentElement.style.getPropertyValue("--behind")) > 0.8)
    await p.getByRole("tab", { name: "Стекло" }).click()
    const usually = (await filter())[1]
    await slider.fill("40")
    // The more of it comes through, the darker it has to be.
    assert.ok((await filter())[1] < 0.6 && usually < 0.9 && (await filter())[1] < usually, String([usually, await filter()]))
    await shot(p, "look-glass-bright")
    await slider.fill("100")
    assert.ok((await Promise.all(places.map(alpha))).every((x) => x === 1))
    await shot(p, "look-glass-100")
    // Without glass there is nothing to set.
    for (const name of [/^Стекло /, /^Стеклянная/]) await p.getByRole("switch", { name }).click()
    assert.equal(await slider.isDisabled(), true)
    await p.getByRole("switch", { name: /^Стеклянная/ }).click()
    assert.equal(await slider.isDisabled(), false)
    await slider.fill("90")
    const size = p.viewportSize()
    await p.setViewportSize({ width: 380, height: 540 })
    await slider.scrollIntoViewIfNeeded()
    assert.ok(await slider.evaluate((e) => {
      const part = e.closest(".part")
      return part.scrollWidth <= part.clientWidth
    }))
    await p.setViewportSize(size)
    await p.reload()
    await p.locator(".dialog-row").first().waitFor()
    assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue("--solid")), "90")
    await p.close()
  },
  async "customization: every tab fits, its plate slides and an own colour can be chosen"(_p, open) {
    for (const theme of ["telegram", "light"]) {
      const { page: p } = await open([], { settings: { theme, glass: true, glassSide: true, animations: true } })
      await settings(p, "Кастомизация")
      const plate = () => p.locator(".look-tabs").evaluate((e) => {
        const [box, own] = [e.getBoundingClientRect(), getComputedStyle(e, "::before")]
        const chosen = e.querySelector("[aria-selected=true]").getBoundingClientRect()
        return [parseFloat(own.left) - (chosen.left - box.left), parseFloat(own.width) - chosen.width]
      })
      await p.waitForTimeout(450)
      for (const tab of ["Обои", "Стекло", "Сообщения", "Вид", "Тема"]) {
        const before = await plate()
        assert.ok(before.every((x) => Math.abs(x) < 1), JSON.stringify(before))
        await p.getByRole("tab", { name: tab }).click()
        // It is on its way and not there at once.
        assert.ok(Math.abs((await plate())[0]) > 1, tab)
        await p.waitForTimeout(450)
        assert.equal(await p.locator(".look-page").evaluate((e) => e.scrollWidth <= e.clientWidth), true, tab)
        await shot(p, "look-" + theme + "-" + ["Обои", "Стекло", "Сообщения", "Вид", "Тема"].indexOf(tab))
      }
      await p.getByLabel("Свой цвет").fill("#ff8800")
      assert.equal(await p.locator(".own-shade[data-on]").count(), 1)
      assert.equal(await p.locator('.shades [aria-pressed="true"]').count(), 0)
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).accent), "#ff8800")
      await shot(p, "look-own-" + theme)
      await p.getByLabel("Как в теме").click()
      assert.equal(await p.locator(".own-shade[data-on]").count(), 0)
      await p.close()
    }
  },
}
