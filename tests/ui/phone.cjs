// The iPhone version on invented data: a small touch screen in Chromium. Run after
// npm run build:   npm run test:phone [part of a name]
const assert = require("node:assert/strict")
const { start, message, file, mini } = require("./mock.cjs")
const now = Math.floor(Date.now() / 1000)
const iphone = {
  viewport: { width: 393, height: 852 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: process.env.SHOTS ? 2 : 1,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
}
const inn = { out: false, sender: "Анна" }
const wave = Buffer.from(Array.from({ length: 63 }, (_, i) => Math.round(120 + 110 * Math.sin(i / 3) * Math.cos(i / 7)))).toString("base64")
const list = () => [
  ...Array.from({ length: 20 }, (_, i) => message(10 + i, "Строка " + (i + 1), [], { ...(i % 3 ? {} : inn), date: now - 9000 + i * 60 })),
  message(40, "Привет! Как съездили?", [], { ...inn, date: now - 900 }),
  message(41, "Фото", [], { date: now - 850, plain: false, caption: "", attachment: file("photo", "photo1.jpg", { width: 1280, height: 860, mini: mini.photo1 }) }),
  message(42, "Голосовое сообщение", [], { ...inn, date: now - 800, plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, waveform: wave }) }),
  message(43, "Я взял билеты, только никому не говори", [], { ...inn, date: now - 700, deleted: now - 500 }),
  message(44, "Поздно, уже видел 😎", [], { date: now - 600 }),
]
const shown = { dialogs: [
  { id: 1, title: "Анна", avatar: 501, tick: "checks", preview: "Поздно, уже видел 😎", pinned: true, read: 50 },
  { id: -5, title: "Поход в горы 🏔", kind: "group", preview: "Аня: кто берёт палатку?", unread: 14 },
  { id: 7, title: "Избранное", saved: true, preview: "Список покупок" },
  { id: 2, title: "Иван Петров", avatar: 502, premium: true, muted: true, preview: "Голосовое сообщение" },
  { id: -9, title: "Новости города", kind: "channel", preview: "Завтра до +4", write: false, verified: true },
  { id: 3, title: "Мария", preview: "ок 👌" },
  { id: 4, title: "Кирилл", preview: "Скинь потом фотки", tick: "check" },
] }
const wait = (ms) => new Promise((f) => setTimeout(f, ms))
const calls = (p) => p.evaluate(() => window.calls)
const invoked = (p, name) => p.evaluate((n) => window.invoked.filter(([c]) => c === n).map(([, o]) => o), name)
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/phone-${name}.png` })
const middle = async (target) => {
  const b = await target.boundingBox()
  return [b.x + b.width / 2, b.y + b.height / 2]
}
const scenarios = {
  async "the list and the chat are two layers"(p, hand) {
    const chat = p.locator(".conversation")
    await chat.waitFor()
    assert.equal(await p.evaluate(() => document.documentElement.dataset.phone), "")
    const box = await chat.boundingBox()
    assert.deepEqual([box.x, Math.round(box.width), Math.round(box.height)], [0, 393, 852])
    await wait(400)
    await shot(p, "chat")
    // A finger from the edge takes the chat away, a small move leaves it.
    await hand.drag([10, 400], [90, 405], { slow: true })
    await wait(350)
    assert.equal(await chat.count(), 1)
    assert.equal(Math.round((await chat.boundingBox()).x), 0)
    await hand.down([10, 400])
    await hand.move([10, 400], [250, 402])
    assert.ok((await chat.boundingBox()).x > 200)
    await shot(p, "leaving")
    await hand.up()
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "back")
    await chat.waitFor({ state: "detached" })
    const side = await p.locator("aside").boundingBox()
    assert.deepEqual([Math.round(side.x), Math.round(side.width)], [0, 393])
    await wait(400)
    await shot(p, "list")
    // The button does the same.
    await p.locator(".dialog-row").first().tap()
    await chat.waitFor()
    await wait(400)
    await p.getByLabel("К списку чатов").tap()
    await chat.waitFor({ state: "detached" })
  },
  async "a message pulled to the left is answered"(p, hand) {
    const bubble = p.locator('[data-mid="40"]')
    const [x, y] = await middle(bubble)
    await hand.drag([x + 40, y], [x + 10, y])
    await wait(300)
    assert.equal(await p.locator(".context-line").count(), 0)
    await hand.down([x + 60, y])
    await hand.move([x + 60, y], [x - 60, y + 4])
    await shot(p, "answer")
    await hand.up()
    await p.locator(".context-line", { hasText: "Ответ" }).waitFor()
    assert.equal((await invoked(p, "tap")).length, 1)
    await p.waitForFunction(() => !document.querySelector(".answering"))
    // Up and down is still scrolling.
    const top = () => p.evaluate(() => document.querySelector("#timeline [data-virtuoso-scroller]").scrollTop)
    const before = await top()
    await hand.drag([200, 300], [205, 600])
    await wait(200)
    assert.ok((await top()) < before)
  },
  async "a long press lifts the message, the finger presses nothing in the menu"(p, hand) {
    const bubble = p.locator('.conversation .history [data-mid="44"]')
    const lift = p.locator(".lift:not(.ghost)")
    const [x, y] = await middle(bubble)
    await hand.down([x, y])
    await lift.waitFor()
    await wait(300)
    await hand.up()
    await wait(350)
    assert.equal(await lift.count(), 1)
    await shot(p, "menu")
    const rows = await lift.locator(".row").evaluateAll((l) => l.map((r) => r.getBoundingClientRect().height))
    assert.ok(rows.length > 3 && rows.every((h) => h >= 44), rows.join())
    assert.equal(await lift.locator("kbd:visible").count(), 0)
    // The copy is as wide as the message, which is hidden meanwhile, and all of it is on the screen.
    const [copy, real, menu] = [await lift.locator(".lift-body .bubble").boundingBox(), await bubble.boundingBox(), await lift.locator(".lift-menu").boundingBox()]
    assert.deepEqual([Math.round(copy.width), Math.round(copy.height)], [Math.round(real.width), Math.round(real.height)])
    assert.ok(copy.y >= 0 && menu.y >= copy.y + copy.height && menu.y + menu.height <= 852, JSON.stringify([copy, menu]))
    assert.equal(await bubble.evaluate((e) => getComputedStyle(e).visibility), "hidden")
    await lift.locator(".row", { hasText: "Ответить" }).tap()
    await p.locator(".context-line", { hasText: "Ответ" }).waitFor()
    await lift.waitFor({ state: "detached" })
    assert.equal(await bubble.evaluate((e) => getComputedStyle(e).visibility), "visible")
    // The next touch is a new one, however soon it comes: beside the menu it closes it.
    await hand.down(await middle(bubble))
    await lift.waitFor()
    await wait(300)
    await hand.up()
    await p.touchscreen.tap(200, 90)
    await lift.waitFor({ state: "detached", timeout: 3000 })
    // Without leaving the glass the finger chooses in the menu.
    const first = await middle(p.locator('[data-mid="40"]'))
    await hand.down(first)
    await lift.waitFor()
    await wait(250)
    const row = await middle(lift.locator(".row", { hasText: "Выбрать" }))
    await hand.move(first, row)
    assert.equal(await lift.locator("[data-over]").innerText(), "Выбрать")
    await hand.up()
    await p.locator("[data-picking]").waitFor()
    await lift.waitFor({ state: "detached" })
  },
  async "the next channel is pulled in at the end of this one"(p, hand) {
    await p.evaluate(() => {
      Object.assign(dialogs.find((d) => d.title === "Мария"), { kind: "channel", title: "Горный дневник", unread: 51, write: false })
      chats[-9] = chats[3] = chats[1].map((m) => ({ ...m, outgoing: false }))
      bump()
    })
    await p.getByLabel("К списку чатов").tap()
    await wait(700)
    await p.locator(".dialog-list .dialog-row", { hasText: "Новости города" }).tap()
    await wait(900)
    const active = () => p.evaluate(() => state.active)
    // Not far enough: it goes back.
    await hand.drag([200, 640], [202, 560], { slow: true })
    await wait(700)
    assert.equal(await active(), -9)
    assert.equal(await p.locator(".next-up").count(), 0)
    await hand.down([200, 640])
    await hand.move([200, 640], [202, 330])
    await wait(400)
    await shot(p, "next")
    assert.equal(await p.locator('[data-next="ripe"] .next-up', { hasText: "Горный дневник" }).count(), 1)
    await hand.up()
    await p.locator(".chat-head", { hasText: "Горный дневник" }).waitFor()
    await wait(900)
    assert.equal(await active(), 3)
    assert.equal(await p.locator(".conversation").count(), 1)
    assert.equal(Math.round((await p.locator(".conversation").boundingBox()).y), 0)
    // The list has been scrolled away from its end: it only scrolls.
    await hand.drag([200, 300], [202, 700])
    await wait(300)
    await hand.drag([200, 600], [202, 560], { slow: true })
    assert.equal(await p.locator(".next-up").count(), 0)
  },
  async "a chat in the list is pulled aside"(p, hand) {
    await p.getByLabel("К списку чатов").tap()
    await wait(700)
    const row = p.locator(".dialog-list .dialog-row", { hasText: "Анна" })
    const [x, y] = await middle(row)
    const place = async () => Math.round((await row.boundingBox()).x)
    const rest = await place()
    const done = () => p.evaluate(() => window.calls.filter((c) => c.kind === "dialog").map((c) => c.action.kind))
    // A short way goes back, a longer one stays open, a tap on the row closes it.
    await hand.drag([x + 60, y], [x + 25, y + 3], { slow: true })
    await wait(700)
    assert.equal(await place(), rest)
    assert.equal(await p.locator(".deeds").count(), 0)
    await hand.drag([x + 100, y], [x - 60, y + 3], { slow: true })
    await wait(700)
    assert.equal(await place(), rest - 248)
    await shot(p, "pulled")
    await row.tap({ position: { x: 280, y: 30 } })
    await wait(700)
    assert.equal(await place(), rest)
    assert.equal(await p.locator('.messenger[data-open="true"]').count(), 0)
    // The other side, by a button.
    await hand.drag([x - 60, y], [x + 90, y + 3], { slow: true })
    await p.locator(".deeds button", { hasText: "репить" }).tap()
    await wait(700)
    assert.deepEqual(await done(), ["pin"])
    assert.equal(await place(), rest)
    // All the way, without letting go.
    await hand.drag([40, y], [370, y + 3])
    await wait(700)
    assert.deepEqual(await done(), ["pin", "read"])
    // Nothing is deleted without a question.
    await hand.drag([x + 100, y], [x - 60, y + 3], { slow: true })
    await p.locator(".deeds button", { hasText: "Удалить" }).tap()
    await p.locator("dialog", { hasText: "Удалить чат?" }).waitFor()
    assert.deepEqual(await done(), ["pin", "read"])
  },
  async "a chat in the list is looked into by a long press"(p, hand) {
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await wait(300)
    const lift = p.locator(".lift:not(.ghost)")
    await hand.down(await middle(p.locator(".dialog-row").nth(1)))
    await lift.waitFor()
    await hand.up()
    await lift.locator(".peek-list").waitFor()
    await wait(350)
    await shot(p, "look")
    const names = await lift.locator(".row").allInnerTexts()
    assert.deepEqual(names, ["Закрепить", "В архив", "Без звука", "Прочитано", "Очистить историю", "Выйти из группы"])
    // A press beside it closes it, a press on the chat opens it.
    await p.touchscreen.tap(385, 845)
    await lift.waitFor({ state: "detached" })
    assert.equal(await p.locator(".conversation").count(), 0)
    await hand.down(await middle(p.locator(".dialog-row").nth(1)))
    await lift.waitFor()
    await hand.up()
    await wait(350)
    await lift.locator(".peek-head").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "open" && c.chat === -5))
  },
  async "pages come from the right and are taken back by a finger, at any moment"(p, hand) {
    await p.locator(".chat-head .person").tap()
    const page = p.locator("dialog.profile:not(.ghost)")
    await page.waitFor()
    await wait(300)
    await shot(p, "profile")
    const box = await page.boundingBox()
    assert.deepEqual([box.x, box.y, Math.round(box.width), Math.round(box.height)], [0, 0, 393, 852])
    await hand.drag([20, 500], [70, 502], { slow: true })
    await wait(700)
    assert.equal(await page.count(), 1)
    assert.equal(Math.round((await page.boundingBox()).x), 0)
    // A list inside lies over the profile, one finger takes away one page.
    await page.locator(".row", { hasText: "Файлы" }).tap()
    await p.locator("dialog.profile.inner").waitFor()
    await wait(300)
    // What is covered is neither pressed nor read aloud.
    assert.equal(await page.first().evaluate((e) => e.inert && getComputedStyle(e).visibility), "hidden")
    await hand.drag([20, 500], [260, 502])
    await p.locator("dialog.profile.inner").waitFor({ state: "detached" })
    assert.equal(await page.count(), 1)
    await wait(300)
    // Far from the edge the finger does not lead back.
    await hand.drag([260, 600], [380, 602])
    await wait(400)
    assert.equal(await page.count(), 1)
    await hand.drag([20, 500], [260, 502])
    await p.locator("dialog.profile").waitFor({ state: "detached" })
    assert.equal(await p.locator(".conversation").count(), 1)
  },
  async "what has failed is said over the page that is open"(p) {
    await p.locator(".chat-head .person").tap()
    await p.locator("dialog.profile:not(.ghost)").waitFor()
    await wait(600)
    await p.evaluate(() => (window.refuse = "failed"))
    await p.locator("dialog.profile .card-actions button", { hasText: "Звук" }).tap()
    const notice = p.locator(".notice")
    await notice.waitFor()
    await wait(500)
    await shot(p, "notice")
    assert.equal(await notice.evaluate((e) => {
      const { left, right, top, bottom, width } = e.getBoundingClientRect()
      return e.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) && width
    }), 373)
    await notice.tap()
    await wait(400)
    assert.equal(await notice.count(), 0)
  },
  async "windows come from below and are pulled away"(p, hand) {
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByLabel("Новое сообщение").tap()
    const sheet = p.locator("dialog.sheet.box:not(.ghost)")
    await sheet.waitFor()
    await wait(450)
    await shot(p, "compose")
    const box = await sheet.boundingBox()
    assert.deepEqual([box.x, Math.round(box.width), Math.round(box.y + box.height)], [0, 393, 852])
    await hand.drag([200, box.y + 20], [200, box.y + 50], { slow: true })
    await wait(500)
    assert.equal(await sheet.count(), 1)
    assert.equal(Math.round((await sheet.boundingBox()).y), Math.round(box.y))
    await hand.drag([200, box.y + 20], [200, box.y + 320])
    await p.locator("dialog").waitFor({ state: "detached" })
  },
  async "stories: pulled down, looked at, answered, put back"(p, hand) {
    await p.evaluate(() => {
      window.live = true
      state.strips = [{ id: 1, title: "Анна", avatar: 501, count: 2, fresh: 2 }, { id: 2, title: "Иван Петров", avatar: 502, count: 2, fresh: 1 }]
      bump()
    })
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    const top = async () => Math.round((await p.locator(".dialog-row").first().boundingBox()).y)
    const usual = await top()
    // A small pull gives nothing, a longer one opens the row and pushes the list down by its height.
    await hand.drag([200, 400], [200, 440], { slow: true })
    await wait(600)
    assert.equal(await top(), usual)
    await hand.drag([200, 400], [200, 520])
    await wait(700)
    assert.equal(await top(), usual + 96)
    await shot(p, "stories")
    await p.getByLabel("Анна, новых: 2").tap()
    const card = p.locator(".story-card:not([inert])")
    await card.locator(".story-frame img").waitFor()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "set" && c.name === "openStory" && c.args.story_id === 70))
    await shot(p, "story")
    // A press on the right leads further, on the left back.
    await wait(400)
    await p.touchscreen.tap(320, 400)
    await card.getByText("Второй день в горах").waitFor()
    await p.touchscreen.tap(40, 400)
    await card.getByText("Второй день в горах").waitFor({ state: "detached" })
    await card.getByLabel("Нравится").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setStoryReaction" && c.args.reaction_type.emoji === "❤"))
    await card.getByLabel("Ответ на историю").fill("Красиво")
    await card.getByLabel("Отправить").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "storyReply" && c.chat === 1 && c.id === 70 && c.text === "Красиво"))
    await wait(300)
    // Sideways to the next person, down and away.
    await hand.drag([300, 400], [80, 404])
    await p.waitForFunction(() => document.querySelector(".story-card:not([inert])")?.ariaLabel === "Иван Петров")
    await wait(500)
    await hand.drag([200, 300], [204, 560])
    await p.locator(".stories-view").waitFor({ state: "detached" })
    await hand.drag([200, 600], [200, 480])
    await wait(700)
    assert.equal(await top(), usual)
  },
  async "four tabs, each stays as it was left"(p) {
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    const tab = (name) => p.getByRole("tab", { name })
    assert.equal(await p.getByRole("tab").count(), 4)
    assert.equal(await tab("Чаты").getAttribute("aria-label"), "Чаты, непрочитанных: 14")
    await tab("Звонки").tap()
    const rows = p.locator(".made")
    await rows.first().waitFor()
    // Two missed calls in a row are one line.
    assert.deepEqual(await rows.evaluateAll((l) => l.map((r) => r.querySelector(".with-badge").innerText.trim() + " " + r.querySelector("small").innerText.trim())), ["Иван Исходящий, 12 мин 34 сек", "Мария (2) Пропущенный", "Иван Входящий, 1 мин 1 сек"])
    await p.getByRole("button", { name: "Пропущенные" }).tap()
    await p.waitForFunction(() => document.querySelectorAll(".made").length === 1)
    await rows.first().getByLabel("Профиль: Мария").tap()
    await p.locator("dialog.profile").waitFor()
    await wait(200)
    await p.getByRole("button", { name: "Назад", exact: true }).tap()
    await p.locator("dialog.profile").waitFor({ state: "detached" })
    await tab("Контакты").tap()
    await p.locator("[data-tab=contacts] .people button", { hasText: "Мария" }).waitFor()
    await tab("Звонки").tap()
    assert.equal(await rows.count(), 1)
    await tab("Чаты").tap()
    // The search takes the whole screen and gives it back.
    await p.getByLabel("Поиск по чатам").tap()
    await p.keyboard.type("Ива")
    await p.waitForFunction(() => document.querySelectorAll(".dialog-list .dialog-row").length === 1)
    await p.getByRole("button", { name: "Отмена" }).tap()
    await p.waitForFunction(() => document.querySelectorAll(".dialog-list .dialog-row").length > 5)
    assert.equal(await p.locator("aside[data-seeking]").count(), 0)
  },
  async "a photo: two fingers, the next one, away"(p, hand) {
    await p.locator('[data-mid="41"] .picture').tap()
    const image = p.locator(".viewer [data-here] img")
    await image.waitFor()
    assert.equal((await invoked(p, "viewer")).length, 0)
    await wait(250)
    await shot(p, "photo")
    const wide = async () => Math.round((await image.boundingBox()).width)
    const usual = await wide()
    await hand.pinch([196, 426], 60, 180)
    assert.ok((await wide()) > usual * 2.5)
    // An enlarged photo is moved, not closed.
    await hand.drag([196, 300], [196, 600])
    await wait(200)
    assert.equal(await p.locator(".viewer").count(), 1)
    await p.touchscreen.tap(196, 426)
    await p.touchscreen.tap(196, 426)
    await p.waitForFunction((w) => Math.abs(document.querySelector(".viewer [data-here] img").getBoundingClientRect().width - w) < 2, usual)
    // A tap takes the buttons away and brings them back.
    const bare = () => p.locator(".viewer[data-bare]").count()
    await wait(500)
    await p.touchscreen.tap(196, 426)
    await wait(500)
    assert.equal(await bare(), 1)
    await p.touchscreen.tap(196, 426)
    await wait(500)
    assert.equal(await bare(), 0)
    // A short pull comes back, a longer one sends the photo to its place in the chat.
    const seen = () => p.evaluate(() => getComputedStyle(document.querySelector('[data-mid="41"] .picture')).visibility)
    await hand.drag([196, 300], [200, 360], { slow: true })
    await wait(700)
    assert.equal(await p.locator(".viewer").count(), 1)
    await hand.down([196, 300])
    await hand.move([196, 300], [200, 620])
    assert.equal(await seen(), "hidden")
    await hand.up()
    await p.locator(".viewer").waitFor({ state: "detached" })
    assert.equal(await seen(), "visible")
  },
  async "a video that is held goes faster, as fast as the finger says"(p, hand) {
    await p.evaluate(() => {
      const m = chats[1].find((m) => m.id === 41)
      m.attachment = { ...m.attachment, kind: "video", key: m.attachment.key.replace(/-.*/, "-video.webm"), width: 480, height: 300, duration: 4 }
      bump()
    })
    await p.locator('[data-mid="41"] .picture').tap()
    const rate = () => p.evaluate(() => document.querySelector(".viewer video").playbackRate)
    await p.locator(".viewer video").waitFor()
    await wait(700)
    assert.equal(await rate(), 1)
    await hand.down([196, 426])
    await wait(450)
    assert.equal(await rate(), 2)
    await hand.move([196, 426], [238, 428])
    assert.equal(await rate(), 2.6)
    await hand.up()
    await wait(400)
    assert.equal(await rate(), 1)
    assert.equal(await p.locator("[data-rush], dialog.menu[open], .context[open]").count(), 0)
    assert.equal(await p.evaluate(() => document.querySelector(".viewer video").paused), false)
  },
  async "the photos stand on one line, the finger moves it"(p, hand) {
    await p.locator(".chat-head .person").tap()
    await p.locator(".portrait-photo").tap()
    await p.locator(".viewer [data-here] img").waitFor()
    await wait(700)
    const at = () => p.evaluate(() => Math.round(document.querySelector(".viewer [data-here]").getBoundingClientRect().x))
    const now = () => p.evaluate(() => [...document.querySelectorAll(".strip button")].findIndex((e) => e.ariaCurrent))
    assert.equal(await p.locator(".slide").count(), 2)
    // Before the first there is nothing, it only gives way.
    await hand.drag([80, 420], [330, 422])
    await wait(700)
    assert.deepEqual([await now(), await at()], [0, 0])
    await hand.drag([330, 420], [260, 422], { slow: true })
    await wait(700)
    assert.deepEqual([await now(), await at()], [0, 0])
    await hand.drag([330, 420], [80, 422])
    await wait(900)
    assert.deepEqual([await now(), await at()], [1, 0])
    // The button of the way out works as the finger does.
    await p.getByLabel("Закрыть", { exact: true }).tap()
    await p.locator(".viewer").waitFor({ state: "detached" })
  },
  async "the keyboard: the last message stays in sight, no text is too small"(p) {
    const box = p.getByLabel("Сообщение", { exact: true })
    assert.notEqual(await p.evaluate(() => document.activeElement?.tagName), "TEXTAREA")
    await box.tap()
    // What iOS does when the keyboard comes: only the visible part becomes smaller.
    await p.evaluate(() => {
      Object.defineProperty(window.visualViewport, "height", { get: () => 852 - 336, configurable: true })
      window.visualViewport.dispatchEvent(new Event("resize"))
    })
    await p.waitForFunction(() => document.querySelector('[data-mid="44"]')?.getBoundingClientRect().bottom < 852 - 336 - 40)
    assert.ok((await box.boundingBox()).y < 852 - 336)
    assert.equal(await p.evaluate(() => document.documentElement.hasAttribute("data-keys")), true)
    await shot(p, "keys")
    const small = await p.evaluate(() => [...document.querySelectorAll("input, textarea, select")].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length)
    assert.equal(small, 0)
    // Enter makes a new line, the button sends.
    await p.keyboard.type("раз")
    await p.keyboard.press("Enter")
    await p.keyboard.type("два")
    assert.equal(await box.inputValue(), "раз\nдва")
    await p.getByLabel("Отправить").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "send" && c.text === "раз\nдва"))
    // Emoji come instead of the keyboard and do not bring it back.
    await p.getByLabel("Эмодзи и стикеры").tap()
    await p.locator(".glyphs button").first().tap()
    assert.notEqual(await p.evaluate(() => document.activeElement?.tagName), "TEXTAREA")
    assert.ok((await box.inputValue()).length > 0)
    await wait(300)
    await shot(p, "emoji")
  },
  async "a file comes from the system"(p) {
    const chooser = p.waitForEvent("filechooser")
    await p.getByLabel("Прикрепить").tap()
    await p.locator(".context .row", { hasText: "Фото" }).tap()
    await (await chooser).setFiles(__dirname + "/media/photo1.jpg")
    await p.locator(".attached").waitFor()
    assert.equal((await invoked(p, "file_begin"))[0].name, "photo1.jpg")
    assert.equal((await invoked(p, "file_end"))[0].plain, false)
    // A photo of the camera is made smaller, a file goes as it is, in pieces that follow each other.
    const sent = () => p.evaluate(() => {
      const parts = window.invoked.filter(([c]) => c === "file_part").map(([, o]) => o)
      const bytes = parts.map((o) => atob(o.data).length)
      const whole = parts.every((o, i) => o.at === bytes.slice(0, i).reduce((a, b) => a + b, 0))
      return { whole, count: parts.length, size: bytes.reduce((a, b) => a + b, 0), head: atob(parts[0].data).slice(0, 3) }
    })
    const large = await p.evaluate(async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 4000, height: 3000 })
      const g = canvas.getContext("2d")
      const noise = g.createImageData(4000, 3000)
      for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.random() * 255
      g.putImageData(noise, 0, 0)
      const blob = await new Promise((f) => canvas.toBlob(f, "image/png"))
      window.camera = new File([blob], "IMG_1.PNG", { type: "image/png" })
      return blob.size
    })
    const give = () => p.evaluate(() => {
      window.invoked = window.invoked.filter(([c]) => !c.startsWith("file_"))
      const data = new DataTransfer()
      data.items.add(window.camera)
      window.dispatchEvent(Object.assign(new Event("drop"), { dataTransfer: data }))
    })
    await give()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "file_end"))
    const photo = await sent()
    assert.equal((await invoked(p, "file_begin"))[0].name, "IMG_1.jpg")
    assert.ok(photo.whole && photo.head === "\xff\xd8\xff" && photo.size < large, JSON.stringify([photo, large]))
    // Without compression it goes as it was taken, and is given only once when it did not go at first.
    await p.evaluate(() => (window.invoked = window.invoked.filter(([c]) => !c.startsWith("file_"))))
    await p.getByRole("button", { name: "Без сжатия" }).tap()
    await p.evaluate(() => {
      const real = window.__TAURI_INTERNALS__.invoke
      let once = true
      window.__TAURI_INTERNALS__.invoke = (n, a, o) => {
        if (n === "messaging" && a.command.kind === "send") {
          ;(window.sends ??= []).push(a.command)
          if (once) return (once = false), Promise.reject("failed")
        }
        return real(n, a, o)
      }
    })
    for (const n of [1, 2]) {
      await p.locator(".attached").getByRole("button", { name: "Отправить", exact: true }).tap()
      await p.waitForFunction((n) => window.sends?.length === n, n)
      await wait(200)
    }
    const whole = await sent()
    assert.deepEqual((await invoked(p, "file_begin")).map((o) => o.name), ["IMG_1.PNG"])
    assert.deepEqual([whole.whole, whole.size, (await invoked(p, "file_end"))[0].plain], [true, large, true])
    const sends = await p.evaluate(() => window.sends.map((c) => [c.raw, c.attachments.length, c.attachments[1]]))
    assert.deepEqual(sends, [[true, 2, "t3"], [true, 2, "t3"]])
    await p.locator(".attached").waitFor({ state: "detached" })
    await p.evaluate(() => (window.camera = new File([new Uint8Array(4_000_000)], "запись.bin")))
    await wait(300)
    await give()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "file_end"))
    const raw = await sent()
    assert.deepEqual([raw.whole, raw.count, raw.size], [true, 3, 4_000_000])
    await wait(400)
    await shot(p, "attached")
  },
  async "voice and a round video by finger, with what Safari has"(p, hand) {
    // No encoder of sound before iOS 26, and the sound of a track never reaches the page.
    await p.evaluate(() => (delete window.AudioEncoder, (window.AudioEncoder = undefined)))
    await hand.down(await middle(p.getByLabel("Записать голосовое")))
    await p.locator(".recorder").waitFor()
    await wait(1900)
    await shot(p, "voice")
    await hand.up()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "voice"))
    const voice = (await calls(p)).find((c) => c.kind === "voice")
    const bytes = Buffer.from(voice.audio, "base64")
    assert.equal(bytes.subarray(0, 4).toString(), "OggS")
    assert.ok(bytes.includes("OpusHead") && voice.duration >= 1)
    if (process.env.SHOTS) require("node:fs").writeFileSync(process.env.SHOTS + "/voice.ogg", bytes)
  },
  async "a recording is locked by the finger that goes up and dropped by one that goes left"(p, hand) {
    const button = () => p.getByLabel("Записать голосовое")
    const at = await middle(button())
    const sent = () => p.evaluate(() => window.calls.filter((c) => c.kind === "voice").length)
    await hand.down(at)
    await p.locator(".mic").waitFor()
    await wait(500)
    // A little to the side and back again: nothing happens.
    await hand.move(at, [at[0] - 60, at[1]])
    await hand.move([at[0] - 60, at[1]], at)
    assert.equal(await p.locator(".mic").count(), 1)
    await hand.move(at, [at[0] - 150, at[1]])
    await button().waitFor()
    await hand.up()
    await wait(300)
    assert.equal(await p.locator(".recorder").count(), 0)
    assert.equal(await sent(), 0)
    // Locked: the finger is not needed any more.
    await hand.down(at)
    await p.locator(".mic").waitFor()
    await hand.move(at, [at[0], at[1] - 100])
    await p.locator(".mic").waitFor({ state: "detached" })
    await hand.up()
    await wait(1400)
    assert.equal(await sent(), 0)
    await p.getByLabel("Отправить запись").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "voice"))
    // A tap only changes what is recorded.
    await button().tap()
    await p.getByLabel("Записать кружок").waitFor()
  },
  async "a round video without the processor of tracks"(p, hand) {
    await p.evaluate(() => delete window.MediaStreamTrackProcessor)
    assert.equal(await p.evaluate(() => "MediaStreamTrackProcessor" in window), false)
    await p.getByLabel("Записать голосовое").tap()
    await hand.down(await middle(p.getByLabel("Записать кружок")))
    await p.locator(".recorder canvas").waitFor()
    await wait(2600)
    await shot(p, "round")
    await hand.up()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "round"))
    const round = (await calls(p)).find((c) => c.kind === "round")
    const bytes = Buffer.from(round.video, "base64")
    assert.ok(bytes.includes("ftyp") && bytes.includes("avc1") && bytes.includes("soun"))
    if (process.env.SHOTS) require("node:fs").writeFileSync(process.env.SHOTS + "/round.mp4", bytes)
  },
  async "what the files take: the ring is asked by a finger, only the chosen is cleared"(p, hand) {
    await p.evaluate(() => {
      const some = (all) => ({ "@type": "storageStatistics", by_chat: [{ chat_id: 0, by_file_type: Object.entries(all).map(([t, size]) => ({ file_type: { "@type": "fileType" + t }, size, count: 1 })) }] })
      window.got.getStorageStatistics = some({ Video: 400e6, VideoNote: 20e6, Photo: 220e6, Document: 160e6, VoiceNote: 70e6, Sticker: 40e6, Thumbnail: 30e6, ProfilePhoto: 10e6 })
      window.got.optimizeStorage = some({ Thumbnail: 30e6 })
    })
    await p.getByLabel("К списку чатов").tap()
    await p.getByRole("tab", { name: "Настройки" }).tap()
    await p.locator(".settings .row", { hasText: "Память телефона" }).tap()
    await p.locator(".storage-row").first().waitFor()
    await wait(1200)
    assert.equal(await p.locator(".storage-row").count(), 6)
    const [x, y] = await middle(p.locator(".hoard"))
    await hand.down([x + 60, y - 20])
    await hand.move([x + 60, y - 20], [x + 58, y + 6])
    assert.equal(await p.locator(".hoard-name").innerText(), "Видео")
    await shot(p, "storage")
    await hand.move([x + 58, y + 6], [x - 30, y + 55])
    assert.notEqual(await p.locator(".hoard-name").innerText(), "Видео")
    await hand.up()
    await wait(400)
    await p.locator(".storage-row", { hasText: "Фото" }).tap()
    await p.evaluate(() => (window.got.getStorageStatistics = window.got.optimizeStorage))
    await p.locator(".storage-go").tap()
    await p.locator(".notice", { hasText: "Освобождено 877" }).waitFor()
    const { args } = (await invoked(p, "inspect")).map((o) => o.request).find((r) => r.name === "optimizeStorage")
    const types = args.file_types.map((t) => t["@type"].slice(8)).sort()
    assert.deepEqual(types, ["Document", "Sticker", "Video", "VideoNote", "VoiceNote"])
    assert.equal(args.ttl, 0)
  },
  async "a new version is handed over to AltStore"(p) {
    await p.evaluate(() => (window.release = { version: "0.7.0", notes: "## Новое\n- Быстрее открываются чаты\n- Исправлены ошибки", size: 60 * 1048576, path: "/someone/patsangram/releases/download/v0.7.0/Patsangram-0.7.0.ipa" }))
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    const pill = p.locator(".update")
    await pill.waitFor({ timeout: 12000 })
    const box = await pill.boundingBox()
    assert.ok(box.width < 170 && box.height <= 40)
    await wait(300)
    await shot(p, "update")
    await pill.tap()
    await p.getByText("0.7.0").waitFor()
    await p.getByText("Быстрее открываются чаты").waitFor()
    await wait(400)
    await shot(p, "news")
    await p.getByRole("button", { name: "Открыть в AltStore" }).tap()
    const [{ url }] = await invoked(p, "open_link")
    assert.equal(url, "altstore://install?url=" + encodeURIComponent("https://github.com/someone/patsangram/releases/download/v0.7.0/Patsangram-0.7.0.ipa"))
    await p.getByRole("button", { name: "Страница на GitHub" }).tap()
    assert.equal((await invoked(p, "open_link"))[1].url, "https://github.com/someone/patsangram/releases/tag/v0.7.0")
  },
  async "a photo of a person lies over the profile, with a line of the others"(p) {
    await p.getByLabel("Открыть профиль").tap()
    await wait(400)
    await p.locator("dialog.profile .portrait-photo").tap()
    await p.locator(".viewer [data-here] img").waitFor()
    // Nothing is above it.
    assert.equal(await p.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest(".viewer")), true)
    const faces = p.locator(".strip button")
    assert.equal(await faces.count(), 3)
    await faces.nth(2).tap()
    await p.getByText("Фото 3 из 3").waitFor()
    assert.equal(await faces.nth(2).getAttribute("aria-current"), "true")
    await shot(p, "faces")
    await p.locator(".viewer-close").tap()
    await p.locator(".viewer").waitFor({ state: "detached" })
    assert.equal(await p.locator("dialog.profile").count(), 1)
  },
  async "drawing on a photo, the stars, a gift and the reactions fit the screen"(p, hand) {
    const fits = async (where) => {
      const out = await p.evaluate((w) => [...document.querySelectorAll(w + " button, " + w + " input")].filter((e) => {
        const r = e.getBoundingClientRect()
        return r.width && (r.left < -1 || r.right > innerWidth + 1) && !e.closest(".reactions-line, .ribbon")
      }).map((e) => e.ariaLabel || e.innerText), where)
      assert.deepEqual(out, [], where)
    }
    await p.locator('[data-mid="41"] .picture').tap()
    await p.locator(".viewer [data-here] img").waitFor()
    await wait(250)
    await fits(".viewer")
    await p.getByLabel("Рисовать").tap()
    await p.waitForFunction(() => document.querySelector(".easel canvas").width === 1280)
    const [x, y] = await middle(p.locator(".easel canvas"))
    const size = () => p.locator(".easel canvas").evaluate((c) => c.toDataURL().length)
    const clean = await size()
    await hand.drag([x - 100, y - 40], [x + 100, y + 40])
    await wait(100)
    assert.notEqual(await size(), clean)
    await fits(".photo-editor")
    await shot(p, "drawing")
    // Chromium takes a tap right after a long stroke for the end of a scroll.
    await wait(500)
    // The picture goes into the field of the chat below.
    await p.getByRole("button", { name: "Отправить", exact: true }).tap()
    await p.locator(".viewer").waitFor({ state: "detached" })
    await p.locator(".attached-photo").waitFor()
    await wait(400)
    await shot(p, "drawn")
    await p.getByLabel("Закрыть").last().tap()
    await p.locator("dialog[open]").waitFor({ state: "detached" })
    // The reactions above the menu of a message.
    await p.evaluate(() => (window.reactions = { any: true, list: "❤️ 👍 🔥 🥰 👏 😁 🤔 🤯 😱 😢 🎉 🤩 🙏 👌 🐳 💯".split(" ").map((emoji) => ({ emoji, custom: null })) }))
    await hand.down(await middle(p.locator('[data-mid="44"]')))
    await p.locator(".reactions-line").waitFor()
    await wait(300)
    await hand.up()
    await wait(300)
    await p.getByLabel("Все реакции").tap()
    await wait(700)
    await fits(".lift")
    await shot(p, "reactions")
    await p.locator(".reactions-grid").getByText("🐳").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "act" && c.action.emoji === "🐳"))
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByRole("tab", { name: "Настройки" }).tap()
    await p.locator(".settings .row", { hasText: "Звёзды" }).tap()
    await p.locator(".ledger .row").first().waitFor()
    await wait(700)
    await fits(".stars-home")
    // Stars are bought on the computer, see the guide.
    await shot(p, "stars")
  },
  async "a computer is let in by the camera, the other devices are put out at once"(p) {
    const { qr } = await import("../../src/qr.ts")
    const link = "tg://login?token=AQJ4x-Yz_0123456789abcdefABCDEF0123456789abcdef"
    // Not everything that looks like a code lets somebody in.
    await p.evaluate((codes) => {
      window.sessions = [{ id: "33", current: false, app: "Telegram Web 2.2", device: "Chrome 143", system: "Windows", kind: "Chrome", active: Date.now() / 1000 - 9000, place: "Zurich" }]
      window.shown = 0
      window.cameras = 0
      navigator.mediaDevices.getUserMedia = async () => {
        window.cameras++
        const c = document.createElement("canvas")
        c.width = 640
        c.height = 480
        const g = c.getContext("2d")
        const draw = () => {
          const m = codes[window.shown]
          const d = 240 / m.length
          g.setTransform(1, 0, 0, 1, 0, 0)
          g.fillStyle = "#567"
          g.fillRect(0, 0, 640, 480)
          g.translate(320, 240)
          g.rotate(0.1)
          g.fillStyle = "#fff"
          g.fillRect(-140, -140, 280, 280)
          g.fillStyle = "#17212b"
          m.forEach((r, y) => r.forEach((on, x) => on && g.fillRect(-120 + x * d, -120 + y * d, d + 0.4, d + 0.4)))
        }
        draw()
        setInterval(draw, 50)
        return (window.eye = c.captureStream(20))
      }
    }, [qr("https://t.me/name1"), qr(link)])
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByRole("tab", { name: "Настройки" }).tap()
    await wait(450)
    await p.locator(".settings .row", { hasText: "Устройства" }).tap()
    await wait(400)
    await p.getByText("Подключить компьютер").tap()
    await p.getByText("Наведите камеру").waitFor()
    await wait(700)
    const sent = async () => (await calls(p)).filter((c) => c.kind === "set")
    assert.deepEqual(await sent(), [])
    await p.evaluate(() => (window.shown = 1))
    await p.getByText("Готово, компьютер вошёл").waitFor()
    assert.deepEqual(await sent(), [{ kind: "set", name: "confirmQrCodeAuthentication", args: { link } }])
    assert.equal(await p.evaluate(() => window.eye.getTracks().every((t) => t.readyState === "ended")), true, "the camera is off")
    await p.getByRole("button", { name: "Готово" }).tap()
    await wait(500)
    await p.getByText("Завершить все другие сеансы").tap()
    assert.equal((await sent()).length, 1, "it asks first")
    await p.getByText("Точно завершить все").tap()
    assert.deepEqual((await sent())[1], { kind: "set", name: "terminateAllOtherSessions", args: {} })
  },
  async "everything fits: menu, settings, no sideways scrolling"(p) {
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByRole("tab", { name: "Настройки" }).tap()
    await wait(450)
    await shot(p, "settings")
    assert.equal(await p.locator(".settings .row", { hasText: "Уведомления" }).count(), 0)
    const inner = p.locator("dialog.settings:not(.ghost)")
    for (const name of ["Конфиденциальность", "Настройки чатов", "Кастомизация", "Устройства", "Удалённые сообщения"]) {
      await p.locator(".settings .row", { hasText: name }).tap()
      await wait(250)
      const wide = await p.evaluate(() => [...document.querySelectorAll("dialog:popover-open *, .settings *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(e).overflowX) && !e.closest(".ribbon, .reel, .colors")).map((e) => e.className))
      assert.deepEqual(wide, [], name)
      await inner.getByRole("button", { name: "Назад", exact: true }).tap()
      await inner.waitFor({ state: "detached" })
      await wait(250)
    }
  },
  async "going away and coming back is told to Telegram"(p) {
    const turn = (hidden) => p.evaluate((h) => {
      Object.defineProperty(document, "hidden", { get: () => h, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)
    // What is written goes to Telegram at once, the program may not live until the timer.
    await p.locator(".composer .editor").first().tap()
    await p.keyboard.type("не дописал")
    await turn(true)
    assert.equal((await calls(p)).filter((c) => c.kind === "draft").at(-1)?.text, "не дописал")
    await turn(false)
    assert.deepEqual((await invoked(p, "awake")).map((o) => o.on), [true, false, true])
    assert.deepEqual((await invoked(p, "status_bar"))[0], { light: false })
  },
}
;(async () => {
  let failed = 0
  for (const [name, run] of Object.entries(scenarios)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue
    const { browser, page, errors } = await start(list(), iphone, "", { ...shown, shots: [file("photo", "photo1.jpg", { width: 1280, height: 860 }), file("photo", "photo2.jpg", { width: 860, height: 1280 })] })
    const cdp = await page.context().newCDPSession(page)
    const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
    const between = ([a, b], [c, d], k) => [a + (c - a) * k, b + (d - b) * k]
    const hand = {
      down: (at) => send("touchStart", [at]),
      async move(from, to, steps = 12, pause = 12) {
        for (let i = 1; i <= steps; i++) {
          await send("touchMove", [between(from, to, i / steps)])
          await wait(pause)
        }
      },
      up: () => send("touchEnd", []),
      async drag(from, to, { slow } = {}) {
        await hand.down(from)
        await hand.move(from, to, 12, slow ? 40 : 12)
        if (slow) await wait(120), await send("touchMove", [to])
        await hand.up()
      },
      async pinch([x, y], from, to) {
        const pair = (r) => [[x - r / 2, y], [x + r / 2, y]]
        await send("touchStart", pair(from))
        for (let i = 1; i <= 10; i++) await send("touchMove", pair(from + ((to - from) * i) / 10)), await wait(12)
        await send("touchEnd", [])
      },
    }
    try {
      await page.locator('[data-mid="44"]').waitFor()
      await wait(450)
      await run(page, hand)
      assert.deepEqual(errors, [])
      console.log("ok  ", name)
    } catch (x) {
      failed++
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/phone-fail.png" })
      console.log("FAIL", name, "\n", (x.message ?? String(x)).slice(0, 700), errors.join().slice(0, 500))
    } finally {
      await browser.close()
    }
  }
  process.exitCode = failed ? 1 : 0
})()
