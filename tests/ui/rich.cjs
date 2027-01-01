// The interface on invented data, without Telegram. Run after npm run build:
//   npm run test:ui [part of a name]   (Edge; set CHROME=<path> for another Chromium)
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { start: startMock, message, entity: e, file, mini } = require("./mock.cjs")
// Only contexts created by the synthetic runner are eligible for tracing.
let traces = []
async function start(...args) {
  const result = await startMock(...args)
  if (!process.env.UI_TRACE_DIR) return result
  const { browser, page } = result
  const trace = page.context().tracing
  const close = browser.close.bind(browser)
  const target = path.join(process.env.UI_TRACE_DIR, require("node:crypto").randomUUID() + ".zip")
  try {
    await trace.start({ screenshots: true, snapshots: true, sources: false })
    traces.push(target)
    browser.close = async () => {
      try { await trace.stop({ path: target }) } finally { await close() }
    }
    return result
  } catch (error) {
    await close()
    throw error
  }
}
const { checkThemes } = require("./themes.cjs")
const id = "5368324170671202286"
const url = "https://example.com/a?b=1#c"
const text = "Привет 🙂 мир"
const rich = () => [
  e(0, 6, "Bold"),
  e(7, 2, "CustomEmoji", { custom_emoji_id: id }),
  e(10, 3, "TextUrl", { url }),
]
const wave = Buffer.from(Array.from({ length: 63 }, (_, i) => i * 4)).toString("base64")
const by = (list) => [...list].sort((a, b) => a.offset - b.offset || b.length - a.length)
const last = (p) => p.evaluate(() => window.calls.filter((c) => !["open", "fetch", "draft"].includes(c.kind)).at(-1))
const invoked = (p, name) => p.evaluate((n) => window.invoked.filter(([c]) => c === n).map(([, o]) => o), name)
const bubble = (p, n) => p.locator(`.bubble[data-mid="${n}"]`)
const sheet = (p) => p.locator("dialog[open]").last()
const click = (p, name) => p.getByRole("button", { name, exact: true }).last().click()
const composer = (p) => p.getByLabel("Сообщение", { exact: true })
const select = (box, a, b) => box.evaluate((t, [a, b]) => (t.focus(), t.setSelectionRange(a, b), new Promise((f) => setTimeout(f, 60))), [a, b])
const waitRange = (p, r) => p.waitForFunction(([a, b]) => document.activeElement.selectionStart === a && document.activeElement.selectionEnd === b, r)
const right = async (p, target, position) => {
  await target.click({ button: "right", position })
  await p.locator(".sheet.context").waitFor()
}
const rows = (p) => p.locator(".sheet.context .row > span").allInnerTexts()
const pick = (p, label) => p.locator(".sheet.context .row", { hasText: label }).first().click()
async function edit(p, n) {
  await right(p, bubble(p, n), { x: 14, y: 12 })
  await pick(p, "Изменить")
  await p.locator(".context-line", { hasText: "Редактирование" }).waitFor()
  return composer(p)
}
// The menu of the text field, opened with the selection made before.
async function style(p, label) {
  await composer(p).evaluate((t) => t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 500, clientY: 700 })))
  await p.locator(".sheet.context").waitFor()
  await pick(p, label)
  await p.locator(".sheet.context").waitFor({ state: "detached" })
}
async function moves(canvas) {
  const shot = () => canvas.evaluate((c) => c.toDataURL())
  // The first picture comes from another thread a little later than the canvas itself.
  const empty = await canvas.evaluate((c) => Object.assign(document.createElement("canvas"), { width: c.width, height: c.height }).toDataURL())
  for (let i = 0; i < 40 && (await shot()) === empty; i++) await new Promise((f) => setTimeout(f, 50))
  const before = await shot()
  for (let i = 0; i < 6; i++) {
    await new Promise((f) => setTimeout(f, 80))
    if ((await shot()) !== before) return true
  }
  return false
}
const scenarios = {
  ...require("./business.cjs"),
  ...require("./accounts.cjs"),
  ...require("./crew.cjs"),
  ...require("./posts.cjs"),
  ...require("./sweep.cjs"),
  ...require("./paste.cjs"),
  ...require("./steady.cjs"),
  ...require("./timeline.cjs"),
  ...require("./history.cjs"),
  ...require("./blanks.cjs"),
  ...require("./head.cjs"),
  ...require("./flow.cjs"),
  ...require("./stats.cjs"),
  ...require("./places.cjs"),
  ...require("./fold.cjs"),
  ...require("./voice.cjs"),
  ...require("./perks.cjs"),
  ...require("./edits16.cjs"),
  ...require("./edits18.cjs"),
 ...require("./edits19.cjs"),
  ...require("./edits20.cjs"),
  ...require("./once.cjs"),
  ...require("./kept.cjs"),
  ...require("./media18.cjs"),
  ...require("./touches.cjs"),
  ...require("./circle.cjs"),
  ...require("./wheel.cjs"),
  ...require("./comments.cjs"),
  ...require("./rooms.cjs"),
  ...require("./giftshop.cjs"),
  ...require("./vectors.cjs"),
  ...require("./words.cjs"),
  async "sidebar document names keep extensions and leave drafts alone"(p) {
    const name = "План летней поездки ".repeat(10) + "итог.xlsx"
    await p.evaluate(name => {
      Object.assign(dialogs[0], { preview:"Файл", document:"Potsangram.7z", tick:"checks" })
      Object.assign(dialogs[1], { preview:"Файл", document:name, unread:12, by:"Миша" })
      Object.assign(dialogs[2], { preview:"Песня.mp3" })
      bump()
    },name)
    const docs = p.locator(".dialog-row .document-name")
    await docs.nth(1).waitFor()
    assert.deepEqual(await docs.allTextContents(),["Potsangram.7z",name])
    assert.equal(await docs.locator(".icon").count(),2)
    await checkThemes(p, "documents", p.locator(".dialog-row").first().locator("..").locator(".."), async () => {
      const sizes = await docs.nth(1).evaluate(e => {
        const stem = e.querySelector("span")
        const end = e.lastElementChild
        return [stem.scrollWidth > stem.clientWidth, getComputedStyle(stem).textOverflow,
          end.textContent.endsWith(".xlsx"), end.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1]
      })
      assert.deepEqual(sizes,[true,"ellipsis",true,true])
    })
    await p.evaluate(() => { dialogs[1].draft = { text:"Продолжить" }; bump() })
    await p.locator(".last-words", {hasText:"Продолжить"}).waitFor()
    assert.equal(await docs.count(),1)
    assert.equal(await p.locator(".last-words", {hasText:"Песня.mp3"}).count(),1)
  },
  async "edit keeps styles, ids and links"(p) {
    const box = await edit(p, 1)
    assert.equal(await box.inputValue(), text)
    await select(box, 0, 0)
    await p.keyboard.type("О! ")
    await p.keyboard.press("Enter")
    await p.locator(".context-line").waitFor({ state: "detached" })
    const { action } = await last(p)
    assert.equal(action.text, "О! " + text)
    assert.deepEqual(by(action.entities).map((x) => [x.offset, x.length, x.type]), [
      [3, 6, { "@type": "textEntityTypeBold" }],
      [10, 2, { "@type": "textEntityTypeCustomEmoji", custom_emoji_id: id }],
      [13, 3, { "@type": "textEntityTypeTextUrl", url }],
    ])
    assert.equal(await bubble(p, 1).locator("strong").innerText(), "Привет")
    // Reopening shows the same ranges and nothing to save.
    await edit(p, 1)
    assert.equal(await p.getByLabel("Сохранить").isDisabled(), true)
  },
  async "selected text gets its style from the right-click menu"(p) {
    const box = await edit(p, 1)
    const save = p.getByLabel("Сохранить")
    await select(box, 10, 13)
    await style(p, "Курсив")
    await waitRange(p, [10, 13])
    assert.equal(await p.locator(".mirror .m-Italic").innerText(), "мир")
    assert.equal(await save.isEnabled(), true)
    await p.keyboard.press("Control+i")
    assert.equal(await save.isDisabled(), true)
    await select(box, 2, 4)
    await style(p, "Обычный текст")
    await p.keyboard.press("Enter")
    await p.locator(".context-line").waitFor({ state: "detached" })
    const { action } = await last(p)
    assert.equal(action.text, text)
    assert.deepEqual(by(action.entities).map((x) => [x.offset, x.length]), [[0, 2], [4, 2], [7, 2], [10, 3]])
    // Nothing is selected: the menu has no styles to offer.
    await select(box, 0, 0)
    await box.click({ button: "right" })
    assert.deepEqual(await rows(p), ["Вставить"])
  },
  async "cut, copy and paste from the menu"(p) {
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"])
    const box = composer(p)
    await box.click()
    await p.keyboard.type("один два")
    await select(box, 0, 4)
    await style(p, "Вырезать")
    await p.waitForFunction(() => document.querySelector("textarea").value === " два")
    await select(box, 4, 4)
    await style(p, "Вставить")
    await p.waitForFunction(() => document.querySelector("textarea").value === " дваодин")
  },
  async "caption is edited as a caption"(p) {
    const box = await edit(p, 3)
    assert.equal(await box.inputValue(), "Подпись")
    await select(box, 7, 7)
    await p.keyboard.type("!")
    await click(p, "Сохранить")
    const { action } = await last(p)
    assert.equal(action.text, "Подпись!")
    assert.deepEqual(action.entities.map((x) => [x.offset, x.length, x.type["@type"]]), [[0, 7, "textEntityTypeItalic"]])
  },
  async "undo and redo restore styles and emoji ids"(p) {
    const box = await edit(p, 1)
    await select(box, 0, 9)
    await p.keyboard.press("Backspace")
    assert.equal(await box.inputValue(), " мир")
    await p.keyboard.press("Control+z")
    await p.waitForFunction((t) => document.querySelector("textarea").value === t, text)
    assert.equal(await p.locator(".mirror .m-Bold").innerText(), "Привет")
    assert.equal(await p.locator(".mirror .custom-emoji").count(), 1)
    assert.equal(await p.getByLabel("Сохранить").isDisabled(), true)
    await waitRange(p, [0, 9])
    await p.keyboard.press("Control+Shift+z")
    assert.equal(await box.inputValue(), " мир")
  },
  async "compose with emoji, undo and send"(p) {
    const box = composer(p)
    await box.click()
    await p.keyboard.type("жир ")
    await select(box, 0, 3)
    await p.keyboard.press("Control+b")
    await select(box, 4, 4)
    await click(p, "Эмодзи и стикеры")
    await p.getByTitle("Мои эмодзи").click()
    await p.locator('[data-pack="91"] .stickers button').first().click()
    await p.waitForFunction(() => document.querySelector("textarea").value === "жир 🙂")
    await box.focus()
    await p.keyboard.press("Control+z")
    assert.equal(await box.inputValue(), "жир ")
    await p.keyboard.press("Control+y")
    await select(box, 4, 4)
    await p.keyboard.insertText("😂")
    await select(box, 8, 8)
    await p.keyboard.press("Shift+Enter")
    await p.keyboard.type("x")
    await p.keyboard.press("Enter")
    await p.waitForFunction(() => document.querySelector("textarea").value === "")
    const sent = await last(p)
    assert.equal(sent.text, "жир 😂🙂\nx")
    assert.deepEqual(by(sent.entities), [e(0, 3, "Bold"), e(6, 2, "CustomEmoji", { custom_emoji_id: "536832417067129100" })])
    await p.keyboard.press("Control+z")
    assert.equal(await box.inputValue(), "")
  },
  async "emoji panel: Apple font, search in Russian, recent"(p) {
    await click(p, "Эмодзи и стикеры")
    await p.locator(".glyphs button").first().waitFor()
    assert.ok((await p.locator(".glyphs button").count()) < 300)
    assert.equal(await p.locator('.panel-list section[data-group="8"]').count(),1)
    assert.equal(await p.evaluate(() => document.fonts.load("20px 'Potsangram Emoji'", "🙂").then((f) => f.length > 0 && document.fonts.check("20px 'Potsangram Emoji'", "🙂"))), true)
    await p.getByRole("searchbox", { name: "Поиск эмодзи" }).fill("кот")
    const first = p.locator(".glyphs button").first()
    const found = await p.locator(".glyphs button").allInnerTexts()
    assert.ok(found.includes("🐈") && found.length < 80, found.join())
    const chosen = await first.innerText()
    await first.click()
    assert.equal(await composer(p).inputValue(), chosen)
    // The panel closes with Escape, the chat stays open.
    await p.keyboard.press("Escape")
    await p.locator(".emoji-panel").waitFor({ state: "detached" })
    assert.equal(await composer(p).isVisible(), true)
    await click(p, "Эмодзи и стикеры")
    assert.equal(await p.locator(".panel-list section").first().locator("button").first().textContent(), chosen)
  },
  async "styled text lies exactly under the caret"(p) {
    const box = composer(p)
    await box.click()
    const long = "Жирный и курсив 🙂 с переносом на несколько строк, чтобы проверить ширину. ".repeat(4)
    await p.keyboard.insertText(long)
    for (const [a, b, k] of [[0, 6, "b"], [9, 15, "i"], [80, 140, "b"], [90, 170, "i"]]) {
      await select(box, a, b)
      await p.keyboard.press("Control+" + k)
    }
    const [field, mirror, plain] = await p.evaluate(() => {
      const t = document.querySelector("textarea")
      const m = document.querySelector(".mirror")
      const width = (el, style) => {
        const s = document.createElement("span")
        s.style.cssText = "position:absolute;white-space:pre;" + style
        s.textContent = "Жирный и курсив 🙂 ещё"
        el.append(s)
        const w = s.getBoundingClientRect().width
        s.remove()
        return w
      }
      return [t.scrollHeight, m.scrollHeight, [width(m, ""), width(m, "font-style:italic"), width(m, "-webkit-text-stroke:.6px")]]
    })
    assert.ok(Math.abs(field - mirror) < 2, `${field} ${mirror}`)
    assert.ok(plain.every((w) => Math.abs(w - plain[0]) < 0.1), plain.join())
  },
  async "link dialog keeps the selection and Escape closes only itself"(p) {
    const box = await edit(p, 1)
    await select(box, 10, 13)
    await p.keyboard.press("Control+k")
    const field = p.getByLabel("Адрес")
    assert.equal(await field.inputValue(), url)
    await p.keyboard.press("Escape")
    await field.waitFor({ state: "detached" })
    await p.locator(".context-line", { hasText: "Редактирование" }).waitFor()
    await waitRange(p, [10, 13])
    await p.keyboard.press("Control+k")
    await field.fill("javascript:alert(1)")
    assert.equal(await p.getByRole("button", { name: "Применить" }).isDisabled(), true)
    await field.fill("https://t.me/")
    await p.keyboard.press("Enter")
    await field.waitFor({ state: "detached" })
    await click(p, "Сохранить")
    const { action } = await last(p)
    assert.deepEqual(action.entities.filter((x) => x.type.url).map((x) => [x.offset, x.length, x.type.url]), [[10, 3, "https://t.me/"]])
  },
  async "drafts, replies and buttons survive switching chats"(p) {
    const box = composer(p)
    await box.click()
    await p.keyboard.type("черновик")
    await p.keyboard.press("Control+a")
    await p.keyboard.press("Control+b")
    const buttons = () => p.locator(".conversation:not([data-coming]) .composer form button").evaluateAll((l) => l.map((x) => x.ariaLabel))
    for (const name of ["Иван", "Тест", "Избранное", "Иван"]) {
      await p.locator(".dialog-row", { hasText: name }).click()
      await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: name }).waitFor()
      assert.deepEqual(await buttons(), ["Прикрепить", "Эмодзи и стикеры", name === "Тест" ? "Отправить" : "Записать голосовое"])
    }
    await p.locator(".dialog-row", { hasText: "Тест" }).click()
    await p.locator(".mirror .m-Bold", { hasText: "черновик" }).waitFor()
  },
  async "message menu: reply on top, everything in one place, no dots"(p) {
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"])
    const clipboard = () => p.evaluate(() => navigator.clipboard.readText())
    assert.equal(await p.getByText("•••").count(), 0)
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    assert.deepEqual(await rows(p), ["Ответить", "Изменить", "Закрепить", "Копировать текст", "Переслать", "Удалить", "Выбрать"])
    await pick(p, "Копировать текст")
    await p.waitForFunction((t) => navigator.clipboard.readText().then((x) => x === t), text)
    await right(p, bubble(p, 1).locator("a"))
    await pick(p, "Копировать ссылку")
    await p.waitForFunction((t) => navigator.clipboard.readText().then((x) => x === t), url)
    await bubble(p, 1).locator("strong").dblclick()
    await right(p, bubble(p, 1).locator("strong"))
    await pick(p, "Копировать выделенное")
    await p.waitForFunction(() => navigator.clipboard.readText().then((x) => x === "Привет"))
    assert.equal(await clipboard(), "Привет")
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await p.mouse.click(500, 100)
    await p.locator(".sheet.context").waitFor({ state: "detached" })
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Ответить")
    await p.locator(".context-line", { hasText: text }).waitFor()
    assert.equal(await composer(p).evaluate((t) => t === document.activeElement), true)
    await p.keyboard.type("да")
    await p.keyboard.press("Enter")
    await p.locator(".context-line").waitFor({ state: "detached" })
    assert.deepEqual(await last(p).then((c) => [c.kind, c.answer]), ["send", 1])
  },
  async "forwarding and deleting"(p) {
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Переслать")
    assert.equal(await p.locator(".people button").first().innerText(), "Избранное")
    // Several chats at once, with own words, without the name of the author.
    await p.locator(".people button", { hasText: "Иван" }).click()
    await p.locator(".people button", { hasText: "Избранное" }).click()
    await sheet(p).getByRole("button", { name: "Без имени автора" }).click()
    await sheet(p).getByLabel("Добавить слова").fill("Смотри")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/share.png" })
    await sheet(p).getByRole("button", { name: "Переслать · 2" }).click()
    await p.locator(".share").waitFor({ state: "detached" })
    const sent = await p.evaluate(() => window.calls.filter((c) => c.kind === "many"))
    assert.deepEqual(sent.map((c) => [c.chat, c.ids, c.action]), [2, 7].map((target) => [1, [1], { kind: "forward", target, text: "Смотри", copy: true, bare: false }]))
    await p.getByText("Переслано в 2 чата.").waitFor()
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Удалить")
    await sheet(p).getByText("Удалить и у собеседника (Тест)").click()
    await sheet(p).getByRole("button", { name: "Удалить", exact: true }).click()
    assert.deepEqual((await last(p)).action, { kind: "delete", revoke: true })
    await bubble(p, 1).waitFor({ state: "detached" })
  },
  async "several messages are chosen, copied, forwarded and deleted"(p) {
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Выбрать")
    const bar = p.locator(".pick-bar")
    await bar.getByText("1 сообщение").waitFor()
    // A press on a message only chooses it: the photo does not open.
    await bubble(p, 4).click()
    await bar.getByText("2 сообщения").waitFor()
    assert.equal((await invoked(p, "viewer")).length, 0)
    // With Shift everything up to the pressed one.
    await bubble(p, 6).click({ modifiers: ["Shift"] })
    const chosen = await p.locator('.entry[aria-selected="true"]').count()
    assert.ok(chosen >= 4, String(chosen))
    if (process.env.SHOTS) await p.waitForTimeout(300)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/pick.png" })
    await p.keyboard.press("Escape")
    await bar.waitFor({ state: "detached" })
    await composer(p).waitFor()
    // The words of several people are copied with their names.
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Выбрать")
    await bubble(p, 3).click()
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await bar.getByLabel("Копировать текст").click()
    await bar.waitFor({ state: "detached" })
    const copied = await p.evaluate(() => navigator.clipboard.readText())
    // Windows puts its own line ends on the clipboard.
    assert.match(copied, /^.+, \[.+\]\r?\nПривет/)
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    await pick(p, "Выбрать")
    await bubble(p, 3).click()
    await bar.getByLabel("Удалить").click()
    await sheet(p).getByText("Удалить и у собеседника (Тест)").click()
    await sheet(p).getByRole("button", { name: "Удалить", exact: true }).click()
    await bubble(p, 1).waitFor({ state: "detached" })
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "many")), { kind: "many", chat: 1, ids: [1, 3], action: { kind: "delete", revoke: true } })
    await composer(p).waitFor()
  },
  async "photos of one post lie side by side"(_, open) {
    const shot = (id, w, h, more) => message(id, "Фото", [], { plain: false, album: "77", attachment: file("photo", id % 2 ? "photo1.jpg" : "photo2.jpg", { width: w, height: h, ready: true }), ...more })
    const { page: p, errors } = await open([
      message(1, "Смотри, что привезли"),
      shot(2, 1200, 800), shot(3, 800, 1200), shot(4, 1600, 900), shot(5, 1000, 1000), shot(6, 900, 1300, { caption: "Пять фото из отпуска" }),
      message(9, "Красота!", [], { out: true }),
      ...["Смета.xlsx", "Договор.pdf"].map((name, i) => message(20 + i, "Файл", [], { plain: false, album: "78", attachment: file("file", name, { ready: true }), caption: i ? "Оба файла" : null })),
    ])
    const album = p.locator(".album")
    await album.waitFor()
    assert.equal(await p.locator(".entry .bubble").count(), 4)
    assert.equal(await album.locator(".picture").count(), 5)
    // The tiles do not overlap and fill the frame.
    const frame = await album.boundingBox()
    const tiles = await album.locator(".picture").evaluateAll((l) => l.map((x) => x.getBoundingClientRect().toJSON()))
    const area = tiles.reduce((s, t) => s + t.width * t.height, 0)
    assert.ok(area / (frame.width * frame.height) > 0.95, String(area / (frame.width * frame.height)))
    // The words belong to the whole post, the menu to the pressed photo.
    await p.getByText("Пять фото из отпуска").waitFor()
    await right(p, album.locator(".picture").nth(1))
    await pick(p, "Выбрать")
    await p.locator(".pick-bar").getByText("5 сообщений").waitFor()
    await p.keyboard.press("Escape")
    assert.equal(await p.locator(".album-files .document").count(), 2)
    if (process.env.SHOTS) await p.waitForTimeout(300)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/album.png" })
    assert.deepEqual(errors, [])
  },
  async "several files go in one post, without a sound or later"(p) {
    const paste = (names) => p.evaluate(async (names) => {
      const c = document.createElement("canvas")
      c.width = 300
      c.height = 200
      c.getContext("2d").fillRect(0, 0, 300, 200)
      const blob = await new Promise((f) => c.toBlob(f, "image/png"))
      const data = new DataTransfer()
      for (const n of names) data.items.add(new File([blob], n, { type: n.endsWith(".pdf") ? "application/pdf" : "image/png" }))
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    }, names)
    await paste(["a.png", "b.png"])
    const box = p.locator("dialog.attached")
    await box.getByText("Отправить 2 фото").waitFor()
    // More of them while the window is open.
    await paste(["c.pdf"])
    await box.getByText("Отправить 3 файла").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/attach.png" })
    await box.getByLabel("Убрать b.png").click()
    assert.equal((await p.evaluate(() => window.calls.findLast((c) => c.kind === "discard"))).token, "t2")
    await box.getByRole("button", { name: "Без сжатия" }).click()
    await box.getByRole("button", { name: "По отдельности" }).click()
    await box.getByLabel("Подпись").fill("Бумаги")
    await box.getByRole("button", { name: "Отправить", exact: true }).click({ button: "right" })
    await pick(p, "Без звука")
    await box.waitFor({ state: "detached" })
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.deepEqual([sent.attachments, sent.raw, sent.apart, sent.text, sent.how], [["t1", "t3"], true, true, "Бумаги", { silent: true }])
    // Later: the usual moments, or any other.
    await composer(p).fill("С днём рождения!")
    await p.getByRole("button", { name: "Отправить", exact: true }).click({ button: "right" })
    await pick(p, "Отправить позже")
    const when = p.locator("dialog.when")
    await when.getByRole("button", { name: "Завтра в 9:00" }).click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/when.png" })
    await when.getByRole("button", { name: "Отправить завтра в 09:00" }).click()
    await p.waitForFunction(() => window.calls.findLast((c) => c.kind === "send")?.how?.at)
    const at = new Date((await p.evaluate(() => window.calls.findLast((c) => c.kind === "send").how.at)) * 1000)
    assert.deepEqual([at.getHours(), at.getMinutes(), Math.round((at - Date.now()) / 864e5) <= 2], [9, 0, true])
    await p.getByText("Сообщение ждёт своего времени.").waitFor()
    // What waits has its own window.
    await p.evaluate(() => {
      const at = Math.floor(Date.now() / 1000) + 7200
      window.told = { waiting: [{ at, message: { ...window.blank, id: 501, text: "Не забудь паспорт", out: true, entities: [] } }] }
      dialogs[0].scheduled = true
      bump()
    })
    await p.getByLabel("Отложенные сообщения").click()
    await p.locator("dialog.peek .bubble", { hasText: "Не забудь паспорт" }).click({ button: "right" })
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/waiting.png" })
    await pick(p, "Отправить сейчас")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "planned"))
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "planned")), { kind: "planned", chat: 1, id: 501, action: { kind: "now" } })
  },
  async "sent words do not come back from their own draft"(p) {
    const field = p.locator(".composer textarea")
    await field.fill("Быстрое слово")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "draft" && c.text === "Быстрое слово"))
    await field.press("Enter")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "")
    const draft = (text) => p.evaluate((text) => ((dialogs[0].draft = { text, entities: [], answer: 0, date: 1 }), bump()), text)
    // Telegram repeats what was saved, a moment too late.
    await draft("Быстрое слово")
    await p.waitForTimeout(300)
    assert.equal(await field.inputValue(), "")
    // Another device still gets through, even with the same words.
    await draft("С телефона")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "С телефона")
    await draft("Быстрое слово")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "Быстрое слово")
  },
  async "late echoes of two drafts bring neither of them back"(p) {
    const field = p.locator(".composer textarea")
    const saved = (text) => p.waitForFunction((text) => window.calls.findLast((c) => c.kind === "draft")?.text === text, text)
    const echo = (text) => p.evaluate((text) => ((dialogs[0].draft = text && { text, entities: [], answer: 0, date: 1 }), bump()), text)
    await field.fill("Первое")
    await saved("Первое")
    await field.fill("Второе")
    await saved("Второе")
    await field.press("Enter")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "")
    for (const text of ["Первое", "Второе", null]) {
      await echo(text)
      await p.waitForTimeout(200)
      assert.equal(await field.inputValue(), "", String(text))
    }
    await p.waitForTimeout(1700)
    assert.ok(!["Первое"].includes(await p.evaluate(() => window.calls.findLast((c) => c.kind === "draft").text)))
    // After that the phone is heard again.
    await echo("С телефона")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "С телефона")
  },
  async "an unfinished message is the same on all devices"(p) {
    // It came from the phone.
    await p.evaluate(() => {
      dialogs[0].draft = { text: "Начал на телефоне", entities: [], answer: 0, date: 1 }
      dialogs[1].draft = { text: "Позвони мне", entities: [], answer: 0, date: 1 }
      bump()
    })
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "Начал на телефоне")
    await p.locator(".dialog-row", { hasText: "Черновик" }).getByText("Позвони мне").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/draft.png" })
    await composer(p).fill("Начал на телефоне, дописал здесь")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "draft"), null, { timeout: 4000 })
    assert.equal((await p.evaluate(() => window.calls.findLast((c) => c.kind === "draft"))).text, "Начал на телефоне, дописал здесь")
    // What is written here is not lost when something else comes from there.
    await composer(p).fill("Важное")
    await p.evaluate(() => {
      dialogs[0].draft = { text: "Другое", entities: [], answer: 0, date: 2 }
      bump()
    })
    await p.waitForTimeout(150)
    assert.equal(await composer(p).inputValue(), "Важное")
    // Leaving the chat saves it at once.
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.waitForFunction(() => window.calls.findLast((c) => c.kind === "draft")?.text === "Важное")
  },
  async "names, tags and emoji are offered while writing"(p) {
    await p.evaluate(() => {
      dialogs[0].kind = "group"
      window.told = { mention: (r) => [{ id: 31, title: "Аня", username: "anya", avatar: 501, emoji: "", premium: false }, { id: 32, title: "Пётр Без Имени", username: "", avatar: 0, emoji: "", premium: false }].filter((x) => x.title.toLowerCase().startsWith(r.query.toLowerCase())), commands: { commands: [{ name: "start", about: "Начать", bot: "games_bot" }], button: "" } }
      window.got.searchEmojis = { emoji_keywords: [{ emoji: "🐱", keyword: "кот" }, { emoji: "😺", keyword: "кот" }] }
      bump()
    })
    const box = composer(p)
    await box.click()
    await p.keyboard.type("Hi @")
    const list = p.locator(".suggest")
    await list.getByText("Пётр").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/suggest.png" })
    await p.keyboard.press("ArrowDown")
    await p.keyboard.press("Enter")
    await list.waitFor({ state: "detached" })
    // Somebody without a public name is named by a link to him.
    assert.equal(await box.inputValue(), "Hi Пётр Без Имени ")
    await p.keyboard.type("@")
    await list.getByText("Аня").waitFor()
    await p.keyboard.press("Tab")
    assert.equal(await box.inputValue(), "Hi Пётр Без Имени @anya ")
    await p.keyboard.type(":ko")
    await list.getByText("🐱").waitFor()
    await p.keyboard.press("Enter")
    await p.keyboard.press("Enter")
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.equal(sent.text, "Hi Пётр Без Имени @anya 🐱 ")
    assert.deepEqual(sent.entities, [{ offset: 3, length: 14, type: { "@type": "textEntityTypeMentionName", user_id: 32 } }])
    await p.keyboard.type("/st")
    await list.getByText("Начать").waitFor()
    await p.keyboard.press("Enter")
    assert.equal(await box.inputValue(), "/start@games_bot ")
    // A mention and a new reaction are one press away.
    await p.evaluate(() => {
      Object.assign(dialogs[0], { mentions: 2, hearts: 1 })
      window.told.unseen = (r) => (r.hearts ? 1 : 3)
      bump()
    })
    await p.getByLabel("К упоминанию").click()
    await p.locator(".entry.matched", { has: bubble(p, 3) }).waitFor()
    await p.getByLabel("К новой реакции").click({ button: "right" })
    await p.waitForFunction(() => window.calls.some((c) => c.name === "readAllChatReactions"))
  },
  async "links of Telegram open here, others show what is behind them"(p) {
    await p.evaluate(() => {
      const link = { url: "https://example.com/news", site: "Example", title: "Заголовок статьи", text: "Короткое описание того, что написано на странице.", large: false, above: false, video: false, duration: 0, photo: null }
      state.newer = false
      window.told = {
        preload: link,
        follow: (r) => (r.url.includes("+") ? { kind: "invite", link: r.url, title: "Клуб походников", text: "Ходим по выходным", members: 128, channel: false, request: true, paid: false, photo: null, people: [{ id: 31, title: "Аня", avatar: 501 }] } : r.url.includes("ivan") ? { kind: "user", user: 2 } : { kind: "message", chat: 1, id: 3 }),
        posts: [{ id: 700, text: "Старое сообщение, которого нет на экране", sender: "Аня", out: false }],
      }
      window.said = (m) => { window.chats[1].push({ ...window.blank, date: Math.floor(Date.now() / 1000), ...m }); bump() }
      window.said({ id: 41, text: "Читай https://example.com/news", entities: [{ "@type": "textEntity", offset: 6, length: 24, type: { "@type": "textEntityTypeUrl" } }], link })
      window.said({ id: 42, text: "Заходи: https://t.me/+abc и спроси @ivan", entities: [{ "@type": "textEntity", offset: 8, length: 17, type: { "@type": "textEntityTypeUrl" } }, { "@type": "textEntity", offset: 35, length: 5, type: { "@type": "textEntityTypeMention" } }] })
      window.said({ id: 43, text: "Да, именно так", reply: 700, quote: "", entities: [] })
      window.said({ id: 44, text: "Вот про это", reply: 700, quote: "которого нет", entities: [] })
    })
    const card = bubble(p, 41).locator(".link-card")
    await card.getByText("Заголовок статьи").waitFor()
    // An answered message that is not loaded is shown all the same.
    await bubble(p, 43).getByText("Старое сообщение").waitFor()
    await bubble(p, 44).getByText("которого нет", { exact: true }).waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/links.png" })
    await bubble(p, 42).locator("a").click()
    const enter = p.locator("dialog.enter")
    await enter.getByText("Клуб походников").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/enter.png" })
    await enter.getByRole("button", { name: "Подать заявку" }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "join" && c.link === "https://t.me/+abc"))
    await bubble(p, 42).getByText("@ivan").click()
    await p.locator("dialog.profile").waitFor()
    await p.keyboard.press("Escape")
    // The preview of the own link can be left out.
    await composer(p).fill("example.com/news")
    await p.getByLabel("Без предпросмотра ссылки").click()
    await p.keyboard.press("Enter")
    await composer(p).press("Enter")
    await p.waitForFunction(() => window.calls.findLast((c) => c.kind === "send")?.plain === true)
    // Only a part of a message is answered.
    await p.evaluate(() => {
      const words = document.querySelector('.bubble[data-mid="1"] .rich')
      const range = document.createRange()
      range.selectNodeContents(words.querySelector("strong"))
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })
    await bubble(p, 1).locator("strong").click({ button: "right" })
    await pick(p, "Ответить на цитату")
    await p.locator(".context-line", { hasText: "Ответ на цитату" }).getByText("Привет", { exact: true }).waitFor()
    await composer(p).fill("И тебе")
    await composer(p).press("Enter")
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.deepEqual([sent.answer, sent.quote.text, sent.quote.position, sent.quote.entities.length], [1, "Привет", 0, 1])
  },
  async "people of the whole Telegram are found, groups and channels are made"(p) {
    await p.evaluate(() => {
      window.told = { find: [{ id: 2, title: "Иван", username: "" }, { id: 90, title: "Иванна Чужая", avatar: 501, emoji: "", premium: false, verified: false, username: "ivanna", status: { kind: "offline", at: 1 } }, { id: -91, title: "Иваново сегодня", avatar: 0, emoji: "", premium: false, verified: true, username: "ivanovo", status: { kind: "channel", members: 5200 } }] }
    })
    const search = p.getByLabel("Поиск по чатам")
    await search.fill("Иван")
    const found = p.locator(".found")
    await found.getByText("Иваново сегодня").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/found.png" })
    // Those who are in the list already are not repeated.
    assert.equal(await found.locator(".dialog-row").count(), 2)
    await found.getByText("Иваново сегодня").click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "visit" && c.chat === -91))
    await search.fill("")
    await p.getByLabel("Меню", { exact: true }).click()
    await p.getByText("Создать группу").click()
    const people = p.locator("dialog.share")
    await people.locator(".people button").first().click()
    await people.getByRole("button", { name: "Дальше · 1" }).click()
    const made = p.locator("dialog.new-chat")
    await made.getByLabel("Название").fill("Поход")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/group.png" })
    await made.getByRole("button", { name: "Создать", exact: true }).click()
    await made.waitFor({ state: "detached" })
    const group = await p.evaluate(() => window.calls.findLast((c) => c.kind === "create"))
    assert.deepEqual([group.title, group.channel, group.users.length], ["Поход", false, 1])
    await p.getByLabel("Меню", { exact: true }).click()
    await p.getByText("Создать канал").click()
    await made.getByLabel("Название").fill("Заметки")
    await made.getByLabel("Описание").fill("Обо всём")
    await made.getByRole("button", { name: "Создать", exact: true }).click()
    await p.waitForFunction(() => window.calls.findLast((c) => c.kind === "create")?.channel)
  },
  async "deleted messages stay, with their own menu"(p) {
    const gone = bubble(p, 8)
    // Only a bin and a dashed frame, no words.
    assert.equal(/удал/i.test(await gone.innerText()), false)
    assert.equal(await gone.locator(".deleted svg").count(), 1)
    assert.equal(await gone.evaluate((b) => getComputedStyle(b).outlineStyle), "dashed")
    await gone.locator(".wave").waitFor()
    await right(p, gone, { x: 60, y: 8 })
    // Telegram knows nothing about it any more, so nothing may be asked.
    assert.deepEqual(await rows(p), ["Сохранить как…", "Выбрать", "Убрать с компьютера"])
    await pick(p, "Сохранить как…")
    assert.equal((await invoked(p, "save_attachment")).length, 1)
    assert.equal((await invoked(p, "inspect")).filter((o) => o.request.id === 8).length, 0)
    await right(p, gone, { x: 60, y: 8 })
    await pick(p, "Убрать с компьютера")
    await gone.waitFor({ state: "detached" })
    assert.deepEqual((await last(p)).action, { kind: "forget" })
    assert.ok((await bubble(p, 9).innerText()).includes("не успело сохраниться"))
  },
  async "history of edits"(p) {
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await pick(p, "История правок")
    assert.deepEqual(await p.locator(".version p").allInnerTexts(), ["Встретимся в восемь", "Встретимся в семь"])
  },
  async "history of edits pages past thirty versions"(p) {
    await p.evaluate(() => {
      window.versions = Array.from({ length: 32 }, (_, i) => ({ seq: 32 - i, text: "Правка " + (32 - i) }))
    })
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await pick(p, "История правок")
    await sheet(p).getByText("Показать ещё").click()
    await sheet(p).getByText("Правка 1", { exact: true }).waitFor()
    assert.deepEqual(await p.locator(".version p").allInnerTexts(), Array.from({ length: 32 }, (_, i) => "Правка " + (32 - i)))
    assert.equal(await sheet(p).getByText("Показать ещё").count(), 0)
    await p.keyboard.press("Escape")
    await sheet(p).waitFor({ state: "detached" })
  },
  async "voice: own player, no labels, no save button"(p) {
    const v = bubble(p, 5)
    const words = await v.innerText()
    assert.ok(!/Голосовое|Сохранить/.test(words), words)
    assert.equal(await p.locator("audio[controls], video[controls]").count(), 0)
    // The whole wave is one element, its bars are a mask.
    assert.match(await v.locator(".wave i").evaluate((e) => getComputedStyle(e).maskImage), /svg/)
    const share = () => p.evaluate(() => parseFloat(document.querySelector('[data-mid="5"] .wave i').style.backgroundSize))
    const before = await v.evaluate((e) => e.offsetWidth)
    await v.getByLabel("Слушать").click()
    await v.getByLabel("Пауза").waitFor()
    await p.waitForFunction(() => parseFloat(document.querySelector('[data-mid="5"] .wave i').style.backgroundSize) > 2)
    // Only the player above the chat controls playback speed.
    assert.equal(await v.evaluate((e) => e.offsetWidth), before)
    assert.equal(await v.getByTitle("Скорость").count(), 0)
    await p.locator(".player-speed").click()
    assert.equal(await p.locator(".player-speed").innerText(), "1.5×")
    const wide = await v.locator(".wave").boundingBox()
    await v.locator(".wave").click({ position: { x: wide.width * 0.8, y: 8 } })
    await p.waitForFunction(() => parseFloat(document.querySelector('[data-mid="5"] .wave i').style.backgroundSize) > 70)
    assert.ok((await share()) <= 100)
    await v.getByLabel("Пауза").click()
    assert.deepEqual(await last(p).then((c) => c.action), { kind: "listen" })
    await right(p, v, { x: 60, y: 6 })
    assert.ok((await rows(p)).includes("Сохранить как…"))
  },
  async "files and photos: no labels, photo opens in its own window"(p) {
    const f = bubble(p, 6)
    assert.ok((await f.innerText()).startsWith("Договор.pdf"))
    assert.ok(!(await f.innerText()).includes("Файл"))
    await f.locator(".document").click()
    assert.equal((await invoked(p, "save_attachment")).length, 1)
    const photo = bubble(p, 4)
    assert.ok(!(await photo.innerText()).includes("Фото"))
    await photo.locator("img").waitFor()
    await photo.getByLabel("Открыть фото").click()
    assert.equal((await invoked(p, "viewer")).length, 1)
    assert.equal(await p.locator("dialog[open]").count(), 0)
  },
  async "statuses, typing and profiles"(p) {
    const head = p.locator(".chat-head small")
    assert.equal(await head.innerText(), "был(а) 5 минут назад")
    await p.evaluate(() => ((state.presence = { kind: "online", at: 0 }), bump()))
    await p.waitForFunction(() => document.querySelector(".chat-head small").textContent === "в сети")
    await p.evaluate(() => ((state.typing = { name: "", action: "печатает" }), bump()))
    await p.waitForFunction(() => document.querySelector(".chat-head small").textContent.startsWith("печатает"))
    await p.getByLabel("Открыть профиль").click()
    await p.locator(".facts").waitFor()
    const card = await sheet(p).innerText()
    for (const part of ["Тест", "+7 900 000 00 00", "@name1", "Люблю горы", "5 июня", "Общие группы\n2", "Фотографии\n23"]) assert.ok(card.includes(part), part)
    assert.equal(await p.locator(".conversation").getByText("Архив").count(), 0)
  },
  async "main menu, account and settings"(p) {
    await p.getByLabel("Меню").click()
    await p.getByText("+79000000000").waitFor()
    await click(p, "Мой профиль")
    await sheet(p).getByText("@name7").first().waitFor()
    assert.deepEqual(await sheet(p).locator(".card-actions button").allInnerTexts(), ["Новое фото", "История", "Изменить"])
    // The own profile leads to the account, and from there back to all settings.
    await click(p, "Изменить")
    await sheet(p).getByText("День рождения").waitFor()
    const open = async (name) => {
      if (await p.getByLabel("Назад к настройкам").count()) await p.getByLabel("Назад к настройкам").click()
      await p.locator(".settings .row", { hasText: name }).click()
    }
    await open("Кастомизация")
    await click(p, "Светлая")
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), "light")
    await p.getByRole("tab", { name: "Обои" }).click()
    await click(p, "Закат")
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".wall")).backgroundImage.includes("160deg"))
    await click(p, "Своя картинка")
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".wall")).backgroundImage.includes("rgmedia.localhost/wallpaper"))
    await open("Удалённые сообщения")
    await sheet(p).getByRole("combobox").selectOption({ label: "до 50 МБ" })
    await p.waitForFunction(() => window.base.limit === 50 * 1048576)
    await p.getByLabel("Назад к настройкам").click()
    assert.equal(await sheet(p).getByText("Фильтры").count(), 0)
    await open("Устройства")
    await sheet(p).getByText("iPhone").waitFor()
    await click(p, "Завершить")
    await click(p, "Точно завершить")
    assert.deepEqual(await last(p), { kind: "terminate", session: "22" })
    await p.keyboard.press("Escape")
    // A restart keeps all of it.
    await p.reload()
    await bubble(p, 8).waitFor()
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), "light")
  },
  async "voice is recorded while the button is held"(p) {
    const button = p.getByLabel("Записать голосовое")
    const { x, y, width, height } = await button.boundingBox()
    const at = [x + width / 2, y + height / 2]
    const hold = async () => {
      await p.mouse.move(...at)
      await p.mouse.down()
      await p.locator(".rec-time").waitFor()
      await p.waitForTimeout(1200)
    }
    const voices = () => p.evaluate(() => window.calls.filter((c) => c.kind === "voice").length)
    await hold()
    await p.mouse.up()
    await p.locator(".recorder").waitFor({ state: "detached" })
    assert.equal((await last(p)).audio.slice(0, 6), "T2dnUw")
    // To the left: nothing is sent.
    await hold()
    await p.mouse.move(at[0] - 120, at[1], { steps: 4 })
    await p.locator(".recorder").waitFor({ state: "detached" })
    await p.mouse.up()
    assert.equal(await voices(), 1)
    // Up: goes on without hands, can be listened to.
    await hold()
    await p.mouse.move(at[0], at[1] - 90, { steps: 4 })
    await p.mouse.up()
    await p.getByLabel("Остановить и посмотреть").click()
    // Listened to on a strip that lies evenly in the field, with a button on each side.
    const strip = p.locator(".recorded")
    await strip.waitFor()
    const [pill, line, bin, go] = await Promise.all([p.locator(".recorder .line-pill"), strip, p.getByLabel("Удалить запись"), p.getByLabel("Отправить запись")].map((l) => l.boundingBox()))
    assert.ok(Math.abs(line.y - pill.y - (pill.y + pill.height - line.y - line.height)) < 1.5, JSON.stringify([pill, line]))
    assert.ok(Math.abs(line.x - pill.x - (pill.x + pill.width - line.x - line.width)) < 1.5, JSON.stringify([pill, line]))
    assert.deepEqual([bin.y, go.y, bin.x + bin.width < pill.x, go.x > pill.x + pill.width], [pill.y, pill.y, true, true])
    assert.match(await strip.innerText(), /^0:0\d$/)
    await click(p, "Отправить запись")
    await p.locator(".recorder").waitFor({ state: "detached" })
    assert.equal(await voices(), 2)
    // What could not be sent is not lost: the same button sends it once more.
    await p.evaluate(() => (window.refuse = "RIGHTS"))
    await hold()
    await p.mouse.up()
    await p.getByText("Не удалось отправить").waitFor()
    const sound = () => p.evaluate(() => window.calls.filter((c) => c.kind === "voice").at(-1).audio)
    const said = await sound()
    await p.evaluate(() => delete window.refuse)
    await click(p, "Отправить запись")
    await p.locator(".recorder").waitFor({ state: "detached" })
    assert.deepEqual([await sound(), await voices()], [said, 4])
    // Without a mouse.
    await button.focus()
    await p.keyboard.press("Enter")
    await p.locator(".rec-time").waitFor()
    await click(p, "Удалить запись")
    assert.equal(await composer(p).isVisible(), true)
  },
  async "a click switches to round videos"(p) {
    await click(p, "Записать голосовое")
    const button = p.getByLabel("Записать кружок")
    const { x, y } = await button.boundingBox()
    await p.mouse.move(x + 10, y + 10)
    await p.mouse.down()
    await p.locator(".rec-time").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/round.png" })
    await p.waitForTimeout(2300)
    await p.mouse.up()
    await p.locator(".recorder").waitFor({ state: "detached" })
    const sent = await last(p)
    assert.deepEqual([sent.kind, sent.length, sent.duration >= 1], ["round", 384, true])
    const clip = Buffer.from(sent.video, "base64")
    if (process.env.SHOTS) fs.writeFileSync(process.env.SHOTS + "/round.mp4", clip)
    assert.equal(clip.toString("latin1", 4, 8), "ftyp")
    const size = await p.evaluate(async (src) => {
      const v = Object.assign(document.createElement("video"), { src: URL.createObjectURL(await new Response(Uint8Array.from(atob(src), (c) => c.charCodeAt(0))).blob()), muted: true })
      await v.play()
      await new Promise((f) => setTimeout(f, 500))
      return [v.videoWidth, v.videoHeight, v.currentTime > 0.1, v.duration > 1.5]
    }, sent.video)
    assert.deepEqual(size, [384, 384, true, true])
  },
  async "stickers and single emoji"(p) {
    const one = bubble(p, 2)
    await one.locator("canvas").waitFor()
    assert.equal((await one.innerText()).includes("🙂"), false)
    assert.equal(await moves(one.locator("canvas")), true)
    // The user's own packs come first, then a search by mood.
    await click(p, "Эмодзи и стикеры")
    await click(p, "Стикеры")
    await p.locator('[data-pack="81"] [data-drawn]').first().waitFor()
    assert.deepEqual(await p.locator(".packs h4").allInnerTexts(), ["Недавние", "Мои стикеры", "Пёсели"])
    await p.getByTitle("Пёсели").click()
    await p.locator('[data-pack="82"] [data-drawn]').first().waitFor()
    await p.locator('[data-pack="82"] .stickers button').first().click()
    assert.deepEqual(await last(p).then((c) => [c.kind, c.file]), ["sticker", 8200])
    await p.locator(".emoji-panel").waitFor({ state: "detached" })
    // The name of a set opens it.
    await click(p, "Эмодзи и стикеры")
    await click(p, "Стикеры")
    await p.locator('[data-pack="82"] h4 button').click()
    await p.locator(".pack-sheet").waitFor()
    assert.equal(await p.evaluate(() => window.invoked.findLast(([c, o]) => c === "inspect" && o.request.kind === "set")[1].request.id), "82")
  },
  async "own custom emoji and the recent ones"(p) {
    await click(p, "Эмодзи и стикеры")
    // One ribbon: the usual groups, further to the right the packs of Premium.
    assert.deepEqual(await p.locator(".emoji-panel nav button").allInnerTexts(), ["Эмодзи", "Стикеры", "GIF"])
    assert.deepEqual((await p.locator(".ribbon button").evaluateAll((l) => l.map((b) => b.title))).slice(-3), ["Флаги", "Мои эмодзи", "Котики"])
    await p.getByTitle("Котики").click()
    await p.locator('[data-pack="92"] [data-drawn]').first().waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/packs.png" })
    await p.locator('[data-pack="92"] .stickers button').nth(1).click()
    const custom = "536832417067129201"
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage["potsangram.settings"]).recentCustom), [custom])
    await p.getByTitle("Смайлы",{exact:true}).click()
    await p.locator(".glyphs button", { hasText: "😀" }).first().click()
    await click(p, "Стикеры")
    await click(p, "Эмодзи")
    // Both kinds are among the recent ones, the last one is first.
    const recent = p.locator('[data-group="recent"] .glyphs button')
    await recent.locator("img").waitFor()
    assert.equal(await recent.first().innerText(), "😀")
    assert.equal(await recent.nth(1).locator("img").count(), 1)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ribbon.png" })
    await p.getByRole("searchbox", { name: "Поиск эмодзи" }).fill("кот")
    await p.locator(".panel-list h4", { hasText: "Премиум" }).waitFor()
  },
  async "menu of a chat in the list"(p) {
    const row = p.locator(".dialog-row", { hasText: "Иван" })
    const menu = async () => {
      await row.click({ button: "right" })
      await p.locator(".sheet.context").waitFor()
    }
    await menu()
    const list = await rows(p)
    for (const name of ["Позвонить", "Закрепить", "Без звука", "Изменить контакт", "Отправить подарок", "Обои чата", "Заблокировать", "Удалить чат"]) assert.ok(list.includes(name), name)
    await pick(p, "Без звука")
    await pick(p, "На 8 часов")
    assert.deepEqual(await last(p), { kind: "dialog", chat: 2, action: { kind: "mute", seconds: 28800 } })
    await menu()
    await pick(p, "Изменить контакт")
    await sheet(p).getByLabel("Имя").fill("Ваня")
    await click(p, "Сохранить")
    assert.deepEqual(await last(p), { kind: "contact", user: 2, first: "Ваня", last: "", phone: "79000000000", share: false })
    // A gift is paid only after its price has been confirmed.
    await menu()
    await pick(p, "Отправить подарок")
    await p.locator(".gifts button").nth(1).click()
    await sheet(p).getByPlaceholder("Пожелание").fill("Ура")
    assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "gift")), false)
    await p.getByRole("button", { name: "Подарить за 25" }).click()
    await p.getByText("Подарок отправлен.").waitFor()
    assert.deepEqual(await last(p), { kind: "gift", user: 2, gift: "1", stars: 25, text: "Ура", private: false })
    await menu()
    await pick(p, "Удалить чат")
    await sheet(p).getByRole("checkbox").check()
    await click(p, "Удалить чат")
    assert.deepEqual((await last(p)).action, { kind: "delete", revoke: true })
    // A small group would stay in the list after its member has gone.
    for (const [kind, name, end] of [["group", "Выйти из группы", ["leave", "delete"]], ["channel", "Выйти из канала", ["leave"]]]) {
      await p.evaluate((kind) => (Object.assign(dialogs[1], { kind }), (window.calls = []), bump()), kind)
      await menu()
      await pick(p, name)
      await sheet(p).getByRole("button", { name }).click()
      await p.waitForTimeout(200)
      assert.deepEqual(await p.evaluate(() => window.calls.filter((c) => c.kind === "dialog").map((c) => c.action)), end.map((kind) => (kind === "delete" ? { kind, revoke: false } : { kind })))
    }
  },
  async "no browser menu anywhere, but text can be copied"(p) {
    const shown = (selector) => p.evaluate((q) => {
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })
      document.querySelector(q).dispatchEvent(e)
      return !e.defaultPrevented
    }, selector)
    for (const q of [".chat-head", "aside header", ".composer", "body"]) assert.equal(await shown(q), false, q)
    const search = p.getByLabel("Поиск по чатам")
    await search.fill("горы")
    await search.click({ button: "right" })
    await p.locator(".sheet.context").waitFor()
    assert.ok((await rows(p)).includes("Вставить"))
    await p.keyboard.press("Escape")
    const stopped = await p.evaluate(() => ["F5", "r"].map((key) => {
      const e = new KeyboardEvent("keydown", { key, code: key === "r" ? "KeyR" : key, ctrlKey: key === "r", bubbles: true, cancelable: true })
      document.body.dispatchEvent(e)
      return e.defaultPrevented
    }))
    assert.deepEqual(stopped, [true, true])
  },
  async "profile photo selection, range, rights and cancellation"(p) {
    await p.getByLabel("Открыть профиль").click()
    await sheet(p).getByRole("button",{name:"Фотографии 23"}).click()
    const photos = p.locator(".profile .shots button")
    const bar = p.locator(".profile .pick-bar")
    const pickOne = async () => {
      await photos.first().click({button:"right"})
      for (const name of ["Показать в чате","Копировать изображение","Сохранить как…","Выбрать"]) assert.ok((await rows(p)).includes(name))
      await pick(p,"Выбрать")
    }
    await photos.first().waitFor()
    const before = await photos.first().boundingBox()
    await pickOne()
    await photos.nth(2).click({modifiers:["Shift"]})
    await bar.getByText("Выбрано 3").waitFor()
    assert.deepEqual(await photos.first().boundingBox(),before)
    await checkThemes(p,"selected-photos",sheet(p),async () =>
      assert.equal(await p.locator(".shots [aria-checked=true]").count(),3))
    await p.keyboard.press("Escape")
    await bar.waitFor({state:"detached"})
    await pickOne()
    await click(p,"Отменить выбор")
    await pickOne()
    await photos.nth(1).click()
    await p.evaluate(() => window.rights = {forward:false,local:false,all:false})
    await click(p,"Удалить")
    await p.getByText("Не все эти сообщения можно удалить.").waitFor()
    await click(p,"Переслать")
    await p.getByText("Эти сообщения нельзя переслать.").waitFor()
    await p.evaluate(() => window.rights = {})
    await click(p,"Переслать")
    await sheet(p).getByRole("checkbox",{name:"Иван"}).click()
    await sheet(p).getByRole("button",{name:"Переслать",exact:true}).click()
    assert.deepEqual((await last(p)).ids,[100,99])
    assert.equal((await last(p)).action.target,2)
    await pickOne()
    await photos.nth(1).click()
    await click(p,"Удалить")
    await sheet(p).getByRole("button",{name:"Удалить",exact:true}).click()
    await bar.waitFor({state:"detached"})
    assert.equal(await photos.count(),9)
    assert.deepEqual((await last(p)).action,{kind:"delete",revoke:false})
  },
  async "profile stack restores member tab, query and scroll"(p) {
    await p.evaluate(() => {
      Object.assign(dialog, { kind: "group", title: "Клуб", admin: true })
      window.card = { manage: true }
      window.may = { me: 7, info: true, restrict: true, group: 44, title: "Клуб", username: "", about: "", members: 40, admins: 40 }
      const rows = Array.from({length:40}, (_,i) => ({id:31+i,title:"Гость " + i,avatar:0,status:{kind:"recently"},role:"admin",tag:""}))
      window.told = { members: () => ({total:rows.length,rows}) }
      bump()
    })
    await p.getByLabel("Открыть профиль").click()
    await click(p,"Ещё")
    await pick(p,"Управление группой")
    await sheet(p).getByRole("button",{name:/Участники/}).click()
    await click(p,"Админы")
    await p.getByLabel("Поиск участника").fill("Гость")
    const row = sheet(p).getByText("Гость 30",{exact:true})
    await row.scrollIntoViewIfNeeded()
    const pos = () => sheet(p).locator(".people").evaluate(el => el.scrollTop)
    const top = await pos()
    assert.ok(top > 0)
    await row.click()
    await pick(p,"Профиль")
    await sheet(p).locator(".facts").waitFor()
    const back = () => sheet(p).getByRole("button",{name:"Назад",exact:true}).click()
    await checkThemes(p,"member-back",sheet(p), async () => assert.ok(await sheet(p).locator(".step-back").isVisible()))
    await sheet(p).getByRole("button",{name:"Фотографии 23"}).click()
    await sheet(p).locator(".shots").first().waitFor()
    await click(p,"Назад к профилю")
    await back()
    assert.equal(await pos(),top)
    assert.equal(await sheet(p).getByLabel("Поиск участника").inputValue(),"Гость")
    assert.equal(await sheet(p).getByText("Админы").getAttribute("aria-pressed"),"true")
    await click(p,"Назад к управлению")
    await back()
    await sheet(p).locator(".crewman").first().click()
    await sheet(p).getByRole("button",{name:"Фотографии 23"}).click()
    await sheet(p).getByLabel("Закрыть",{exact:true}).click()
    assert.equal(await p.locator("dialog[open]").count(),0)
  },
  async "profile opens channel, group or direct history"(p) {
    for (const [id, kind, label] of [[21,"channel","Открыть канал"],[22,"group","Открыть группу"],[23,"user","Чат"]]) {
      await p.evaluate(([id, kind]) => {
        dialogs.push({ ...dialog, id, kind, title: "Горы" })
        chats[id] = []
        chats[1].push({ ...window.blank, id, date: 1766830000 + id, text: "Пост", forward: "Горы", origin: { user: id } })
        bump()
      }, [id,kind])
      await bubble(p,id).locator(".forwarded").click()
      const first = sheet(p).locator(".card-actions button").first()
      await first.waitFor()
      assert.equal(await first.innerText(),label)
      if (kind === "channel") await checkThemes(p,"channel-open",sheet(p),async () =>
        assert.ok(await first.evaluate(b => b.scrollWidth <= b.clientWidth)))
      await first.click()
      assert.deepEqual(await last(p), kind === "user" ? {kind:"chat",user:id} : {kind:"visit",chat:id})
    }
    await p.getByLabel("Открыть профиль").click()
    await click(p,"Чат")
    await p.locator("dialog.profile").waitFor({state:"detached"})
    assert.equal(await p.evaluate(() => calls.filter(c => c.kind === "chat").length),1)
  },
  async "profile: photos, shared media and links"(p) {
    await p.getByLabel("Открыть профиль").click()
    await sheet(p).getByRole("button", { name: "Фотографии 23" }).click()
    await p.waitForFunction(() => document.querySelectorAll(".shots img").length >= 6)
    await p.locator(".shots button").nth(2).click()
    const [{ key, album: { shots: stored } }] = await invoked(p, "viewer")
    // Nothing of it is left on the disk.
    assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes(key))
    assert.deepEqual([stored.length, stored[2].file.key], [11, key])
    await p.locator(".shots button").first().click({ button: "right" })
    await pick(p, "Копировать изображение")
    const type = () => p.evaluate(async () => (await navigator.clipboard.read())[0].types[0])
    await p.waitForTimeout(400)
    assert.equal(await type(), "image/png")
    await p.getByLabel("Назад к профилю").click()
    await sheet(p).getByRole("button", { name: "Ссылки 31" }).click()
    assert.equal(await sheet(p).locator("a").first().getAttribute("href"), "https://example.com/very/long/path")
    // Escape returns to the profile first.
    await p.keyboard.press("Escape")
    await sheet(p).getByRole("button", { name: "Общие группы 2" }).click()
    await sheet(p).getByText("Поход").waitFor()
  },
  async "profile scrolls, its labels cannot be selected"(p) {
    await p.setViewportSize({ width: 900, height: 560 })
    await p.evaluate(() => (window.voices = true))
    await p.getByLabel("Открыть профиль").click()
    const box = sheet(p)
    const row = box.getByRole("button", { name: "Голосовые и кружки 8" })
    const block = box.getByRole("button", { name: "Общие группы 2" })
    const seen = (l) => l.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
    await row.waitFor()
    assert.deepEqual([await seen(row), await seen(block)], [false, false])
    await p.mouse.move(450, 300)
    await p.mouse.wheel(0, 3000)
    await p.waitForTimeout(300)
    assert.equal(await seen(block), true)
    await row.scrollIntoViewIfNeeded()
    const chosen = () => p.evaluate(() => getSelection().toString())
    const spot = await box.getByRole("button", { name: "Ссылки 31" }).boundingBox()
    await p.mouse.move(spot.x + 2, spot.y - 2)
    await p.mouse.down()
    await p.mouse.move(spot.x + 200, spot.y + 30, { steps: 4 })
    await p.mouse.up()
    assert.equal(await chosen(), "")
    if (await p.getByLabel("Назад к профилю").count()) await p.getByLabel("Назад к профилю").click()
    const top = () => p.locator(".profile .sheet-body").evaluate((el) => Math.round(el.scrollTop))
    await row.scrollIntoViewIfNeeded()
    const before = await top()
    await row.click()
    // The list starts from the top and loads the rest by the wheel.
    await p.waitForFunction(() => document.querySelectorAll(".voice-line").length === 15)
    assert.equal(await top(), 0)
    await p.mouse.move(450, 300)
    await p.mouse.wheel(0, 3000)
    await p.waitForFunction(() => document.querySelectorAll(".voice-line").length === 30)
    await p.mouse.wheel(0, 5000)
    await p.waitForTimeout(300)
    assert.equal(await seen(box.locator(".voice-line").last()), true)
    await p.keyboard.press("Escape")
    await row.waitFor()
    assert.equal(await top(), before)
    await p.keyboard.press("Escape")
    // Text of a message still can.
    await p.locator('[data-mid="1"] [dir]').first().click({ clickCount: 3 })
    assert.notEqual(await chosen(), "")
  },
  async "gifts are seen in the chat"(p) {
    await p.evaluate(() => {
      const gift = (id, out, more, attachment) => window.chats[1].push({ ...window.blank, id, out, date: 1.79e9 + id, plain: false, text: "Подарок", sender: out ? "" : "Тест", attachment, gift: { kind: "gift", title: "", from: "", to: "", note: "", entities: [], stars: 50, months: 0, days: 0, paint: null, refunded: false, ...more } })
      const art = { ...window.blank.attachment, key: "good", kind: "tgs", name: "sticker.tgs", size: 100, duration: 0, lost: false, spoiler: false, progress: null, ready: true, failed: false }
      gift(901, false, { from: "Тест", note: "С праздником" }, art)
      gift(902, true, { kind: "unique", to: "Тест", title: "Мишка #42", stars: 0, paint: { center: "#7a5cc9", edge: "#3a2a70", linear: false, ink: "#ffffff", symbol: "#1a1030", pattern: "77" } }, art)
      gift(903, false, { kind: "premium", from: "Тест", months: 3, stars: 0 }, null)
      bump()
    })
    const row = (id) => p.locator(`[data-mid="${id}"]`)
    await row(903).getByText("Telegram Premium на 3 месяца").waitFor()
    await row(901).getByText("Вам подарок").waitFor()
    await row(901).getByText("С праздником").waitFor()
    await row(901).locator(".stars", { hasText: "50" }).waitFor()
    await row(901).locator("canvas").waitFor()
    await row(901).locator(".present").hover()
    await row(901).locator(".gift-run canvas").waitFor()
    // The pointer goes away, the gift plays to its end.
    await p.mouse.move(3, 3)
    await p.waitForTimeout(150)
    assert.equal(await row(901).locator(".gift-run").count(), 1)
    await row(901).locator(".gift-run").waitFor({ state: "detached" })
    await row(902).getByText("Ваш подарок").waitFor()
    // The number stands across the corner, not beside the name.
    await row(902).getByText("Мишка", { exact: true }).waitFor()
    assert.equal(await row(902).locator(".only-so-many").innerText(), "#42")
    assert.equal(await p.locator(".unsupported").count(), 0)
    // No time and no checks, a reaction stands under the middle.
    assert.equal(await p.locator(".gifted time, .gifted .meta").count(), 0)
    await p.evaluate(() => ((window.chats[1].find((m) => m.id === 902).reactions = [{ emoji: "❤️", custom: null, paid: false, count: 1, chosen: false }]), bump()))
    const middle = async (l) => l.boundingBox().then((b) => b.x + b.width / 2)
    const reaction = row(902).locator(".reaction-row button")
    await reaction.waitFor()
    await reaction.scrollIntoViewIfNeeded()
    assert.ok(Math.abs((await middle(reaction)) - (await middle(row(902).locator(".present")))) < 1)
    await p.evaluate(() => ((window.chats[1].find((m) => m.id === 903).deleted = 5), bump()))
    await row(903).locator(".meta .deleted").waitFor()
  },
  async "market: a sold out gift is bought from its owner"(p) {
    const button = p.getByLabel("Отправить подарок")
    assert.equal(await button.count(), 0)
    await p.evaluate(() => ((state.giving = { button: true, day: 0, month: 0 }), bump()))
    // The button stands to the left of the smiley and leaves while something is typed.
    const x = (l) => l.boundingBox().then((b) => b.x)
    assert.ok((await x(button)) < (await x(p.getByLabel("Эмодзи и стикеры"))))
    await composer(p).fill("а")
    assert.equal(await button.count(), 0)
    await composer(p).fill("")
    await button.click()
    const cards = p.locator("dialog .gifts > button")
    await cards.nth(5).waitFor()
    assert.equal(await cards.nth(4).isDisabled(), true)
    await cards.nth(4).getByText("раскуплен").waitFor()
    // Only a gift with a limit has the band.
    assert.deepEqual(await cards.evaluateAll((l) => l.map((c) => c.querySelector(".only-so-many")?.textContent ?? "")), ["", "", "", "", "раскуплен", ""])
    await cards.nth(5).getByText("на маркете").waitFor()
    await click(p, "Маркет")
    assert.equal(await cards.count(), 1)
    await cards.first().click()
    const market = p.locator(".market .gifts > button")
    await p.waitForFunction(() => document.querySelectorAll(".market .gifts > button").length === 20)
    await market.last().hover()
    await p.mouse.wheel(0, 4000)
    await p.waitForFunction(() => document.querySelectorAll(".market .gifts > button").length === 40)
    await market.nth(30).click()
    const box = sheet(p)
    await box.getByText("Космос").waitFor()
    assert.equal(await box.locator(".gift-show h3").innerText(), "Мишка")
    assert.equal(await box.locator(".gift-number").innerText(), "№ 130")
    // Back to the same place of the list.
    await box.getByLabel("Назад").click()
    await p.waitForFunction(() => document.querySelector(".gifting .sheet-body").scrollTop > 300)
    await market.nth(30).click()
    await p.evaluate(() => (window.refuse = "price"))
    await p.getByRole("button", { name: "Подарить за 120" }).click()
    assert.deepEqual(await last(p), { kind: "resold", user: 1, name: "Bear-30", stars: 120, text: "", private: false })
    await p.getByText("Цена выросла").waitFor()
    await p.evaluate(() => (window.refuse = undefined))
    await market.first().click()
    await p.getByRole("button", { name: "Подарить за 90" }).click()
    await p.getByText("Подарок отправлен.").waitFor()
    assert.deepEqual((await last(p)).name, "Bear-0")
    // The search asks Telegram again.
    await button.click()
    await cards.nth(5).click()
    await p.getByPlaceholder("Модель, фон или узор").fill("нет")
    await p.getByText("Ничего не продаётся").waitFor()
    // On the birthday the button is there without any setting.
    await p.keyboard.press("Escape")
    await p.keyboard.press("Escape")
    await p.evaluate(() => ((state.giving = { button: false, day: new Date().getDate(), month: new Date().getMonth() + 1 }), bump()))
    await button.waitFor()
    await p.evaluate(() => ((state.giving = { button: false, day: 0, month: 0 }), bump()))
    await button.waitFor({ state: "detached" })
  },
  async "stars: from the gift to the payment and back"(p) {
    await p.locator(".dialog-row", { hasText: "Иван" }).click({ button: "right" })
    await pick(p, "Отправить подарок")
    await p.evaluate(() => ((state.stars = 20), bump()))
    await p.locator(".gifts button").nth(2).click()
    await p.getByRole("button", { name: /Не хватает 30/ }).click()
    const box = sheet(p)
    // Only the packs that are enough for the gift.
    assert.deepEqual(await box.locator(".offers .stars").allTextContents(), ["50", "100", "250", "500", "1\u00a0000"])
    await box.locator(".offers .row").first().click()
    const button = box.getByRole("button", { name: /Заплатить 0,99/ })
    await button.waitFor()
    assert.deepEqual((await invoked(p, "inspect")).at(-1).request, { kind: "checkout", friend: 0, stars: 50, currency: "EUR", amount: 99 })
    await box.getByLabel("Номер карты").pressSequentially("4242424242424241")
    await box.getByLabel("ММ/ГГ").pressSequentially("0331")
    await box.getByLabel("CVC").pressSequentially("123")
    await box.getByRole("checkbox", { name: /Принимаю/ }).check()
    assert.equal(await button.isDisabled(), true)
    await box.getByLabel("Номер карты").fill("4242 4242 4242 4242")
    assert.equal(await box.getByLabel("ММ/ГГ").inputValue(), "03/31")
    assert.equal((await invoked(p, "card_token")).length, 0)
    await p.evaluate(() => (window.paid = [{ error: "card", code: "PAYMENT_FAILED" }, { verify: "https://bank.example/3ds" }]))
    await button.click()
    await box.getByText("Карта не прошла").waitFor()
    await button.click()
    await p.waitForFunction(() => window.leave)
    const cards = await invoked(p, "card_token")
    assert.deepEqual(cards[0].card, { number: "4242424242424242", month: 3, year: 2031, code: "123", name: "", country: "", zip: "" })
    const paid = (await invoked(p, "inspect")).map((o) => o.request).filter((r) => r.kind === "pay")
    // Telegram gets the token and never the number.
    assert.deepEqual(paid[1], { kind: "pay", form: "77", credentials: '{"type":"card","token":"t1"}', saved: null, save: false, password: null })
    assert.equal(paid.length, 2)
    assert.deepEqual(await invoked(p, "pay_page"), [{ url: "https://bank.example/3ds" }])
    await p.evaluate(() => window.leave({ kind: "back" }))
    await box.getByText("Ждём Telegram").waitFor()
    await p.evaluate(() => ((state.stars = 70), bump()))
    await box.getByText("Звёзды на балансе").waitFor()
    // The gift is still chosen and can be sent now.
    await p.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 1)
    await p.getByRole("button", { name: "Подарить за 50" }).waitFor()
    assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "gift")), false)
  },
  async "stars: the balance and the history come before the payment"(p) {
    // Not known yet is not zero: the place stays empty, and the number comes by itself.
    await p.evaluate(() => ((state.stars = null), bump()))
    await p.getByLabel("Меню").click()
    const row = p.locator(".drawer .row", { hasText: "Звёзды" })
    await row.waitFor()
    assert.equal((await row.innerText()).trim(), "Звёзды")
    await p.evaluate(() => ((state.stars = 63), bump()))
    await row.getByText("63", { exact: true }).waitFor()
    await p.locator(".drawer .row", { hasText: "Звёзды" }).click()
    const box = sheet(p)
    const lines = box.locator(".ledger .row")
    await lines.first().waitFor()
    assert.match(await box.locator(".stars-balance").innerText(), /63,6/)
    // Nothing is asked about the payment yet.
    const asked = async (kind) => (await invoked(p, "inspect")).filter((x) => x.request.kind === kind).length
    assert.equal(await asked("offers"), 0)
    const text = async (n) => (await lines.nth(n).innerText()).split("\n").filter(Boolean)
    assert.deepEqual((await text(0)).filter((_, i) => i !== 2), ["Аня", "Подарок отправлен", "−100"])
    assert.deepEqual((await text(1)).filter((_, i) => i !== 2), ["Пополнение", "Premium Bot", "+100"])
    assert.deepEqual((await text(3)).at(-1), "+0,6")
    assert.equal((await text(4))[1], "Возврат · Монеты · Покупка в боте")
    if (process.env.SHOTS) await p.waitForTimeout(700), await p.screenshot({ path: process.env.SHOTS + "/ledger.png" })
    // The next page comes with scrolling.
    assert.equal(await lines.count(), 15)
    await lines.last().scrollIntoViewIfNeeded()
    await p.waitForFunction(() => document.querySelectorAll(".ledger .row").length >= 30)
    assert.ok(await box.locator(".sheet-body").evaluate((e) => e.scrollWidth <= e.clientWidth), "the window does not move sideways")
    await box.getByRole("tab", { name: "Поступления" }).click()
    await p.waitForFunction(() => { const l = [...document.querySelectorAll(".ledger em")]; return l.length > 3 && l.every((e) => e.innerText.startsWith("+")) })
    await box.getByRole("tab", { name: "Списания" }).click()
    await p.waitForFunction(() => { const l = [...document.querySelectorAll(".ledger em")]; return l.length > 3 && l.every((e) => e.innerText.startsWith("−")) })
    // A line leads to the person and back.
    await box.getByRole("tab", { name: "Все" }).click()
    await lines.first().click()
    await p.locator("dialog.profile", { hasText: "@name2" }).waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".stars-home").waitFor()
    // Only the button leads to the packs, and the way back is here again.
    await click(p, "Пополнить баланс")
    await sheet(p).locator(".offers .row").first().waitFor()
    assert.equal(await asked("offers"), 1)
    await p.keyboard.press("Escape")
    await p.locator(".stars-home").waitFor()
  },
  async "stars are given to a friend from the same window"(p) {
    await p.getByLabel("Меню").click()
    await p.locator(".drawer .row", { hasText: "Звёзды" }).click()
    await click(p, "Подарить звёзды друзьям")
    await sheet(p).getByRole("button", { name: /Иван/ }).click()
    const box = sheet(p)
    await box.locator(".stars-for", { hasText: "Иван" }).waitFor()
    await box.locator(".offers .row").first().click()
    const asked = (kind) => invoked(p, "inspect").then((l) => l.map((x) => x.request).filter((x) => x.kind === kind).at(-1))
    assert.equal((await asked("offers")).friend, 2)
    assert.equal((await asked("checkout")).friend, 2)
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/give.png" })
    // Nothing is paid without the button with the sum. The way back leads through the packs.
    assert.equal(await asked("pay"), undefined)
    await p.keyboard.press("Escape")
    await box.locator(".offers .row").first().waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".stars-home").waitFor()
  },
  async "the menu hangs under its button and leaves the top free"(p) {
    const button = p.locator('aside > header [aria-label="Меню"]')
    const menu = p.locator(".drawer[open]")
    // In the window as it is after the installation every row is seen, there is nothing to scroll.
    for (const height of [740, 690]) {
      await p.setViewportSize({ width: 1080, height })
      await button.click()
      await menu.waitFor()
      assert.deepEqual(await menu.locator(".sheet-body").evaluate((e) => [e.scrollHeight - e.clientHeight, getComputedStyle(e).scrollbarWidth, getComputedStyle(e).getPropertyValue("--more")]), [0, "none", "0px"], String(height))
      await p.keyboard.press("Escape")
      await p.locator(".drawer").waitFor({ state: "detached" })
    }
    for (const [width, height] of [[1000, 740], [900, 430], [420, 700]]) {
      await p.setViewportSize({ width, height })
      if (width === 420) await p.getByLabel("К списку чатов").click()
      await button.click()
      await menu.waitFor()
      await p.waitForTimeout(300)
      const [at, box, head] = [await button.boundingBox(), await menu.boundingBox(), await p.locator("aside > header").boundingBox()]
      // Under the whole head, on one line with the button, inside of the window.
      assert.ok(box.y >= head.y + head.height - 1 && box.y - at.y - at.height < 16, JSON.stringify([at, box, head]))
      assert.ok(Math.abs(box.x - at.x) < 4 && box.x + box.width < width && box.y + box.height <= height - 8, JSON.stringify([at, box]))
      assert.equal(await button.getAttribute("aria-expanded"), "true")
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/menu-" + width + ".png" })
      if (height === 430) {
        // What does not fit is scrolled, and the last row that is seen melts until the end is reached.
        const more = () => menu.locator(".sheet-body").evaluate((e) => parseFloat(getComputedStyle(e).getPropertyValue("--more")))
        assert.ok((await more()) > 40)
        await menu.locator(".sheet-body").evaluate((e) => (e.scrollTop = e.scrollHeight))
        await p.waitForTimeout(80)
        assert.equal(await more(), 0)
        await menu.locator(".sheet-body").evaluate((e) => (e.scrollTop = 0))
        await menu.getByText("Настройки").scrollIntoViewIfNeeded()
        assert.ok(await menu.locator(".sheet-body").evaluate((e) => e.scrollTop > 0))
      }
      // The second press on the button closes it and does not open it again.
      await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
      await p.locator(".drawer").waitFor({ state: "detached" })
      assert.equal(await button.getAttribute("aria-expanded"), "false")
    }
    // The window is still moved by its bar, the menu stays where it is.
    await p.setViewportSize({ width: 1000, height: 740 })
    await button.click()
    await menu.waitFor()
    await p.mouse.move(200, 12)
    await p.mouse.down()
    await p.mouse.up()
    assert.deepEqual((await invoked(p, "frame")).at(-1), { act: "drag" })
    assert.equal(await menu.count(), 1)
    await p.keyboard.press("Escape")
    await p.locator(".drawer").waitFor({ state: "detached" })
  },
  async "the symbols of a gift reach the edges of the menu"(p) {
    await p.evaluate(() => (window.paint = { center: "#3a3f3c", edge: "#111412", linear: false, ink: "#ffffff", symbol: "#ff0000", pattern: "77" }))
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await sheet(p).getByText("Новое фото").waitFor()
    await p.keyboard.press("Escape")
    await p.getByLabel("Меню").click()
    const canvas = p.locator(".drawer-head .backdrop canvas")
    await canvas.waitFor()
    await p.waitForFunction(() => document.querySelector(".drawer-head .backdrop canvas").height !== 150)
    await p.waitForTimeout(200)
    // Something is drawn in every third of the width, and to the right no less than to the left.
    const parts = await canvas.evaluate((c) => {
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height)
      const sum = [0, 0, 0, 0]
      for (let i = 3; i < data.length; i += 4) if (data[i] > 8) sum[Math.floor(((((i - 3) / 4) % c.width) / c.width) * 4)]++
      return sum
    })
    assert.ok(Math.min(...parts) > Math.max(...parts) * 0.4, parts.join())
    // A black gift is black there, and the panel ends with a line instead of a blur.
    const seen = async (points) => {
      const box = await p.locator(".drawer-head").boundingBox()
      const shot = (await p.screenshot()).toString("base64")
      return p.evaluate(async ([shot, box, points]) => {
        const image = new Image()
        image.src = "data:image/png;base64," + shot
        await image.decode()
        const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
        const g = c.getContext("2d")
        g.drawImage(image, 0, 0)
        return points.map(([x, y]) => [...g.getImageData(box.x + box.width * x, box.y + (y < 0 ? box.height + y : y), 1, 1).data].slice(0, 3))
      }, [shot, box, points])
    }
    await p.evaluate(() => document.querySelector(".drawer-head .backdrop canvas").style.setProperty("opacity", "0"))
    const black = await seen([[0.03, 8], [0.4, 60], [0.7, 20], [0.97, 60], [0.5, -4]])
    assert.ok(black.flat().every((v) => v < 36), JSON.stringify(black))
    const head = p.locator(".drawer-head")
    assert.deepEqual(await head.evaluate((e) => [getComputedStyle(e.querySelector(".backdrop")).maskImage, getComputedStyle(e).borderBottomWidth, getComputedStyle(e).marginBottom]), ["none", "1px", "0px"])
    await p.evaluate(() => document.querySelector(".drawer-head .backdrop canvas").style.removeProperty("opacity"))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/drawer-paint.png" })
  },
  async "the top of a profile: no bar, and the photo is whole again after the gifts"(p) {
    await p.setViewportSize({ width: 900, height: 600 })
    await p.evaluate(() => (window.paint = { center: "#3a3f3c", edge: "#111412", linear: false, ink: "#ffffff", symbol: "#8a8f8c", pattern: "77" }))
    await p.getByLabel("Открыть профиль").click()
    const body = p.locator("dialog.profile .sheet-body")
    await p.locator(".facts").waitFor()
    const look = () => p.evaluate(() => {
      const d = document.querySelector("dialog.profile"), head = d.querySelector("header")
      return { bar: getComputedStyle(head).backgroundColor, title: getComputedStyle(head.querySelector("strong")).visibility, veil: getComputedStyle(head, "::after").content, top: d.querySelector(".sheet-body").scrollTop, face: Number(getComputedStyle(d.querySelector(".portrait-face")).opacity) }
    })
    assert.deepEqual(await look(), { bar: "rgba(0, 0, 0, 0)", title: "hidden", veil: "none", top: 0, face: 1 })
    const to = (y) => body.evaluate((e, y) => (e.scrollTop = y), y)
    // Half way nothing stays: the top is folded, its name stands in the title.
    await to(80)
    await p.waitForFunction(() => { const h = document.querySelector("dialog.profile .hero"); return Math.abs(h.closest(".sheet-body").scrollTop - parseFloat(h.style.getPropertyValue("--fold"))) < 1 })
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/profile-top.png" })
    const folded = await look()
    assert.deepEqual({ ...folded, top: 0 }, { bar: "rgba(0, 0, 0, 0)", title: "hidden", veil: "none", top: 0, face: 0 })
    await p.evaluate(() => [...document.querySelectorAll("dialog .row")].find((r) => r.innerText.includes("Подар")).click())
    await p.locator("dialog .gifts > button").first().waitFor()
    await p.getByLabel("Назад к профилю").click()
    await p.waitForTimeout(250)
    const back = await look()
    assert.ok(back.top === folded.top ? back.face === 0 : back.top === 0 && back.face === 1, JSON.stringify(back))
  },
  async "a forwarded message leads to where it was written"(p) {
    await p.evaluate(() => {
      const from = (id, forward, origin) => window.chats[1].push({ ...window.blank, id, out: false, date: 1766830000 + id, text: "Пост " + id, forward, origin })
      from(701, "Новости гор", { chat: -1000000000050, id: 31 })
      from(702, "Пётр", { user: 32 })
      from(703, "Кто-то")
      bump()
    })
    const line = (id) => bubble(p, id).locator(".forwarded")
    await line(701).click()
    assert.deepEqual(await last(p), { kind: "visit", chat: -1000000000050, id: 31 })
    // A closed channel says so instead of silence.
    await p.evaluate(() => (window.refuse = "closed"))
    await line(701).click()
    await p.getByText("Этот канал закрыт, его видят только участники.").waitFor()
    await p.evaluate(() => (window.refuse = undefined))
    await line(703).click()
    await p.getByText("Отправитель скрыл свой аккаунт.").waitFor()
    await line(702).click()
    await p.locator("dialog.profile", { hasText: "@name32" }).waitFor()
  },
  async "own gifts: the hidden ones are seen, and can be shown"(p) {
    // A centered disc makes the placement of the eye visible in the screenshots.
    const { gzipSync, gunzipSync } = require("node:zlib")
    const disc = JSON.parse(gunzipSync(Buffer.from(require("./fixtures.json").good.slice(4), "base64")))
    disc.layers[0].ks.p.k[0].s[0] = 256
    disc.layers[0].shapes[0].it[0].s.k = [380, 380]
    await p.evaluate(src => {
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = async (cmd, o, options) =>
        cmd === "inspect" && o?.request?.kind === "preview" ? src : invoke(cmd, o, options)
    }, "tgs:" + gzipSync(JSON.stringify(disc)).toString("base64"))
    const gifts = p.locator("dialog .gifts > button")
    const open = () => p.evaluate(() => [...document.querySelectorAll("dialog .row")].find((r) => r.innerText.includes("Подарки")).click())
    // Of another person only what is shown, without any way to change it.
    await p.getByLabel("Открыть профиль").click()
    await p.locator(".facts").waitFor()
    await open()
    await gifts.nth(1).waitFor()
    assert.equal(await p.locator("dialog .gift-veil").count(), 0)
    await gifts.first().click({ button: "right" })
    assert.equal(await p.locator(".sheet.context").count(), 0)
    await gifts.first().click()
    await p.getByText("Мишка").or(p.locator(".gift-first")).first().waitFor({ timeout: 300 }).catch(() => {})
    assert.equal(await p.locator(".gift-own, .gift-pill, .gift-more").count(), 0)
    await p.keyboard.press("Escape")
    await p.keyboard.press("Escape")
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await p.locator(".facts").waitFor()
    await open()
    await gifts.nth(1).waitFor()
    // The number of the limited gift stands across its corner.
    assert.equal(await gifts.first().locator(".only-so-many").innerText(), "1 из 40K")
    assert.equal(await gifts.nth(1).locator(".only-so-many").innerText(), "#42")
    assert.equal(await gifts.nth(1).locator("small").innerText(), "Котик")
    assert.equal(await p.locator(".gifts-count").innerText(), "2 подарка · 1 скрыт")
    assert.deepEqual(await gifts.evaluateAll((l) => l.map((g) => !!g.querySelector(".gift-veil"))), [true, false])
    const hiddenArt = gifts.first().locator(".gift-art")
    await hiddenArt.locator("canvas").waitFor()
    assert.deepEqual(await hiddenArt.evaluate(e => [getComputedStyle(e.querySelector(".gift-motion")).opacity, ...[e, e.querySelector("canvas")].map(n => getComputedStyle(n).filter), e.offsetWidth === e.offsetHeight]), ["0.85", "none", "none", true])
    const veil = hiddenArt.locator(".gift-veil")
    assert.equal(await gifts.locator(".gift-line .gift-veil").count(), 0)
    await checkThemes(p, "gifts", p.locator(".gifts.mine"), async () => {
      const [a, b] = await Promise.all([hiddenArt.boundingBox(), veil.boundingBox()])
      for (const [x, w] of [["x","width"], ["y","height"]])
        assert.ok(Math.abs(a[x] + a[w]/2 - b[x] - b[w]/2) < 0.6)
      assert.equal(b.width,b.height)
    })
    await veil.click()
    await p.locator(".gift-card .gift-own").waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".gift-card").waitFor({ state: "detached" })
    await veil.click({ button: "right" })
    await pick(p, "Показать в профиле")
    const told = { kind: "set", name: "toggleGiftIsSaved", args: { received_gift_id: "g1", is_saved: true } }
    assert.deepEqual(await last(p), told)
    await p.locator("dialog .gift-veil").waitFor({ state: "detached" })
    // A refusal puts it back.
    await p.evaluate(() => (window.refuse = "failed"))
    await gifts.nth(1).click({ button: "right" })
    await pick(p, "Скрыть из профиля")
    await p.waitForFunction(() => window.calls.at(-1).args?.received_gift_id === "g2" && !document.querySelector("dialog .gift-veil"))
    await p.evaluate(() => (window.refuse = undefined))
    // The card of the gift says the same and can do the same.
    await gifts.first().click()
    await sheet(p).getByText("Подарок виден всем в вашем профиле.").waitFor()
    await sheet(p).getByRole("button", { name: "Скрыть из профиля" }).click()
    await sheet(p).getByText("Подарок скрыт, его видите только вы.").waitFor()
    assert.deepEqual((await last(p)).args, { received_gift_id: "g1", is_saved: false })
  },
  async "own gifts: sold for stars and deleted only after a question"(p) {
    const gifts = p.locator("dialog .gifts > button")
    const ask = p.locator("dialog.gift-part")
    const sent = () => p.evaluate(() => window.calls.filter((c) => c.kind === "sellGift" || c.kind === "dropGift"))
    const open = async () => {
      await p.getByLabel("Меню").click()
      await click(p, "Мой профиль")
      await p.locator(".facts").waitFor()
      await p.locator("dialog .row", { hasText: "Подарки" }).click()
      await gifts.nth(1).waitFor()
    }
    await open()
    // A gift that cannot be sold or deleted does not offer it.
    await gifts.nth(1).click({ button: "right" })
    assert.deepEqual(await p.locator(".sheet.context button").allInnerTexts(), ["Скрыть из профиля"])
    await p.keyboard.press("Escape")
    await gifts.first().click()
    await sheet(p).getByRole("button", { name: "обменять на 43" }).click()
    await ask.getByText("Обмен доступен ещё 6 дней.").waitFor()
    // The question must have time to be read.
    await p.waitForTimeout(500)
    assert.equal(await ask.locator(".gift-gain").innerText(), "+43")
    if (process.env.SHOTS) await p.waitForTimeout(500), await p.screenshot({ path: process.env.SHOTS + "/gift-sell.png" })
    await ask.getByRole("button", { name: "Отмена" }).click()
    await ask.waitFor({ state: "detached" })
    assert.deepEqual(await sent(), [])
    // A refusal leaves everything in its place.
    await p.evaluate(() => (window.refuse = "changed"))
    await sheet(p).getByRole("button", { name: "обменять на 43" }).click()
    await ask.waitFor()
    await p.waitForTimeout(500)
    await ask.getByRole("button", { name: "Обменять" }).click()
    await ask.locator("[role=alert]").waitFor()
    assert.equal(await gifts.count(), 2)
    await p.evaluate(() => (window.refuse = undefined))
    await ask.getByRole("button", { name: "Обменять" }).click()
    await p.getByText("Подарок обменян: +43 звезды.").waitFor()
    assert.deepEqual((await sent()).at(-1), { kind: "sellGift", id: "g1", stars: 43 })
    await p.waitForFunction(() => document.querySelectorAll("dialog .gifts > button").length === 1 && !document.querySelector(".gift-card, .gift-part"))
    assert.equal(await p.locator(".gifts-count").innerText(), "1 подарок")
    // The other one is still the other one.
    assert.equal(await gifts.first().locator("small").innerText(), "Котик")
    for (let i = 0; i < 3 && (await p.locator("dialog[open]").count()); i++) await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    // From the menu of the list.
    await open()
    await gifts.first().click({ button: "right" })
    await pick(p, "Удалить подарок")
    await ask.getByText("Звёзды за удаление не начисляются.").waitFor()
    await p.waitForTimeout(500)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/gift-drop.png" })
    await ask.getByRole("button", { name: "Удалить" }).click()
    await p.getByText("Подарок удалён.").waitFor()
    assert.deepEqual((await sent()).at(-1), { kind: "dropGift", id: "g1" })
    await p.waitForFunction(() => document.querySelectorAll("dialog .gifts > button").length === 1)
  },
  async "own gifts: nothing goes by a double click, after its time or twice"(p) {
    const gifts = p.locator("dialog .gifts > button")
    const ask = p.locator("dialog.gift-part")
    const sent = () => p.evaluate(() => window.calls.filter((c) => c.kind === "sellGift" || c.kind === "dropGift").length)
    const open = async () => {
      await p.getByLabel("Меню").click()
      await click(p, "Мой профиль")
      await p.locator(".facts").waitFor()
      await p.locator("dialog .row", { hasText: "Подарки" }).click()
      await gifts.nth(1).waitFor()
    }
    await open()
    for (const label of ["Обменять на 43", "Удалить подарок"]) {
      await gifts.first().click({ button: "right" })
      const row = p.locator(".sheet.context .row", { hasText: label })
      await row.waitFor()
      await row.click()
      await ask.waitFor()
      // As the second half of a double click, and as a quick press by itself.
      const at = await ask.locator(".buttons button").last().boundingBox()
      await p.mouse.move(at.x + 20, at.y + 15)
      for (const clickCount of [2, 1]) await p.mouse.down({ clickCount }), await p.mouse.up({ clickCount })
      assert.equal(await sent(), 0)
      await ask.getByRole("button", { name: "Отмена" }).click()
      await ask.waitFor({ state: "detached" })
    }
    // Two quick presses, both are refused: it stays as Telegram knows it.
    await gifts.first().click()
    await p.evaluate(() => (window.refuse = "failed"))
    await sheet(p).locator(".gift-own button").evaluate((b) => (b.click(), b.click()))
    await sheet(p).locator(".gift-own [role=alert]").waitFor()
    await sheet(p).getByText("Подарок скрыт, его видите только вы.").waitFor()
    await p.evaluate(() => (window.refuse = undefined))
    // Two quick presses that are taken go one after another and end where they began.
    const before = await p.evaluate(() => window.calls.length)
    await sheet(p).locator(".gift-own button").evaluate((b) => b.click())
    await p.waitForFunction(() => document.querySelector(".gift-own").innerText.includes("виден всем"))
    await sheet(p).locator(".gift-own button").evaluate((b) => b.click())
    await sheet(p).getByText("Подарок скрыт, его видите только вы.").waitFor()
    await p.waitForTimeout(150)
    assert.deepEqual(await p.evaluate((n) => window.calls.slice(n).filter((c) => c.name === "toggleGiftIsSaved").map((c) => c.args.is_saved), before), [true, false])
    // The keyboard comes back to the gift that was opened.
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector(".gift-card") && document.activeElement?.dataset.key === "g1")
    for (let i = 0; i < 3 && (await p.locator("dialog[open]").count()); i++) await p.keyboard.press("Escape"), await p.waitForTimeout(60)
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    // The time ends while the question is on the screen.
    await p.evaluate(() => (window.period = Math.ceil(performance.now() / 1000) + 4))
    await open()
    await gifts.first().click()
    await sheet(p).getByRole("button", { name: "обменять на 43" }).click()
    await ask.getByText("Обменять можно только до: ").waitFor()
    await ask.getByText("Срок обмена этого подарка истёк.").waitFor({ timeout: 8000 })
    assert.equal(await ask.getByRole("button", { name: "Обменять" }).isDisabled(), true)
    await ask.getByRole("button", { name: "Отмена" }).click()
    await ask.waitFor({ state: "detached" })
    assert.equal(await sheet(p).getByRole("button", { name: /обменять на/ }).count(), 0)
    assert.equal(await sent(), 0)
  },
  async "stars: a saved card and a page of the payment system"(p) {
    await p.evaluate(() => (window.checkout = { terms: "", cards: [{ id: "c1", title: "Visa *4242" }], provider: { kind: "page", url: "https://pay.example/form" } }))
    await p.getByLabel("Меню").click()
    await p.locator(".drawer .row", { hasText: "Звёзды" }).click()
    await click(p, "Пополнить баланс")
    const box = sheet(p)
    await box.locator(".offers .row").nth(3).click()
    await p.evaluate(() => (window.paid = [{ error: "password", code: "" }, { error: "wrong", code: "" }]))
    const pay = box.getByRole("button", { name: /Заплатить 9,99/ })
    await pay.click()
    await box.getByLabel(/Пароль Telegram/).fill("секрет")
    await pay.click()
    await box.getByText("Пароль не подошёл").waitFor()
    // A card entered on the page is charged only after one more press.
    await box.getByRole("radio", { name: "Другая карта" }).check()
    await click(p, "Ввести карту")
    await p.waitForFunction(() => window.leave)
    const count = () => invoked(p, "inspect").then((l) => l.filter((o) => o.request.kind === "pay").length)
    assert.equal(await count(), 2)
    await p.evaluate(() => window.leave({ kind: "form", title: "Mastercard *1111", credentials: '{"type":"card","id":"tok"}' }))
    await box.getByText("Mastercard *1111").waitFor()
    assert.equal(await count(), 2)
    await pay.click()
    await box.getByText("Ждём Telegram").waitFor()
    assert.equal(await count(), 3)
    await click(p, "Готово")
    await p.locator(".stars-home").waitFor()
    // Telegram may refuse to sell, and says why.
    await p.evaluate(() => (window.offers = { error: "rejected", code: "STARS_BLOCKED" }))
    await click(p, "Пополнить баланс")
    await sheet(p).getByText("Telegram отказал в оплате. Код: STARS_BLOCKED").waitFor()
  },
  async "the start shows only the icon"(p) {
    await p.addInitScript(() => (window.step = "starting"))
    await p.reload()
    await p.locator(".splash.shown img").waitFor()
    await p.waitForFunction(() => window.go)
    // The sign at the top is not the name of the program, which stands in the title.
    const own = path.join(__dirname, "../../local/name.txt")
    const name = fs.existsSync(own) ? fs.readFileSync(own, "utf8").trim() : "Potsangram"
    assert.equal((await p.locator("body").innerText()).trim(), "Поцанский Телеграм")
    assert.equal(await p.title(), name)
    await p.evaluate(() => window.go("ready"))
    await p.locator(".dialog-row").first().waitFor()
    assert.equal(await p.locator(".splash").count(), 0)
  },
  async "a profile is painted like the worn gift"(p) {
    await p.evaluate(() => (window.paint = { center: "#8d6bd6", edge: "#3f2a78", linear: false, ink: "#e9dcff", symbol: "#ff0000", pattern: "77" }))
    // The symbol takes its colour from the gift and is drawn many times.
    const red = (l) => l.evaluate((c) => {
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 20 && data[i] > 200 && data[i + 1] < 40) n++
      return n
    })
    const drawn = async (where) => {
      const canvas = p.locator(where + " .backdrop canvas")
      await canvas.first().waitFor()
      await p.waitForFunction((w) => document.querySelector(w + " .backdrop canvas").width !== 300, where)
      return red(canvas.first())
    }
    await p.getByLabel("Открыть профиль").click()
    assert.ok((await drawn(".profile")) > 300)
    const head = () => p.locator(".profile > header").evaluate((h) => getComputedStyle(h).backgroundColor)
    assert.equal(await head(), "rgba(0, 0, 0, 0)")
    await p.locator(".facts").hover()
    await p.mouse.wheel(0, 200)
    await p.waitForTimeout(400)
    // Scrolled, it gets a soft blur instead of a bar.
    assert.equal(await head(), "rgba(0, 0, 0, 0)")
    assert.equal(await p.locator(".profile > header").evaluate((h) => getComputedStyle(h, "::after").opacity), "1")
    await p.keyboard.press("Escape")
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await sheet(p).getByText("Новое фото").waitFor()
    assert.ok((await drawn(".profile")) > 300)
  },
  async "editing the own account"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await sheet(p).getByText("@name7").first().waitFor()
    await click(p, "Мой аккаунт")
    const field = async (name) => {
      await p.locator(".settings .row", { hasText: name }).click()
      return sheet(p)
    }
    let box = await field("Имя пользователя")
    await box.getByLabel("Имя пользователя").fill("busy1")
    await box.getByText("Имя уже занято").waitFor()
    assert.equal(await box.getByRole("button", { name: "Сохранить" }).isDisabled(), true)
    await box.getByLabel("Имя пользователя").fill("free_name")
    await box.getByText("Имя свободно").waitFor()
    await click(p, "Сохранить")
    await p.locator(".settings.box").last().waitFor()
    box = await field("О себе")
    await box.getByLabel("О себе").fill("Новое")
    await click(p, "Сохранить")
    box = await field("День рождения")
    // 31 February does not exist.
    await box.getByLabel("День").selectOption("31")
    await box.getByLabel("Месяц").selectOption("2")
    assert.equal(await box.getByRole("button", { name: "Сохранить" }).isDisabled(), true)
    await box.getByLabel("День").selectOption("29")
    await click(p, "Сохранить")
    await p.locator("dialog[open]").nth(1).waitFor({ state: "detached" })
    const edits = await p.evaluate(() => window.calls.filter((c) => c.kind === "account").map((c) => c.edit))
    assert.deepEqual(edits, [{ kind: "username", name: "free_name" }, { kind: "bio", text: "Новое" }, { kind: "birthday", day: 29, month: 2, year: 0 }])
    const [chooser] = await Promise.all([p.waitForEvent("filechooser"), click(p, "Новое фото")])
    await chooser.setFiles(__dirname + "/media/photo2.jpg")
    await click(p, "Поставить")
    await p.waitForFunction(() => window.calls.at(-1).edit?.kind === "photo")
    const jpeg = Buffer.from((await last(p)).edit.image, "base64")
    assert.deepEqual([jpeg[0], jpeg[1]], [255, 216])
  },

  async "rare actions of a profile are behind the dots"(p) {
    await p.getByLabel("Открыть профиль").click()
    await p.locator(".facts").waitFor()
    assert.deepEqual(await sheet(p).locator(".card-actions button").allInnerTexts(), ["Чат", "Звук", "Звонок", "Ещё"])
    await click(p, "Ещё")
    assert.deepEqual(await rows(p), ["Подарить подарок", "Видеозвонок", "Поиск в чате", "Изменить контакт", "Обои чата", "Удалённые сообщения"])
    // The menu does not leave the window.
    const box = await p.locator(".sheet.context").boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 1080 && box.y + box.height <= 740)
    await p.keyboard.press("Escape")
    // What parts people stands by itself under the lists of files and gifts.
    const part = sheet(p).locator(".part", { hasText: "Заблокировать" })
    assert.deepEqual(await part.locator("button").allInnerTexts(), ["Удалить из контактов", "Заблокировать"])
    assert.ok(await part.evaluate((e) => !!e.previousElementSibling?.matches(".part")))
    await click(p, "Удалить из контактов")
    await click(p, "Отмена")
    await p.locator(".facts").waitFor()
    await click(p, "Удалить из контактов")
    await click(p, "Удалить из контактов")
    assert.deepEqual((await p.evaluate(() => window.calls)).at(-1), { kind: "uncontact", user: 1 })
    await p.locator(".facts").waitFor()
    await click(p, "Заблокировать")
    await click(p, "Заблокировать")
    assert.deepEqual(await last(p), { kind: "block", user: 1, on: true })
  },
  async "the own card in the settings leads to the own profile and back"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .me").click()
    await p.locator(".profile .facts").waitFor()
    assert.deepEqual(await sheet(p).locator(".card-actions button").allInnerTexts(), ["Новое фото", "История", "Изменить"])
    await sheet(p).locator(".row", { hasText: "Подарки" }).click()
    await sheet(p).locator(".gifts").waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".profile .facts").waitFor()
    // There is nobody to block or to add here.
    assert.equal(await sheet(p).locator(".row", { hasText: /контакт|блокировать/ }).count(), 0)
    await p.keyboard.press("Escape")
    await p.locator(".settings .me").waitFor()
  },

  async "a message says when it was read"(p) {
    const line = p.locator(".read-line")
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    assert.equal(await line.count(), 0)
    await p.keyboard.press("Escape")
    await p.evaluate(() => (window.rights = { read: true }))
    const told = async (seen) => {
      await p.evaluate((s) => (window.seen = s), seen)
      await right(p, bubble(p, 1), { x: 14, y: 12 })
      await p.waitForFunction(() => document.querySelector(".read-line")?.textContent !== "…")
      const text = await line.innerText()
      return text
    }
    assert.match(await told({ at: Math.floor(Date.now() / 1000) }), /^Прочитано сегодня в \d\d:\d\d$/)
    await p.keyboard.press("Escape")
    assert.match(await told({ why: "theirs" }), /собеседник скрыл время/)
    await p.keyboard.press("Escape")
    assert.match(await told({ viewers: [{ id: 2, title: "Иван", avatar: 502, emoji: "", premium: false, at: 1700000000 }, { id: 5, title: "Мария", avatar: 0, emoji: "", premium: false, at: 1700000100 }] }), /^2 просмотра/)
    await line.click()
    await sheet(p).getByText("Мария").waitFor()
    assert.match(await sheet(p).innerText(), /14 ноября 2023 г\. в \d\d:\d\d/)
  },

  async "the list shows what was read, a call has its own look"(p) {
    await p.evaluate(() => {
      dialog.tick = "checks"
      const add = (id, more) => chats[1].push({ ...blank, id, plain: false, text: "Звонок", ...more })
      add(70, { out: false, call: { video: false, reason: "hung", duration: 75 } })
      add(71, { out: true, call: { video: true, reason: "missed", duration: 0 } })
      bump()
    })
    await p.waitForFunction(() => document.querySelector(".dialog-row .sent .icon"))
    assert.equal(await p.locator(".dialog-row .sent .icon").count(), 1)
    const call = bubble(p, 70)
    assert.match(await call.locator(".past-call").textContent(), /^Входящий звонок\d\d:\d\d, 1 мин 15 сек$/)
    assert.match(await bubble(p, 71).locator(".past-call").textContent(), /^Без ответа\d\d:\d\d$/)
    // The time is said once, and the picture stands in the middle.
    assert.equal(await call.locator(".meta").count(), 0)
    const [all, icon] = await Promise.all([call.boundingBox(), call.locator(".past-call > .icon").boundingBox()])
    assert.ok(Math.abs(all.y + all.height / 2 - icon.y - icon.height / 2) < 1.5)
    await call.locator("button.past-call").click()
    assert.deepEqual(await last(p), { kind: "call", action: { kind: "start", user: 1, video: false } })
  },

  async "a release from GitHub is offered, explained and downloaded"(p) {
    const button = p.locator("button.update")
    assert.equal(await button.count(), 0)
    await p.evaluate(() => {
      window.stuck = true
      window.release = { version: "0.9.0", size: 24_500_000, notes: "## Новое\r\n- **Быстрее** открываются чаты\r\n- Правки в [меню](https://example.com)\r\n<!-- x -->\r\n---\r\nSHA256 abc" }
    })
    await button.waitFor({ timeout: 12000 })
    assert.equal(await button.innerText(), "Обновить")
    await button.click()
    const news = p.locator(".sheet.news")
    assert.equal(await news.locator(".news-head b").innerText(), "0.9.0")
    assert.deepEqual(await news.locator(".news-list > *").allInnerTexts(), ["Новое", "Быстрее открываются чаты", "Правки в меню"])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/news.png" })
    // A broken file is not installed, and the button works again.
    await p.evaluate(() => (window.torn = "sum"))
    const go = news.locator(".news-go")
    await go.click()
    await p.waitForFunction(() => document.querySelector(".news-go").innerText.includes("40"))
    assert.equal(await go.isDisabled(), true)
    await p.evaluate(() => window.fetched())
    await news.getByText("Файл скачался с ошибкой").waitFor()
    assert.equal((await invoked(p, "update")).length, 0)
    await p.evaluate(() => (window.torn = null))
    await go.click()
    await p.waitForFunction(() => document.querySelector(".news-go").innerText.includes("40"))
    await p.evaluate(() => window.fetched())
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "update"))
  },
  async "a new version can be looked for by hand"(p) {
    await p.getByLabel("Меню", { exact: true }).click()
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.getByRole("button", { name: "О программе" }).click()
    const row = p.locator(".part .row", { hasText: "Проверить обновления" })
    await row.click()
    await row.getByText("Установлена последняя версия").waitFor()
    assert.deepEqual((await invoked(p, "release")).at(-1), { again: true })
    // Small updates are called with four numbers, inside there are three.
    await p.evaluate(() => (window.release = { version: "0.9.302", size: 24_500_000, notes: "- Правки" }))
    await row.click()
    await row.getByText("Доступна 0.9.3.2").waitFor()
    assert.equal(await p.locator(".sheet.news .news-head b").innerText(), "0.9.3.2")
    await p.keyboard.press("Escape")
    await p.locator(".sheet.news").waitFor({ state: "detached" })
    await row.click()
    await p.locator(".sheet.news").waitFor()
  },
  async "a waiting version is installed with a button"(p) {
    const button = p.locator("button.update")
    assert.equal(await button.count(), 0)
    await p.evaluate(() => ((window.updated = true), (window.stuck = true), window.dispatchEvent(new Event("focus"))))
    await button.waitFor()
    // At the bottom of the list, as in Telegram.
    const box = await button.boundingBox()
    assert.ok(box.x === 16 && Math.round(box.y + box.height) === 724, JSON.stringify(box))
    await button.click()
    await p.getByText("Не удалось обновить").waitFor()
    await p.evaluate(() => (window.stuck = false))
    await button.click()
    await p.getByText("Обновляем…").waitFor()
    assert.equal((await invoked(p, "update")).length, 2)
  },
  async "channels: own can be written to, others can be muted"(p) {
    await p.evaluate(() => (Object.assign(window.dialog, { kind: "channel", write: false, channel: true }), bump()))
    await click(p, "Выключить звук")
    assert.equal((await last(p)).action.kind, "mute")
    assert.equal(await composer(p).count(), 0)
    await p.evaluate(() => (Object.assign(window.dialog, { write: true, admin: true }), bump()))
    await composer(p).fill("Пост")
    await click(p, "Отправить")
    assert.deepEqual(await last(p).then((c) => [c.kind, c.text]), ["send", "Пост"])
  },
  async "pasted picture and the background of the chat"(p) {
    await p.evaluate(async () => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array([137, 80, 78, 71])], "снимок.png", { type: "image/png" }))
      document.querySelector("textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    })
    // It cannot be decoded, so there is its name instead of the picture.
    await p.getByText("снимок.png").waitFor()
    assert.deepEqual((await invoked(p, "paste_file"))[0].head, [137, 80, 78, 71])
    await click(p, "Отмена")
    assert.equal((await last(p)).kind, "discard")
    await p.evaluate(() => ((state.wall = { kind: "image", key: "wallpaper", ready: true, colors: [], angle: 0, blur: false, dim: 30, intensity: 0, inverted: false }), bump()))
    // The picture itself is fetched as a part of the page, a moment later.
    await p.locator(".own-wall").last().waitFor({ state: "attached" })
    await p.waitForFunction(() => [...document.querySelectorAll(".own-wall")].some((w) => getComputedStyle(w).backgroundImage.includes("wallpaper")))
    await p.evaluate(() => ((state.wall = { ...state.wall, kind: "fill", colors: ["#ff0000", "#0000ff"], angle: 45 }), bump()))
    await p.waitForFunction(() => [...document.querySelectorAll(".own-wall")].some((w) => getComputedStyle(w).backgroundImage.includes("225deg")))
    await p.locator(".dialog-row", { hasText: "Иван" }).click({ button: "right" })
    await pick(p, "Обои чата")
    const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.getByLabel("Выбрать картинку").click()])
    await chooser.setFiles(__dirname + "/media/photo2.jpg")
    await click(p, "Установить")
    await p.getByText("Обои установлены.").waitFor()
    const sent = await last(p)
    assert.deepEqual([sent.kind, sent.chat, sent.both, sent.image.slice(0, 4)], ["wall", 2, true, "/9j/"])
  },
  async "a picture is looked at before it is sent"(p) {
    const paste = () => p.evaluate(async () => {
      const c = document.createElement("canvas")
      c.width = 300
      c.height = 200
      c.getContext("2d").fillRect(0, 0, 300, 200)
      const blob = await new Promise((f) => c.toBlob(f, "image/png"))
      const data = new DataTransfer()
      data.items.add(new File([blob], "image.png", { type: "image/png" }))
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await composer(p).fill("Черновик")
    await paste()
    await p.waitForFunction(() => document.querySelector(".attached-photo")?.naturalWidth === 300)
    // The text goes along as the caption, and refusing the picture leaves it in the field.
    const caption = sheet(p).getByLabel("Подпись")
    assert.equal(await caption.inputValue(), "Черновик")
    await p.keyboard.press("Escape")
    await p.locator(".attached-photo").waitFor({ state: "detached" })
    assert.equal(await composer(p).inputValue(), "Черновик")
    await paste()
    await caption.fill("Закат")
    // The typed words are seen: nothing lies over them.
    assert.deepEqual(await caption.evaluate((e) => [getComputedStyle(e).backgroundColor, e.closest(".editor").querySelector(".mirror").innerText.replace(/\u200b/g, "")]), ["rgba(0, 0, 0, 0)", "Закат"])
    await p.keyboard.press("Enter")
    await p.locator(".attached-photo").waitFor({ state: "detached" })
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.deepEqual([sent.text, sent.attachments], ["Закат", ["t2"]])
    assert.equal(await composer(p).inputValue(), "")
    // The next message can be written at once. Latin, because only that is typed here with
    // real presses of keys.
    await p.keyboard.type("more")
    assert.equal(await composer(p).inputValue(), "more")
    // Also when nothing holds the focus.
    await p.evaluate(() => document.activeElement.blur())
    await p.keyboard.type("!")
    assert.equal(await composer(p).inputValue(), "more!")
  },
  async "a double click beside a message answers it"(p) {
    const side = async (n, x) => {
      const box = await p.locator(".entry", { has: bubble(p, n) }).boundingBox()
      await p.mouse.dblclick(box.x + (x < 0 ? box.width + x : x), box.y + box.height - 6)
    }
    const line = p.locator(".context-line")
    // An own message is on the right, another one on the left: the free side works too.
    await side(3, 30)
    await line.waitFor()
    assert.match(await line.innerText(), /Подпись/)
    // The list moves up to make room for the line.
    await p.waitForTimeout(150)
    await side(7, -30)
    await p.waitForFunction(() => document.querySelector(".context-line").innerText.includes("восемь"))
    assert.equal(await p.evaluate(() => getSelection().toString()), "")
    // A deleted one cannot be answered.
    await side(8, -30)
    assert.match(await line.innerText(), /восемь/)
  },
  async "a double click can put the quick reaction"(p) {
    const twice = async (n) => {
      // On a slow computer the list may still settle, and the answer needs a moment.
      await p.waitForTimeout(150)
      const box = await p.locator(".entry", { has: bubble(p, n) }).boundingBox()
      await p.mouse.dblclick(box.x + box.width - 30, box.y + box.height - 6)
      await p.waitForTimeout(150)
    }
    const calls = () => p.evaluate(() => window.calls.filter((c) => c.kind === "act").map((c) => [c.id, c.action]))
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await click(p, "Настройки чатов")
    await p.getByLabel("Двойной щелчок").selectOption("react")
    assert.equal(await p.locator(".quick-choice i").evaluate((e) => said(e)), "❤️")
    await p.locator(".quick-choice").click()
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/quick.png" })
    await p.locator(".quick-sheet").getByRole("button", { name: "🔥", exact: true }).click()
    await p.waitForFunction(() => said(document.querySelector(".quick-choice i")) === "🔥")
    // Telegram keeps it, and nothing of it stays in the settings of this computer.
    assert.deepEqual(await last(p), { kind: "quick", emoji: "🔥", custom: null })
    assert.ok(await p.evaluate(() => !("quick" in JSON.parse(localStorage.getItem("potsangram.settings")))))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/quick-settings.png" })
    await p.getByLabel("Закрыть").last().click()
    await p.locator("dialog[open]").waitFor({ state: "detached" })
    await twice(7)
    assert.deepEqual(await calls(), [[7, { kind: "react", emoji: "🔥", custom: null, remove: false }]])
    assert.equal(await p.locator(".context-line").count(), 0)
    // The second time it is taken away again, a deleted message gets nothing.
    await p.evaluate(() => ((chats[1].find((m) => m.id === 7).reactions = [{ emoji: "🔥", custom: null, paid: false, count: 1, chosen: true }]), bump()))
    await bubble(p, 7).locator(".reaction-row").waitFor()
    await twice(7)
    await twice(8)
    assert.deepEqual((await calls()).slice(1), [[7, { kind: "react", emoji: "🔥", custom: null, remove: true }]])
    // The same one is the first above the menu, once, until it is switched off.
    const first = async () => {
      await right(p, bubble(p, 7), { x: 14, y: 12 })
      await p.locator(".reactions-line button").first().waitFor()
      const all = await p.locator(".reactions-line button").evaluateAll((l) => l.map(said))
      await p.keyboard.press("Escape")
      await p.locator(".sheet.context").waitFor({ state: "detached" })
      assert.equal(new Set(all).size, all.length)
      return all.slice(0, 3)
    }
    assert.deepEqual(await first(), ["🔥", "👍", "❤️"])
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await click(p, "Настройки чатов")
    await p.getByLabel("Первой в меню сообщения").click()
    await p.locator(".quick-choice").waitFor({ state: "detached" })
    await p.getByLabel("Закрыть").last().click()
    await p.locator("dialog[open]").waitFor({ state: "detached" })
    assert.deepEqual(await first(), ["👍", "❤️", "🔥"])
    // Without it a double click answers again.
    await twice(7)
    await p.locator(".context-line").waitFor()
    assert.equal((await calls()).length, 2)
    // A chat that does not take it does not offer it.
    await p.evaluate(() => {
      localStorage.setItem("potsangram.settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("potsangram.settings")), quickOn: true }))
      window.dispatchEvent(new StorageEvent("storage", { key: "potsangram.settings" }))
      window.reactions = { any: false, list: ["👍", "🔥"].map((emoji) => ({ emoji, custom: null })) }
      state.quick = { emoji: "🐳", custom: null }
      bump()
    })
    assert.deepEqual(await first(), ["👍", "🔥"])
    // Changed on the phone: an own picture of Premium. It comes first where any is taken.
    const tree = "536832417067129100"
    await p.evaluate((custom) => ((window.reactions.any = true), (state.quick = { emoji: "", custom }), bump()), tree)
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    const top = p.locator(".reactions-line button").first()
    await top.locator("img, canvas").first().waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/quick-own.png" })
    assert.equal(await p.locator(".reactions-line button").count(), 3)
    await top.click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "", custom: tree, remove: false })
    // Until Telegram has told it, no reaction pretends to be the quick one.
    await p.evaluate(() => ((state.quick = null), bump()))
    assert.deepEqual(await first(), ["👍", "🔥"])
  },
  async "reactions: a line for the wheel, the rest behind the arrow"(p) {
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    const seen = () => p.evaluate(() => [...document.querySelectorAll(".reactions-bar button:not(.reactions-more)")].filter((b) => {
      const r = b.getBoundingClientRect()
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }).map(said))
    // The quick reaction comes first, and a half of the sixth one tells that there are more.
    assert.deepEqual(await seen(), ["❤️", "👍", "🔥", "😂", "😮"])
    const cut = () => p.evaluate(() => {
      const line = document.querySelector(".reactions-line").getBoundingClientRect()
      const r = document.querySelectorAll(".reactions-line button")[5].getBoundingClientRect()
      return (line.right - r.left) / r.width
    })
    assert.ok((await cut()) > 0.3 && (await cut()) < 0.7, String(await cut()))
    // The wheel turns the line, the arrow stays at the right.
    const line = await p.locator(".reactions-line").boundingBox()
    const arrow = () => p.getByLabel("Все реакции").boundingBox()
    const place = await arrow()
    await p.mouse.move(line.x + 40, line.y + 15)
    await p.mouse.wheel(0, (line.width / 5.5) * 5)
    await p.waitForFunction(() => document.querySelector(".reactions-line").scrollLeft > 100)
    assert.deepEqual(await seen(), ["😢", "👎", "🎉", "🤔", "🤯"])
    assert.deepEqual(await arrow(), place)
    await p.getByLabel("Все реакции").click()
    await p.waitForFunction(() => document.querySelector(".reactions-line").scrollLeft === 0)
    await p.waitForTimeout(80)
    // Eight stay in the line, the rest stand under them in the same columns, each of them once
    // and without parts, as in Telegram. The arrow has given its place.
    await p.waitForFunction(() => document.querySelector(".reactions-grid").dataset.whole)
    await p.waitForTimeout(400)
    const all = "❤️ 👍 🔥 😂 😮 😢 👎 🎉 🤔 🤯 😱 🤬 🥰 👏 🤩 🙏 👌 🕊 🤡 🥱 🥴 😍 🐳 💯 🤣 ⚡️ 🍌 🏆 💔".split(" ")
    assert.deepEqual(await p.locator(".reactions-grid button:not(.reactions-more)").evaluateAll((l) => l.map(said)), all)
    assert.equal(await p.locator(".reactions-grid h4").count(), 0)
    const lefts = (sel) => p.locator(sel).evaluateAll((all) => all.slice(0, 8).map((b) => Math.round(b.getBoundingClientRect().x)))
    assert.deepEqual(await lefts(".reactions-line button"), await lefts(".reactions-rest .reactions-bar > button"))
    assert.deepEqual(await seen(), all)
    assert.equal((await p.locator(".reactions-more").boundingBox()).width, 0)
    const box = await p.locator(".sheet.context").boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= 740)
    await p.locator(".reactions-grid").getByRole("button", { name: "🏆" }).click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "🏆", custom: null, remove: false })
  },
  async "reactions: the sets of emoji have a ribbon"(p) {
    await p.evaluate(() => {
      window.packs = 6
      window.reactions = { any: true, list: ["👍", "❤️", "🔥", "😂", "😮", "😢", "👎"].map((emoji) => ({ emoji, custom: null })) }
    })
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await p.getByLabel("Все реакции").click()
    const ribbon = p.locator(".reactions .ribbon")
    await ribbon.getByTitle("Набор 4").waitFor()
    assert.equal(await ribbon.locator("button").count(), 9)
    // The menu grows for them, but never over the edge or over the bar of the window.
    await p.waitForTimeout(300)
    const box = await p.locator(".sheet.context").boundingBox()
    assert.ok(box.width > 300 && box.x >= 0 && box.x + box.width <= 1080 && box.y >= 30 && box.y + box.height <= 740, JSON.stringify(box))
    await ribbon.getByTitle("Набор 4").click()
    await ribbon.locator('[aria-current="true"][title="Набор 4"]').waitFor()
    // The tabs stand over the search. The first line goes away with the others, and the clock
    // brings it back, also from what was found.
    const order = () => p.evaluate(() => [".ribbon", ".panel-search", ".reactions-stage"].map((s) => document.querySelector(".reactions " + s).getBoundingClientRect().y))
    assert.deepEqual(await order(), (await order()).toSorted((a, b) => a - b))
    const first = () => p.evaluate(() => document.querySelector(".reactions-line").getBoundingClientRect().y - document.querySelector(".reactions-grid").getBoundingClientRect().y)
    assert.ok((await first()) < -100)
    await p.locator(".reactions input").fill("огонь")
    await p.locator(".reactions-found").waitFor()
    await ribbon.getByTitle("Часто используемые").click()
    await p.locator(".reactions-found").waitFor({ state: "detached" })
    await p.waitForFunction(() => document.querySelector(".reactions-grid").scrollTop === 0)
    assert.equal(await first(), 0)
    assert.equal(await p.locator(".reactions input").inputValue(), "")
    await ribbon.locator('[aria-current="true"][title="Часто используемые"]').waitFor()
    await ribbon.getByTitle("Набор 4").click()
    await ribbon.locator('[aria-current="true"][title="Набор 4"]').waitFor()
    const shelf = p.locator('.reactions-grid [data-pack="1004"]')
    await shelf.getByRole("button").first().click()
    const { kind, emoji, custom } = (await last(p)).action
    assert.deepEqual([kind, emoji, typeof custom], ["react", "", "string"])
  },
  async "reactions: the search knows words and moods"(p) {
    await p.evaluate(() => {
      window.moods = [{ name: "Смех", file: 930, emojis: ["😂", "🤣", "😹"] }, { name: "Любовь", file: 931, emojis: ["❤", "🥰"] }]
      // A word that only Telegram knows.
      window.got.searchEmojis = { emoji_keywords: [{ emoji: "🍌", keyword: "банан" }, { emoji: "👍", keyword: "банан" }, { emoji: "🍌", keyword: "ба" }] }
    })
    const input = p.locator(".reactions input")
    const found = () => p.locator(".reactions-found .reactions-bar button").evaluateAll((l) => l.map(said))
    const until = (list) => p.waitForFunction((list) => [...document.querySelectorAll(".reactions-found .reactions-bar button")].map(said).join() === list, list.join())
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await p.getByLabel("Все реакции").click()
    await p.waitForFunction(() => document.activeElement?.closest(".reactions"))
    // The actions have given their place and cannot be pressed.
    await p.waitForFunction(() => document.querySelector(".menu-fold").offsetHeight === 0)
    assert.equal(await p.locator(".menu-fold").evaluate((e) => e.inert), true)
    const box = () => p.locator(".sheet.context").evaluate((e) => [e.offsetWidth, e.offsetHeight].join())
    const size = await box()
    await input.fill("любовь")
    assert.ok((await found()).includes("🥰") && (await found()).includes("❤️"))
    assert.ok(!(await found()).includes("👎"))
    await input.fill("Бананчик")
    await until(["🍌", "👍"])
    assert.equal(await box(), size)
    // Escape takes away what was written, and only then the window.
    await p.keyboard.press("Escape")
    assert.deepEqual([await input.inputValue(), await p.locator(".reactions-found").count()], ["", 0])
    // A mood leaves only what belongs to it. Pressed again, or by Escape, everything is back.
    await p.getByTitle("Смех").click()
    await until(["😂", "🤣"])
    assert.equal(await p.getByTitle("Смех").getAttribute("aria-pressed"), "true")
    assert.equal(await box(), size)
    await p.getByTitle("Любовь").click()
    await until(["❤️", "🥰"])
    await p.getByTitle("Любовь").click()
    assert.equal(await p.locator(".reactions-found").count(), 0)
    await p.getByTitle("Любовь").click()
    await until(["❤️", "🥰"])
    await p.keyboard.press("Escape")
    assert.equal(await p.locator(".reactions-found").count(), 0)
    // The usual word for the thumb.
    await input.fill("лайк")
    assert.equal((await found())[0], "👍")
    // What is written takes the place of the mood.
    await input.fill("")
    await p.getByTitle("Смех").click()
    await input.focus()
    await checkThemes(p, "reaction-search", p.locator(".reactions-top"), async () => {
      const field = await input.evaluate(e => {
        const inner = getComputedStyle(e), outer = getComputedStyle(e.parentElement)
        const arrow = e.previousElementSibling.getBoundingClientRect(), rect = e.getBoundingClientRect()
        return [e === document.activeElement, inner.boxShadow, inner.outlineStyle, inner.backgroundColor,
          outer.boxShadow !== "none", Math.abs(arrow.y + arrow.height / 2 - rect.y - rect.height / 2) < 1,
          // The open window keeps its own ground: on glass it was lost, and the word with it.
          getComputedStyle(e.closest(".sheet")).backgroundColor !== "rgba(0, 0, 0, 0)"]
      })
      assert.deepEqual(field, [true, "none", "none", "rgba(0, 0, 0, 0)", true, true, true])
    })
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/reactions-mood.png" })
    await p.getByLabel("Показать все").click()
    assert.equal(await p.locator(".reactions-found").count(), 0)
    // Known, but not allowed here, and not known at all.
    await p.evaluate(() => (window.got.searchEmojis = { emoji_keywords: [] }))
    await input.fill("флаг")
    await p.getByText("Такую реакцию здесь поставить нельзя").waitFor()
    await input.fill("ъъъ")
    await p.getByText("Ничего не нашлось").waitFor()
    await input.fill("банан")
    await p.locator(".reactions-found").getByRole("button", { name: "🍌" }).click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "🍌", custom: null, remove: false })
    // Escape closes the window, and the next menu has its actions again.
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await p.getByLabel("Все реакции").click()
    await p.waitForFunction(() => document.querySelector(".menu-fold").offsetHeight === 0)
    await p.keyboard.press("Escape")
    await p.locator(".sheet.context").waitFor({ state: "detached" })
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await p.waitForFunction(() => document.querySelector(".menu-fold").offsetHeight > 100 && !document.querySelector(".menu-fold").inert)
  },
  async "reactions of one size under a message"(p) {
    await p.evaluate(() => {
      chats[1].find((m) => m.id === 7).reactions = ["👍", "❤️", "🔥", "😂", "💯", "⚡"].map((emoji, i) => ({ emoji, custom: null, paid: false, count: 3, chosen: !i }))
      bump()
    })
    await p.waitForFunction(() => [...document.querySelectorAll('[data-mid="7"] .small-face')].filter((e) => e.querySelector("i")?.style.transform || e.querySelector("img")?.naturalWidth).length === 6)
    const all = await bubble(p, 7).locator(".reaction-row button").evaluateAll((l) => l.map((b) => {
      const [face, n] = [b.querySelector(".small-face").getBoundingClientRect(), b.querySelector(":scope > span:last-child").getBoundingClientRect()]
      // The pictures of Telegram are of one size as they are.
      const k = b.querySelector(".small-face > i") ? Number(/scale\((.*?)\)/.exec(b.querySelector("i").style.transform)[1]) : 1
      return { k, side: face.width, gap: n.left - face.right }
    }))
    for (const { k, side, gap } of all) assert.ok(k > 0.6 && k < 1.12 && side === 18 && gap >= 3, JSON.stringify(all))
  },
  async "the gift of the own profile: its colours and its name"(p) {
    await p.evaluate(() => {
      window.paint = { center: "#363738", edge: "#0e0f0f", linear: false, ink: "#ffffff", symbol: "#5b5c5d", pattern: "77" }
      window.card = { tag: "Restless Jar #21544", emoji: "5368324170671202286" }
    })
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    // The background stays inside of the head of the settings.
    const head = p.locator(".me.painted")
    const inside = await head.evaluate((e) => {
      const [a, b] = [e.getBoundingClientRect(), e.querySelector(".backdrop").getBoundingClientRect()]
      return [getComputedStyle(e).overflow, getComputedStyle(e).position, Math.abs(a.width - b.width) < 3, Math.abs(a.height - b.height) < 3]
    })
    assert.deepEqual(inside, ["hidden", "relative", true, true])
    await p.keyboard.press("Escape")
    // The name is told at first, goes away, and is seen again over the gift.
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    const tag = p.locator(".gift-tag")
    const seen = (v) => p.waitForFunction((v) => getComputedStyle(document.querySelector(".gift-tag")).opacity === v, v)
    await tag.waitFor()
    await seen("1")
    await seen("0")
    await p.locator(".portrait > h2 .own-badge").hover()
    await p.locator(".own-badge .gift-run canvas").waitFor()
    await seen("1")
    await p.mouse.move(5, 700)
    await seen("0")
  },
  async "the program opens with a bang, once"(p, open) {
    assert.equal(await p.locator(".blast").count(), 0)
    const { page: q, errors } = await open(list(), { bang: true, settings: { animations: true } })
    // A call right after it must not break the page: the canvas is taken away by React.
    await q.locator(".blast").waitFor({ state: "attached" })
    assert.ok(await q.locator(".blast").evaluate((c) => getComputedStyle(c).pointerEvents === "none" && c.width > 500))
    // It covers the whole window with its bar and is not shaken with the chats, so there is
    // no line where it is cut. At the edges it melts away.
    assert.deepEqual(await q.locator(".blast").evaluate((c) => {
      const s = getComputedStyle(c)
      return [c.offsetLeft, c.offsetTop, c.offsetWidth === innerWidth, c.offsetHeight === innerHeight, !!c.closest(".messenger"), s.maskImage.split("transparent").length > 1 || s.maskImage.includes("rgba(0, 0, 0, 0)")]
    }), [0, 0, true, true, false, true])
    await q.locator(".blast").waitFor({ state: "detached" })
    await q.waitForFunction(() => !("shaken" in document.querySelector(".messenger").dataset))
    // However the window is pushed, the wallpaper covers it up to every edge, also behind the bar.
    const seen = await q.evaluate(() => {
      const [w, h] = [innerWidth, innerHeight]
      const main = document.querySelector(".messenger")
      const { frames, how, marked } = window.pushes
      main.dataset.shaken = ""
      const push = main.animate(frames, how)
      push.pause()
      const spots = [0, w / 4, w / 2, (w * 3) / 4, w - 1].flatMap((x) => [0, 15, 29, h - 1].map((y) => [x, y])).concat([[0, h / 2], [w - 1, h / 2]])
      const bare = []
      let moved = 0
      for (let t = 0; t < 850; t += 5) {
        push.currentTime = t
        if (getComputedStyle(main).transform !== "none") moved++
        for (const [x, y] of spots) if (!document.elementsFromPoint(x, y).some((e) => e.classList.contains("walls"))) bare.push([t, x, y])
      }
      push.cancel()
      delete main.dataset.shaken
      return { marked, moved: moved > 100, bare: bare.length, first: bare[0] ?? null }
    })
    assert.deepEqual(seen, { marked: true, moved: true, bare: 0, first: null })
    assert.equal(await q.evaluate(() => getComputedStyle(document.querySelector(".messenger")).transform), "none")
    await q.evaluate(() => ((window.state.call = { id: 5, user: 1, title: "Анна", avatar: 0, out: false, video: false, state: "incoming", reason: "", emojis: [] }), bump()))
    await q.getByRole("dialog", { name: "Звонок: Анна" }).waitFor()
    assert.deepEqual(errors, [])
    // Without animations there is none.
    const { page: calm } = await open(list(), { bang: true })
    await calm.locator(".dialog-row").first().waitFor()
    assert.equal(await calm.locator(".blast").count(), 0)
  },
  async "the own emoji is changed by a press on it"(p) {
    await p.evaluate(() => (window.packs = 50))
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await p.getByLabel("Сменить смайлик").click()
    const box = await p.locator(".status-sheet").boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 1080 && box.y + box.height <= 740)
    // However many packs there are, the smileys stay small.
    const small = await p.locator(".status-sheet .stickers button").first().boundingBox()
    assert.ok(small.width < 60, JSON.stringify(small))
    await p.locator(".status-sheet .stickers button").first().click()
    await p.locator(".status-sheet").waitFor({ state: "detached" })
    const { edit } = await last(p)
    assert.equal(edit.kind, "status")
    assert.match(edit.emoji, /^\d+$/)
  },
  async "pinned messages are above the chat"(p) {
    assert.equal(await p.locator(".pinned").count(), 0)
    await p.evaluate(() => ((state.pins = { 1: [{ id: 7, text: "Встретимся в восемь", mini: "" }, { id: 1, text: "Привет", mini: "" }, { id: 400, text: "Давнее", mini: "" }] }), bump()))
    const bar = p.locator(".pinned")
    const next = bar.locator(".pin-main")
    await bar.getByText("восемь").waitFor()
    assert.equal(await bar.getByText("#").count(), 0)
    assert.equal(await bar.locator("u").count(), 3)
    // Under the mouse the whole bar lights up, not only its words.
    const plain = await bar.evaluate((e) => getComputedStyle(e).backgroundColor)
    const lit = async () => (await bar.evaluate((e) => getComputedStyle(e).backgroundColor)) !== plain
    assert.equal(await lit(), false)
    await next.hover()
    assert.equal(await lit(), true)
    // A press leads to the shown message, and the line goes on to the one pinned before it.
    await next.click()
    await p.locator(".entry.matched", { has: bubble(p, 7) }).waitFor()
    await bar.getByText("Закреплённое сообщение #2").waitFor()
    await bar.getByText("Привет").waitFor()
    await next.click()
    await bar.getByText("#1").waitFor()
    assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "jump")), false)
    await bar.getByText("Давнее").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/pin.png" })
    await next.click()
    await p.waitForFunction(() => window.calls.at(-1).kind === "jump")
    assert.deepEqual(await last(p), { kind: "jump", chat: 1, id: 400 })
    await bar.getByText("восемь").waitFor()
    // All of them, behind the button on the right.
    await click(p, "Все закреплённые")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/pins.png" })
    await sheet(p).getByRole("button", { name: "Давнее" }).click()
    assert.equal(await p.evaluate(() => window.calls.filter((c) => c.kind === "jump").length), 2)
    // Going from chat to chat never leaves an old line behind.
    await p.evaluate(() => ((state.pins[2] = [{ id: 1, text: "Другое", mini: "" }]), (state.pins[7] = [{ id: 2, text: "Своё", mini: "" }]), bump()))
    for (let i = 0; i < 4; i++)
      for (const name of ["Иван", "Избранное", "Тест"]) {
        await p.locator(".dialog-row", { hasText: name }).click()
        await p.waitForTimeout(60)
        assert.equal(await bar.count(), 1)
      }
    await bubble(p, 7).waitFor()
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await pick(p, "Открепить")
    assert.deepEqual((await last(p)).action, { kind: "pin", on: false, both: true })
    await right(p, bubble(p, 3), { x: 14, y: 12 })
    await pick(p, "Закрепить")
    await sheet(p).getByRole("checkbox").uncheck()
    await click(p, "Закрепить")
    assert.deepEqual((await last(p)).action, { kind: "pin", on: true, both: false })
  },
  async "a chat is looked at while its row is held, nothing becomes read"(p) {
    await p.evaluate(() => {
      const row = (id) => ({ ...blank, id, date: 1766000000 + id, text: "Сообщение " + id, out: id % 2 === 0 })
      const page = (from, n) => Array.from({ length: n }, (_, i) => row(from + i))
      window.asked = []
      window.peeked = (r) => (window.asked.push(r.from), { messages: r.from ? page(1, 40) : page(41, 30), next: r.from ? 0 : 41 })
    })
    const row = p.locator(".dialog-row", { hasText: "Иван" })
    const box = await row.boundingBox()
    await p.mouse.move(box.x + 90, box.y + 20)
    await p.mouse.down()
    await p.locator(".peek").waitFor()
    await p.mouse.up()
    await p.locator(".peek").getByText("Сообщение 70").waitFor()
    // It starts from the newest one and goes up as far as needed, the place is kept.
    const place = () => p.locator(".peek-list").evaluate((l) => [l.scrollTop, l.scrollHeight - l.clientHeight])
    const [top, end] = await place()
    assert.ok(Math.abs(top - end) < 2)
    await p.mouse.move(540, 400)
    await p.mouse.wheel(0, -3000)
    await p.waitForFunction(() => document.querySelectorAll(".peek .bubble").length === 70)
    assert.ok((await place())[0] > 500)
    assert.deepEqual(await p.evaluate(() => window.asked), [0, 41])
    const told = await p.evaluate(() => [window.calls.filter((c) => !["touch", "release"].includes(c.kind)).length, window.invoked.filter(([c, o]) => c === "messaging" && o.command.chat === 2 && !["warm", "touch"].includes(o.command.kind)).length, state.active])
    // A chat gets ready from the press, and is let go when it was held: neither tells anybody anything.
    assert.deepEqual(told, [0, 0, 1])
    // A look into a protected chat hides the window from captures, its end has to be told: see guard.rs.
    const looking = (await invoked(p, "unveil")).length
    await click(p, "Открыть чат")
    await p.waitForFunction(() => state.active === 2)
    await p.waitForFunction((n) => window.invoked.filter(([c]) => c === "unveil").length === n + 1, looking)
    // A short press opens a chat as before.
    await p.locator(".dialog-row", { hasText: "Тест" }).click()
    await p.waitForFunction(() => state.active === 1)
  },
  async "a late preview cannot uncover the next one"(p) {
    await p.evaluate(() => {
      window.peeked = () => new Promise((done) => {
        window.finishPeek = () => done({ messages: [], next: 0, secret: true })
      })
    })
    const hold = async () => {
      const box = await p.locator(".dialog-row", { hasText: "Иван" }).boundingBox()
      await p.mouse.move(box.x + 90, box.y + 20)
      await p.mouse.down()
      await p.locator(".peek").waitFor()
      await p.mouse.up()
    }
    await hold()
    await p.waitForFunction(() => window.finishPeek !== undefined)
    // A slow answer: outlines of messages instead of an empty window.
    await p.locator(".peek .ghosts").waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".peek").waitFor({ state: "detached" })
    await p.evaluate(() => (window.peeked = () => ({ messages: [], next: 0, secret: true })))
    await hold()
    await p.locator(".peek").getByText("Сообщений пока нет").waitFor()
    assert.equal(await p.locator(".peek .ghosts").count(), 0)
    await p.evaluate(() => window.finishPeek())
    const closed = await invoked(p, "unveil")
    assert.equal(closed.length, 1)
    const readers = (await invoked(p, "inspect")).map((o) => o.request).filter((r) => r.kind === "peek")
    assert.equal(closed[0].ticket, readers[0].ticket)
    assert.notEqual(readers[0].ticket, readers[1].ticket)
  },
  async "files of a chat that is looked at come by their key"(p) {
    await p.evaluate(() => {
      const voice = { ...chats[1][4], id: 5, attachment: { ...chats[1][4].attachment, ready: false } }
      const photo = { ...chats[1][3], id: 6, attachment: { ...chats[1][3].attachment, ready: false } }
      window.peeked = () => ({ messages: [voice, photo], next: 0 })
    })
    const box = await p.locator(".dialog-row", { hasText: "Иван" }).boundingBox()
    await p.mouse.move(box.x + 90, box.y + 20)
    await p.mouse.down()
    await p.waitForFunction(() => document.querySelector(".peek .picture img")?.naturalWidth === 1280)
    await p.mouse.up()
    await p.locator(".peek .voice .round-button").click()
    await p.waitForTimeout(500)
    await p.locator(".peek .picture").click()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "viewer"))
    // Neither loading nor listening goes through the open chat, so nothing is told.
    assert.deepEqual(await p.evaluate(() => window.calls.filter((c) => !["touch", "release"].includes(c.kind))), [])
  },
  async "the dots beside the search hold everything about a chat"(p) {
    const menu = async () => {
      await p.getByLabel("Действия с чатом").click()
      await p.locator(".sheet.context").waitFor()
      return rows(p)
    }
    const person = await menu()
    for (const name of ["Профиль", "Выключить звук", "Видеозвонок", "Подарить подарок", "Обои чата", "Экспорт истории", "Очистить историю", "Заблокировать", "Удалить чат"]) assert.ok(person.includes(name), name)
    assert.ok(!person.includes("Новая история"))
    await p.keyboard.press("Escape")
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", id: 1, title: "Мой канал", channel: true, admin: true })
      window.may = { info: true, story: true, stories: true, owner: true, boost: true, poll: true, group: 44, discussion: -5, direct: -6, username: "kanal", about: "О канале", members: 1200, admins: 2, revoke: true }
      bump()
    })
    assert.deepEqual(await menu(), ["Выключить звук", "Информация о канале", "Управление каналом", "Новая история", "Архив историй", "Забустить канал", "Создать опрос", "Группа обсуждения", "Сообщения каналу", "Экспорт истории", "Автоудаление…", "Удалённые сообщения", "Очистить историю", "Выйти из канала"])
    await pick(p, "Сообщения каналу")
    assert.deepEqual(await last(p), { kind: "visit", chat: -6 })
    await menu()
    await pick(p, "Группа обсуждения")
    assert.deepEqual(await last(p), { kind: "visit", chat: -5 })
    // An own history is erased for everybody, which is said before.
    await menu()
    await pick(p, "Очистить историю")
    await sheet(p).getByText("пропадут у всех").waitFor()
    await click(p, "Очистить историю")
    assert.deepEqual((await last(p)).action, { kind: "clear", revoke: true })
  },
  async "a channel is set up"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", title: "Мой канал", channel: true, admin: true })
      window.may = { info: true, owner: true, group: 44, title: "Мой канал", username: "kanal", about: "О канале", members: 1200, admins: 2 }
      bump()
    })
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление каналом")
    await sheet(p).getByRole("button", { name: /Подписчики 1\s200/ }).waitFor()
    await sheet(p).getByLabel("Название").fill("Новое имя")
    await sheet(p).getByLabel("Публичная ссылка").fill("busy1")
    await sheet(p).getByText("занята").waitFor()
    assert.equal(await sheet(p).getByRole("button", { name: "Сохранить" }).isDisabled(), true)
    await sheet(p).getByLabel("Публичная ссылка").fill("free_one")
    await sheet(p).getByText("занята").waitFor({ state: "detached" })
    await sheet(p).getByRole("switch").first().check()
    await click(p, "Сохранить")
    await sheet(p).waitFor({ state: "detached" })
    const sets = await p.evaluate(() => window.calls.filter((c) => c.kind === "set").map((c) => [c.name, c.args]))
    // Only what was changed is sent.
    assert.deepEqual(sets, [
      ["setChatTitle", { chat_id: 1, title: "Новое имя" }],
      ["setSupergroupUsername", { supergroup_id: 44, username: "free_one" }],
      ["toggleSupergroupSignMessages", { supergroup_id: 44, sign_messages: true, show_message_sender: false }],
    ])
  },
  async "people come to a small group one by one, with its last messages"(p) {
    const adds = () => p.evaluate(() => window.calls.filter((c) => /^addChatMember/.test(c.name)).map((c) => [c.name, c.args]))
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "group", title: "Поход", admin: true })
      window.may = { me: 7, info: true, restrict: true, invite: true, promote: true, owner: true, group: null, title: "Поход", members: 1, admins: 1, permissions: {}, slow: 0, old: true, ttl: 0 }
      window.told = {
        members: { total: 1, rows: [{ id: 7, title: "Вы", avatar: 0, emoji: "", premium: false, username: "", status: { kind: "recently" }, role: "owner", tag: "", by: "", editable: null, rights: null, permissions: null, until: 0 }] },
        contacts: ["Аня", "Пётр", "Оля"].map((title, i) => ({ id: 31 + i, title, username: "", avatar: 0, emoji: "", premium: false, status: { kind: "recently" } })),
      }
      bump()
    })
    const add = async (names, past) => {
      await sheet(p).getByRole("button", { name: "Добавить участников" }).click()
      for (const name of names) await sheet(p).last().getByRole("checkbox", { name }).click()
      const box = p.getByLabel("Показать последние 100 сообщений")
      assert.equal(await box.isChecked(), true)
      if (!past) await box.click()
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/small-add.png" })
      await p.getByRole("button", { name: "Добавить · " + names.length }).click()
    }
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление группой")
    await sheet(p).getByRole("button", { name: /Участники/ }).click()
    await add(["Аня", "Пётр"], true)
    await p.waitForFunction(() => window.calls.filter((c) => c.name === "addChatMember").length === 2)
    assert.deepEqual(await adds(), [31, 32].map((id) => ["addChatMember", { chat_id: 1, user_id: id, forward_limit: 100 }]))
    await add(["Оля"], false)
    await p.waitForFunction(() => window.calls.filter((c) => c.name === "addChatMember").length === 3)
    assert.equal((await adds()).at(-1)[1].forward_limit, 0)
  },
  async "a group: members, rights, links and what was done"(p) {
    const sent = (name) => p.evaluate((name) => window.calls.findLast((c) => c.kind === "set" && c.name === name)?.args, name)
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "group", title: "Клуб", admin: true })
      const all = Object.fromEntries(["can_send_basic_messages", "can_send_photos", "can_send_videos", "can_send_video_notes", "can_react_to_messages"].map((k) => [k, true]))
      window.may = { me: 7, info: true, restrict: true, invite: true, promote: true, owner: true, group: 44, title: "Клуб", members: 3, admins: 1, permissions: all, slow: 0, old: true, ttl: 0 }
      const person = (id, title, role, more) => ({ id, title, avatar: id === 31 ? 501 : 0, emoji: "", premium: false, username: "", status: { kind: "recently" }, role, tag: "", by: "", editable: null, rights: null, permissions: null, until: 0, ...more })
      const rows = [person(7, "Вы", "owner"), person(31, "Аня", "admin", { tag: "главная", editable: true, rights: { can_change_info: true, can_manage_chat: true } }), person(32, "Пётр", "member")]
      window.told = {
        members: (r) => ({ total: 3, rows: rows.filter((m) => m.title.toLowerCase().includes(r.query.toLowerCase()) && (r.list === "Recent" || (r.list === "Administrators" && m.role !== "member"))) }),
        events: [{ id: "9", date: Math.floor(Date.now() / 1000) - 600, who: "Аня", from: 31, what: "Изменено сообщение", text: "Сбор в шесть\n→ Сбор в семь" }],
      }
      Object.assign(window.got, {
        getChatInviteLinks: { invite_links: [{ invite_link: "https://t.me/+main", name: "", is_primary: true, member_count: 12, member_limit: 0, expiration_date: 0, creates_join_request: false }, { invite_link: "https://t.me/+two", name: "Для соседей", is_primary: false, member_count: 0, member_limit: 10, expiration_date: 0, creates_join_request: false }] },
        getChatJoinRequests: { requests: [{ user_id: 31, bio: "Хочу к вам", date: 1 }] },
      })
      bump()
    })
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление группой")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/manage.png" })
    await sheet(p).getByRole("button", { name: /Участники/ }).click()
    const people = p.locator(".members .people button")
    await people.filter({ hasText: "Пётр" }).waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/members.png" })
    await p.getByLabel("Поиск участника").fill("пёт")
    await people.filter({ hasText: "Аня" }).waitFor({ state: "detached" })
    await people.filter({ hasText: "Пётр" }).click()
    // The usual rights of a new administrator, without naming others.
    await pick(p, "Сделать администратором")
    await sheet(p).getByText("Закреплять сообщения").click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/admin.png" })
    await click(p, "Сохранить")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setChatMemberStatus"))
    let args = await sent("setChatMemberStatus")
    assert.deepEqual([args.member_id.user_id, args.status["@type"], args.status.rights.can_pin_messages, args.status.rights.can_delete_messages, args.status.rights.can_promote_members], [32, "chatMemberStatusAdministrator", false, true, false])
    await people.filter({ hasText: "Пётр" }).click()
    await pick(p, "Ограничить")
    await sheet(p).getByText("Отправлять фото").click()
    await sheet(p).locator("select").selectOption("86400")
    await click(p, "Сохранить")
    await p.waitForFunction(() => window.calls.findLast((c) => c.name === "setChatMemberStatus").args.status["@type"] === "chatMemberStatusRestricted")
    args = await sent("setChatMemberStatus")
    assert.deepEqual([args.status.permissions.can_send_photos, args.status.permissions.can_send_basic_messages, args.status.restricted_until_date > Date.now() / 1000 + 80000], [false, true, true])
    await people.filter({ hasText: "Пётр" }).click()
    await pick(p, "В чёрный список")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "banChatMember"))
    await sheet(p).getByLabel("Назад к управлению").click()
    await sheet(p).getByRole("button", { name: "Разрешения" }).click()
    await sheet(p).getByText("Отправлять видео и кружки").click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setChatPermissions"))
    args = await sent("setChatPermissions")
    assert.deepEqual([args.permissions.can_send_videos, args.permissions.can_send_video_notes, args.permissions.can_send_photos], [false, false, true])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/permissions.png" })
    await sheet(p).getByLabel("Назад к управлению").click()
    await sheet(p).getByRole("button", { name: "Приглашения" }).click()
    await sheet(p).getByText("Для соседей").waitFor()
    await sheet(p).getByText("Хочу к вам").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/invites.png" })
    await click(p, "Принять")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "processChatJoinRequest" && c.args.approve))
    await sheet(p).getByRole("button", { name: "Новая ссылка" }).click()
    await sheet(p).getByText("Вход по заявке").click()
    await click(p, "Создать")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "createChatInviteLink"))
    assert.equal((await sent("createChatInviteLink")).creates_join_request, true)
    await sheet(p).getByLabel("Назад к управлению").click()
    await sheet(p).getByRole("button", { name: "Недавние действия" }).click()
    await sheet(p).getByText("Сбор в семь").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/events.png" })
    await p.keyboard.press("Escape")
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Автоудаление")
    await pick(p, "Через неделю")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setChatMessageAutoDeleteTime" && c.args.message_auto_delete_time === 604800))
  },
  async "a channel gets its colours, symbols and background"(p) {
    const sets = () => p.evaluate(() => window.calls.filter((c) => ["set", "wall"].includes(c.kind)))
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", title: "Мой канал", channel: true, admin: true, tone: 0, avatar: 501 })
      window.may = { me: 7, info: true, invite: true, owner: true, boost: true, group: 44, title: "Мой канал", members: 1200 }
      window.card = { manage: true, gifts: 3, emoji: "" }
      window.got.getChatBoostStatus.level = 9
      Object.assign(chats[1][0], { sender: "Мой канал", reply: 2, link: { url: "https://example.com/", site: "Пример", title: "Статья", text: "О горах", large: false, above: false, video: false, duration: 0, photo: null } })
      bump()
    })
    // From the profile of the channel, where its gifts are now too.
    await p.getByLabel("Открыть профиль").click()
    await p.locator("dialog .row", { hasText: "Подарки" }).waitFor()
    await click(p, "Ещё")
    await pick(p, "Управление каналом")
    await sheet(p).getByRole("button", { name: "Оформление" }).click()
    const apply = p.getByRole("button", { name: "Применить" })
    await apply.waitFor()
    assert.equal(await apply.isDisabled(), true)
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/style.png" })
    const hero = p.locator(".style-head .hero")
    assert.equal(await hero.evaluate((h) => h.classList.contains("painted")), false)
    await p.getByLabel("Фон 5").click()
    assert.equal(await hero.evaluate((h) => h.classList.contains("painted")), true)
    const symbol = async (row) => {
      await p.locator("dialog .row", { hasText: row }).click()
      const first = p.locator(".status-sheet .stickers button").first()
      await first.waitFor()
      if (row.includes("Смайлик")) {
        const allowed = p.locator('.status-sheet [data-pack="92"] .stickers button')
        await allowed.first().waitFor()
        assert.equal(await allowed.count(), 19)
      }
      // Only what Telegram accepts there, without a search by mood.
      assert.equal(await p.locator(".status-sheet .categories").count(), 0)
      assert.deepEqual(await p.locator(".status-sheet h4").allInnerTexts(), ["ПРЕДЛАГАЕТ TELEGRAM", row.includes("Смайлик") ? "КОТИКИ" : "МОИ ЭМОДЗИ"].map((t) => t[0] + t.slice(1).toLowerCase()).map((t) => t.replace("telegram", "Telegram")))
      await first.click()
      await p.locator(".status-sheet").waitFor({ state: "detached" })
    }
    await symbol("Узор на фоне")
    await p.waitForFunction(() => document.querySelector(".style-head .backdrop canvas"))
    await p.getByLabel("Цвет 9").click()
    await symbol("Узор на ответах")
    await symbol("Смайлик у названия")
    await p.locator(".style-head .name-badge").waitFor()
    await p.getByLabel("Тема 🐥").click()
    if (process.env.SHOTS) {
      await p.waitForTimeout(400)
      await p.locator(".sheet-body").last().evaluate((b) => (b.scrollTop = 0))
      await p.screenshot({ path: process.env.SHOTS + "/style-chosen.png" })
      await p.locator(".sheet-body").last().evaluate((b) => (b.scrollTop = 9999))
      await p.waitForTimeout(200)
      await p.screenshot({ path: process.env.SHOTS + "/style-below.png" })
    }
    // Nothing has gone out before the button.
    assert.equal((await sets()).length, 0)
    await apply.click()
    await p.getByText("Оформление обновлено.").waitFor()
    const [name, profile, status, wall] = await sets()
    assert.deepEqual([name.name, name.args.accent_color_id, name.args.background_custom_emoji_id], ["setChatAccentColor", 8, "53683241706712600"])
    assert.deepEqual([profile.name, profile.args.profile_accent_color_id, profile.args.profile_background_custom_emoji_id], ["setChatProfileAccentColor", 4, "53683241706712600"])
    assert.deepEqual([status.name, status.args.emoji_status.type.custom_emoji_id], ["setChatEmojiStatus", "77"])
    assert.deepEqual([wall.kind, wall.theme, wall.image], ["wall", "🐥", null])
    assert.equal((await sets()).length, 4)
    assert.equal(await apply.isDisabled(), true)
    // A higher level is needed: the button says so and leads to the boosts.
    await p.getByLabel("Фон 8").click()
    await click(p, "Нужен уровень 10")
    await sheet(p).getByText("Уровень 9").waitFor()
    await p.keyboard.press("Escape")
    // The first part succeeds, the second is refused. Keep only the saved choices.
    await p.getByLabel("Без цвета").click()
    await p.getByLabel("Цвет 2", { exact: true }).click()
    await p.evaluate(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = (cmd, args, ...more) => {
        if (args?.command?.name === "setChatProfileAccentColor") return Promise.reject("boosts")
        return invoke(cmd, args, ...more)
      }
    })
    await apply.click()
    await p.getByText("Не хватает бустов").waitFor()
    assert.equal(await apply.isDisabled(), true)
    assert.equal(await p.getByLabel("Фон 5").getAttribute("aria-pressed"), "true")
    assert.equal(await p.getByLabel("Цвет 2", { exact: true }).getAttribute("aria-pressed"), "true")
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector(".sheet.manage"))
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    // The posts take the colour and the symbol of the channel.
    await p.evaluate(() => (Object.assign(dialogs[0], { tone: 3, sign: "77" }), bump()))
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".conversation .link-card")).backgroundImage.startsWith("url"))
    const colours = await p.evaluate(() => [".bubble .name", ".bubble .quoted b", ".bubble .link-words b"].map((s) => getComputedStyle(document.querySelector(".conversation " + s)).color))
    assert.deepEqual(new Set(colours), new Set(["rgb(134, 207, 134)"]))
    if (process.env.SHOTS) await p.waitForTimeout(200), await p.screenshot({ path: process.env.SHOTS + "/style-posts.png" })
  },
  async "a group excludes retired reactions when saving"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "group", admin: true })
      window.may = { info: true, group: 44, reactions: { all: false, emoji: ["🔥", "❤️"], custom: [], limit: 5, known: ["🔥", "👍"] } }
      bump()
    })
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление группой")
    await sheet(p).getByRole("button", { name: "Реакции" }).click()
    await p.locator(".allowed button", { hasText: "👍" }).click()
    await click(p, "Сохранить")
    await p.getByText("Сохранено.").waitFor()
    assert.deepEqual((await last(p)).args.available_reactions.reactions.map((r) => r.emoji), ["🔥", "👍"])
  },
  async "a group without permission to replace its stickers"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "group", admin: true })
      window.may = { info: true, group: 44 }
      window.look = { sets: false, stickers: "81" }
      bump()
    })
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление группой")
    await sheet(p).getByRole("button", { name: "Оформление" }).click()
    await p.locator(".style-head").waitFor()
    assert.equal(await sheet(p).getByRole("button", { name: /Стикеры группы/ }).count(), 0)
  },
  async "a group: its reactions, stickers and photo"(p) {
    const id = -1000000000044
    await p.evaluate((id) => {
      dialogs.push(Object.assign(structuredClone(dialogs[0]), { id, peer: 44, kind: "group", title: "Клуб", admin: true, avatar: 501 }))
      chats[id] = []
      state.active = id
      window.may = { me: 7, info: true, owner: true, boost: true, group: 44, title: "Клуб", members: 3, stickers: "83", symbols: "93" }
      bump()
    }, id)
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Управление группой")
    await sheet(p).getByRole("button", { name: "Реакции" }).click()
    await click(p, "Некоторые")
    assert.equal(await p.getByRole("button", { name: "Сохранить" }).last().isDisabled(), true)
    await p.locator(".allowed button", { hasText: "🔥" }).click()
    await p.evaluate(() => (window.refuse = "boosts"))
    await click(p, "Сохранить")
    await p.getByText("Не хватает бустов").waitFor()
    assert.equal(await p.getByRole("button", { name: "Все", exact: true }).last().getAttribute("aria-pressed"), "true")
    await p.evaluate(() => (window.refuse = undefined))
    await click(p, "Некоторые")
    await p.locator(".allowed button", { hasText: "🔥" }).click()
    await p.locator(".allowed button", { hasText: "👍" }).click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/allowed.png" })
    await click(p, "Сохранить")
    await p.getByText("Сохранено.").waitFor()
    const { args } = await last(p)
    assert.deepEqual([args.chat_id, args.available_reactions["@type"], args.available_reactions.reactions.map((r) => r.emoji), args.available_reactions.max_reaction_count], [id, "chatAvailableReactionsSome", ["🔥", "👍"], 11])
    // What was saved is there when the page is opened again.
    await sheet(p).getByRole("button", { name: "Реакции" }).click()
    assert.equal(await p.locator('.allowed button[aria-pressed="true"]').count(), 2)
    await sheet(p).getByLabel("Назад к управлению").click()
    await sheet(p).getByRole("button", { name: "Оформление" }).click()
    await p.locator("dialog .row", { hasText: "Стикеры группы" }).waitFor()
    // A group has no colour of its own name, and at this level most is still locked.
    assert.equal(await p.getByLabel("Цвет 1", { exact: true }).count(), 0)
    assert.equal(await p.getByLabel("Фон 1", { exact: true }).getAttribute("title"), "Откроется с уровня 3")
    await p.locator("dialog .row", { hasText: "Стикеры группы" }).click()
    await sheet(p).getByRole("button", { name: "Пёсели" }).click()
    await p.locator("dialog .row", { hasText: "Стикеры группы" }).getByText("Пёсели").waitFor()
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/style-group.png" })
    await click(p, "Применить")
    await p.getByText("Оформление обновлено.").waitFor()
    assert.deepEqual(await last(p), { kind: "set", name: "setSupergroupStickerSet", args: { supergroup_id: 44, sticker_set_id: "82" } })
    await sheet(p).getByLabel("Назад к управлению").click()
    await sheet(p).getByLabel("Сменить фото").click()
    await pick(p, "Убрать фото")
    assert.deepEqual(await last(p), { kind: "chatPhoto", chat: id, image: null })
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector("dialog[open]"))
    // The members find the sets of the group beside their own ones.
    await p.getByLabel("Эмодзи и стикеры").click()
    await p.locator('.ribbon button[title="Эмодзи группы"]').waitFor()
    await click(p, "Стикеры")
    await p.locator('.pack-row button[title="Стикеры группы"]').waitFor()
  },
  async "a story, its archive and boosts"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", title: "Мой канал", channel: true, admin: true })
      window.may = { story: true, stories: true, boost: true }
      bump()
    })
    const open = async (name) => {
      await p.getByLabel("Действия с чатом").click()
      await pick(p, name)
    }
    await open("Новая история")
    const chooser = p.waitForEvent("filechooser")
    await click(p, "Выбрать фото")
    await (await chooser).setFiles(require("path").join(__dirname, "media/photo1.jpg"))
    await sheet(p).getByAltText("История").waitFor()
    await sheet(p).getByLabel("Подпись").fill("Горы")
    // How long it is seen can be chosen with the subscription only.
    assert.equal(await sheet(p).getByLabel("Сколько показывать").count(), 0)
    await p.evaluate(() => ((window.perks = { ...window.perks, premium: true }), window.bump()))
    await sheet(p).getByLabel("Сколько показывать").selectOption("48")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/story.png" })
    await click(p, "Опубликовать")
    await sheet(p).waitFor({ state: "detached" })
    const sent = await last(p)
    assert.deepEqual([sent.kind, sent.caption, sent.hours, sent.keep], ["story", "Горы", 48, false])
    const size = await p.evaluate(async (b) => {
      const i = await createImageBitmap(await new Response(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))).blob())
      return [i.width, i.height]
    }, sent.image)
    assert.deepEqual(size, [1080, 1920])
    await open("Архив историй")
    await p.waitForFunction(() => document.querySelectorAll("dialog .shots img, dialog .grid img, dialog .shared img").length > 2)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/stories.png" })
    await p.keyboard.press("Escape")
    await open("Забустить канал")
    await sheet(p).getByText("Уровень 2").waitFor()
    await sheet(p).getByText("14 бустов, до следующего уровня 6").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/boost.png" })
    await click(p, "Забустить")
    assert.deepEqual(await last(p), { kind: "set", name: "boostChat", args: { chat_id: 1, slot_ids: [5] } })
    // Telegram may refuse a story: it is said before a picture is chosen.
    await p.keyboard.press("Escape")
    await p.evaluate(() => (window.got.canPostStory = { "@type": "canPostStoryResultBoostNeeded" }))
    await open("Новая история")
    await sheet(p).getByText("не хватает бустов").waitFor()
    assert.equal(await sheet(p).getByRole("button", { name: "Выбрать фото" }).isDisabled(), true)
  },
  async "polls are made and answered"(p) {
    const poll = { question: "Куда едем?", options: [{ text: "Горы", percent: 0, chosen: false, right: false, busy: false }, { text: "Море", percent: 0, chosen: false, right: false, busy: false }], total: 0, anonymous: true, multiple: false, quiz: false, closed: false, seen: false, again: true, note: "" }
    await p.evaluate((poll) => (chats[1].push({ ...blank, id: 60, date: 1766830000, out: false, plain: false, text: "Опрос", poll }), bump()), poll)
    const view = bubble(p, 60).locator(".poll")
    await view.getByText("Анонимный опрос").waitFor()
    await view.getByRole("button", { name: "Море" }).click()
    assert.deepEqual(await last(p), { kind: "set", name: "setPollAnswer", args: { chat_id: 1, message_id: 60, option_ids: [1] } })
    await p.evaluate(() => {
      const m = chats[1].at(-1)
      m.poll.total = 4
      m.poll.seen = true
      Object.assign(m.poll.options[0], { percent: 25 })
      Object.assign(m.poll.options[1], { percent: 75, chosen: true })
      bump()
    })
    await view.getByText("75%").waitFor()
    assert.equal(await view.getByRole("button", { name: "Горы" }).isDisabled(), true)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/poll.png" })
    await view.getByText("Отменить голос").click()
    assert.deepEqual((await last(p)).args.option_ids, [])
    // Several answers are chosen first.
    await p.evaluate(() => {
      const m = chats[1].at(-1)
      m.poll.multiple = true
      m.poll.seen = false
      m.poll.options.forEach((o) => Object.assign(o, { percent: 0, chosen: false }))
      bump()
    })
    await view.getByRole("button", { name: "Горы" }).click()
    await view.getByRole("button", { name: "Море" }).click()
    await view.getByText("Голосовать").click()
    assert.deepEqual((await last(p)).args.option_ids, [0, 1])
    await p.evaluate(() => ((window.may = { poll: true }), bump()))
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Создать опрос")
    await sheet(p).getByLabel("Вопрос").fill("Когда?")
    await sheet(p).getByLabel("Ответ 1", { exact: true }).fill("Завтра")
    assert.equal(await sheet(p).getByRole("button", { name: "Создать" }).isDisabled(), true)
    // The next line comes by itself.
    await sheet(p).getByLabel("Ответ 2", { exact: true }).fill("Сегодня")
    await sheet(p).getByLabel("Ответ 3", { exact: true }).fill("Потом")
    await sheet(p).getByLabel("Ответ 2", { exact: true }).fill("")
    await sheet(p).getByRole("switch", { name: "Викторина" }).check()
    await sheet(p).getByLabel("Верный ответ 3").check()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/pollmaker.png" })
    await click(p, "Создать")
    // The empty second line is left out, the right answer is counted without it.
    assert.deepEqual(await last(p), { kind: "poll", chat: 1, poll: { question: "Когда?", options: ["Завтра", "Потом"], anonymous: true, multiple: false, right: 1 } })
  },
  async "the history is saved as pages with files"(p) {
    await p.evaluate(() => {
      const row = (id) => ({ ...blank, id, date: 1766000000 + id, text: "Сообщение " + id, out: id % 2 === 0 })
      const page = (from, n) => Array.from({ length: n }, (_, i) => row(from + i))
      window.stumble = 1
      const photo = { ...chats[1].find((m) => m.attachment?.kind === "photo"), id: 5000 }
      window.peeked = (r) => {
        if (r.from && window.stumble-- > 0) throw "flood"
        return { messages: r.from ? page(1, 700) : [...page(701, 600), photo], next: r.from ? 0 : 701 }
      }
    })
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Экспорт истории")
    await click(p, "Выбрать папку")
    await sheet(p).getByText(/Готово, 1\s301 сообщение/).waitFor({ timeout: 9000 })
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/export.png" })
    const pages = await invoked(p, "export_text")
    assert.deepEqual(pages.map((x) => x.name), ["messages.html", "messages2.html"])
    // From the oldest to the newest, the photo leads to its file.
    assert.ok(pages[0].text.indexOf("Сообщение 1<") < pages[0].text.indexOf("Сообщение 1000<"))
    assert.match(pages[1].text, /files\/5000%20%D1%84/)
    assert.equal((await invoked(p, "export_file")).length, 1)
  },
  async "the ghost is a switch of the privacy and follows the menu near the clock"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Конфиденциальность" }).click()
    const ghost = p.getByRole("switch", { name: /^Невидимка/ })
    await p.waitForFunction(() => window.invoked.some((c) => c[0] === "ghost"))
    assert.equal(await ghost.isChecked(), false)
    await ghost.click()
    await p.waitForFunction(() => window.ghosted === true)
    assert.equal(await ghost.isChecked(), true)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ghost.png" })
    // It was turned off in the menu near the clock.
    await p.evaluate(() => ((window.ghosted = false), window.dispatchEvent(new CustomEvent("ghost", { detail: "" }))))
    await p.waitForFunction(() => !document.querySelector("[role=switch]").checked)
    // Telegram has refused: the switch does not say what is not so.
    await p.evaluate(() => (window.stuck = true))
    await ghost.click()
    await p.getByText("Не удалось переключить невидимку").waitFor()
    assert.equal(await ghost.isChecked(), false)
  },
  async "privacy as in Telegram"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Конфиденциальность" }).click()
    const line = (name) => p.locator(".settings .row", { hasText: name })
    await line("Время захода").getByText("Контакты (+1)").waitFor()
    await line("Номер телефона").getByText("Никто").waitFor()
    await line("Заблокированные").getByText("2").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/privacy.png" })
    await line("Время захода").click()
    await sheet(p).getByLabel("Никто").check()
    await sheet(p).getByText("Всегда разрешать").click()
    await sheet(p).getByRole("button", { name: "Аня" }).waitFor()
    assert.equal(await sheet(p).getByRole("button", { name: "Аня" }).getAttribute("aria-pressed"), "true")
    await sheet(p).getByRole("button", { name: "Иван" }).click()
    await click(p, "Готово")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/seen.png" })
    await click(p, "Сохранить")
    await p.waitForFunction(() => window.calls.at(-1)?.name === "setUserPrivacySettingRules")
    assert.deepEqual((await last(p)).args, {
      setting: { "@type": "userPrivacySettingShowStatus" },
      rules: { "@type": "userPrivacySettingRules", rules: [{ "@type": "userPrivacySettingRuleAllowUsers", user_ids: [31, 2] }, { "@type": "userPrivacySettingRuleRestrictAll" }] },
    })
    await line("Заблокированные").click()
    await sheet(p).getByText("Пётр").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/blocked.png" })
    await click(p, "Разблокировать")
    assert.deepEqual(await last(p), { kind: "set", name: "setMessageSenderBlockList", args: { sender_id: { "@type": "messageSenderUser", user_id: 32 }, block_list: null } })
    await sheet(p).getByText("Пётр").waitFor({ state: "detached" })
  },
  async "Premium and business have their own pages"(p) {
    await p.evaluate(() => (window.business = { opening_hours: { time_zone_id: "Europe/Moscow", opening_hours: [{ start_minute: 540, end_minute: 1080 }, { start_minute: 1980, end_minute: 2520 }] }, location: null, greeting_message_settings: null, away_message_settings: null, start_page: null }))
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    const line = (name) => p.locator(".settings .row", { hasText: name }).first()
    await line("Telegram Premium").click()
    await sheet(p).getByText("Подписка до 5 июня").waitFor()
    await sheet(p).getByText("Премиум-смайлики").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/premium.png" })
    await p.getByLabel("Назад к настройкам").click()
    await line("Telegram Бизнес").click()
    await line("Часы работы").getByText("2 дня").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/business.png" })
    await line("Часы работы").click()
    await sheet(p).locator(".week").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/hours.png" })
    await sheet(p).getByLabel("Часовой пояс").selectOption("Europe/Zurich")
    await click(p, "Сохранить")
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "set")
    const sent = await last(p)
    assert.equal(sent.name, "setBusinessOpeningHours")
    assert.deepEqual(sent.args.opening_hours.opening_hours.map((h) => [h.start_minute, h.end_minute]), [[540, 1080], [1980, 2520]])
  },
  async "the channel in the own profile is chosen"(p) {
    await p.evaluate(() => (window.paint = { center: "#33363b", edge: "#0b0c0e", linear: false, ink: "#ffffff", symbol: "#000000", pattern: "77" }))
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await sheet(p).getByText("@name7").first().waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/own.png" })
    await click(p, "Изменить")
    await p.locator(".own-photo.painted").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/account.png" })
    await p.locator(".settings .row", { hasText: "Канал в профиле" }).click()
    await sheet(p).getByRole("button", { name: "Пётр" }).click()
    await p.waitForFunction(() => window.calls.at(-1)?.args?.chat_id === 32)
    assert.equal((await last(p)).name, "setPersonalChat")
    assert.deepEqual((await last(p)).args, { chat_id: 32 })
  },
  async "the bar of the window works, under an open window too"(p) {
    const acts = () => invoked(p, "frame").then((l) => l.map((o) => o.act))
    const light = (name) => p.locator(`.frame [name="${name}"]`).boundingBox().then((b) => [b.x + 6, b.y + 6])
    for (const name of ["close", "hide", "size"]) await p.mouse.click(...(await light(name)))
    await p.mouse.move(500, 12)
    await p.mouse.down()
    await p.mouse.up()
    assert.deepEqual(await acts(), ["close", "hide", "size", "drag"])
    // A light that was pressed by mistake is left by moving away from it.
    await p.mouse.move(...(await light("close")))
    await p.locator(".frame[data-over]").waitFor()
    await p.mouse.down()
    await p.mouse.move(400, 300)
    await p.mouse.up()
    assert.equal((await acts()).length, 4)
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await sheet(p).getByText("@name7").first().waitFor()
    await p.mouse.click(...(await light("hide")))
    await p.mouse.dblclick(600, 14)
    assert.deepEqual((await acts()).slice(4), ["hide", "drag", "size"])
    assert.equal(await sheet(p).getByText("@name7").count(), 1)
    // Nothing of the program lies under the bar.
    const top = await p.evaluate(() => Math.min(...[...document.querySelectorAll(".messenger, dialog[open]")].map((e) => e.getBoundingClientRect().top)))
    assert.ok(top >= 30)
  },
  async "the keyboard of a bot is pressed"(p) {
    const end = () => p.evaluate(() => { const e = document.querySelector("#timeline [data-virtuoso-scroller]"); return e.scrollHeight - e.scrollTop - e.clientHeight })
    assert.ok((await end()) < 5)
    await p.evaluate(() => {
      const row = (...l) => l.map(([text, act]) => ({ text, act: act ?? "text", style: "", icon: "" }))
      state.presence = { kind: "bot", at: 0, members: 0, online: 0 }
      window.commands = { commands: [{ name: "start", about: "Начать сначала" }, { name: "myprofile", about: "Моя анкета" }], button: "" }
      state.keyboard = { id: 8, once: false, force: false, hint: "Выбери ответ", rows: [row(["❤️"], ["💌"], ["👎"]), row(["Мой номер", "phone"], ["Играть", "other"])] }
      bump()
    })
    const key = (text) => p.locator(".keys button", { hasText: text })
    await key("👎").waitFor()
    // The last message is still seen above the keyboard.
    await p.waitForTimeout(150)
    assert.ok((await end()) < 5)
    const [low, line] = [await p.locator(".bubble").last().boundingBox(), await p.locator(".composer").boundingBox()]
    assert.ok(low.y + low.height <= line.y + 3, JSON.stringify([low, line]))
    assert.equal(await p.locator(".composer textarea").getAttribute("placeholder"), "Выбери ответ")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/keys.png" })
    await key("👎").click()
    assert.deepEqual(await last(p), { kind: "press", chat: 1, row: 0, column: 2 })
    assert.equal(await key("Играть").isDisabled(), true)
    // The own number is given only after a question.
    const calls = () => p.evaluate(() => window.calls.length)
    const before = await calls()
    await key("Мой номер").click()
    await click(p, "Отмена")
    assert.equal(await calls(), before)
    await key("Мой номер").click()
    await click(p, "Отправить")
    assert.deepEqual(await last(p), { kind: "press", chat: 1, row: 1, column: 0 })
    await p.getByLabel("Кнопки бота").click()
    assert.equal(await p.locator(".keys").count(), 0)
    await p.getByLabel("Кнопки бота").click()
    await key("💌").waitFor()
    await p.locator(".bot-menu").click()
    await sheet(p).getByText("Моя анкета").click()
    const sent = await last(p)
    assert.deepEqual([sent.kind, sent.text], ["send", "/myprofile"])
    // A bot can ask for an answer to its message.
    await p.evaluate(() => ((state.keyboard = { id: 8, once: true, force: true, hint: "", rows: [] }), bump()))
    await p.locator(".context-line", { hasText: "Ответ" }).waitFor()
    assert.equal(await p.locator(".keys").count(), 0)
    await composer(p).fill("Двадцать")
    await p.keyboard.press("Enter")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "unkey"))
    assert.equal(await p.evaluate(() => window.calls.findLast((c) => c.kind === "send").answer), 8)
  },
  async "buttons under a message of a bot"(p) {
    await p.evaluate(() => {
      const b = (text, act, more) => ({ text, act, style: "", icon: "", ...more })
      window.answered = (r) => (window.asked = r, new Promise((f) => (window.reply = f)))
      chats[1].find((m) => m.id === 7).buttons = [[b("Лайк", "call"), b("Сайт", "url", { value: "https://example.org/" })], [b("Код", "copy", { value: "PROMO" }), b("Игра", "other")]]
      bump()
    })
    const row = p.locator(".with-buttons")
    await row.getByText("Лайк").click()
    await row.locator("[data-busy]").waitFor()
    assert.deepEqual(await p.evaluate(() => window.asked), { kind: "press", chat: 1, id: 7, row: 0, column: 0 })
    await p.evaluate(() => window.reply({ text: "Вы понравились!", alert: false, url: "" }))
    await p.locator(".notice", { hasText: "Вы понравились!" }).waitFor()
    assert.equal(await row.locator("[data-busy]").count(), 0)
    await row.getByText("Лайк").click()
    await p.evaluate(() => window.reply({ text: "Лимит на сегодня", alert: true, url: "" }))
    await sheet(p).getByText("Лимит на сегодня").waitFor()
    await click(p, "Закрыть")
    assert.equal(await row.locator("a").getAttribute("href"), "https://example.org/")
    await row.getByText("Код").click()
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), "PROMO")
    assert.equal(await row.getByText("Игра").isDisabled(), true)
    // They are as wide as the message.
    const [a, b] = [await row.locator(".bubble").boundingBox(), await row.locator(".bot-buttons").boundingBox()]
    assert.ok(Math.abs(a.width - b.width) < 1)
  },
  async "a profile: music, stories, their archive and a QR code"(p) {
    await p.evaluate(() => {
      window.paint = { center: "#363738", edge: "#0e0f0f", linear: false, ink: "#ffffff", symbol: "#5b5c5d", pattern: "77" }
      window.card = { tag: "Restless Jar #21544", rating: { level: 3, last: false, points: 780, from: 500, to: 1000 }, soon: { level: 4, last: false, points: 1100, from: 1000, to: 2500 }, soon_at: 1893456000, song: { title: "Утренняя дорога", artist: "Никто" } }
      window.live = true
      window.albums = [{ id: 5, name: "Горы" }]
    })
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    const card = sheet(p)
    await card.getByText("Restless Jar #21544").waitFor()
    await card.getByLabel("Уровень 3").waitFor()
    // The light has the colour that Telegram gives and ends with the colour of the edge.
    const middle = await p.locator(".hero > .backdrop").evaluate((e) => {
      const c = document.createElement("canvas").getContext("2d")
      const first = getComputedStyle(e).backgroundImage.match(/color\(srgb ([\d.]+)|rgb\((\d+)/)
      return first[1] ? first[1] * 255 : Number(first[2])
    })
    assert.equal(Math.round(middle), 0x36)
    assert.match(await p.locator(".hero > .backdrop").evaluate((e) => getComputedStyle(e).backgroundImage), /(rgb\(14, 15, 15\)|color\(srgb 0\.054\d* 0\.058\d* 0\.058\d*\)) \d+px\)$/)
    await card.getByText("Утренняя дорога").click()
    const tracks = card.locator(".songs .song")
    assert.equal(await tracks.count(), 2)
    // The music plays right here and goes on when the profile is closed.
    await card.locator(".deck").getByLabel("Играть").click()
    await card.locator(".deck").getByLabel("Приостановить").click()
    await tracks.first().click({ button: "right" })
    await pick(p, "Убрать из профиля")
    assert.deepEqual(await last(p), { kind: "song", key: "0".repeat(32) + "-voice.ogg", on: false })
    await p.waitForFunction(() => document.querySelectorAll(".songs .song").length === 1)
    await p.getByLabel("Назад к профилю").click()
    // The stories that everybody sees are below, an album has its own.
    await card.locator(".stories .shots button").nth(2).waitFor()
    await card.locator(".stories .shots button").first().click({ button: "right" })
    await pick(p, "В альбом «Горы»")
    assert.deepEqual(await last(p), { kind: "set", name: "addStoryAlbumStories", args: { chat_id: 7, story_album_id: 5, story_ids: [40] } })
    await card.getByRole("button", { name: "Горы", exact: true }).click()
    await card.getByText("В альбоме пока пусто").waitFor()
    await click(p, "+ Добавить альбом")
    await sheet(p).locator("input").fill("Море")
    await click(p, "Создать")
    assert.deepEqual((await last(p)).args, { story_poster_chat_id: 7, name: "Море", story_ids: [] })
    await card.locator(".row", { hasText: "Архив историй" }).locator("em", { hasText: "100" }).waitFor()
    // The archive: four in a row, what only the owner sees has a crossed eye.
    await card.locator(".row", { hasText: "Архив историй" }).click()
    const wall = p.locator(".story-wall")
    await wall.locator(".shots button").nth(2).waitFor()
    assert.equal(await wall.locator("h3, time").count(), 0)
    assert.match(await wall.locator(".note").innerText(), /видите только вы/)
    assert.equal(await wall.locator(".shots").first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length), 4)
    await p.getByLabel("Назад к профилю").click()
    await p.evaluate(() => (window.long = 130))
    await card.locator(".row", { hasText: "Архив историй" }).click()
    await wall.locator(".shots button").nth(29).waitFor()
    // To the end by the wheel: every part comes in time.
    await wall.hover()
    await p.waitForFunction(() => {
      const list = document.querySelectorAll(".story-wall .shots button")
      let box = list[0]
      while (!/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      box.scrollTop = box.scrollHeight
      return list.length === 130
    })
    assert.equal(await wall.locator(".length").first().innerText(), "00:28")
    assert.deepEqual([await wall.locator(".unseen").count(), await wall.locator(".length").count()], [104, 35])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/archive.png" })
    await p.getByLabel("Назад к профилю").click()
    await p.evaluate(() => (window.long = 0))
    await card.getByLabel("QR-код").first().click()
    assert.ok((await sheet(p).locator("canvas").evaluate((c) => c.width)) > 150)
    await click(p, "Готово")
    // The ring around the photo opens the stories of the day.
    await card.getByLabel("Смотреть историю").click()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "viewer"))
    const { album } = (await invoked(p, "viewer")).at(-1)
    assert.deepEqual(JSON.parse(JSON.stringify(album.shots.map((s) => s.story))), [{ chat: 7, id: 70 }, { chat: 7, id: 71 }])
  },
  async "glass lets the chat through and can be turned on and off"(p) {
    const filters = () => p.evaluate(() => [...document.querySelectorAll(".chat-head, .chat-head *, .composer, .composer *")].filter((e) => getComputedStyle(e).backdropFilter !== "none").length)
    assert.equal(await filters(), 0)
    const box = (sel) => p.locator(sel).boundingBox()
    // The field is round in any case.
    assert.ok(await p.locator(".line-pill").evaluate((e) => parseFloat(getComputedStyle(e).borderRadius) >= 20))
    const list = "#timeline [data-virtuoso-scroller]"
    // The head is a long plate with the photo and the name, the buttons have their own.
    assert.equal(await p.locator(".chat-head > .person .avatar").count(), 1)
    const [head, person, tools] = [await box(".chat-head"), await box(".chat-head > .person"), await box(".head-side:last-child")]
    assert.ok(person.x - head.x < 12 && person.x + person.width < tools.x && person.width > head.width / 2, JSON.stringify([head, person, tools]))
    // The list of chats is a plate of its own, the wallpaper goes on under it.
    const [side, walls] = [await box("aside"), await box(".walls:not(.edge)")]
    assert.ok(side.x === 8 && walls.x === 0 && walls.width === 1080, JSON.stringify([side, walls]))
    assert.ok((await box(list)).y <= head.y + 1)
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
    await p.getByRole("tab", { name: "Стекло" }).click()
    await sheet(p).getByRole("switch", { name: "Стекло Сквозь панели" }).click()
    await p.keyboard.press("Escape")
    assert.ok((await filters()) >= 5)
    // Messages go under the head, and the last one stands above the line.
    await p.waitForFunction((sel) => document.querySelector(sel).getBoundingClientRect().top <= document.querySelector(".chat-head").getBoundingClientRect().top + 1, list)
    const [low, line] = [await p.locator(".bubble").last().boundingBox(), await box(".composer")]
    assert.ok(low.y + low.height <= line.y + 3)
    // A long text makes the line higher, the end of the chat stays in sight.
    await composer(p).fill("1\n2\n3\n4\n5")
    await p.waitForTimeout(150)
    const [after, higher] = [await p.locator(".bubble").last().boundingBox(), await box(".composer")]
    assert.ok(higher.height > line.height + 50 && after.y + after.height <= higher.y + 3, JSON.stringify([after, higher]))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/glass.png" })
  },
  async "a channel speaks from the left, also when its owner writes"(p) {
    const edge = (id) => bubble(p, id).evaluate((e) => Math.round(e.getBoundingClientRect().left - document.querySelector(".conversation").getBoundingClientRect().left))
    const side = async (id) => [await bubble(p, id).evaluate((e) => e.classList.contains("out")), (await edge(id)) < 90]
    const id = await p.evaluate(() => chats[1].findLast((m) => m.out && !m.service && !m.attachment).id)
    assert.deepEqual(await side(id), [true, false])
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", channel: true, title: "Мой канал", admin: true })
      for (const m of chats[1]) if (m.out) Object.assign(m, { sender: "Мой канал", from: 0, views: 19 })
      bump()
    })
    await p.locator(".name", { hasText: "Мой канал" }).first().waitFor()
    assert.deepEqual(await side(id), [false, true])
    // The photo of the channel stands beside its name, at the top. It can be turned off.
    const faces = p.locator(".bubble > .author.above")
    assert.ok((await faces.count()) > 0)
    const [face, name] = await faces.first().evaluate((e) => [e, e.closest(".bubble").querySelector(".name")].map((x) => x.getBoundingClientRect()).map((r) => [r.top, r.right]))
    assert.ok(Math.abs(face[0] - name[0]) < 12 && face[1] < name[1], JSON.stringify([face, name]))
    const wide = await edge(id)
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("potsangram.settings") ?? "{}")
      localStorage.setItem("potsangram.settings", JSON.stringify({ ...s, channelFace: false }))
      window.dispatchEvent(new StorageEvent("storage", { key: "potsangram.settings" }))
    })
    await faces.first().waitFor({ state: "detached" })
    assert.ok(wide - (await edge(id)) > 30)
    // Views instead of ticks.
    assert.equal(await bubble(p, id).locator(".meta .views").count(), 1)
    assert.equal(await bubble(p, id).locator(".meta > .icon").count(), 0)
    // A post that is still on its way shows that.
    await p.evaluate((id) => ((chats[1].find((m) => m.id === id).state = "pending"), bump()), id)
    await bubble(p, id).locator(".meta > .icon").waitFor()
  },
  async "one chat gives way to another without mixing their messages"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats[2] = Array.from({ length: 60 }, (_, i) => ({ ...blank, id: 5000 + i, date: 1766000000 + i, text: "Строка " + i, out: i % 3 === 0 }))
      window.mixed = []
      const frame = () => {
        const head = document.querySelector(".conversation:not([data-coming]) .chat-head")?.textContent
        const second = head?.includes("Иван")
        const lists = document.querySelectorAll("#timeline > .scroll-area")
        const wrong = [...document.querySelectorAll("#timeline [data-mid]")].some(row => (Number(row.dataset.mid) >= 5000) !== second)
        if (lists.length > 1 || wrong) mixed.push([head, lists.length])
        window.frameId = requestAnimationFrame(frame)
      }
      frame()
    })
    for (const name of ["Иван", "Тест", "Иван", "Избранное", "Тест", "Иван"]) {
      await p.locator(".dialog-row", { hasText: name }).click()
      await p.locator(".conversation:not([data-coming]) .chat-head", { hasText: name }).waitFor()
    }
    await bubble(p, 5059).waitFor()
    await p.waitForFunction(() => getComputedStyle(document.querySelector("#timeline > .scroll-area")).opacity === "1")
    assert.deepEqual(await p.evaluate(() => (cancelAnimationFrame(frameId), mixed)), [])
    // Only the incoming chat is read.
    await p.waitForFunction(() => window.invoked.some(([c, o]) => c === "messaging" && o.command.kind === "seen" && o.command.chat === 2))
    const read = await p.evaluate(() => window.invoked.filter(([c, o]) => c === "messaging" && o.command.kind === "seen" && o.command.chat === 2).flatMap(([, o]) => o.command.ids))
    assert.ok(read.length > 0 && read.every((id) => id >= 5000), read.join())
    // The pointer has made the chat ready before the press.
    assert.ok(await p.evaluate(() => window.invoked.some(([c, o]) => c === "messaging" && o.command.kind === "warm" && o.command.chat === 2)))
  },
  async "a chat from a slow network has outlines until it comes"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      state.fetching = true
    })
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.locator("#timeline .ghosts").waitFor()
    assert.equal(await p.locator("#timeline [data-mid]").count(), 0)
    assert.equal(await p.locator(".conversation").count(), 1)
    await p.waitForTimeout(300)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ghosts.png" })
    await p.evaluate(() => {
      chats[2] = [{ ...blank, id: 5000, text: "Пришло", out: false }]
      state.fetching = false
      bump()
    })
    await bubble(p, 5000).waitFor()
    assert.equal(await p.locator(".ghosts").count(), 0)
  },
  async "the button of a voice tells whether it was heard"(p) {
    const look = (heard, out) =>
      p.evaluate(async ([heard, out]) => {
        const m = chats[1].find((m) => m.attachment?.kind === "voice")
        m.attachment.heard = heard
        m.out = out
        bump()
        await new Promise((f) => setTimeout(f, 500))
        const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
        const light = (value) => {
          c.fillStyle = value
          c.fillRect(0, 0, 1, 1)
          return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => ((x /= 255) <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
        }
        const b = getComputedStyle(document.querySelector(".voice .round-button"))
        const [x, y] = [light(b.backgroundColor), light(b.color)]
        return [b.backgroundColor, (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)]
      }, [heard, out])
    for (const theme of ["telegram", "violet", "black", "light"]) {
      await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme)
      for (const out of [false, true]) {
        const shot = async (name) => process.env.SHOTS && (await p.locator(".bubble:has(.voice)").first().screenshot({ path: `${process.env.SHOTS}/voice-${theme}-${out ? "out" : "in"}-${name}.png` }))
        const [fresh, a] = await look(false, out)
        await shot("new")
        const [heard, b] = await look(true, out)
        await shot("heard")
        assert.notEqual(fresh, heard, theme)
        assert.ok(a > 2.8 && b > 2.8, [theme, out, a, b].join(" "))
      }
    }
  },
  async "a voice keeps its dot until it is heard"(p) {
    const put = (heard) => p.evaluate((heard) => ((chats[1].find((m) => m.attachment?.kind === "voice").attachment.heard = heard), bump()), heard)
    // The dot is always there, but takes no place and is not seen in a heard one.
    const dot = () => p.locator(".voice .unheard").first().evaluate((e) => [e.offsetWidth, +getComputedStyle(e).opacity, e.title])
    assert.deepEqual(await dot(), [0, 0, ""])
    await put(false)
    await p.waitForTimeout(400)
    assert.deepEqual(await dot(), [6, 1, "Ещё не прослушано"])
    await put(true)
    await p.waitForTimeout(400)
    assert.deepEqual(await dot(), [0, 0, ""])
  },
  async "a reaction has the face of the one who put it"(p) {
    const put = (id, reactions) => p.evaluate(([id, reactions]) => (Object.assign(chats[1].find((m) => m.id === id), { reactions }), bump()), [id, reactions])
    const who = [{ id: 1, title: "Анна", avatar: 501 }]
    await put(7, [{ emoji: "👍", count: 1, chosen: false, who }, { emoji: "🔥", count: 4, chosen: false, who }])
    const all = bubble(p, 7).locator("xpath=ancestor::*[contains(@class, 'entry')]").locator(".reaction-row button")
    await all.nth(1).waitFor()
    // One is known and shown, for four there is a number.
    assert.deepEqual(await all.evaluateAll((l) => l.map((b) => [!!b.querySelector(".reacted"), b.innerText.replace(/\D/g, "")])), [[true, ""], [false, "4"]])
    assert.match(await all.first().getAttribute("title"), /Анна/)
  },
  async "how far the next level is"(p) {
    await p.evaluate(() => (window.card = { rating: { level: 3, last: false, points: 17240, from: 9000, to: 19500 } }))
    await p.getByLabel("Открыть профиль").click()
    await p.getByTitle(/Сколько до следующего/).click()
    const box = p.locator(".rating")
    await box.getByText("До уровня 4 ещё 2 260 очков").waitFor()
    assert.equal((await box.locator(".rating-tip").innerText()).replace(/\s/g, ""), "17K/19K")
    const part = await box.locator(".rating-line").evaluate((l) => l.querySelector("i").offsetWidth / l.offsetWidth)
    assert.ok(Math.abs(part - (17240 - 9000) / 10500) < 0.01, String(part))
    await click(p, "Понятно")
    await box.waitFor({ state: "detached" })
    await p.keyboard.press("Escape")
    // With movement the line runs to its place and the points are counted on the way.
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    await p.getByLabel("Открыть профиль").click()
    await p.getByTitle(/Сколько до следующего/).click()
    const way = await box.locator(".rating-scale").evaluate(async (e) => {
      const seen = []
      for (const from = performance.now(); performance.now() - from < 2000; ) {
        seen.push([Number(e.style.getPropertyValue("--share")), e.querySelector(".rating-tip b").innerText])
        await new Promise(requestAnimationFrame)
      }
      return seen
    })
    assert.ok(way[0][0] < 0.1 && way.some(([s]) => s > 0.2 && s < 0.6), JSON.stringify(way.slice(0, 5)))
    assert.ok(way.every(([s], i) => !i || s >= way[i - 1][0]))
    assert.equal(way.at(-1)[1], "17K")
  },
  async "an own sound of the notifications"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Уведомления" }).click()
    const usual = p.getByRole("button", { name: "Стандартный" })
    assert.equal(await usual.getAttribute("aria-pressed"), "true")
    const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.getByText("Свой звук…").click()])
    await chooser.setFiles(__dirname + "/media/voice.ogg")
    await p.getByRole("button", { name: "voice", exact: true }).waitFor()
    const [put] = await invoked(p, "own_chime")
    const wav = Buffer.from(put.data, "base64")
    assert.deepEqual([wav.toString("latin1", 0, 4), wav.toString("latin1", 8, 12), wav.length - 44], ["RIFF", "WAVE", wav.readUInt32LE(40)])
    assert.ok(wav.readUInt32LE(40) > 44100, String(wav.length))
    assert.equal((await invoked(p, "chime")).length, 1)
    await usual.click()
    await p.waitForFunction(() => window.invoked.findLast(([c]) => c === "own_chime")[1].data === null)
    await p.getByText("Свой звук…").waitFor()
    // What is no sound is said so and changes nothing.
    const [again] = await Promise.all([p.waitForEvent("filechooser"), p.getByText("Свой звук…").click()])
    await again.setFiles(__dirname + "/mock.cjs")
    await p.getByText("Этот звук не открылся").waitFor()
    assert.equal(await usual.getAttribute("aria-pressed"), "true")
  },
  async "a voice message is seen well"(p) {
    const voice = p.locator(".voice").first()
    const look = () => voice.evaluate((v) => {
      const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
      const rgb = (value, under) => {
        if (under) (c.fillStyle = under), c.fillRect(0, 0, 1, 1)
        c.fillStyle = value
        c.fillRect(0, 0, 1, 1)
        return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3)
      }
      const b = v.querySelector(".round-button"), ground = getComputedStyle(v.closest(".bubble")).backgroundColor
      return [rgb(getComputedStyle(b).backgroundColor), rgb(getComputedStyle(b).color), rgb(getComputedStyle(v.querySelector(".wave i")).backgroundColor, ground), rgb(ground)]
    })
    const light = ([r, g, b]) => [r, g, b].map((x) => ((x /= 255) <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
    const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)
    // Heard: the button is quieter, but its sign and the wave are still seen well.
    const heard = await look()
    {
      const [plate, sign, bar, back] = heard
      assert.ok(contrast(plate, back) > 1.4 && contrast(sign, plate) > 3 && contrast(sign, back) > 3 && contrast(bar, back) > 3, JSON.stringify(heard))
    }
    // Not heard yet: a bright button with a white sign.
    await p.evaluate(() => (chats[1].forEach((m) => m.attachment?.kind === "voice" && (m.attachment.heard = false)), bump()))
    await p.waitForFunction(() => !document.querySelector(".voice").dataset.heard)
    await p.waitForTimeout(500)
    const [plate, sign, bar, back] = await look()
    assert.deepEqual(sign, [255, 255, 255])
    assert.ok(contrast(plate, back) > 3 && contrast(sign, plate) > 2.8 && contrast(bar, back) > 3, JSON.stringify([plate, bar, back]))
    assert.ok(contrast(plate, heard[0]) > 1.5, JSON.stringify([plate, heard[0]]))
  },
  async "square photos share their shape in the chat header, rows and profile"(p) {
    await p.evaluate(() => {
      window.dialog.avatar = 501
      dialogs[1].avatar = 502
      bump()
    })
    await p.locator(".chat-head .avatar img").waitFor()
    await p.getByLabel("Открыть профиль").click()
    await p.locator(".portrait .avatar").waitFor()
    for (const square of [true,false]) {
      const avatars = await p.evaluate(square => {
        document.documentElement.toggleAttribute("data-square", square)
        return [...document.querySelectorAll(".avatar")].map(a => {
          const img = a.querySelector("img")
          return [a.offsetWidth === a.offsetHeight, getComputedStyle(a).borderRadius,
            !img || img.offsetWidth === a.offsetWidth && img.offsetHeight === a.offsetHeight &&
            getComputedStyle(img).borderRadius === getComputedStyle(a).borderRadius && getComputedStyle(img).objectFit === "cover"]
        })
      },square)
      assert.ok(avatars.length >= 5)
      // The photo at the top of a profile is always round, as in Telegram.
      const round = await p.evaluate(() => [...document.querySelectorAll(".avatar")].map((a) => Boolean(a.closest(".profile .portrait"))))
      assert.equal(round.filter(Boolean).length, 1)
      avatars.forEach((item, i) => assert.deepEqual(item,[true,square && !round[i] ? "26%" : "50%",true]))
      assert.equal(await p.locator(".chat-head .person").evaluate(e => getComputedStyle(e).borderTopLeftRadius),square ? "15px" : "24px")
    }
  },
  async "who is there is green in every theme, the counter goes with it, and each can be chosen"(p) {
    const colour = (sel) => p.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor)
    const all = async () => [await colour(".sample-side .dot"), await colour(".sample-side em"), await colour(".sample .bubble.out"), await colour(".sample .bubble:not(.out)")]
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
    const green = "rgb(77, 205, 94)"
    const seen = new Set()
    for (const theme of ["Сиреневая", "Чёрная", "Светлая", "Telegram"]) {
      await click(p, theme)
      const [dot, count] = await all()
      assert.equal(dot, green, theme)
      seen.add(count)
    }
    assert.equal(seen.size, 4)
    await sheet(p).getByLabel("#e667af").click()
    assert.equal((await all())[0], green)
    assert.match((await all())[1], /color-mix|srgb/)
    const before = await all()
    await p.getByRole("tab", { name: "Цвета" }).click()
    const part = (title) => sheet(p).locator(".look-page .shades").nth(["dot", "count", "out", "in"].indexOf(title))
    await part("dot").getByLabel("Как в теме").click()
    assert.notEqual((await all())[0], green)
    await part("dot").getByLabel("Зелёный").click()
    assert.deepEqual(await all(), before)
    for (const [i, name] of ["dot", "count", "out", "in"].entries()) {
      const was = await all()
      await part(name).getByLabel("#2ec4b6").click()
      const now = await all()
      // Only that one thing has another colour.
      assert.deepEqual(now.map((c, k) => c !== was[k]), [0, 1, 2, 3].map((k) => k === i), name)
      await part(name).locator("input").fill("#ffee22")
      assert.equal(await part(name).locator(".own-shade[data-on]").count(), 1)
    }
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/hues.png" })
    // It outlives a restart, and the first circle brings everything back.
    await p.reload()
    await bubble(p, 8).waitFor()
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
    await p.getByRole("tab", { name: "Цвета" }).click()
    for (const name of ["dot", "count", "out", "in"]) await part(name).locator("button").first().click()
    assert.deepEqual(await all(), before)
  },
  async "the folder of the looks: a sample and one part at a time"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
    const sample = p.locator(".sample .bubble").first()
    const radius = () => sample.evaluate((e) => getComputedStyle(e).borderTopLeftRadius)
    assert.equal(await radius(), "16px")
    await p.getByRole("tab", { name: "Сообщения" }).click()
    await sheet(p).getByLabel("Скругление").fill("4")
    assert.equal(await radius(), "4px")
    await p.getByRole("tab", { name: "Обои" }).click()
    assert.equal(await sheet(p).getByLabel("Скругление").count(), 0)
    // Every plate fits into the window without a scroll sideways.
    assert.equal(await p.locator(".settings .sheet-body").evaluate((e) => e.scrollWidth <= e.clientWidth), true)
    await p.getByLabel("Назад к настройкам").click()
    await p.locator(".settings .row", { hasText: "Уведомления" }).click()
    await sheet(p).getByLabel("Что показывать в уведомлении").selectOption("name")
    await click(p, "Показать пример")
    assert.equal((await invoked(p, "sample_popup")).length, 1)
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).alertShow), "name")
  },
  async "custom reactions are seen, put and taken away"(p) {
    const own = "5368324170671202286"
    await p.evaluate((own) => {
      window.reactions = { any: true, list: [{ emoji: "", custom: own }, ...["👍", "❤️", "🔥", "😂", "😮", "😢"].map((emoji) => ({ emoji, custom: null }))] }
      chats[1].find((m) => m.id === 7).reactions = [{ emoji: "", custom: own, paid: false, count: 3, chosen: true }, { emoji: "❤️", custom: null, paid: false, count: 1, chosen: false }, { emoji: "", custom: null, paid: true, count: 5, chosen: false }]
      bump()
    }, own)
    const row = bubble(p, 7).locator(".reaction-row button")
    await row.first().locator(".custom-emoji img").waitFor()
    assert.deepEqual(await row.locator("> span:last-child").allInnerTexts(), ["3", "1", "5"])
    // Small and without a plate, in one line with the time.
    const looks = await row.evaluateAll((l) => l.map((b) => [getComputedStyle(b).backgroundColor, b.offsetHeight]))
    for (const [c, h] of looks) assert.ok(c === "rgba(0, 0, 0, 0)" && h <= 20, c + h)
    const [chip, clock] = [await row.first().boundingBox(), await bubble(p, 7).locator(".reaction-row > .meta").boundingBox()]
    assert.ok(Math.abs(chip.y + chip.height / 2 - clock.y - clock.height / 2) < 4 && clock.x > chip.x + chip.width, JSON.stringify([chip, clock]))
    assert.equal(await row.nth(2).isDisabled(), true)
    await row.first().click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "", custom: own, remove: true })
    await row.nth(1).click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "❤️", custom: null, remove: false })
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    // The reactions stand above the first action.
    const bar = p.locator(".reactions-bar").first()
    const [a, b] = [await bar.boundingBox(), await p.locator(".sheet.context .row").first().boundingBox()]
    assert.ok(a.y + a.height <= b.y)
    await bar.locator("img").first().waitFor()
    const more = await p.getByLabel("Все реакции").boundingBox()
    assert.equal(more.width, more.height)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/reactions.png" })
    // The quick one is the first, the others keep the order of the chat.
    assert.equal(await bar.locator("button").first().evaluate((e) => said(e)), "❤️")
    await bar.locator("button").nth(1).click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "", custom: own, remove: true })
    // Any other custom emoji, where the channel allows it.
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    await p.getByLabel("Все реакции").click()
    // It stands in the same list, as small as the others.
    assert.equal(await p.getByText("Премиум-смайлики").count(), 0)
    const pack = p.locator('.reactions-grid [data-pack="91"]')
    await pack.scrollIntoViewIfNeeded()
    await pack.locator("[data-drawn]").first().waitFor()
    const tile = await pack.locator(".stickers button").first().boundingBox()
    assert.deepEqual([tile.width, tile.height], [38, 38])
    if (process.env.SHOTS) await p.waitForTimeout(300), await p.screenshot({ path: process.env.SHOTS + "/reactions-all.png" })
    await pack.locator(".stickers button").first().click()
    assert.deepEqual((await last(p)).action, { kind: "react", emoji: "", custom: "536832417067129100", remove: false })
  },
  async "statistics of a post and of a channel"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { kind: "channel", title: "Мой канал", channel: true, admin: true })
      window.rights = { stats: true }
      window.may = { stats: true }
      Object.assign(chats[1].find((m) => m.id === 7), { views: 91, shares: 5, reactions: [{ emoji: "👍", custom: null, paid: false, count: 2, chosen: false }] })
      bump()
    })
    await p.evaluate(() => Object.assign(window.rights, { edit: true }))
    await right(p, bubble(p, 7), { x: 14, y: 12 })
    const menu = await rows(p)
    // What a message can do comes first, as in Telegram.
    assert.ok(menu.indexOf("Статистика") > menu.indexOf("Выбрать"), menu.join())
    await pick(p, "Статистика")
    const tile = (name) => sheet(p).locator(".tiles div", { hasText: name }).locator("b")
    await sheet(p).getByText("Соседний канал").waitFor()
    assert.deepEqual(await Promise.all([/Просмотры/, /Публичные/, /Реакции/, /Личные/].map((n) => tile(n).innerText())), ["91", "3", "2", "2"])
    const graph = sheet(p).locator(".graph").first()
    await graph.locator("path").first().waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/stats.png" })
    // The numbers of a day are shown under the pointer, the strip changes the dates.
    const box = await graph.locator(".graph-panel").boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + 60)
    await graph.locator(".graph-tip b").nth(1).waitFor()
    // Two plain lines of different colours in one picture.
    assert.equal(await graph.locator(".graph-panel").count(), 1)
    const lines = await graph.locator(".graph-panel g path").evaluateAll((l) => l.map((x) => [x.getAttribute("fill"), x.getAttribute("stroke")]))
    assert.deepEqual(lines, [["none", "#327FE5"], ["none", "#D3A03B"]])
    const dates = () => graph.locator("small").first().innerText()
    const before = await dates()
    const edge = await graph.getByLabel("Начало").boundingBox()
    await p.mouse.move(edge.x + 5, edge.y + 10)
    await p.mouse.down()
    await p.mouse.move(edge.x + 85, edge.y + 10, { steps: 4 })
    await p.mouse.up()
    assert.notEqual(await dates(), before)
    await sheet(p).getByText("Показать ещё").click()
    await sheet(p).getByText("Ещё один").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/stats2.png" })
    await sheet(p).getByRole("button", { name: "Соседний канал" }).click()
    assert.deepEqual(await last(p), { kind: "jump", chat: -50, id: 31 })
    await p.evaluate(() => ((state.active = 1), bump()))
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Статистика")
    await sheet(p).getByText("Подписчики").first().waitFor()
    assert.match(await tile("Подписчики").innerText(), /1\s234\s*\+34 \(2\.8%\)/)
    if (process.env.SHOTS) {
      await p.waitForTimeout(300)
      await p.screenshot({ path: process.env.SHOTS + "/channel1.png" })
      await sheet(p).getByText("Языки").scrollIntoViewIfNeeded()
      await p.waitForTimeout(300)
      await p.screenshot({ path: process.env.SHOTS + "/channel2.png" })
    }
    await sheet(p).getByRole("button", { name: "Пост 40" }).click()
    await sheet(p).getByText("Статистика сообщения").waitFor()
    assert.equal(await tile("Просмотры").innerText(), "300")
  },
  async "a track is shown with its cover"(p) {
    await p.evaluate((a) => (chats[1].push({ ...blank, id: 61, date: 1766830000, out: false, plain: false, caption: "", text: "Аудио", attachment: a }), bump()), file("audio", "voice.ogg", { duration: 187, size: 6187000 }))
    const song = bubble(p, 61).locator(".song")
    await song.locator("img").waitFor()
    assert.match(await song.innerText(), /Morning Road\n3:07 · Nobody/)
    // The button is a usual circle, the whole track is one line high.
    const round = song.getByLabel("Слушать")
    const box = await round.boundingBox()
    assert.deepEqual([box.width, box.height, await round.evaluate((e) => getComputedStyle(e).borderRadius)], [46, 46, "50%"])
    assert.ok((await song.boundingBox()).height < 56)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/song.png" })
    await song.getByLabel("Слушать").click()
    await song.getByLabel("Пауза").waitFor()
    await song.getByRole("slider").click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/song2.png" })
    await song.getByLabel("Пауза").click()
    await song.locator("b").click({ button: "right" })
    await pick(p, "Добавить в профиль")
    assert.deepEqual(await last(p), { kind: "song", key: await p.evaluate(() => chats[1].at(-1).attachment.key), on: true })
  },
  async "what is heard stands under the head of any chat"(p) {
    await p.evaluate((songs) => (chats[1].push(...songs.map((a, i) => ({ ...blank, id: 61 + i, date: 1766830000 + i, out: false, plain: false, caption: "", text: "Аудио", attachment: a }))), bump()), ["Утро", "Полдень", "Вечер"].map((title) => file("audio", "voice.ogg", { duration: 187, size: 6187000, song: { title, artist: "Никто" } })))
    const bar = p.locator(".conversation:not([data-coming]) .player-bar")
    assert.equal(await bar.count(), 0)
    // A voice: who and when, the speed, a stop. Nothing to go through.
    await bubble(p, 5).getByLabel("Слушать").click()
    await bar.getByLabel("Приостановить").waitFor()
    assert.equal(await bar.getByLabel("Следующий трек").count(), 0)
    await bar.getByLabel("Приостановить").click()
    await bubble(p, 5).getByLabel("Слушать").waitFor()
    await bar.getByLabel("Продолжить").click()
    await bubble(p, 5).getByLabel("Пауза").waitFor()
    await bar.getByLabel("Скорость 1×").click()
    await bar.getByLabel("Скорость 1.5×").click()
    await bar.getByLabel("Скорость 2×").waitFor()
    assert.equal(await bubble(p, 5).locator(".speed").count(), 0)
    // Another chat is opened, the voice goes on. Its name leads back.
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.waitForFunction(() => state.active === 2)
    await bar.getByLabel("Приостановить").waitFor()
    assert.equal((await p.evaluate(() => window.kept)).length, 1)
    await bar.getByTitle("Показать в чате").click()
    await p.waitForFunction(() => state.active === 1)
    await bar.getByLabel("Закрыть плеер").click()
    await bar.waitFor({ state: "detached" })
    await bubble(p, 5).getByLabel("Слушать").waitFor()
    // Music has a speed of its own and goes from track to track.
    await bubble(p, 61).getByLabel("Слушать").click()
    await bar.getByLabel("Скорость 1×").waitFor()
    assert.equal(await bar.locator("b").innerText(), "Утро")
    assert.equal(await bar.getByLabel("Предыдущий трек").isDisabled(), true)
    await bar.getByLabel("Следующий трек").click()
    await bubble(p, 62).getByLabel("Пауза").waitFor()
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.waitForFunction(() => state.active === 2)
    await bar.getByLabel("Следующий трек").click()
    await bar.locator("b", { hasText: "Вечер" }).waitFor()
    assert.equal(await bar.getByLabel("Следующий трек").isDisabled(), true)
    // The whole player: what is heard is marked, any other can be chosen.
    await bar.getByTitle("Открыть плеер").click()
    const deck = sheet(p).locator(".deck")
    assert.equal(await deck.locator("h3").innerText(), "Вечер")
    assert.equal(await deck.locator(".deck-row").count(), 3)
    assert.match(await deck.locator(".deck-row[aria-current]").innerText(), /Вечер/)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/deck.png" })
    await deck.locator(".deck-row").first().click()
    await deck.locator("h3", { hasText: "Утро" }).waitFor()
    // The way to play stands in the middle, the level of the sound comes over its button.
    const middle = async (l) => l.boundingBox().then((b) => b.x + b.width / 2)
    assert.ok(Math.abs((await middle(deck.locator(".deck-play"))) - (await middle(deck.locator(".deck-line")))) < 1)
    const level = deck.getByLabel("Громкость")
    assert.equal(await level.isVisible(), false)
    await deck.getByLabel("Выключить звук").hover()
    await level.waitFor()
    await p.waitForTimeout(250)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/deck-loud.png" })
    // Up is louder. The pointer goes there without losing it.
    const box = await level.boundingBox()
    assert.ok(box.height > box.width * 2, JSON.stringify(box))
    await p.mouse.move(box.x + box.width / 2, box.y + box.height - 20, { steps: 8 })
    await p.mouse.down()
    await p.mouse.move(box.x + box.width / 2, box.y + 14, { steps: 8 })
    await p.mouse.up()
    const loud = () => p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).music)
    assert.ok((await loud()) > 0.95, String(await loud()))
    await level.fill("0.4")
    await deck.getByLabel("Выключить звук").click()
    assert.equal(await loud(), 0)
    await deck.getByLabel("Включить звук").click()
    assert.equal(await loud(), 0.4)
    await deck.locator("h3").hover()
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".deck-level")).visibility === "hidden" || document.activeElement.matches(".deck-loud *"))
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).music), 0.4)
    await p.keyboard.press("Escape")
    await deck.waitFor({ state: "detached" })
    // The line under the head has the same level, and the music goes on under it.
    await bar.getByLabel("Выключить звук").hover()
    const hung = bar.getByLabel("Громкость")
    await hung.waitFor()
    await p.waitForTimeout(250)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/bar-loud.png" })
    const place = await hung.boundingBox()
    const before = await bar.locator(".player-time").innerText()
    await p.mouse.move(place.x + place.width / 2, place.y + 20, { steps: 6 })
    await p.mouse.down()
    await p.mouse.move(place.x + place.width / 2, place.y + place.height / 2, { steps: 6 })
    await p.mouse.up()
    assert.ok(Math.abs((await loud()) - 0.5) < 0.06, String(await loud()))
    await p.mouse.wheel(0, -100)
    await p.waitForFunction(() => JSON.parse(localStorage.getItem("potsangram.settings")).music > 0.5)
    assert.ok((await bar.locator(".player-time").innerText()) >= before)
    // On the narrow list the player stands at the bottom. Its slider must open upward.
    await p.setViewportSize({width:380,height:540})
    await p.mouse.move(25,300)
    await p.keyboard.press("Escape")
    const lower = p.locator(".empty .player-bar")
    await lower.getByLabel("Выключить звук").hover()
    const handle = lower.getByLabel("Громкость")
    await handle.waitFor()
    const bottom = await lower.boundingBox(), slider = await handle.boundingBox()
    assert.ok(slider.y > 0 && slider.y + slider.height <= bottom.y + 10)
    assert.ok(await lower.evaluate(b => b.scrollWidth <= b.clientWidth && b.querySelector(".player-name").clientWidth > 60))
    await handle.hover()
    if (process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+"/bar-list.png"})
    await lower.getByLabel("Закрыть плеер").click()
    await lower.waitFor({ state: "detached" })
  },
  async "the player moves nothing that is being read"(p) {
    await p.evaluate(() => {
      for (let i = 0; i < 80; i++) chats[1].push({ ...blank, id: 200 + i, date: 1766830000 + i * 60, out: false, text: "Строка номер " + i })
      const own = chats[1].find((m) => m.id === 5)
      chats[1].splice(chats[1].indexOf(own), 1)
      chats[1].splice(chats[1].findIndex((m) => m.id === 240), 0, { ...own, id: 900, date: 1766830000 + 39.5 * 60 })
      bump()
    })
    const list = p.locator(".history [data-virtuoso-scroller]").first()
    const box = await list.boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 40 && !(await bubble(p, 900).count()); i++) {
      await p.mouse.wheel(0, -200)
      await p.waitForTimeout(40)
    }
    await p.waitForTimeout(400)
    const voice = bubble(p, 900)
    await voice.scrollIntoViewIfNeeded()
    await p.waitForTimeout(200)
    const place = async () => Math.round((await voice.boundingBox()).y)
    const before = await place()
    await voice.getByLabel("Слушать").click()
    await p.locator(".player-bar").waitFor()
    await p.waitForTimeout(150)
    assert.ok(Math.abs((await place()) - before) <= 5, `${before} ${await place()}`)
    await p.getByLabel("Закрыть плеер").click()
    await p.locator(".player-bar").waitFor({ state: "detached" })
    await p.waitForTimeout(150)
    assert.ok(Math.abs((await place()) - before) <= 2, `${before} ${await place()}`)
  },
  async "a sticker that was shown stays when the list goes on"(_, open) {
    const { page: p, errors } = await open(list(), { settings: { animations: true } })
    await p.getByRole("button", { name: "Эмодзи и стикеры", exact: true }).click()
    await p.evaluate(() => {
      // Every request for a sticker is counted.
      window.previews = {}
      const ask = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = (cmd, o, ...more) => {
        if (cmd === "inspect" && o.request.kind === "preview") window.previews[o.request.file] = (window.previews[o.request.file] ?? 0) + 1
        return ask(cmd, o, ...more)
      }
    })
    await click(p, "Стикеры")
    const box = p.locator(".packs .panel-list")
    await p.waitForFunction(() => document.querySelectorAll(".packs .stickers button[data-drawn]").length > 9)
    const empty = () => p.evaluate(() => {
      const list = document.querySelector(".packs .panel-list").getBoundingClientRect()
      const visible = [...document.querySelectorAll(".packs .stickers button")].filter((b) => {
        const at = b.getBoundingClientRect()
        return at.bottom > list.top && at.top < list.bottom
      })
      if (!visible.length) throw Error("No visible stickers")
      return visible.filter((b) => {
        // toggleAttribute sets an empty string. Moving tiles share their band's canvas.
        if (b.hasAttribute("data-drawn") && b.parentElement.querySelector(":scope > canvas")) return false
        const media = b.querySelector("img, video, [data-drawn] > canvas")
        if (!media || media.hidden) return true
        if (media instanceof HTMLImageElement) return !media.complete || !media.naturalWidth
        if (media instanceof HTMLVideoElement) return media.readyState < 2
        return false
      }).length
    })
    const height = await box.evaluate((l) => l.scrollHeight - l.clientHeight)
    // Down to the end once, so that everything has been loaded.
    for (let y = 0; y <= height; y += 60) {
      await box.evaluate((l, y) => (l.scrollTop = y), y)
      await p.waitForTimeout(40)
    }
    await p.waitForTimeout(500)
    const asked = await p.evaluate(() => structuredClone(window.previews))
    assert.ok(Object.values(asked).every((n) => n === 1), JSON.stringify(asked))
    // Up and down again: nothing is empty, nothing is loaded once more.
    for (let i = 0; i <= 24; i++) {
      await box.evaluate((l, y) => (l.scrollTop = y), (height * Math.abs(12 - i)) / 12)
      await p.waitForTimeout(34)
      assert.equal(await empty(), 0, "step " + i)
    }
    assert.deepEqual(await p.evaluate(() => window.previews), asked)
    assert.deepEqual(errors, [])
  },
  async "GIFs are looked for, watched and sent"(p) {
    const gif = (width, height, small = true) => ({ file: file("gif", "video.webm", { width, height, duration: 3, ready: false }), small: small ? file("gif", "video.webm", { width: 160, height: 90, ready: false }) : null })
    const shapes = [[320, 180], [320, 180], [200, 200], [180, 320], [480, 270], [320, 240]]
    const many = (n) => Array.from({ length: n }, (_, i) => gif(...shapes[i % shapes.length]))
    await p.evaluate(({ mine, all, cats }) => {
      window.own = mine
      window.hunts = []
      // The first file finishes downloading only after its row has gone far away.
      const ask = window.__TAURI_INTERNALS__.invoke
      const delayed = new Promise((resolve) => (window.finishGif = resolve))
      window.__TAURI_INTERNALS__.invoke = async (cmd, o, ...more) => {
        const result = await ask(cmd, o, ...more)
        if (cmd === "inspect" && o.request.kind === "fetch" && o.request.key === mine[0].small.key) {
          window.waitingGif = true
          await delayed
        }
        return result
      }
      window.told = {
        gifs: () => ({ items: window.own, next: "" }),
        hunt: (r) => (window.hunts.push(r), r.query === "пусто" ? { items: [], next: "" } : r.query ? { items: cats, next: "" } : r.offset ? { items: all.slice(20), next: "" } : { items: all.slice(0, 20), next: "20" }),
      }
    }, { mine: many(4), all: many(40), cats: many(5) })
    const open = async () => {
      await p.getByRole("button", { name: "Эмодзи и стикеры", exact: true }).click()
      await p.locator(".emoji-panel nav button", { hasText: "GIF" }).click()
    }
    await open()
    const box = p.locator(".gifs")
    await box.locator("h4", { hasText: "Популярные" }).waitFor()
    assert.deepEqual(await box.locator("h4").allInnerTexts(), ["Сохранённые", "Популярные"])
    // What is seen moves, what is far below holds no video.
    await p.waitForFunction(() => [...document.querySelectorAll(".gifs video")].some((v) => !v.paused && v.currentTime > 0))
    const cells = await box.locator(".gif-cell").count()
    const count = () => box.locator("video").count()
    assert.ok((await count()) < cells, `${await count()} of ${cells}`)
    // A row is as wide as the panel, all its GIFs are of one height.
    const row = await box.locator(".gif-row").first().evaluate((r) => ({ width: r.offsetWidth, cells: [...r.children].map((c) => [c.offsetWidth, c.offsetHeight]) }))
    assert.ok(Math.abs(row.cells.reduce((n, [w]) => n + w, 4 * (row.cells.length - 1)) - row.width) <= 2, JSON.stringify(row))
    assert.equal(new Set(row.cells.map(([, h]) => h)).size, 1)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/gifs.png" })
    await p.waitForFunction(() => window.waitingGif)
    await p.evaluate(() => {
      window.firstGif = document.querySelector(".gifs video")
    })
    // The next part comes by itself. What went away has stopped.
    await box.locator(".panel-list").evaluate((l) => (l.scrollTop = l.scrollHeight))
    await p.waitForFunction(() => window.hunts.length === 2)
    await box.locator(".panel-list").evaluate((l) => (l.scrollTop = l.scrollHeight))
    await p.waitForTimeout(400)
    const out = await p.evaluate(() => {
      const list = document.querySelector(".gifs .panel-list").getBoundingClientRect()
      return [...document.querySelectorAll(".gifs video")].filter((v) => {
        const b = v.getBoundingClientRect()
        return (b.bottom < list.top || b.top > list.bottom) && !v.paused
      }).length
    })
    assert.equal(out, 0)
    assert.deepEqual(await p.evaluate(() => {
      const v = window.firstGif
      return [v.isConnected, v.paused, v.hasAttribute("src"), v.readyState]
    }), [false, true, false, 0])
    // Return to the same row. Neither the delayed file nor the others are requested twice.
    await p.evaluate(() => window.finishGif())
    await box.locator(".panel-list").evaluate((l) => (l.scrollTop = 0))
    await p.waitForFunction(() => {
      const v = document.querySelector(".gifs .gif-cell")?.querySelector("video")
      return v && !v.paused && v.currentTime > 0
    })
    const files = await p.evaluate(() => window.invoked
      .filter(([cmd, o]) => cmd === "inspect" && o.request.kind === "fetch")
      .map(([, o]) => o.request.key))
    assert.ok(files.length > 1)
    assert.equal(new Set(files).size, files.length)
    // Words lead to other GIFs, nothing found is told.
    await box.getByPlaceholder("Поиск GIF").fill("пусто")
    await box.getByText("Ничего не нашлось").waitFor()
    await box.getByPlaceholder("Поиск GIF").fill("кот")
    await p.waitForFunction(() => document.querySelectorAll(".gif-cell").length === 5)
    assert.deepEqual(await p.evaluate(() => window.hunts.at(-1)), { kind: "hunt", chat: 1, query: "кот", offset: "" })
    await box.locator(".gif-cell").first().click({ button: "right" })
    await pick(p, "Сохранить GIF")
    const kept = await last(p)
    assert.deepEqual([kept.kind, kept.on], ["saveGif", true])
    await box.locator(".gif-cell").nth(1).click()
    await box.waitFor({ state: "detached" })
    const sent = await last(p)
    assert.deepEqual([sent.kind, sent.chat], ["gif", 1])
    // The own ones can be taken away. The popular ones are not asked for once more.
    const asked = await p.evaluate(() => window.hunts.length)
    await open()
    await box.locator("h4", { hasText: "Сохранённые" }).waitFor()
    assert.equal(await p.evaluate(() => window.hunts.length), asked)
    await box.locator(".gif-cell").first().click({ button: "right" })
    await pick(p, "Убрать из сохранённых")
    assert.deepEqual(await last(p), { kind: "saveGif", key: await p.evaluate(() => window.own[0].file.key), on: false })
  },
  async "a GIF of a chat is saved, and asked about before it is sent"(_, open) {
    const { page: p } = await open(list(), { settings: { confirmSticker: true } })
    await p.locator('[data-mid="9"]').waitFor()
    await p.evaluate((a) => {
      chats[1].push({ ...blank, id: 91, date: 1766830000, out: false, plain: false, caption: "", text: "GIF", attachment: a })
      window.told = { gifs: { items: [{ file: a, small: null }], next: "" }, hunt: () => Promise.reject() }
      bump()
    }, file("gif", "video.webm", { width: 320, height: 180, duration: 3 }))
    await right(p, bubble(p, 91))
    await pick(p, "Сохранить GIF")
    assert.equal((await last(p)).kind, "saveGif")
    await p.getByRole("button", { name: "Эмодзи и стикеры", exact: true }).click()
    await p.locator(".emoji-panel nav button", { hasText: "GIF" }).click()
    await p.getByText("Не загрузилось. Повторить").waitFor()
    await p.locator(".gif-cell").click()
    await sheet(p).getByText("Отправить GIF?").waitFor()
    await click(p, "Отправить")
    assert.equal((await last(p)).kind, "gif")
  },
  async "a download can be stopped"(p) {
    await p.evaluate(([v, f, a]) => {
      window.offline = true
      const row = (id, attachment) => ({ ...blank, id, date: 1766830000 + id, out: false, plain: false, caption: "", text: "Файл", attachment })
      chats[1].push(row(71, v), row(72, f), row(73, a))
      bump()
    }, [file("video", "video.webm", { width: 640, height: 400, duration: 65, ready: false, size: 42345678 }), file("file", "a.zip", { name: "Архив.zip", ready: false, size: 9e6 }), file("audio", "voice.ogg", { duration: 187, ready: false, size: 8e6 })])
    for (const [id, name, asks] of [[71, "Видео", "view"], [72, "Архив", "save"], [73, "Слушать", ""]]) {
      const button = bubble(p, id).locator("button").first()
      await button.click()
      await p.waitForFunction((id) => window.calls.some((c) => c.kind === "fetch" && c.id === id), id)
      const key = await p.evaluate((id) => {
        const { attachment } = chats[1].find((m) => m.id === id)
        attachment.progress = 40
        return bump(), attachment.key
      }, id)
      await bubble(p, id).getByText(/40% из/).waitFor()
      if (process.env.SHOTS && id === 71) await p.screenshot({ path: process.env.SHOTS + "/stop.png" })
      await button.click()
      await p.waitForFunction((key) => window.calls.at(-1).kind === "cancel" && window.calls.at(-1).key === key, key)
      await bubble(p, id).getByText(/40% из/).waitFor({ state: "detached" })
      // The file that comes later all the same opens nothing by itself.
      await p.evaluate((id) => ((chats[1].find((m) => m.id === id).attachment.ready = true), bump()), id)
      await p.waitForTimeout(80)
      assert.equal(await p.evaluate(() => window.invoked.some(([c]) => ["viewer", "save_attachment"].includes(c))), false)
    }
  },
  async "a sticker of a chat opens its set, a held one grows"(p) {
    await p.evaluate((a) => (chats[1].push({ ...blank, id: 81, date: 1766830000, out: false, plain: false, caption: null, text: "Стикер", attachment: { ...a, key: "good", pack: "82" } }), bump()), file("tgs", "s.tgs", { width: 512, height: 512 }))
    await bubble(p, 81).getByLabel("Показать набор стикеров").click()
    const set = sheet(p)
    const tiles = set.locator(".stickers button")
    await tiles.nth(29).waitFor({ state: "attached" })
    assert.equal(await p.evaluate(() => window.invoked.findLast(([c, o]) => c === "inspect" && o.request.kind === "set")[1].request.key), "good")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/set.png" })
    const sent = () => p.evaluate(() => window.calls.filter((c) => c.kind === "sticker"))
    // Held: it grows above everything, the pointer leads to others, nothing is sent.
    await set.locator(".stickers button[data-drawn]").nth(8).waitFor()
    const box = await tiles.nth(1).boundingBox()
    const far = await tiles.nth(8).boundingBox()
    await p.mouse.move(box.x + 30, box.y + 30)
    await p.mouse.down()
    const zoom = p.locator(".zoom-art")
    await zoom.waitFor()
    assert.ok((await zoom.boundingBox()).width > box.width * 2.5)
    await p.locator("[data-lifted]").waitFor()
    await p.mouse.move(far.x + 30, far.y + 30, { steps: 4 })
    await p.waitForFunction(() => document.querySelector("[data-lifted]")?.dataset.sticker.startsWith("8208 "))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/zoom.png" })
    await p.mouse.up()
    await zoom.waitFor({ state: "detached" })
    assert.equal(await p.locator("[data-lifted]").count(), 0)
    assert.deepEqual(await sent(), [])
    assert.equal(await set.count(), 1)
    // Kept and taken back, the set is added and taken away.
    const keep = async (label, on) => {
      await tiles.nth(2).click({ button: "right" })
      await pick(p, label)
      await p.waitForFunction(() => window.calls.at(-1).kind === "favorite")
      assert.deepEqual(await last(p), { kind: "favorite", file: 8202, on })
      await p.locator(".sheet.context").waitFor({ state: "detached" })
    }
    await keep("В избранное", true)
    await keep("Убрать из избранного", false)
    await click(p, "Добавить 30 стикеров")
    await p.getByRole("button", { name: "Убрать набор" }).waitFor()
    assert.deepEqual(await last(p), { kind: "pack", id: "82", on: true })
    await click(p, "Убрать набор")
    await p.getByRole("button", { name: "Добавить 30 стикеров" }).waitFor()
    // A usual press sends and closes.
    await tiles.nth(3).click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "sticker"))
    assert.deepEqual(await sent(), [{ kind: "sticker", chat: 1, file: 8203 }])
    await p.locator(".pack-sheet").waitFor({ state: "detached" })
    // The same from the menu of the message.
    await right(p, bubble(p, 81), { x: 14, y: 12 })
    await pick(p, "Набор стикеров")
    await p.locator(".pack-sheet").waitFor()
    // Where writing is not allowed the set can only be looked at.
    await p.keyboard.press("Escape")
    await p.evaluate(() => ((window.dialogs[0].write = false), (window.calls.length = 0), bump()))
    await bubble(p, 81).getByLabel("Показать набор стикеров").click()
    await tiles.nth(3).click()
    await p.waitForTimeout(80)
    assert.deepEqual(await sent(), [])
  },
  async "deleted messages are closed by a press beside them"(p) {
    const box = p.locator(".records-box")
    for (const side of [(b) => [b.x - 30, b.y + 60], (b) => [b.x + b.width + 30, b.y + 60], (b) => [b.x + 60, b.y - 12], (b) => [b.x + 60, b.y + b.height + 12]]) {
      await p.getByLabel("Действия с чатом").click()
      await pick(p, "Удалённые сообщения")
      await box.waitFor()
      await p.waitForTimeout(250)
      const b = await box.boundingBox()
      await p.mouse.click(b.x + 40, b.y + b.height - 5)
      await p.waitForTimeout(60)
      assert.equal(await box.count(), 1)
      await p.mouse.click(...side(b))
      await box.waitFor({ state: "detached" })
    }
  },
  async "a blocked person has a profile"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await p.locator(".settings .row", { hasText: "Конфиденциальность" }).click()
    await p.locator(".settings .row", { hasText: "Заблокированные" }).click()
    await sheet(p).getByText("@anya").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/blocked2.png" })
    await p.evaluate(() => (window.stranger = 31))
    await sheet(p).getByRole("button", { name: "Аня" }).click()
    await p.locator(".facts").waitFor()
    // The chat is at hand, the contact stands under the lists, as in Telegram.
    const buttons = sheet(p).locator(".card-actions button")
    assert.deepEqual(await buttons.allInnerTexts(), ["Чат", "Звонок", "Ещё"])
    assert.deepEqual(await buttons.evaluateAll((l) => l.map((b) => b.scrollWidth <= b.clientWidth)), [true, true, true])
    assert.ok(await sheet(p).locator(".row", { hasText: "Добавить в контакты" }).isVisible())
    if (process.env.SHOTS) await p.waitForTimeout(250), await p.screenshot({ path: process.env.SHOTS + "/blocked3.png" })
    await click(p, "Ещё")
    assert.ok(!(await rows(p)).includes("Добавить в контакты"))
    await p.keyboard.press("Escape")
    await p.locator(".facts .handle", { hasText: "@name31" }).waitFor()
    // Closing the profile leads back to the list.
    await p.keyboard.press("Escape")
    await sheet(p).getByText("@anya").waitFor()
  },
  async "a story ring follows the photo and refreshes after returning from the viewer"(p) {
    await p.evaluate(() => window.live = true)
    await p.getByLabel("Открыть профиль").click()
    const ring = p.locator(".portrait-photo.ring")
    await ring.waitFor()
    for (const square of [false,true]) {
      const [width,height,shape,mask] = await ring.evaluate((el, square) => {
        document.documentElement.toggleAttribute("data-square",square)
        const rim = getComputedStyle(el,"::before")
        return [el.offsetWidth,el.offsetHeight,rim.borderRadius,rim.maskComposite]
      },square)
      assert.equal(width,height)
      // The photo of a profile is round whatever the photos of the chats are.
      assert.equal(shape, "50%")
      assert.ok(mask.split(", ").every(part => part === "exclude"))
    }
    assert.equal(await ring.getAttribute("data-seen"), null)
    await ring.click()
    await p.waitForFunction(() => window.invoked.some(([name]) => name === "viewer"))
    await p.evaluate(() => {
      window.readStory = 71
      window.dispatchEvent(new Event("focus"))
    })
    await p.locator(".portrait-photo.ring[data-seen]").waitFor()
  },
  async "an own story from the list of chats"(p) {
    await p.getByLabel("Новая история").click()
    const chooser = p.waitForEvent("filechooser")
    await click(p, "Выбрать фото")
    await (await chooser).setFiles(require("path").join(__dirname, "media/photo1.jpg"))
    await sheet(p).getByAltText("История").waitFor()
    const who = sheet(p).getByLabel("Кто увидит")
    // No letter is cut: the line has room for its text, and the list belongs to the page.
    const tight = await sheet(p).locator("select, input").evaluateAll((all) => all.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.clientHeight < 1.25 * parseFloat(getComputedStyle(e).fontSize)).length)
    assert.equal(tight, 0)
    const people = sheet(p).locator(".exceptions button")
    const choose = async (name) => {
      await people.click()
      await p.locator("dialog").last().getByRole("button", { name }).click()
      await click(p, "Готово")
    }
    await choose("Мария")
    await people.getByText("1 человек").waitFor()
    await who.click()
    await p.waitForTimeout(450)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/audience.png" })
    await p.keyboard.press("ArrowDown")
    await p.keyboard.press("ArrowDown")
    await p.keyboard.press("ArrowDown")
    await p.keyboard.press("Enter")
    assert.equal(await who.inputValue(), "chosen")
    assert.equal(await sheet(p).getByRole("button", { name: "Опубликовать" }).isDisabled(), true)
    await choose("Иван")
    await click(p, "Опубликовать")
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "story")
    const some = await last(p)
    assert.deepEqual([some.who, some.people], ["chosen", [2]])
    await p.locator("dialog").waitFor({ state: "detached" })
    await p.getByLabel("Новая история").click()
    const again = p.waitForEvent("filechooser")
    await click(p, "Выбрать фото")
    await (await again).setFiles(require("path").join(__dirname, "media/photo1.jpg"))
    await sheet(p).getByAltText("История").waitFor()
    await who.selectOption("close")
    // The close friends are the same everywhere, so they are told to Telegram.
    await choose("Мария")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setCloseFriends"))
    assert.deepEqual((await p.evaluate(() => window.calls.findLast((c) => c.name === "setCloseFriends").args.user_ids)), [31, 5])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ownstory.png" })
    await click(p, "Опубликовать")
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "story")
    const sent = await last(p)
    assert.deepEqual([sent.chat, sent.who, sent.hours, sent.people], [7, "close", 24, []])
    // It has come out: the ring beside the search, in the menu and in the profile.
    await p.locator("dialog").waitFor({ state: "detached" })
    assert.equal(await p.locator(".live-ring").count(), 0)
    await p.evaluate(() => ((window.live = true), (state.live = [2, 1]), bump()))
    const ring = p.locator("aside .live-ring")
    await ring.waitFor()
    assert.equal(await ring.getAttribute("data-seen"), null)
    await p.waitForTimeout(500)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ownring.png" })
    await p.getByRole("button", { name: "Моя история" }).click()
    await p.waitForFunction(() => window.invoked?.some?.((c) => /viewer|gallery/.test(c)) ?? true)
    await p.evaluate(() => ((state.live = [2, 2]), bump()))
    await p.locator("aside .live-ring[data-seen]").waitFor()
    await p.getByLabel("Меню").click()
    const menuRing = sheet(p).locator(".drawer-head .live-ring")
    await menuRing.waitFor()
    const circle = await menuRing.evaluate(el => {
      const face = el.querySelector(".avatar")
      return [el.offsetWidth, el.offsetHeight, face.offsetWidth, face.offsetHeight, el.offsetLeft]
    })
    assert.deepEqual(circle.slice(0, 4), [62, 62, 62, 62])
    assert.ok(circle[4] < 40)
    if (process.env.SHOTS) await p.waitForTimeout(400), await p.screenshot({ path: process.env.SHOTS + "/ownring2.png" })
    await menuRing.click()
    await p.waitForFunction(() => window.invoked.filter(([name]) => name === "viewer").length === 2)
    await click(p, "Мой профиль")
    const profileRing = sheet(p).locator(".portrait-photo.ring")
    await profileRing.waitFor()
    if (process.env.SHOTS) await sheet(p).screenshot({ path: process.env.SHOTS + "/own-ring-profile.png" })
    await profileRing.click()
    await p.waitForFunction(() => window.invoked.filter(([name]) => name === "viewer").length === 3)
    await p.keyboard.press("Escape")
    // It has expired or was deleted.
    await p.evaluate(() => ((window.live = false), (state.live = [0, 0]), bump()))
    await ring.waitFor({ state: "detached" })
    await p.getByLabel("Меню").click()
    await click(p, "Мой профиль")
    await sheet(p).locator(".row", { hasText: "Архив историй" }).click()
    await p.waitForFunction(() => document.querySelectorAll("dialog .shared img").length > 2)
    await sheet(p).locator("button:has(img)").first().click({ button: "right" })
    await pick(p, "Удалить историю")
    assert.deepEqual(await last(p), { kind: "set", name: "deleteStory", args: { story_poster_chat_id: 7, story_id: 40 } })
  },
  async "about the program: whose work is inside is told on a page of its own"(p) {
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await click(p, "О программе")
    assert.doesNotMatch(await sheet(p).innerText(), /Apple|Noto|OFL/)
    await click(p, "Лицензии")
    const parts = p.locator(".licenses summary")
    await parts.first().waitFor()
    const names = (await parts.allInnerTexts()).join()
    assert.match(names, /Inter/)
    assert.match(names, /Dela Gothic One/)
    assert.match(names, /TDLib/)
    assert.match(names, /эмодзи|Noto Emoji/)
    await parts.filter({ hasText: "Inter" }).click()
    await p.locator(".licenses details[open]").getByText("SIL OPEN FONT LICENSE").first().waitFor()
    // One step back leads to the page before, not to the start.
    await p.getByLabel("Назад к настройкам").click()
    await sheet(p).getByText("Сбросить настройки").waitFor()
  },
  async "the star of the stars is turned by the mouse and rests by itself"(p, open) {
    const { page: q, errors } = await open(list(), { settings: { animations: true } })
    await q.evaluate(() => {
      const draw = WebGLRenderingContext.prototype.drawElements
      window.frames = 0
      WebGLRenderingContext.prototype.drawElements = function (...a) {
        window.frames++
        window.gl = this
        return draw.apply(this, a)
      }
    })
    await q.getByLabel("Меню").click()
    await q.getByRole("button", { name: "Звёзды" }).click()
    const star = q.locator(".star-3d")
    await star.waitFor()
    const frames = () => q.evaluate(() => window.frames)
    // Nothing is drawn as soon as it stands still.
    const rest = async () => {
      for (let i = 0; i < 40; i++) {
        const before = await frames()
        await q.waitForTimeout(150)
        if ((await frames()) === before) return
      }
      assert.fail("the star does not stop")
    }
    await q.mouse.move(5, 5)
    await rest()
    const look = async () => (await star.screenshot()).toString("base64")
    const straight = await look()
    const { x, y, width, height } = await star.boundingBox()
    await q.mouse.move(x + width + 160, y + 40)
    await rest()
    const aside = await look()
    assert.notEqual(aside, straight)
    // Turned by hand it stays where the hand is.
    await q.mouse.move(x + width / 2, y + height / 2)
    await q.mouse.down()
    await q.mouse.move(x + width / 2 + 90, y + height / 2, { steps: 5 })
    await rest()
    assert.notEqual(await look(), aside)
    await q.mouse.up()
    await rest()
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + "/star.png" })
    // The memory of the video card is given back together with the window.
    await q.keyboard.press("Escape")
    await star.waitFor({ state: "detached" })
    assert.equal(await q.evaluate(() => window.gl.isContextLost()), true)
    assert.deepEqual(errors, [])
  },
  async "a photo is drawn on before it is sent"(p) {
    const paste = (name) => p.evaluate(async (name) => {
      const c = document.createElement("canvas")
      c.width = 300
      c.height = 200
      const g = c.getContext("2d")
      g.fillStyle = "#2255aa"
      g.fillRect(0, 0, 300, 150)
      const blob = await new Promise((f) => c.toBlob(f, "image/png"))
      const data = new DataTransfer()
      data.items.add(new File([blob], name, { type: "image/png" }))
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    }, name)
    // The whole photo comes from the disk, the window has only a small copy.
    await p.evaluate(() => {
      const c = document.createElement("canvas")
      c.width = 1200
      c.height = 800
      const g = c.getContext("2d")
      g.fillStyle = "#2255aa"
      g.fillRect(0, 0, 1200, 600)
      window.staged = (o) => (window.asked = o, c.toDataURL("image/png"))
    })
    await paste("озеро.png")
    await p.getByLabel("Редактировать озеро.png").click()
    const canvas = p.locator(".editing .easel canvas")
    await p.waitForFunction(() => document.querySelector(".easel canvas")?.width === 1200)
    assert.deepEqual(await p.evaluate(() => window.asked), { chat: 1, token: "t1" })
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/attached-editor.png" })
    // The canvas and all the buttons are inside of the window.
    assert.ok(await p.evaluate(() => [...document.querySelectorAll(".editing canvas, .editing button")].every((e) => {
      const r = e.getBoundingClientRect()
      return r.top >= document.querySelector(".frame").offsetHeight - 1 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth
    })))
    // Escape leaves the photo as it was and does not close the window under the editor.
    await p.keyboard.press("Escape")
    await canvas.waitFor({ state: "detached" })
    assert.equal((await invoked(p, "paste_file")).length, 1)
    await p.locator(".attached-photo").click()
    await p.waitForFunction(() => document.querySelector(".easel canvas")?.width === 1200)
    const box = await canvas.boundingBox()
    await p.mouse.move(box.x + 60, box.y + 60)
    await p.mouse.down()
    await p.mouse.move(box.x + 200, box.y + 60, { steps: 5 })
    await p.mouse.up()
    assert.equal(await p.getByRole("button", { name: "Сохранить", exact: true }).count(), 0)
    await click(p, "Готово")
    await canvas.waitFor({ state: "detached" })
    const made = (await invoked(p, "paste_file")).at(-1)
    assert.deepEqual([made.name, made.head.slice(0, 3)], ["озеро.jpg", [255, 216, 255]])
    assert.deepEqual(await last(p), { kind: "discard", chat: 1, token: "t1" })
    await p.waitForFunction(() => document.querySelector(".attached-photo")?.naturalWidth >= 1100)
    // Drawn, and what was clear is white and not black.
    const [red, corner] = await p.locator(".attached-photo").evaluate((image) => {
      const c = document.createElement("canvas")
      c.width = image.naturalWidth
      c.height = image.naturalHeight
      const g = c.getContext("2d")
      g.drawImage(image, 0, 0)
      const at = (x, y) => [...g.getImageData(c.width * x, c.height * y, 1, 1).data]
      const row = Array.from({ length: 200 }, (_, i) => at(0.2, i / 200))
      return [row.some(([r, g]) => r > 220 && g < 90), at(0.5, 0.95)]
    })
    assert.equal(red, true)
    assert.ok(corner[0] > 245 && corner[2] > 245, corner.join())
    // With more than one the place in the row stays the same.
    await paste("лес.png")
    await p.getByLabel("Редактировать лес.png").waitFor()
    await p.getByLabel("Редактировать озеро.jpg").click()
    await p.waitForFunction(() => document.querySelector(".easel canvas")?.width === 1200)
    await p.getByLabel("Отразить").click()
    await click(p, "Готово")
    await canvas.waitFor({ state: "detached" })
    await click(p, "Отправить")
    await p.locator(".attached").waitFor({ state: "detached" })
    const sent = await p.evaluate(() => window.calls.findLast((c) => c.kind === "send"))
    assert.deepEqual(sent.attachments, ["t4", "t3"])
  },
  async "emoji categories scroll in one list and follow the wheel"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      window.moods = [{name:"Смех",file:930,emojis:["😂","🤣"]},{name:"Любовь",file:931,emojis:["❤","🥰"]}]
    })
    await click(p,"Эмодзи и стикеры")
    const list = p.locator(".packs-small")
    await p.getByTitle("Любовь").click()
    await p.waitForFunction(()=>document.querySelector(".packs-small").scrollTop>100)
    await p.waitForFunction(()=>document.querySelector('.moods [title="Любовь"][aria-pressed=true]'))
    await list.locator('[data-group="mood1"]').getByText("❤️",{exact:true}).waitFor()
    // The list is let go only when it has arrived.
    await p.waitForTimeout(450)
    await list.evaluate(el=>el.scrollTop=el.scrollTop+el.querySelector('[data-group="3"]').getBoundingClientRect().top-el.getBoundingClientRect().top)
    await p.locator('.reel [title="Еда и напитки"][aria-current]').waitFor()
    assert.ok(await list.locator(".glyphs button").count()<300)
    await p.getByTitle("Смех").click()
    await p.locator('.moods [title="Смех"][aria-pressed=true]').waitFor()
    await list.locator('[data-group="mood0"]').getByText("😂",{exact:true}).click()
    assert.equal(await composer(p).inputValue(),"😂")
  },
  async "the usual emoji turn in their own small window"(p) {
    await click(p, "Эмодзи и стикеры")
    const reel = p.locator(".reel")
    await reel.waitFor()
    // Two and a half are seen, and the half melts away.
    assert.equal((await reel.boundingBox()).width, 95)
    const melt = () => reel.evaluate((e) => ["left", "right"].map((s) => parseFloat(getComputedStyle(e).getPropertyValue("--melt-" + s))))
    assert.deepEqual(await melt(), [0, 26])
    const at = (sel) => p.locator(sel).evaluate((e) => e.scrollLeft)
    const { x, y } = await reel.boundingBox()
    await p.mouse.move(x + 20, y + 10)
    await p.mouse.wheel(0, 120)
    await p.waitForFunction(() => document.querySelector(".reel").scrollLeft > 60)
    assert.equal(await at(".ribbon"), 0)
    assert.deepEqual(await melt(), [26, 26])
    await reel.evaluate((e) => (e.scrollLeft = 9999))
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".reel")).getPropertyValue("--melt-right") === "0px")
    // The picture of a pack without one of its own is found in the pack.
    await p.locator('.ribbon button[title="Котики"] .cover :is(img, canvas)').waitFor()
    assert.deepEqual(await p.evaluate(() => window.covers), ["92"])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/reel.png" })
    // It follows the list below.
    await p.getByTitle("Флаги").click()
    await p.waitForFunction(() => document.querySelector('.reel [aria-current="true"]')?.title === "Флаги")
  },
  async "choosing a set of emoji scrolls only the list"(p) {
    // Blurred wallpaper is larger than the chat around it.
    await p.evaluate(() => ((state.wall = { kind: "image", key: "wallpaper", ready: true, colors: [], angle: 0, blur: true, dim: 30, intensity: 0, inverted: false }), bump()))
    await p.locator(".walls:not(.edge) .own-wall").waitFor()
    await click(p, "Эмодзи и стикеры")
    await p.locator(".ribbon button").first().waitFor()
    // Nothing around the list may move, even what hides a part of itself.
    const moved = () => p.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.scrollTop > 0 && !e.matches(".panel-list, [data-virtuoso-scroller]")).map((e) => e.className || e.tagName))
    const top = () => p.locator(".chat-head").evaluate((e) => e.getBoundingClientRect().top)
    const head = await top()
    for (const title of ["Котики", "Мои эмодзи", "Флаги", "Котики"]) {
      await p.getByTitle(title, { exact: true }).first().click()
      await p.waitForTimeout(80)
      assert.deepEqual([await moved(), await top()], [[], head], title)
    }
    assert.ok(await p.locator('[data-pack="92"]').evaluate((e) => Math.abs(e.getBoundingClientRect().top - e.closest(".panel-list").getBoundingClientRect().top) < 400))
    await click(p, "Стикеры")
    await p.getByTitle("Пёсели").click()
    await p.waitForTimeout(80)
    assert.deepEqual([await moved(), await top()], [[], head])
  },
  async "a gift in a profile tells about itself and moves once"(p) {
    await p.locator(".chat-head .person").click()
    await p.locator("dialog .row", { hasText: "Подар" }).first().click()
    const cards = p.locator("dialog .gifts > button")
    const card = cards.nth(1), canvas = card.locator(".gift-run canvas")
    const poster = card.locator(".gift-motion > .motion canvas")
    await poster.waitFor()
    assert.equal(await moves(poster), false)
    await card.hover()
    await canvas.waitFor()
    assert.equal(await moves(canvas), true)
    await cards.first().hover()
    await cards.first().locator(".gift-run canvas").waitFor()
    // The first one goes on under no pointer at all, and coming back does not begin it anew.
    assert.equal(await p.locator(".gift-run").count(), 2)
    await canvas.evaluate((e) => (e.dataset.same = ""))
    await card.hover()
    assert.equal(await moves(canvas), true)
    assert.equal(await card.locator(".gift-run canvas[data-same]").count(), 1)
    await canvas.waitFor({ state: "detached" })
    assert.equal(await moves(poster), false)
    // Over, it stands even under the pointer and begins only when the pointer comes anew.
    await p.waitForTimeout(200)
    assert.equal(await canvas.count(), 0)
    await p.mouse.move(1, 1)
    await card.hover()
    await canvas.waitFor()
    await cards.first().click()
    const stage = sheet(p).locator(".gift-stage")
    await stage.hover()
    await stage.locator(".gift-run canvas").waitFor()
    await p.mouse.move(1, 1)
    await stage.locator(".gift-run").waitFor({ state: "detached" })
    await stage.hover()
    await stage.locator(".gift-run canvas").waitFor()
    let facts = await sheet(p).locator(".traits").innerText()
    for (const x of ["От кого", "Аня", "Подарен", "Цена", "50", "Осталось", "3 из 40"]) assert.ok(facts.includes(x), x + "\n" + facts)
    assert.ok((await sheet(p).innerText()).includes("видны только вам"))
    // Whose profile it is, is known: a usual gift tells only who gave it.
    assert.ok(!facts.includes("Владелец"))
    assert.equal(await sheet(p).locator(".traits .who .avatar").count(), 1)
    if (process.env.SHOTS) await p.waitForTimeout(500), await p.screenshot({ path: process.env.SHOTS + "/gift1.png" })
    await p.keyboard.press("Escape")
    await sheet(p).waitFor()
    // The card grows out of the pressed gift without a single jump.
    const run = await p.evaluate(async () => {
      document.documentElement.removeAttribute("data-still")
      const tile = document.querySelectorAll("dialog .gifts > button")[1]
      const from = tile.querySelector(".gift-art").getBoundingClientRect()
      const list = []
      let card
      tile.click()
      for (let i = 0, start = performance.now(); performance.now() - start < 1100; i++) {
        await new Promise(requestAnimationFrame)
        card ??= document.querySelector(".gift-card")
        if (!card) continue
        const art = card.querySelector(".gift-figure").getBoundingClientRect()
        const box = card.getBoundingClientRect()
        list.push({ x: art.x + art.width / 2, y: art.y + art.height / 2, side: art.width, height: box.height, drawn: !!card.querySelector(".gift-figure canvas") })
      }
      document.documentElement.setAttribute("data-still", "")
      return { from: { x: from.x + from.width / 2, y: from.y + from.height / 2, side: from.width }, list }
    })
    const [early, end] = [run.list[0], run.list.at(-1)]
    assert.ok(Math.abs(early.x - run.from.x) < 40 && Math.abs(early.y - run.from.y) < 40, JSON.stringify([run.from, early]))
    assert.ok(early.side < 90 && Math.abs(end.side - 148) < 1, JSON.stringify([early, end]))
    assert.ok(run.list.every((s, i) => s.drawn && (!i || s.side >= run.list[i - 1].side - 0.5)))
    // Everything has its place from the beginning: the card does not grow and has no bar.
    const steps = [...new Set(run.list.slice(-40).map((s) => Math.round(s.height)))]
    assert.equal(steps.length, 1, steps.join())
    const bar = await p.locator(".gift-card .sheet-body").evaluate((e) => [e.offsetWidth - e.clientWidth, getComputedStyle(e).scrollbarWidth])
    assert.deepEqual(bar, [0, "none"])
    await sheet(p).getByText("Оценка").waitFor()
    // The owner and the giver have faces.
    assert.equal(await sheet(p).locator(".traits .who .avatar").count(), 1)
    facts = await sheet(p).innerText()
    for (const x of ["Космос", "1,5%", "Выпущено", "Куплен", "Перепродан", "Впервые подарен", "Держи"]) assert.ok(facts.includes(x), x + "\n" + facts)
    if (process.env.SHOTS) await p.waitForTimeout(500), await p.screenshot({ path: process.env.SHOTS + "/gift.png" })
    // It goes back into the pressed gift.
    const back = await p.evaluate(async () => {
      document.documentElement.removeAttribute("data-still")
      const from = document.querySelectorAll("dialog .gifts > button")[1].querySelector(".gift-art").getBoundingClientRect()
      const list = []
      document.querySelector(".gift-card [aria-label=Закрыть]").click()
      for (;;) {
        const art = document.querySelector(".gift-card .gift-figure")?.getBoundingClientRect()
        if (!art) break
        list.push({ x: art.x + art.width / 2, y: art.y + art.height / 2, side: art.width })
        await new Promise(requestAnimationFrame)
      }
      document.documentElement.setAttribute("data-still", "")
      return { from: { x: from.x + from.width / 2, y: from.y + from.height / 2, side: from.width }, list, left: document.querySelectorAll(".gift-card").length }
    })
    const home = back.list.at(-1)
    assert.ok(back.list.length > 6 && back.list.every((x, i) => !i || x.side <= back.list[i - 1].side + 0.5), JSON.stringify(back.list.length))
    assert.ok(Math.abs(home.x - back.from.x) < 25 && Math.abs(home.y - back.from.y) < 25 && home.side < 95, JSON.stringify([back.from, home]))
    assert.equal(back.left, 0)
    await cards.nth(1).click()
    await p.locator(".gift-card").waitFor()
    // The giver opens like any other person.
    await sheet(p).getByRole("button", { name: "Иван" }).click()
    await p.locator("dialog.profile", { hasText: "@name2" }).waitFor()
  },
  async "saved messages: authors and previous edits"(_p, open) {
    for (const theme of ["telegram", "light"]) for (const square of [false, true]) {
      const { page: p, errors } = await open(list(), { settings: { theme, square } })
      await p.setViewportSize({ width: 1000, height: 860 })
      await p.evaluate(() => {
        window.authors = {
          31: { id: 31, title: "Анна", avatar: 501 },
          32: { id: 32, title: "Пётр", avatar: 0 },
          33: { id: 33, title: "Удалённый аккаунт", avatar: 0 },
          "-45": { id: -45, title: "Тихий город", avatar: 502, status: { kind: "channel" } },
        }
        window.versions = ["Встреча в восемь", "Встреча в семь", "Встреча в шесть"].map((text, i) => ({ seq: 9 - i, text, deleted: 1 }))
        window.records = [31, 32, 33, -45].map((id, i) => ({
          id: i + 5, seq: 12 - i, count: i ? 1 : 3,
          content: { title: "Друзья", sender: i === 2 ? "Денис" : window.authors[id].title,
            text: [window.versions[0].text, "Фото · Озеро", "Я буду", "Завтра открытие выставки"][i],
            raw: { sender_id: id > 0 ? { user_id: id } : { chat_id: id } } },
        }))
      })
      const show = async () => {
        await p.getByLabel("Действия с чатом").click()
        await pick(p, "Удалённые сообщения")
      }
      await show()
      const articles = p.locator(".records article")
      await articles.nth(3).locator(".avatar img").waitFor()
      assert.equal(await articles.locator(".avatar img").count(), 2)
      assert.equal(await articles.nth(3).getByLabel("Канал").count(), 1)
      assert.equal(await articles.nth(1).locator(".avatar").innerText(), "П")
      for (const [i, name] of ["Анна", "Пётр", "Удалённый аккаунт", "Тихий город"].entries())
        assert.equal(await articles.nth(i).locator("b").innerText(), name)
      assert.equal(await articles.first().locator(".avatar").evaluate((e) => getComputedStyle(e).borderRadius), square ? "26%" : "50%")
      assert.doesNotMatch(await p.locator(".records").innerText(), /удалено/i)
      if (process.env.SHOTS) await sheet(p).screenshot({ path: process.env.SHOTS + "/authors-" + theme + "-" + (square ? "square" : "round") + ".png" })
      await sheet(p).getByText("Изменённые").click()
      await sheet(p).getByText("Встреча в семь").waitFor()
      await sheet(p).getByText("Все версии (3)").click()
      await sheet(p).getByText("Встреча в шесть").waitFor()
      assert.deepEqual(await articles.locator("p").allInnerTexts(), ["Встреча в восемь", "Встреча в семь", "Встреча в шесть"])
      await sheet(p).getByText("К списку").click()
      await sheet(p).getByText("Встреча в семь").waitFor()
      await sheet(p).getByText("Убрать", { exact: true }).click()
      await sheet(p).getByText("Точно убрать?").click()
      await sheet(p).getByText("Изменённых сообщений нет").waitFor()
      await p.keyboard.press("Escape")
      await sheet(p).waitFor({ state: "detached" })
      await show()
      await articles.nth(2).waitFor()
      assert.equal(await articles.count(), 3)
      await p.setViewportSize({ width: 380, height: 650 })
      assert.ok(await p.locator(".records").evaluate((e) => e.scrollWidth <= e.clientWidth))
      assert.deepEqual(errors, [])
    }
  },
  async "saved messages: only the deleted ones, and each can be removed"(p) {
    await p.getByLabel("Действия с чатом").click()
    await pick(p, "Удалённые сообщения")
    const texts = () => p.locator(".records article > p").allInnerTexts()
    await p.locator(".records article").waitFor()
    assert.deepEqual(await texts(), ["Это я удалил"])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/records.png" })
    await sheet(p).getByRole("button", { name: "Изменённые" }).click()
    await p.waitForFunction(() => document.querySelector(".records article > p")?.innerText === "Встретимся в восемь")
    await sheet(p).getByRole("button", { name: "Все", exact: true }).click()
    await p.waitForFunction(() => document.querySelectorAll(".records article").length === 3)
    await sheet(p).getByRole("button", { name: "Удалённые", exact: true }).click()
    await p.waitForFunction(() => document.querySelectorAll(".records article").length === 1)
    // One press only asks.
    await sheet(p).getByRole("button", { name: "Убрать" }).click()
    assert.deepEqual(await texts(), ["Это я удалил"])
    await sheet(p).getByRole("button", { name: "Точно убрать?" }).click()
    await sheet(p).getByText("Удалённых сообщений нет").waitFor()
    assert.deepEqual((await invoked(p, "archive")).at(-1), { request: { kind: "forget", chat: 1, id: 5 } })
  },
  async "the long list stays light"(_p, open) {
    const dialogs = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, title: "Чат " + (i + 1), avatar: i % 2 ? 501 : 502, emoji: i % 3 ? "" : "77", unread: i === 2 ? 3 : 0, tick: i === 1 ? "check" : "" }))
    const { page: p, errors } = await open([], { dialogs, chats: Object.fromEntries(dialogs.map((d) => [d.id, []])), settings: { animations: true } })
    const list = p.locator(".dialog-list [data-virtuoso-scroller]")
    const row = p.locator(".dialog-row")
    await row.first().waitFor()
    // The layer of its own needs a background without holes.
    assert.match(await list.evaluate((e) => getComputedStyle(e).backgroundColor), /^rgb\(/)
    assert.equal(await row.first().evaluate((e) => e.getBoundingClientRect().height), 72)
    // Emoji of the list are pictures, one for all rows.
    await row.first().locator(".name-badge img").waitFor()
    assert.equal(await p.locator(".dialog-list canvas").count(), 0)
    // Only the changed row is drawn again, and only its new sign moves.
    await row.first().evaluate(() => {
      window.touched = new Set()
      new MutationObserver((l) => l.forEach((m) => touched.add((m.target.closest ?? m.target.parentElement.closest).call(m.target.closest ? m.target : m.target.parentElement, ".dialog-row")?.innerText.slice(0, 5)))).observe(document.querySelector(".dialog-list"), { subtree: true, childList: true, characterData: true, attributes: true })
    })
    assert.equal(await p.locator(".dialog-list .new").count(), 0)
    await p.evaluate(() => (Object.assign(window.dialogs[1], { tick: "checks" }), Object.assign(window.dialogs[4], { unread: 7 }), bump()))
    await row.nth(4).locator("em.new", { hasText: "7" }).waitFor()
    await row.nth(1).locator(".sent .new").waitFor()
    assert.deepEqual(await p.evaluate(() => [...window.touched].sort()), ["Чат 2", "Чат 5"])
    // The status plays only under a pointer that rests, and then to its end wherever the pointer is.
    await row.first().hover()
    await row.first().locator(".name-badge canvas").waitFor()
    await p.mouse.move(600, 300)
    await p.waitForTimeout(150)
    assert.deepEqual([await row.first().locator(".name-badge canvas").count(), await row.first().locator(".name-badge img").count()], [1, 1])
    await row.first().locator(".name-badge canvas").waitFor({ state: "detached" })
    await row.first().locator(".name-badge img").waitFor()
    await p.mouse.move(100, 300)
    for (let i = 0; i < 12; i++) await p.mouse.wheel(0, 700)
    await p.waitForFunction(() => parseInt(document.querySelector(".dialog-row").innerText.slice(4)) > 60)
    assert.ok((await row.count()) < 60)
    await p.locator(".dialog-list:not([data-moving])").waitFor()
    // Scrolled rows bring their signs without movement.
    for (let i = 0; i < 14; i++) await p.mouse.wheel(0, -700)
    await row.nth(4).locator("em", { hasText: "7" }).waitFor()
    assert.equal(await p.locator(".dialog-list em.new").count(), 0)
    assert.deepEqual(errors, [])
  },
  async "pictures on the screen are never lost"(_p, open) {
    const dialogs = Array.from({ length: 330 }, (_, i) => ({ id: i + 1, title: "Чат " + (i + 1), avatar: 2000 + i }))
    const face = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/%3E"
    const { page: p } = await open([], { dialogs, faces: Object.fromEntries(dialogs.map((d) => [d.avatar, face])), chats: Object.fromEntries(dialogs.map((d) => [d.id, []])) })
    const row = p.locator(".dialog-row")
    await row.nth(5).locator(".avatar img").waitFor()
    await p.mouse.move(100, 300)
    // Through the whole list and back: more pictures than are kept.
    for (const step of [900, -900]) for (let i = 0; i < 30; i++) (await p.mouse.wheel(0, step), await p.waitForTimeout(25))
    await p.locator(".dialog-row", { hasText: "Чат 1" }).first().waitFor()
    await p.waitForFunction(() => [...document.querySelectorAll(".dialog-row .avatar")].every((a) => a.querySelector("img")))
    await p.evaluate(() => bump())
    await p.waitForTimeout(100)
    assert.ok(await p.evaluate(() => [...document.querySelectorAll(".dialog-row .avatar")].every((a) => a.querySelector("img"))))
  },
  async "from a pinned message the chat is read on to its end"(p) {
    const line = (id) => message(id, "Запись " + id, [], { out: false })
    await p.evaluate(([part, ahead]) => {
      window.whole = window.chats[1]
      window.chats[1] = part
      window.ahead = ahead
      Object.assign(window.state, { anchor: 110, newer: true })
      bump()
    }, [Array.from({ length: 25 }, (_, i) => line(100 + i)), [0, 1, 2].map((k) => Array.from({ length: 20 }, (_, i) => line(125 + k * 20 + i)))])
    await p.locator(".entry.matched", { hasText: "Запись 110" }).waitFor()
    await p.locator(".jump").waitFor()
    const seen = () => p.evaluate(() => {
      const box = document.querySelector("#timeline [data-virtuoso-scroller]").getBoundingClientRect()
      return [...document.querySelectorAll("#timeline .bubble")].filter((b) => b.getBoundingClientRect().top < box.bottom - 10).map((b) => Number(b.dataset.mid)).at(-1)
    })
    // A new page does not throw the reader to its end.
    await p.mouse.move(700, 400)
    let last = 0
    for (let i = 0; i < 40 && last < 184; i++) {
      await p.mouse.wheel(0, 300)
      await p.waitForTimeout(60)
      const now = await seen()
      assert.ok(now - last < 25 || !last, `${last} -> ${now}`)
      last = now
    }
    assert.equal(last, 184)
    assert.equal((await p.evaluate(() => window.calls.filter((c) => c.kind === "newer").length)), 3)
    // The end is reached: the chat follows new messages again. The last words were only half seen.
    await p.mouse.wheel(0, 300)
    await p.locator(".jump").waitFor({ state: "detached" })
    await p.evaluate((m) => (window.chats[1].push(m), bump()), line(300))
    await bubble(p, 300).waitFor()
    await p.waitForTimeout(80)
    assert.equal(await seen(), 300)
    // The arrow leads to the real end at once.
    await p.evaluate(() => (Object.assign(window.state, { anchor: 111, newer: true }), (window.ahead = [[]]), bump()))
    await p.locator(".jump").click()
    const jump = await p.evaluate(() => window.calls.findLast((c) => c.kind === "jump"))
    assert.deepEqual(jump, { kind: "jump", chat: 1, id: 0 })
  },
  async "folders stand over the list, are changed in the settings and by a right click"(p) {
    const folder = (id, text, chats, more) => ({ id, name: { text, entities: [] }, icon: "", unread: 0, loud: true, more: false, chats, pinned: [], ...more })
    const names = () => p.locator(".dialog-row").allInnerTexts()
    const sent = (name) => p.evaluate((name) => window.calls.findLast((c) => c.kind === "set" && c.name === name)?.args, name)
    assert.equal(await p.locator(".folders").count(), 0)
    await p.evaluate((folders) => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Далёкий чат", apart: true })
      state.folders = folders
      Object.assign(window.got, {
        getChatFolder: { "@type": "chatFolder", name: { text: { text: "Работа", entities: [] } }, color_id: -1, is_shareable: false, pinned_chat_ids: [], included_chat_ids: [2, 30], excluded_chat_ids: [], include_bots: true },
        getRecommendedChatFolders: { chat_folders: [{ folder: { "@type": "chatFolder", name: { text: { text: "Личные", entities: [] } }, include_contacts: true, pinned_chat_ids: [], included_chat_ids: [], excluded_chat_ids: [] }, description: "Только личные чаты" }] },
      })
      bump()
    }, [folder(5, "Работа", [30, 2], { unread: 3, pinned: [30] }), folder(6, "Каналы", [], { more: true })])
    const tabs = p.locator(".folders button")
    await tabs.first().waitFor()
    assert.deepEqual((await tabs.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), ["Все", "Работа 3", "Каналы"])
    assert.ok(!(await names()).some((n) => n.includes("Далёкий")))
    await tabs.nth(1).click()
    await p.locator(".dialog-row", { hasText: "Далёкий" }).waitFor()
    assert.equal(await p.locator(".dialog-row").count(), 2)
    assert.ok((await names())[0].includes("Далёкий"))
    // The line has come under the open folder.
    await p.waitForTimeout(350)
    const [line, tab] = [await p.locator(".folders > i").boundingBox(), await tabs.nth(1).boundingBox()]
    assert.ok(Math.abs(line.x - tab.x - 10) < 1.5 && Math.abs(line.width - tab.width + 20) < 1.5, JSON.stringify([line, tab]))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/folders.png" })
    // A chat is pinned in the folder where it was pressed.
    await p.locator(".dialog-row", { hasText: "Далёкий" }).click({ button: "right" })
    await pick(p, "Открепить")
    await p.waitForFunction(() => window.calls.some((c) => c.action?.kind === "pin"))
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "dialog")), { kind: "dialog", chat: 30, action: { kind: "pin", on: false, folder: 5 } })
    // Taken out of one folder, put into another.
    await p.locator(".dialog-row", { hasText: "Далёкий" }).click({ button: "right" })
    await pick(p, "В папку")
    await pick(p, "Работа")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "editChatFolder"))
    let args = await sent("editChatFolder")
    assert.deepEqual([args.chat_folder_id, args.folder.included_chat_ids, args.folder.excluded_chat_ids, args.folder.include_bots], [5, [2], [30], true])
    await p.locator(".dialog-row", { hasText: "Далёкий" }).click({ button: "right" })
    await pick(p, "В папку")
    await pick(p, "Каналы")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "addChatToList"))
    assert.deepEqual(await sent("addChatToList"), { chat_id: 30, chat_list: { "@type": "chatListFolder", chat_folder_id: 6 } })
    // Ctrl with a number. A folder that is not loaded asks for its chats itself.
    await p.keyboard.press("Control+3")
    await p.getByText("Загружаем чаты").waitFor()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "folder" && c.id === 6))
    await p.keyboard.press("Control+1")
    await p.locator(".dialog-row", { hasText: "Иван" }).waitFor()
    await tabs.nth(1).click({ button: "right" })
    await pick(p, "Прочитать все")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "readChatList"))
    assert.deepEqual(await sent("readChatList"), { chat_list: { "@type": "chatListFolder", chat_folder_id: 5 } })
    // The settings of one folder.
    await tabs.nth(1).click({ button: "right" })
    await pick(p, "Изменить папку")
    const sheet = p.locator("dialog.folder-sheet")
    await sheet.getByLabel("Название папки").fill("Дела")
    await sheet.getByText("Боты").click()
    await sheet.getByText("Без звука").click()
    await sheet.getByRole("button", { name: "Чаты 2 чата" }).click()
    await p.locator("dialog.chat-pick label", { hasText: "Тест" }).click()
    await p.locator("dialog.chat-pick label", { hasText: "Далёкий" }).click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/folder-pick.png" })
    await p.getByRole("button", { name: /Готово/ }).click()
    if (process.env.SHOTS) await p.waitForTimeout(400)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/folder-edit.png" })
    await p.evaluate(() => (window.calls = []))
    await sheet.getByRole("button", { name: "Сохранить" }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "editChatFolder"))
    args = await sent("editChatFolder")
    assert.deepEqual([args.folder.name.text.text, args.folder.include_bots, args.folder.exclude_muted, args.folder.included_chat_ids.includes(30), args.folder.included_chat_ids.length], ["Дела", false, true, false, 2])
    await sheet.waitFor({ state: "detached" })
    // The order is changed with the mouse, the offers of Telegram are added at once.
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/folder-list.png" })
    const grip = await p.locator(".folder-row > i").first().boundingBox()
    await p.mouse.move(grip.x + 20, grip.y + 20)
    await p.mouse.down()
    await p.mouse.move(grip.x + 20, grip.y + 68, { steps: 4 })
    await p.mouse.up()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "reorderChatFolders"))
    assert.deepEqual(await sent("reorderChatFolders"), { chat_folder_ids: [6, 5], main_chat_list_position: 0 })
    await p.getByRole("button", { name: /Личные/ }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "createChatFolder"))
    assert.equal((await sent("createChatFolder")).folder.include_contacts, true)
  },
  async "archived chats are behind their own line"(p) {
    await p.evaluate(() => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Скидки", archived: true, unread: 5 }, { ...dialogs[1], id: 31, peer: 31, title: "Старое", archived: true })
      state.stowed = true
      bump()
    })
    const line = p.locator(".archive-head")
    await line.getByText("Архив чатов").waitFor()
    await line.getByText("1", { exact: true }).waitFor()
    assert.equal(await p.locator(".dialog-row").count(), 3)
    const size = await line.boundingBox()
    await line.click()
    await p.locator(".dialog-row", { hasText: "Старое" }).waitFor()
    assert.equal(await p.locator(".dialog-row").count(), 2)
    assert.equal((await last(p)).kind, "stowed")
    await p.locator(".dialog-row", { hasText: "Скидки" }).click({ button: "right" })
    await pick(p, "Вернуть из архива")
    await p.waitForFunction(() => window.calls.some((c) => c.action?.kind === "archive"))
    assert.deepEqual(await p.evaluate(() => window.calls.findLast((c) => c.kind === "dialog")), { kind: "dialog", chat: 30, action: { kind: "archive", on: false } })
    // The way out looks the same as the way in.
    assert.deepEqual((await line.boundingBox()).height, size.height)
    // When the last chat leaves the archive, the list of all chats is back by itself.
    await p.evaluate(() => (dialogs.filter((d) => d.id >= 30).forEach((d) => (d.archived = false)), bump()))
    await p.locator(".dialog-row", { hasText: "Иван" }).waitFor()
    await p.evaluate(() => (dialogs.filter((d) => d.id >= 30).forEach((d) => (d.archived = true)), bump()))
    await line.getByText("1", { exact: true }).waitFor()
    await line.click()
    await p.locator(".dialog-row", { hasText: "Старое" }).waitFor()
    await line.click()
    await line.getByText("1", { exact: true }).waitFor()
    await p.locator(".dialog-row", { hasText: "Иван" }).click({ button: "right" })
    await pick(p, "В архив")
    assert.deepEqual((await p.evaluate(() => window.calls.findLast((c) => c.kind === "dialog"))).action, { kind: "archive", on: true })
    // The search finds them without opening the archive.
    await p.getByLabel("Поиск по чатам").fill("скид")
    await p.locator(".dialog-row", { hasText: "Скидки" }).waitFor()
    assert.equal(await line.count(), 0)
  },
  async "a group says who has written last, a long text takes two lines"(p) {
    await p.evaluate(() => (Object.assign(dialogs[1], { kind: "group", by: "Аня", preview: "Кто берёт палатку? ".repeat(6) }), (dialogs[0].preview = "Очень длинное сообщение, ".repeat(8)), bump()))
    const words = (name) => p.locator(".dialog-row", { hasText: name }).locator(".last-words > span").first()
    assert.equal(await words("Иван").locator("i").innerText(), "Аня")
    const high = (name) => words(name).locator("span").first().evaluate((e) => e.offsetHeight)
    assert.deepEqual([await high("Иван"), await high("Тест")], [18, 36])
    assert.equal(await words("Тест").locator("i").count(), 0)
  },
  async "the list shows the picture of the last message"(p) {
    await p.evaluate(() => ((dialogs[1].thumb = 5), (dialogs[1].preview = "Фото"), bump()))
    const shot = p.locator(".dialog-row", { hasText: "Иван" }).locator(".shot")
    await shot.waitFor()
    assert.ok((await shot.evaluate((i) => i.decode().then(() => i.naturalWidth))) > 0)
    const asked = () => p.evaluate(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "thumb").length)
    await p.evaluate(() => (bump(), bump()))
    assert.equal(await asked(), 1)
    await p.evaluate(() => ((dialogs[1].thumb = 6), bump()))
    await p.waitForFunction(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "thumb").length === 2)
  },
  async "the same menu button reverses on every press even before rights arrive"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      window.pendingTools = new Promise(done => window.finishTools = done)
    })
    const rect = await p.getByLabel("Действия с чатом", { exact: true }).boundingBox()
    const menu = p.locator(".context[open]")
    for (let i = 1; i <= 5; ++i) {
      await p.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2, { clickCount: i })
      await menu.waitFor({ state: i % 2 ? "visible" : "detached", timeout: 500 })
      if (i % 2) {
        assert.equal(await menu.locator('[role="status"]').count(), 1)
        if (i > 1) assert.ok(await menu.evaluate(el => !!el.style.getPropertyValue("--from-transform")))
      }
      assert.ok(await p.locator(".context").count() <= 1)
      await p.waitForTimeout(35)
    }
    await p.evaluate(() => finishTools())
    await menu.getByText("Экспорт истории").waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".context").waitFor({ state: "detached" })
  },
  async "movement is short, leaves nothing behind and can be turned off"(p) {
    const running = () => p.evaluate(() => document.getAnimations().map((a) => a.animationName).filter(Boolean))
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    assert.deepEqual((await running()).filter((n) => /open|close|fade/.test(n)), [])
    await p.keyboard.press("Escape")
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    await bubble(p, 1).click({ button: "right", position: { x: 14, y: 12 } })
    await p.locator("dialog[open].context").waitFor()
    await p.waitForTimeout(250)
    // The closed menu fades out on its own and takes no presses.
    const ghost = await p.evaluate(() => new Promise((done) => {
      new MutationObserver((_, o) => {
        const g = document.querySelector(".leaving")
        if (g) o.disconnect(), done([g.inert, g.hasAttribute("open"), getComputedStyle(g).pointerEvents])
      }).observe(document.body, { childList: true })
      document.querySelector("dialog[open].context").dispatchEvent(new Event("cancel", { cancelable: true, bubbles: false }))
    }))
    assert.deepEqual(ghost, [true, false, "none"])
    await p.waitForTimeout(600)
    assert.equal(await p.locator(".leaving").count(), 0)
    // A scrolled window does not jump to its top while it goes away.
    await p.getByLabel("Меню").click()
    await click(p, "Настройки")
    await click(p, "Конфиденциальность")
    await p.waitForTimeout(300)
    const kept = await p.evaluate(() => new Promise((done) => {
      document.querySelector(".settings .sheet-body").scrollTop = 200
      new MutationObserver((_, o) => {
        const g = document.querySelector(".leaving.settings .sheet-body")
        if (g) o.disconnect(), done(g.scrollTop)
      }).observe(document.body, { childList: true })
      document.querySelector("dialog.settings").dispatchEvent(new Event("cancel", { cancelable: true }))
    }))
    assert.equal(kept, 200)
    // And no window moves to another place when it is closed.
    await p.waitForTimeout(400)
    await p.getByLabel("Открыть профиль").click()
    await p.waitForTimeout(400)
    const [stood, left] = await p.evaluate(() => new Promise((done) => {
      const box = document.querySelector("dialog.profile")
      const place = (e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]
      const was = place(box)
      new MutationObserver((_, o) => {
        const g = document.querySelector(".leaving.profile")
        if (g) o.disconnect(), done([was, place(g)])
      }).observe(document.body, { childList: true })
      box.dispatchEvent(new Event("cancel", { cancelable: true }))
    }))
    assert.deepEqual(left, stood)
    // A new message moves in, the older ones stay as they are.
    await p.waitForTimeout(400)
    await p.locator(".jump").click()
    await bubble(p, 9).waitFor()
    await p.waitForTimeout(400)
    await p.evaluate(() => (chats[1].push({ ...blank, id: 90, text: "Новое" }), bump()))
    await p.locator(".entry.fresh", { has: bubble(p, 90) }).waitFor()
    assert.equal(await p.locator(".entry.fresh").count(), 1)
    await p.waitForTimeout(900)
    assert.deepEqual((await running()).filter((n) => !/typing|spin/.test(n)), [])
  },
  async "what opens goes back the way it came"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      // The size and the corner a window begins with, and the ones it ends with.
      window.ways = {}
      document.addEventListener("animationstart", ({ target, animationName, pseudoElement }) => {
        if (!window.ways || pseudoElement || !target.matches("dialog, .emoji-panel")) return
        const move = target.getAnimations().find((a) => a.animationName === animationName)
        const gone = target.matches(".leaving"), end = move.effect.getComputedTiming().endTime
        const at = (t) => ((move.currentTime = t), getComputedStyle(target).transform.match(/[\d.-]+/g)?.map((n) => Math.round(n * 100) / 100).join())
        move.pause()
        window.ways[gone ? "out" : "in"] = [at(gone ? end - 0.01 : 0), getComputedStyle(target).transformOrigin]
        if (gone) window.ways.inside = target.getAnimations({ subtree: true }).filter((a) => a.effect.target !== target && a.timeline === document.timeline && a.playState === "running" && Number.isFinite(a.effect.getComputedTiming().endTime)).map((a) => a.animationName)
        move.currentTime = 0
        move.play()
      })
    })
    const gone = () => p.waitForFunction(() => window.ways.out && !document.querySelector(".leaving"))
    const menu = p.locator('aside > header [aria-label="Меню"]')
    for (const [what, open] of [
      ["the main menu", () => menu.click()],
      ["the menu of a chat", () => p.getByLabel("Действия с чатом").click()],
      ["the menu of a message", () => bubble(p, 1).click({ button: "right", position: { x: 14, y: 12 } })],
      ["a profile", () => p.getByLabel("Открыть профиль").click()],
      ["emoji", () => p.getByRole("button", { name: "Эмодзи и стикеры" }).click()],
    ]) {
      await p.evaluate(() => (window.ways = {}))
      await open()
      await p.waitForFunction(() => window.ways.in)
      await p.waitForTimeout(650)
      await p.keyboard.press("Escape")
      await gone()
      const ways = await p.evaluate(() => window.ways)
      assert.ok(ways.in[0], what)
      assert.deepEqual(ways.out, ways.in, what)
      // Nothing inside appears once more while the window goes away.
      assert.deepEqual(ways.inside.filter((n) => n !== "lift-row"), [], what)
    }
    // Closed half way it goes back from where it is, opened again it comes from there.
    const rows = () => p.locator(".drawer nav > *").evaluateAll((all) => all.map((e) => +Number(getComputedStyle(e).opacity).toFixed(2)))
    const stop = (sel, t) => p.evaluate(([sel, t]) => new Promise((done) => {
      const go = () => {
        const el = document.querySelector(sel)
        if (!el?.getAnimations().length) return requestAnimationFrame(go)
        for (const a of el.getAnimations({ subtree: true })) if (a.timeline === document.timeline) a.pause(), (a.currentTime = t)
        done([getComputedStyle(el).transform, ...[...el.querySelectorAll("nav > *")].map((e) => +Number(getComputedStyle(e).opacity).toFixed(2))])
      }
      go()
    }), [sel, t])
    await p.evaluate(() => (window.ways = null))
    await menu.click()
    const half = await stop(".drawer[open]", 120)
    assert.ok(half[1] > half[5], half.join())
    await p.keyboard.press("Escape")
    assert.deepEqual(await stop(".drawer.leaving", 0), half)
    // The last row leaves first.
    const going = await stop(".drawer.leaving", 90)
    assert.ok(going[1] === half[1] && going.at(-1) <= half.at(-1), going.join())
    await menu.click()
    assert.deepEqual(await stop(".drawer[open]", 0), going)
    assert.equal(await p.locator(".drawer").count(), 1)
    await p.evaluate(() => document.getAnimations().forEach((a) => a.playState === "paused" && a.play()))
    await p.waitForTimeout(800)
    assert.deepEqual(await rows(), Array(10).fill(1))
    await p.keyboard.press("Escape")
    await p.locator(".drawer").waitFor({ state: "detached" })
  },
  async "a menu comes line by line from its corner and goes back the same way"(p) {
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    // How much of each line is seen at that moment, from the top to the bottom.
    const at = (sel, t) => p.evaluate(([sel, t]) => new Promise((done) => {
      const go = () => {
        const el = document.querySelector(sel)
        if (!el?.getAnimations().length) return requestAnimationFrame(go)
        for (const a of el.getAnimations({ subtree: true })) if (a.timeline === document.timeline) a.pause(), (a.currentTime = t)
        done([...el.querySelectorAll("[data-line]")].map((e) => +Number(getComputedStyle(e).opacity).toFixed(2)))
      }
      go()
    }), [sel, t])
    const on = () => p.evaluate(() => document.getAnimations().forEach((a) => a.playState === "paused" && a.play()))
    const falls = (list) => list.every((v, i) => !i || v <= list[i - 1]) && list[0] > list.at(-1)
    for (const [what, open, up] of [
      ["the menu of a chat", () => p.getByLabel("Действия с чатом").click(), false],
      ["the menu of a message", () => bubble(p, 9).click({ button: "right", position: { x: 14, y: 12 } }), true],
      ["emoji", () => p.getByRole("button", { name: "Эмодзи и стикеры" }).click(), true],
    ]) {
      const sel = what === "emoji" ? ".emoji-panel" : ".context"
      await open()
      const come = await at(sel + ":not(.leaving)", 110)
      assert.ok(come.length > 1 && falls(up ? come.toReversed() : come), what + come)
      await on()
      await p.waitForTimeout(1100)
      assert.equal(await p.locator("[data-coming]").count(), 0)
      await p.keyboard.press("Escape")
      const go = await at(sel + ".leaving", 90)
      assert.ok(falls(up ? go.toReversed() : go), what + go)
      await on()
      await p.locator(".leaving").waitFor({ state: "detached" })
    }
  },
  async "the window of reactions grows around its line"(p) {
    await p.evaluate(() => {
      window.moods = [{ name: "Смех", file: 930, emojis: ["😂", "🤣"] }, { name: "Любовь", file: 931, emojis: ["❤", "🥰"] }]
      window.packs = 4
      window.reactions = { any: true, list: "👍 ❤️ 🔥 😂 😮 😢 👎 🎉 🤔 🤯 😱 🤬 🥰 👏 🤩 🙏 👌 🕊 🤡 🥱 🥴 😍 🐳 💯 🤣 ⚡️ 🍌 🏆 💔".split(" ").map((emoji) => ({ emoji, custom: null })) }
      document.documentElement.removeAttribute("data-still")
    })
    // The pictures of the moods were drawn before anybody asked for them.
    await p.waitForTimeout(2500)
    const film = () => p.evaluate(() => new Promise((done) => {
      const all = [], start = performance.now(), menu = document.querySelector(".context")
      const go = () => {
        const line = menu.querySelector(".reactions-line button").getBoundingClientRect(), box = menu.getBoundingClientRect()
        all.push({ x: line.x, y: line.y, top: box.top, bottom: box.bottom, right: box.right, moods: menu.querySelectorAll(".moods img").length, blank: menu.querySelectorAll(".moods i").length })
        if (performance.now() - start < 700) requestAnimationFrame(go)
        else done(all)
      }
      menu.querySelector(".reactions-more").click()
      go()
    }))
    const { height, width } = p.viewportSize()
    for (const [x, y] of [[420, 160], [420, 470], [420, 690]]) {
      await p.evaluate(([clientX, clientY]) => document.querySelector("#timeline .bubble").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY, button: 2 })), [x, y])
      await p.locator(".context[open] .reactions-more").waitFor()
      await p.waitForTimeout(700)
      await p.locator(".reactions-more").hover()
      await p.waitForTimeout(200)
      const seen = await film(), last = seen.at(-1)
      for (const f of seen) {
        assert.ok(Math.abs(f.x - seen[0].x) < 1, y + JSON.stringify([f, seen[0]]))
        // Only at the very edge the line makes place for a few more lines under it.
        if (y < 690) assert.ok(Math.abs(f.y - seen[0].y) < 1, y + JSON.stringify([f, seen[0]]))
        assert.ok(f.top >= 30 && f.bottom <= height && f.right <= width, JSON.stringify(f))
      }
      assert.ok(last.bottom - last.top > 300 && last.moods === 2, JSON.stringify(last))
      assert.deepEqual([seen[2].moods, seen[2].blank], [2, 0])
      // The whole list comes when nothing moves any more, and the window does not notice it.
      const size = () => p.evaluate(() => { const r = document.querySelector(".context").getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join() })
      const was = await size()
      await p.waitForFunction(() => document.querySelector(".reactions-grid").dataset.whole)
      await p.waitForTimeout(100)
      assert.equal(await size(), was)
      await p.keyboard.press("Escape")
      await p.locator(".context").waitFor({ state: "detached" })
    }
  },
  async "incoming call: answer, refuse, end"(p) {
    const call = (state, more = {}) => p.evaluate((c) => ((window.state.call = c), bump()), { id: 5, user: 1, title: "Анна", avatar: 0, out: false, video: false, state, reason: "", emojis: [], ...more })
    await call("incoming")
    await p.getByRole("dialog", { name: "Звонок: Анна" }).waitFor()
    assert.equal((await invoked(p, "summon")).length, 1)
    await click(p, "Ответить")
    assert.deepEqual((await last(p)).action, { kind: "accept", call: 5 })
    await click(p, "Отклонить")
    assert.deepEqual((await last(p)).action, { kind: "end", call: 5, duration: 0, video: false, lost: false })
    await call("ended", { reason: "missed" })
    await p.getByText("Не отвечает").waitFor()
    await p.waitForFunction(() => window.calls.at(-1).action?.kind === "clear")
  },
  async "a large call folds by a press beside it, the small one stays"(p) {
    await p.evaluate(() => ((window.state.call = { id: 5, user: 1, title: "Анна", avatar: 0, out: false, video: false, state: "incoming", reason: "", emojis: [] }), bump()))
    const call = p.getByRole("dialog", { name: "Звонок: Анна" })
    await call.waitFor()
    const folded = () => call.evaluate((e) => e.classList.contains("folded"))
    // A press inside of it is its own.
    await call.locator("h2").click()
    assert.equal(await folded(), false)
    await p.locator(".chat-head").click({ position: { x: 300, y: 20 } })
    assert.equal(await folded(), true)
    // Beside the small one: an empty place of the list, the chat, the title.
    for (const [x, y] of [[180, 600], [420, 300], [620, 8]]) await p.mouse.click(x, y)
    assert.equal(await call.count(), 1)
    assert.equal(await folded(), true)
    assert.equal((await p.evaluate(() => window.calls.filter((c) => c.action?.kind === "end"))).length, 0)
    await call.getByRole("button", { name: "Развернуть" }).click()
    assert.equal(await folded(), false)
  },
  async "Escape in the search of the chats leaves the open chat"(p) {
    const field = p.getByLabel("Поиск по чатам")
    await field.fill("а")
    await field.press("Escape")
    assert.equal(await field.inputValue(), "")
    assert.equal(await p.locator("#timeline").count(), 1)
  },
  async "search from the chat list and Escape order"(p) {
    await p.getByLabel("Поиск по чатам").fill("горы")
    await p.getByText("Искать «горы» в сообщениях").click()
    await sheet(p).locator(".hit").waitFor()
    // The first Escape clears the field, the second closes the window.
    await p.keyboard.press("Escape")
    await p.keyboard.press("Escape")
    await p.locator("dialog").waitFor({ state: "detached" })
    await p.getByLabel("Поиск по чатам").fill("")
    await composer(p).click()
    await p.keyboard.press("Escape")
    await p.getByText("Выберите, кому хотели бы написать").waitFor()
  },
  async "narrow window"(p) {
    await p.setViewportSize({ width: 380, height: 560 })
    await right(p, bubble(p, 1), { x: 14, y: 12 })
    const fits = () => sheet(p).evaluate((d) => {
      const r = d.getBoundingClientRect()
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    })
    assert.equal(await fits(), true)
    await p.keyboard.press("Escape")
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 380), true)
    await click(p, "Эмодзи и стикеры")
    await p.locator(".emoji-panel").waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/narrow.png" })
  },
}
const list = () => [
  message(1, text, rich()),
  message(2, "🙂", [e(0, 2, "CustomEmoji", { custom_emoji_id: id })], { attachment: file("tgs", "x", { key: "good" }) }),
  message(3, "Фото · Подпись", [e(0, 7, "Italic")], { plain: false, caption: "Подпись" }),
  message(4, "Фото", [], { plain: false, caption: "", attachment: file("photo", "photo1.jpg", { width: 1280, height: 860, mini: mini.photo1 }) }),
  message(5, "Голосовое сообщение", [], { out: false, plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, waveform: wave }) }),
  message(6, "Файл", [], { out: false, plain: false, caption: "", attachment: file("file", "photo1.jpg", { name: "Договор.pdf", size: 2412345 }) }),
  message(7, "Встретимся в восемь", [], { out: false, edited: true }),
  message(8, "Голосовое сообщение", [], { out: false, deleted: 1766000000, plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, waveform: wave }) }),
  message(9, "Голосовое сообщение", [], { out: false, deleted: 1766000000, plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, ready: false, lost: true }) }),
]
// The window in the corner of the screen.
async function notices() {
  const { browser, page: p, errors } = await start(list(), { viewport: { width: 372, height: 400 } }, "#popups")
  try {
    const come = (...news) => p.evaluate((news) => ((window.news = news), window.dispatchEvent(new Event("popups"))), news)
    const one = (id, more) => ({ id: "0:" + id, account: 0, chat: 1, title: "Анна", avatar: 501, sender: "", text: "Ты где?", ...more })
    const height = async () => (await invoked(p, "place_popups")).at(-1).height
    const cards = p.locator(".popup")
    // Nothing yet: no frame of the main window, and the window stays hidden.
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "place_popups"))
    assert.deepEqual([await height(), await p.locator(".frame").count()], [0, 0])
    await come(one(11))
    await cards.first().waitFor()
    assert.ok((await height()) > 80)
    assert.equal((await invoked(p, "chime")).length, 1)
    assert.match(await cards.first().innerText(), /Анна[^]*Ты где\?/)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/popup.png" })
    // A group tells who writes, a third one brings the button for all.
    await come(one(12, { chat: 2, title: "Поход", sender: "Иван" }), one(13, { chat: 3, title: "Новости", avatar: 0, text: "я".repeat(240) }))
    await cards.nth(2).waitFor()
    assert.match(await cards.nth(1).innerText(), /Поход[^]*Иван: Ты где/)
    assert.ok((await cards.nth(2).boundingBox()).height < 90)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/popups.png" })
    // What was read elsewhere goes away by itself.
    await come({ gone: ["0:12"] })
    await p.waitForFunction(() => document.querySelectorAll(".popup").length === 2)
    // A press opens the chat in the program.
    await cards.first().locator(".popup-main").click()
    await p.waitForFunction(() => document.querySelectorAll(".popup").length === 1)
    assert.equal((await invoked(p, "front")).length, 1)
    assert.deepEqual((await invoked(p, "messaging")).at(-1).command, { kind: "open", chat: 1 })
    await cards.first().hover()
    await cards.first().getByLabel("Скрыть").click()
    await p.waitForFunction(() => window.invoked.filter(([c]) => c === "place_popups").at(-1)[1].height === 0)
    // Nobody is at the computer: it waits. Somebody is: it goes after six seconds.
    await p.mouse.move(0, 399)
    await p.evaluate(() => (window.away = 60))
    await come(one(14))
    await p.waitForTimeout(7000)
    assert.equal(await cards.count(), 1)
    await p.evaluate(() => (window.away = 0))
    await p.waitForFunction(() => !document.querySelector(".popup"), null, { timeout: 9000 })
    // Under the mouse it stays, also when another one comes meanwhile.
    await come(one(16))
    await cards.first().hover()
    await come(one(17))
    await cards.nth(1).waitFor()
    await p.waitForTimeout(7000)
    assert.equal(await cards.count(), 2)
    await p.mouse.move(0, 399)
    await p.waitForFunction(() => !document.querySelector(".popup"), null, { timeout: 9000 })
    // Without details nothing of the message is seen.
    await p.evaluate(() => localStorage.setItem("potsangram.settings", JSON.stringify({ animations: false, alertShow: "none", alertSound: false })))
    await p.reload()
    await come(one(15))
    await cards.first().waitFor()
    assert.doesNotMatch(await cards.first().innerText(), /Анна|Ты где/)
    assert.equal(await cards.first().locator(".avatar").count(), 0)
    assert.equal((await invoked(p, "chime")).length, 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
async function viewer() {
  const rows = list()
  rows.push(message(10, "Видео", [], { plain: false, caption: "Ролик", attachment: file("video", "video.webm", { width: 480, height: 300, duration: 4 }) }))
  const { browser, page: p, errors } = await start(rows, { viewport: { width: 1000, height: 700 } }, "#view=" + "0".repeat(32) + "&account=0")
  const settled = () => p.waitForTimeout(260)
  try {
    // A face opens with what is seen already, however long Telegram thinks about the photos.
    {
      const key = "5".repeat(32)
      await p.evaluate((key) => {
        const { invoke } = window.__TAURI_INTERNALS__
        window.held = []
        window.__TAURI_INTERNALS__.invoke = (cmd, o, ...rest) => {
          const kind = cmd === "inspect" && o.request.kind
          if (kind === "photos" || (kind === "fetch" && window.held)) return new Promise((ok) => window.held.push([kind, ok, () => invoke(cmd, o, ...rest)]))
          return invoke(cmd, o, ...rest)
        }
        const c = document.createElement("canvas")
        c.width = c.height = 160
        c.getContext("2d").fillRect(0, 0, 160, 160)
        window.album = { chat: 0, person: 7, shots: [{ file: { key, kind: "photo", width: 640, height: 640 }, title: "Аня", date: 0, face: c.toDataURL() }] }
        window.dispatchEvent(new CustomEvent("view", { detail: key }))
      }, key)
      const face = p.locator(".stage > img")
      await face.waitFor()
      const width = () => face.evaluate((e) => e.offsetWidth)
      assert.ok((await width()) > 400, "small")
      assert.equal(await p.locator(".viewer-wait").count(), 0)
      assert.ok((await invoked(p, "picture_shown")).some((a) => a.key === key))
      await face.evaluate((e) => (e.same = true))
      const [kind] = await p.evaluate(() => { const [kind, ok, real] = window.held.shift(); real().then((l) => ok(l.map((f) => ({ ...f, ready: false, width: 640, height: 640 })))); return [kind] })
      assert.equal(kind, "photos")
      await p.locator(".strip button").nth(2).waitFor()
      assert.match(await p.locator(".viewer-who b").innerText(), /1 из 3/)
      // Not loaded yet: still the same picture in the same place, no ring over it.
      assert.deepEqual([await face.evaluate((e) => [e.same, e.src.startsWith("data:")]), await p.locator(".viewer-wait").count()], [[true, true], 0])
      await p.evaluate(() => { const list = window.held; window.held = null; for (const [, ok] of list) ok(null) })
      await p.waitForFunction(() => !document.querySelector(".stage > img").src.startsWith("data:"))
      assert.equal(await face.evaluate((e) => e.same), true)
      await p.keyboard.press("ArrowRight")
      await p.waitForFunction(() => document.querySelector(".viewer-who b").innerText.includes("2 из 3"))
      await p.keyboard.press("ArrowLeft")
      await p.waitForFunction(() => document.querySelector(".viewer-who b").innerText.includes("1 из 3"))
    }
    // What the main window leaves for this one: the photo that was pressed and its chat.
    const show = (id, chat, more = {}) =>
      p.evaluate(([id, chat, more]) => {
        window.invoked.length = 0
        const file = { ...window.shots[(id - 201) % 2], ready: true, key: String(id - 201).padStart(32, "0") + window.shots[(id - 201) % 2].key.slice(32), ...more.file }
        window.album = { chat, shots: more.shots ?? [{ id, file, title: "Лесная тропа", date: Math.floor(Date.now() / 1000) - 7200, caption: more.caption ?? null }] }
        window.dispatchEvent(new CustomEvent("view", { detail: file.key }))
      }, [id, chat, more])
    // A second album can be handed to the viewer during the closing fade.
    await show(237, 5)
    await p.locator(".stage img").waitFor()
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      document.querySelector(".viewer-close").click()
      window.dispatchEvent(new CustomEvent("view", { detail: window.album.shots[0].file.key }))
    })
    await settled()
    assert.equal((await invoked(p, "close_viewer")).length, 0)
    await p.locator(".viewer-close").click()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "close_viewer"))
    await p.evaluate(() => document.documentElement.setAttribute("data-still", ""))
    // A failed handover must not leave the old protected photo in view.
    await show(239, 5, { file: { locked: true } })
    await p.locator(".stage img").waitFor()
    assert.ok(await p.getByLabel("Сохранить как", { exact: true }).isDisabled())
    assert.ok(await p.getByLabel("Рисовать", { exact: true }).isDisabled())
    await p.keyboard.press("Control+s")
    assert.equal((await invoked(p,"save_attachment")).length, 0)
    await p.locator(".stage img").click({button:"right"})
    await p.locator("dialog.context").waitFor()
    for (const name of ["Копировать","Сохранить как…","Переслать"]) assert.ok(!(await p.locator("dialog.context .row").allInnerTexts()).includes(name))
    await p.keyboard.press("Escape")
    await p.evaluate(() => {
      delete window.album
      window.dispatchEvent(new CustomEvent("view", { detail: "7".repeat(32) }))
    })
    await p.locator(".viewer-wait").waitFor()
    // It says so and does not pretend to be loading.
    assert.match(await p.locator(".viewer-wait [role=alert]").innerText(), /^Не удалось открыть/)
    // A photo that is not here yet: it is loaded, and after a failure it can be asked for again.
    await p.evaluate(() => {
      const { invoke } = window.__TAURI_INTERNALS__
      window.broken = true
      window.__TAURI_INTERNALS__.invoke = (cmd, o, ...rest) => {
        if (cmd !== "inspect" || o.request.kind !== "fetch" || !window.broken) return invoke(cmd, o, ...rest)
        return Promise.reject("failed")
      }
    })
    await show(239, 5, { file: { ready: false } })
    await p.locator(".viewer-wait [role=alert]", { hasText: "Не удалось загрузить" }).waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/viewer-failed.png" })
    await p.getByRole("button", { name: "Повторить" }).click()
    await p.waitForTimeout(120)
    assert.equal(await p.getByRole("button", { name: "Повторить" }).count(), 1)
    await p.evaluate(() => (window.broken = false))
    await p.getByRole("button", { name: "Повторить" }).click()
    await p.locator(".stage img").waitFor()
    assert.equal(await p.locator(".viewer-wait").count(), 0)
    assert.equal((await invoked(p, "close_viewer")).length, 0)
    const which = () => p.locator(".viewer-who b").innerText()
    const is = (text) => p.waitForFunction((t) => document.querySelector(".viewer-who b")?.innerText === t, text).catch(async () => { throw Error(text + " but " + (await which())) })
    await show(239, 5, { caption: "первый снег в этом году" })
    await p.locator(".stage img").waitFor()
    await is("Фото 39 из 39")
    assert.match(await p.locator(".viewer-who small").innerText(), /^Лесная тропа • (сегодня|вчера) в \d\d:\d\d$/)
    assert.equal(await p.locator(".viewer footer > p").innerText(), "первый снег в этом году")
    assert.deepEqual(await p.locator(".viewer-tools button").evaluateAll((l) => l.map((b) => b.ariaLabel)), ["Рисовать", "Сохранить как", "Повернуть", "Ещё", "Обычный размер"])
    await settled()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/viewer.png" })
    // The arrows and the wheel lead through the whole chat, page after page.
    await p.keyboard.press("ArrowLeft")
    await is("Фото 38 из 39")
    await p.keyboard.press("ArrowRight")
    await is("Фото 39 из 39")
    await p.mouse.move(500, 300)
    for (let i = 38; i >= 1; i--) {
      await p.mouse.wheel(0, -120)
      await is(`Фото ${i} из 39`)
    }
    await p.mouse.wheel(0, -120)
    await settled()
    assert.equal(await which(), "Фото 1 из 39")
    assert.equal(await p.locator(".strip").count(), 0)
    // The photos of a person are in a line below: the wheel and a press go along it.
    const faces = await p.evaluate(() => Array.from({ length: 4 }, (_, i) => {
      const f = window.shots[i % 2]
      const key = String(i).padStart(32, "f") + f.key.slice(32)
      return { file: { ...f, ready: true, key }, thumb: key, title: "Анна", date: i ? 1700000000 - i * 1e6 : 0, caption: i ? null : "Эту аватарку поставили вы" }
    }))
    await show(201, 0, { shots: faces, file: { key: faces[0].file.key } })
    await is("Фото 1 из 4")
    const strip = p.locator(".strip button")
    const lit = () => strip.evaluateAll((l) => l.findIndex((b) => b.ariaCurrent))
    assert.deepEqual([await strip.count(), await lit()], [4, 0])
    await p.getByText("Эту аватарку поставили вы").waitFor()
    await p.mouse.wheel(0, 120)
    await is("Фото 2 из 4")
    assert.equal(await lit(), 1)
    await strip.nth(3).click()
    await is("Фото 4 из 4")
    assert.equal(await lit(), 3)
    await settled()
    // From the middle to the newer ones too.
    await show(215, 5)
    await is("Фото 15 из 39")
    for (let i = 16; i <= 39; i++) {
      await p.mouse.wheel(0, 120)
      await is(`Фото ${i} из 39`)
    }
    // With Ctrl the wheel enlarges and does not turn the pages.
    const wide = () => p.locator(".stage img").evaluate((e) => e.getBoundingClientRect().width)
    const usual = await wide()
    await p.keyboard.down("Control")
    for (let i = 0; i < 4; i++) await p.mouse.wheel(0, -120)
    await p.keyboard.up("Control")
    await settled()
    assert.ok((await wide()) > usual * 1.8)
    assert.equal(await which(), "Фото 39 из 39")
    await p.keyboard.press("Control+0")
    await settled()
    assert.ok(Math.abs((await wide()) - usual) < 2)
    // A quarter to the left, the picture still fits above the panel.
    await p.getByLabel("Повернуть").click()
    await settled()
    const box = await p.locator(".stage img").boundingBox()
    assert.ok(box.height > box.width && box.y >= 0 && box.y + box.height <= 636, JSON.stringify(box))
    // The dots: back to the message.
    await p.getByLabel("Ещё").click()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/viewer-menu.png" })
    await pick(p, "Показать в чате")
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "jump" && c.chat === 5 && c.id === 239))
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "close_viewer"))
    // Around the picture the window is half transparent, it has one cross and no title.
    await show(239, 5)
    const alpha = () => p.locator(".viewer").evaluate((e) => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor, getComputedStyle(e).backgroundColor])
    assert.deepEqual(await alpha(), ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "rgba(6, 8, 11, 0.68)"])
    assert.equal(await p.getByLabel("Закрыть").count(), 1)
    assert.equal(await p.getByText("Просмотр").count(), 0)
    // The whole screen is the first choice, and one press of the button at the bottom right
    // makes the window small. That is kept for the next photo, and so is the way back.
    await p.locator(".viewer[data-full]").waitFor()
    const corner = await p.getByLabel("Обычный размер").boundingBox()
    assert.ok(corner.x > 930 && corner.y > 630)
    const again = async () => {
      const before = (await invoked(p, "close_viewer")).length
      await p.keyboard.press("Escape")
      await p.waitForFunction((n) => window.invoked.filter(([c]) => c === "close_viewer").length > n, before)
      await p.waitForTimeout(200)
      await show(239, 5)
    }
    for (const [button, full] of [["Обычный размер", false], ["На весь экран", true]]) {
      await p.getByLabel(button).click()
      const is = full ? "[data-full]" : ":not([data-full])"
      await p.locator(".viewer" + is).waitFor()
      assert.equal((await invoked(p, "expand_viewer")).at(-1).full, full)
      assert.equal(await p.evaluate(() => localStorage.getItem("potsangram.viewer")), full ? "full" : "small")
      await again()
      await p.locator(".viewer:not(.leaving-view)" + is).waitFor()
    }
    // What the program says about the window goes before what was chosen.
    await p.evaluate(() => (window.full = false))
    await again()
    await p.locator(".viewer:not(.leaving-view):not([data-full])").waitFor()
    await p.evaluate(() => delete window.full)
    await again()
    await p.locator(".viewer:not(.leaving-view)[data-full]").waitFor()
    // A long caption: the wheel scrolls it and not the photos, and it never lies on the picture.
    const long = Array.from({ length: 14 }, (_, i) => "Строка " + i).join("\n")
    for (const full of [true, false]) {
      await show(239, 5, { caption: long })
      const text = p.locator(".viewer footer > p")
      await p.waitForFunction(() => document.querySelector(".viewer footer > p")?.innerText.includes("Строка 13"))
      await settled()
      const [line, photo] = [await text.boundingBox(), await p.locator(".stage img").boundingBox()]
      assert.ok(photo.y + photo.height <= line.y + 1, JSON.stringify([full, photo, line]))
      await p.mouse.move(line.x + 40, line.y + 20)
      await p.mouse.wheel(0, 90)
      await p.waitForFunction(() => document.querySelector(".viewer footer > p").scrollTop > 40)
      assert.match(await which(), /^Фото 39/)
      if (full) {
        await p.getByLabel("Обычный размер").click()
        await p.locator(".viewer:not([data-full])").waitFor()
        assert.equal(await p.evaluate(() => localStorage.getItem("potsangram.viewer")), "small")
      }
    }
    await show(239, 5)
    // The edges turn the pages all the way up and down, their arrow has no ground of its own
    // until the mouse comes, and one press too many at the end does not close the window.
    const [left, right] = ["Предыдущее", "Следующее"].map((name) => p.getByLabel(name))
    const ground = (edge) => edge.locator("i").evaluate((e) => Number(getComputedStyle(e, "::before").opacity))
    await p.mouse.move(500, 300)
    await settled()
    const edge = await left.boundingBox()
    assert.ok(edge.x === 0 && edge.y === 0 && edge.width > 60 && edge.y + edge.height > 600, JSON.stringify(edge))
    assert.equal(await ground(left), 0)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/viewer-calm.png" })
    const glow = left.evaluate(async (e) => {
      document.documentElement.removeAttribute("data-still")
      // By the event and not by the frames: a busy machine draws too few of them.
      const glow = e.querySelector("i")
      const ran = new Promise((ok) => {
        glow.addEventListener("transitionrun", (x) => x.pseudoElement === "::before" && ok(x.elapsedTime))
        setTimeout(ok, 5000, "no transition")
      })
      return [await ran, await new Promise((ok) => setTimeout(() => ok(Number(getComputedStyle(glow, "::before").opacity)), 600))]
    })
    await p.waitForTimeout(100)
    await p.mouse.move(30, 60)
    const seen = await glow
    await p.evaluate(() => document.documentElement.setAttribute("data-still", ""))
    assert.deepEqual(seen, [0, 1], "it comes at once")
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/viewer-edge.png" })
    await p.mouse.click(30, 60)
    await is("Фото 38 из 39")
    await p.mouse.click(12, 590)
    await is("Фото 37 из 39")
    for (const n of [38, 39]) {
      await p.mouse.click(985, 200)
      await is(`Фото ${n} из 39`)
    }
    await p.mouse.click(985, 200)
    await p.waitForTimeout(250)
    assert.equal((await invoked(p, "close_viewer")).length, 0)
    // Only the button of its own makes the picture larger or smaller.
    const size = await wide()
    await p.mouse.dblclick(500, 300)
    await settled()
    assert.ok(Math.abs((await wide()) - size) < 1)
    assert.equal(await p.locator(".viewer:not(.leaving-view)").count(), 1)
    // The window is pulled by the place around the picture.
    await p.mouse.move(40, 150)
    await p.mouse.down()
    await p.mouse.move(70, 180, { steps: 3 })
    assert.equal((await invoked(p, "drag_viewer")).length, 1)
    await p.mouse.up()
    await settled()
    assert.equal(await which(), "Фото 39 из 39")
    // A press on the empty place, beside the picture or at the top, closes it.
    const photo = await p.locator(".stage img").boundingBox()
    for (const at of [[photo.x - 6, 560], [500, 8], [photo.x + photo.width + 6, 120], [970, 180]]) {
      await p.waitForTimeout(200)
      // Alone: with neighbours the same place turns the pages.
      await show(239, 0)
      await p.locator(".viewer:not(.leaving-view)").waitFor()
      await p.mouse.click(...at)
      await p.waitForFunction(() => window.invoked.some(([c]) => c === "close_viewer"))
    }
    // The open chat: a video, and what was deleted. It comes slowly, and the pause that was
    // pressed meanwhile is not lost.
    let come
    const held = new Promise((ok) => (come = ok))
    const slow = async (r) => (await held, r.fallback())
    await p.route(/video\.webm|localhost.*/, slow)
    await p.evaluate((key) => {
      const m = window.chats[1].find((m) => m.attachment?.key === key)
      window.album = { chat: 1, shots: [{ id: m.id, file: m.attachment, title: "Тест", date: m.date }] }
      window.dispatchEvent(new CustomEvent("view", { detail: key }))
    }, rows.at(-1).attachment.key)
    await p.locator(".stage video").waitFor()
    await p.mouse.move(500, 300)
    await p.locator(".controls").getByLabel("Пауза").click()
    await p.locator(".controls").getByLabel("Смотреть").waitFor()
    come()
    await p.waitForFunction(() => document.querySelector(".stage video").readyState > 2)
    await p.waitForTimeout(300)
    assert.deepEqual(await p.evaluate(() => { const v = document.querySelector(".stage video"); return [v.paused, v.currentTime] }), [true, 0])
    await p.locator(".controls").getByLabel("Смотреть").click()
    await p.unroute(/video\.webm|localhost.*/, slow)
    await p.waitForFunction(() => document.querySelector(".stage video").currentTime > 0.2)
    // The panel of the video: it rests with the mouse and comes back with it.
    const panel = (v) => p.waitForFunction((v) => getComputedStyle(document.querySelector(".controls")).opacity === v, v)
    await p.evaluate(() => (document.querySelector(".stage video").loop = true))
    await p.mouse.move(500, 300)
    await panel("0")
    await p.mouse.move(510, 320)
    await panel("1")
    const now = () => p.evaluate(() => { const v = document.querySelector(".stage video"); return [v.volume, v.muted, v.playbackRate, v.paused] })
    await p.getByLabel("Громкость").fill("0.4")
    await p.getByLabel("Выключить звук").click()
    assert.deepEqual((await now()).slice(0, 2), [0.4, true])
    await p.getByLabel("Включить звук").click()
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).volume), 0.4)
    await p.getByLabel("Скорость").click()
    await p.getByRole("menuitem", { name: "1,5×" }).or(p.locator(".sheet.context button", { hasText: "1,5" })).first().click()
    assert.equal((await now())[2], 1.5)
    // In the corner only the picture is left, with the shape of the video, and it plays on.
    await p.getByLabel("В маленьком окне").click()
    await p.locator(".viewer[data-small] .corner").waitFor()
    const asked = (await invoked(p, "dock_viewer")).at(-1).size
    assert.ok(Math.abs(asked[0] / asked[1] - 1.6) < 0.02 && asked[0] <= 400, String(asked))
    assert.equal((await now())[3], false)
    assert.equal(await p.locator(".viewer footer, .controls, .viewer-close, .side").filter({ visible: true }).count(), 0)
    await p.setViewportSize({ width: asked[0], height: asked[1] })
    await p.mouse.move(asked[0] / 2, 60)
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".corner")).opacity === "1")
    const film = await p.locator(".stage video").boundingBox()
    assert.ok(Math.abs(film.width - asked[0]) < 2 && Math.abs(film.height - asked[1]) < 2, JSON.stringify(film))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/corner.png" })
    await p.getByLabel("Вернуть большое окно").click()
    await p.setViewportSize({ width: 1000, height: 700 })
    await p.locator(".controls").waitFor()
    assert.equal((await now())[2], 1.5)
    await p.mouse.move(500, 330)
    await p.getByLabel("Пауза").click()
    assert.equal((await now())[3], true)
    await p.getByLabel("Перемотка").fill("2")
    assert.match(await p.locator(".controls label").innerText(), /00:02[^]*−00:0[12]/)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/film.png" })
    assert.equal(await p.getByLabel("Рисовать").isDisabled(), true)
    // Nothing else of this chat is known here, so there is no number.
    assert.equal((await which()).trim(), "Видео")
    await p.getByLabel("Сохранить как").click()
    assert.equal((await invoked(p, "save_attachment")).length, 1)
    const before = (await invoked(p, "close_viewer")).length
    await p.keyboard.press("Escape")
    await p.waitForFunction((n) => window.invoked.filter(([c]) => c === "close_viewer").length === n + 1, before)
    assert.deepEqual(errors.filter((x) => !x.includes("404") && !x.includes("0".repeat(32))), [])
  } finally {
    await browser.close()
  }
}
// The window is there before the first photo and stays after the last one, with nothing in it.
async function waiting() {
  const { browser, page: p, errors } = await start(list(), { viewport: { width: 1000, height: 700 } }, "#view=" + "0".repeat(32) + "&account=0")
  const drawn = () => p.locator(".viewer").count()
  const show = (n) => p.evaluate((n) => {
    const file = { ...window.shots[n], ready: true }
    window.album = { chat: 0, shots: [{ file, title: "Анна", date: 0 }] }
    window.turn = (window.turn ?? 0) + 1
    window.dispatchEvent(new CustomEvent("view", { detail: file.key }))
    return file.key
  }, n)
  try {
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "viewer_album"))
    await p.waitForTimeout(200)
    assert.equal(await drawn(), 0)
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgba(0, 0, 0, 0)")
    for (const n of [0, 1]) {
      await show(n)
      await p.locator(".stage img").waitFor()
      await p.keyboard.press("Escape")
      await p.waitForFunction(() => !document.querySelector(".viewer"))
      assert.equal(await p.evaluate(() => window.album), undefined)
      assert.equal((await invoked(p, "close_viewer")).at(-1).turn, n + 1)
    }
    // Another photo is opened while the last one goes away, before and after the program is told.
    for (const wait of [40, 130]) {
      await show(0)
      await p.locator(".stage img").waitFor()
      await p.evaluate(() => {
        const { invoke } = window.__TAURI_INTERNALS__
        window.__TAURI_INTERNALS__.invoke = (cmd, ...rest) =>
          cmd === "close_viewer" ? new Promise((ok) => setTimeout(() => ok(invoke(cmd, ...rest)), 80)) : invoke(cmd, ...rest)
      })
      await p.keyboard.press("Escape")
      await p.waitForTimeout(wait)
      await show(1)
      await p.waitForTimeout(400)
      assert.equal(await p.locator(".viewer:not(.leaving-view)").count(), 1, String(wait))
      // Alt+F4: the window is put away by the program, the page only empties.
      await p.evaluate(() => window.dispatchEvent(new Event("viewend")))
      await p.waitForFunction(() => !document.querySelector(".viewer"))
    }
    // It was asked for a photo while it was still starting.
    await p.addInitScript(() => {
      const wait = setInterval(() => {
        if (!window.shots) return
        clearInterval(wait)
        const file = { ...window.shots[0], ready: true }
        window.given = { key: file.key, turn: 5, album: { chat: 0, shots: [{ file, title: "Анна", date: 0 }] } }
      }, 0)
    })
    await p.reload()
    await p.locator(".stage img").waitFor()
    assert.equal(await p.evaluate(() => window.turn), 5)
    assert.deepEqual(errors.filter((x) => !x.includes("404") && !x.includes("0".repeat(32))), [])
  } finally {
    await browser.close()
  }
}
async function drawing() {
  const { browser, page: p, errors } = await start(list(), { viewport: { width: 1000, height: 700 } }, "#view=" + "0".repeat(32) + "&account=0")
  try {
    await p.evaluate(() => {
      const file = { ...window.shots[0], ready: true }
      window.album = { chat: 0, shots: [{ file, title: "Анна", date: 0 }] }
      window.dispatchEvent(new CustomEvent("view", { detail: file.key }))
      window.handed = []
      const channel = new BroadcastChannel("potsangram.attached")
      channel.onmessage = (e) => window.handed.push(e.data)
    })
    await p.locator(".stage img").waitFor()
    await p.getByLabel("Рисовать").click()
    const canvas = p.locator(".easel canvas")
    await p.waitForFunction(() => document.querySelector(".easel canvas").width === 1280)
    const print = () => canvas.evaluate((c) => [c.width, c.height, c.toDataURL().length + c.toDataURL().slice(-60)].join())
    const clean = await print()
    const box = await canvas.boundingBox()
    const at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
    const line = async (from, to) => {
      await p.mouse.move(...at(...from))
      await p.mouse.down()
      await p.mouse.move(...at(...to), { steps: 8 })
      await p.mouse.up()
    }
    // A red line where the mouse went, and nowhere else.
    await line([0.2, 0.2], [0.8, 0.2])
    const colour = (x, y) => canvas.evaluate((c, [x, y]) => [...c.getContext("2d").getImageData(c.width * x, c.height * y, 1, 1).data], [x, y])
    assert.deepEqual((await colour(0.5, 0.2)).slice(0, 3), [255, 59, 48])
    const drawn = await print()
    assert.notEqual(drawn, clean)
    await p.getByLabel("Стрелка").click()
    await p.getByLabel("Цвет #ffcc00").click()
    await line([0.2, 0.8], [0.6, 0.5])
    await p.getByLabel("Маркер").click()
    await line([0.1, 0.9], [0.9, 0.9])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/editor.png" })
    // Back and forward again.
    await p.keyboard.press("Control+z")
    await p.keyboard.press("Control+z")
    assert.equal(await print(), drawn)
    await p.getByLabel("Ластик").click()
    await line([0.15, 0.2], [0.85, 0.2])
    assert.notDeepEqual((await colour(0.5, 0.2)).slice(0, 3), [255, 59, 48])
    await p.getByLabel("Отменить", { exact: true }).click()
    assert.equal(await print(), drawn)
    await p.getByLabel("Повернуть").click()
    assert.match(await print(), /^\d+,1280,/)
    await p.getByLabel("Повернуть").click()
    // The frame of the crop is pulled by its corner.
    await p.getByLabel("Обрезать", { exact: true }).click()
    const corner = await p.locator('.crop-frame [data-at="se"]').boundingBox()
    await p.mouse.move(corner.x + 11, corner.y + 11)
    await p.mouse.down()
    await p.mouse.move(...at(0.5, 0.5), { steps: 6 })
    await p.mouse.up()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/crop.png" })
    await p.locator(".paints").getByText("Обрезать").click()
    const [w, h] = (await print()).split(",").map(Number)
    assert.ok(Math.abs(w - 640) < 12 && Math.abs(h - 430) < 60, [w, h].join())
    await p.getByRole("button", { name: "Сохранить", exact: true }).click()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "save_picture"))
    await p.getByRole("button", { name: "Отправить", exact: true }).click()
    await p.waitForFunction(() => window.handed.length === 1)
    const [{ chat, file }] = await p.evaluate(() => window.handed)
    assert.equal(chat, 1)
    assert.equal(file.format, "photo")
    assert.ok(file.preview.startsWith("data:image/jpeg;base64,/9j/"))
    assert.deepEqual(errors.filter((x) => !x.includes("404") && !x.includes("0".repeat(32))), [])
  } finally {
    await browser.close()
  }
}
;(async () => {
  let failed = 0
  const all = [...Object.entries(scenarios).map(([n, run]) => [n, async () => {
    const { browser, page, errors } = await start(list())
    const more = []
    // Another page with its own data.
    const open = async (messages, saved) => {
      const next = await start(messages, {}, "", saved)
      more.push(next.browser)
      return next
    }
    try {
      // Only startup gets extra time when several fresh browsers compete.
      await page.locator('[data-mid="9"]').waitFor({ timeout: 12000 })
      await page.waitForTimeout(150)
      await run(page, open)
      assert.deepEqual(errors, [])
    } catch (x) {
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/fail.png" })
      x.message += " " + errors.join()
      throw x
    } finally {
      for (const b of [browser, ...more]) await b.close()
    }
  }]), ["the notifications of the program", notices], ["photo window with all photos of the chat", viewer], ["the photo window waits beforehand", waiting], ["drawing on a photo", drawing]]
  const filters = process.argv.slice(2)
  // PART=2/3: several runs share all of them.
  const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number)
  const selected = all.filter(([name], i) => i % parts === part - 1 && (!filters.length || filters.some(f => name.includes(f))))
  if (!selected.length) throw new Error("No matching UI scenarios")
  for (const [name, run] of selected) {
    // A machine of GitHub can be slow for a moment: there everything has a second try. What
    // went wrong is told in the summary, its journal is seen only after signing in.
    for (let tries = process.env.GITHUB_ACTIONS ? 2 : 1; tries > 0; tries--)
      try {
        traces = []
        await run()
        for (const file of traces) fs.unlinkSync(file)
        console.log("ok  ", name)
        break
      } catch (x) {
        for (const file of traces) console.error("trace", path.basename(file))
        const said = (x.message ?? String(x)).slice(0, 900)
        if (process.env.GITHUB_ACTIONS) console.log(`::${tries > 1 ? "warning" : "error"} title=${name.replace(/[:,]/g, " ")}::${said.replace(/%/g, "%25").replace(/\s*\n\s*/g, "%0A")}`)
        if (tries > 1) continue
        failed++
        console.log("FAIL", name, "\n", said, process.env.STACK ? String(x.stack).split("\n").filter((l) => /tests.ui/.test(l)).slice(0, 3).join("\n") : "")
      }
  }
  process.exitCode = failed ? 1 : 0
})()
