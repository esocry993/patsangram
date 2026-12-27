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
  async "a long press opens the menu, the finger presses nothing in it"(p, hand) {
    const [x, y] = await middle(p.locator('[data-mid="44"]'))
    await hand.down([x, y])
    await p.locator(".sheet.context").waitFor()
    await wait(300)
    await hand.up()
    await wait(250)
    assert.equal(await p.locator(".sheet.context").count(), 1)
    await shot(p, "menu")
    const rows = await p.locator(".sheet.context .row").evaluateAll((l) => l.map((r) => r.getBoundingClientRect().height))
    assert.ok(rows.length > 3 && rows.every((h) => h >= 44), rows.join())
    assert.equal(await p.locator(".sheet.context kbd:visible").count(), 0)
    await p.locator(".sheet.context .row", { hasText: "Ответить" }).tap()
    await p.locator(".context-line", { hasText: "Ответ" }).waitFor()
    // A chat in the list has its menu too, with a look inside.
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await wait(300)
    await hand.down(await middle(p.locator(".dialog-row").nth(1)))
    await p.locator(".sheet.context").waitFor()
    await hand.up()
    await p.locator(".sheet.context .row", { hasText: "Посмотреть, не читая" }).tap()
    await p.locator(".peek").first().waitFor()
  },
  async "windows come from below and are pulled away"(p, hand) {
    await p.locator(".chat-head .person").tap()
    const sheet = p.locator("dialog.profile")
    await sheet.waitFor()
    await wait(450)
    await shot(p, "profile")
    const box = await sheet.boundingBox()
    assert.deepEqual([box.x, Math.round(box.width), Math.round(box.y + box.height)], [0, 393, 852])
    await hand.drag([200, box.y + 20], [200, box.y + 60], { slow: true })
    await wait(300)
    assert.equal(await sheet.count(), 1)
    await hand.drag([200, box.y + 20], [200, box.y + 320])
    await sheet.waitFor({ state: "detached" })
  },
  async "a photo: two fingers, the next one, away"(p, hand) {
    await p.locator('[data-mid="41"] .picture').tap()
    const image = p.locator(".viewer .stage img")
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
    await p.waitForFunction((w) => Math.abs(document.querySelector(".viewer .stage img").getBoundingClientRect().width - w) < 2, usual)
    await hand.drag([196, 300], [200, 620])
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
    await p.locator(".sheet.context .row", { hasText: "Фото" }).tap()
    await (await chooser).setFiles(__dirname + "/media/photo1.jpg")
    await p.locator(".attached").waitFor()
    const [given] = await invoked(p, "paste_file")
    assert.equal(given.name, "photo1.jpg")
    assert.equal(given.plain, false)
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
    await p.locator(".viewer .stage img").waitFor()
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
    assert.equal(await p.locator("dialog.profile[open]").count(), 1)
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
    await p.locator(".viewer .stage img").waitFor()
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
    await fits(".context")
    await shot(p, "reactions")
    await p.locator(".reactions-grid").getByText("🐳").tap()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "act" && c.action.emoji === "🐳"))
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByLabel("Меню").tap()
    await wait(400)
    await p.locator(".drawer .row", { hasText: "Звёзды" }).tap()
    await p.locator(".ledger .row").first().waitFor()
    await wait(700)
    await fits(".stars-home")
    // Stars are bought on the computer, see the guide.
    await shot(p, "stars")
  },
  async "everything fits: menu, settings, no sideways scrolling"(p) {
    await p.getByLabel("К списку чатов").tap()
    await p.locator(".conversation").waitFor({ state: "detached" })
    await p.getByLabel("Меню").tap()
    await wait(400)
    await shot(p, "drawer")
    await p.getByRole("button", { name: "Настройки", exact: true }).tap()
    await wait(450)
    await shot(p, "settings")
    assert.equal(await p.locator(".settings .row", { hasText: "Уведомления" }).count(), 0)
    for (const name of ["Конфиденциальность", "Настройки чатов", "Кастомизация", "Устройства", "Удалённые сообщения"]) {
      await p.locator(".settings .row", { hasText: name }).tap()
      await wait(250)
      const wide = await p.evaluate(() => [...document.querySelectorAll("dialog[open] *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(e).overflowX) && !e.closest(".ribbon, .reel, .colors")).map((e) => e.className))
      assert.deepEqual(wide, [], name)
      await p.getByLabel("Назад к настройкам").tap()
      await wait(150)
    }
  },
  async "going away and coming back is told to Telegram"(p) {
    const turn = (hidden) => p.evaluate((h) => {
      Object.defineProperty(document, "hidden", { get: () => h, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)
    await turn(true)
    await turn(false)
    assert.deepEqual((await invoked(p, "awake")).map((o) => o.on), [false, true])
    assert.deepEqual((await invoked(p, "status_bar"))[0], { light: false })
  },
}
;(async () => {
  let failed = 0
  for (const [name, run] of Object.entries(scenarios)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue
    const { browser, page, errors } = await start(list(), iphone, "", shown)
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
