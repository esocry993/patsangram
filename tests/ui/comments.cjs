const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")

const link = (p, id) => p.locator('.bubble[data-mid="' + id + '"] .comment-link')
const field = (p) => p.getByRole("textbox", { name: "Сообщение", exact: true })
const back = (p) => p.getByLabel("Назад в канал", { exact: true })
const recent = [
  { id: 31, title: "Аня", avatar: 501 },
  { id: 32, title: "Пётр", avatar: 502 },
  { id: 33, title: "Лиза", avatar: 0 },
]
const post = (id, text, count, extra) => message(id, text, [], {
  out: false, sender: "Дневник похода", views: 1234,
  comments: { count, recent: count ? recent : [], unread: count > 0 }, ...extra,
})
async function prepare(p, rows) {
  const root = message(100, "В субботу идём к озеру. Кто с нами?", [], {
    out: false, sender: "Дневник похода", forward: "Дневник похода",
    origin: { chat: 1, id: 12 }, from: 0,
  })
  const messages = [root, ...["Мы с вами!", "А где встречаемся?", "У вокзала в девять."].map((text, i) =>
    message(101 + i, text, [], { out: false, from: recent[i].id, sender: recent[i].title, avatar: recent[i].avatar, reply: i === 2 ? 102 : 0 }))]
  await p.evaluate(({ rows, messages }) => {
    Object.assign(dialog, { kind: "channel", channel: true, title: "Дневник похода", write: false, preview: "В субботу идём к озеру. Кто с нами?" })
    const group = Object.assign(dialogs[1], { title: "Наши встречи", kind: "group", draft: { text: "Текст в группе", entities: [], answer: 0 } })
    chats[1] = rows
    window.discussions = {}
    for (const post of [11, 12]) {
      const id = post === 12 ? 100 : 200
      discussions[post] = {
        id, post, channel: 1, count: post === 12 ? 3 : 0, roots: [id],
        dialog: { ...group, draft: undefined },
        messages: post === 12 ? messages : [{ ...messages[0], id, text: rows.find((r) => r.id === post)?.text }],
      }
    }
    bump()
  }, { rows: rows ?? [post(11, "Вчера вернулись из Карелии.", 0), post(12, root.text, 3)], messages })
  await link(p, 12).waitFor()
}
async function capture(p, name) {
  if (!process.env.SHOTS) return
  await p.waitForTimeout(350)
  await p.screenshot({ path: process.env.SHOTS + "/comments-" + name + ".png" })
}

module.exports = {
  async "comments: post and thread in dark, light and narrow layouts"(p) {
    const photo = (id, name) => post(id, "Фото", 0, {
      album: "7", plain: false, attachment: file("photo", name, { width: 900, height: 620 }),
    })
    await prepare(p, [photo(11, "photo1.jpg"), photo(14, "photo2.jpg"),
      post(12, "В субботу идём к озеру. Кто с нами?", 3)])
    assert.equal(await p.locator(".comment-link").count(), 2)
    assert.equal(await p.locator(".comment-link .avatar").count(), 3)
    assert.match(await link(p, 12).innerText(), /3 комментария$/)
    await p.getByText("Прокомментировать", { exact: true }).waitFor()
    for (const name of ["dark", "light", "380"]) {
      await p.evaluate((name) => document.documentElement.dataset.theme = name === "light" ? "light" : "dark", name)
      if (name === "380") await p.setViewportSize({ width: 380, height: 740 })
      await capture(p, name)
      assert.ok(await link(p, 12).evaluate((e) => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1))
      await link(p, 12).click()
      await p.locator('[data-mid="103"]').waitFor()
      await p.locator('[data-mid="100"]').waitFor()
      await capture(p, "thread-" + name)
      await back(p).click()
      await link(p, 12).waitFor()
    }
    await p.evaluate(() => { chats[1].at(-1).comments.count = 21; bump() })
    await p.getByText("21 комментарий", { exact: true }).waitFor()
  },
  async "comments: the time of a round video is level with its length, never on the comments"(p) {
    const round = () => file("round", "video.webm", { width: 384, height: 384, duration: 10 })
    const face = [{ emoji: "👍", count: 4, chosen: false }]
    // What is above the screen is not on the page yet.
    const reach = async (bubble) => {
      const list = await p.locator("#timeline").boundingBox()
      await p.mouse.move(list.x + list.width - 30, list.y + 200)
      for (let i = 0; i < 20 && !(await bubble.count()); i++) await p.mouse.wheel(0, -300), await p.waitForTimeout(60)
      await bubble.scrollIntoViewIfNeeded()
    }
    await prepare(p, [
      post(7, "Видеосообщение", 0, { plain: false, attachment: round(), comments: undefined }),
      post(8, "Фото", 2, { plain: false, attachment: file("photo", "photo1.jpg", { width: 1280, height: 860 }), reactions: face }),
      post(9, "🔥", 2, { reactions: face }),
      post(10, "Стикер", 2, { plain: false, attachment: file("sticker", "ava1.png", { width: 512, height: 512 }), reactions: face }),
      post(11, "Видеосообщение", 6, { plain: false, attachment: round(), reactions: face }),
      post(12, "Видеосообщение", 6, { plain: false, attachment: round() }),
    ])
    for (const id of [12, 11, 10, 9, 8]) {
      const bubble = p.locator('.bubble[data-mid="' + id + '"]')
      await reach(bubble)
      await bubble.scrollIntoViewIfNeeded()
      const found = await bubble.evaluate((b) => {
        const box = (e) => e?.getBoundingClientRect()
        const meta = box(b.querySelector(".meta")), rows = [...b.querySelectorAll(":scope > :is(.reaction-row, .comment-link)")]
        const clear = rows.filter((r) => !r.contains(b.querySelector(".meta"))).every((r) => meta.bottom <= box(r).top + 0.5)
        const round = box(b.querySelector(".round-video")), length = box(b.querySelector(".round-video .length"))
        const level = !round || (Math.abs(meta.bottom - length.bottom) <= 1 && Math.abs(meta.top - length.top) <= 1.5 && meta.left > length.right && meta.bottom <= round.bottom)
        return [clear, rows.length, level, Math.abs(box(b.querySelector(".held") ?? b).right - meta.right) < 12]
      })
      assert.deepEqual(found, [true, id === 12 ? 1 : 2, true, true], String(id))
    }
    // Alone it stays at the corner of the circle, as before.
    const alone = p.locator('.bubble[data-mid="7"]')
    await reach(alone)
    assert.ok(await alone.evaluate((b) => b.querySelector(".meta").getBoundingClientRect().bottom <= b.querySelector(".round-video").getBoundingClientRect().bottom))
    await p.mouse.wheel(0, 4000)
    await p.locator('.bubble[data-mid="12"]').waitFor()
    await capture(p, "round")
  },
  async "comments: draft, reply, send, reaction, Esc and group isolation"(p) {
    await prepare(p)
    await link(p, 12).click()
    const row = p.locator('.bubble[data-mid="101"]')
    await row.waitFor()
    assert.equal(await field(p).inputValue(), "")
    await row.click({ button: "right" })
    await p.locator(".sheet.context .row", { hasText: "Ответить" }).first().click()
    await p.locator(".context-line").waitFor()
    await field(p).fill("До встречи 🙂")
    await field(p).press("Enter")
    await p.getByText("До встречи 🙂", { exact: true }).waitFor()
    const sent = await p.evaluate(() => calls.find((c) => c.kind === "send"))
    assert.equal(sent.thread, 100)
    assert.equal(sent.chat, 2)
    assert.equal(sent.answer, 101)
    await p.evaluate(() => {
      state.discussion.messages[1].reactions = [{ emoji: "🔥", custom: null, count: 1, chosen: false }]
      bump()
    })
    await row.locator(".reaction-row button").click()
    await p.waitForFunction(() => calls.some((c) => c.chat === 2 && c.id === 101 && c.action?.kind === "react"))
    await p.locator(".sheet.context").waitFor({ state: "detached" })
    await field(p).fill("Личный черновик")
    await back(p).click()
    await link(p, 11).click()
    await p.locator('[data-mid="200"]').waitFor()
    assert.equal(await field(p).inputValue(), "")
    await p.keyboard.press("Escape")
    await link(p, 12).click()
    await field(p).waitFor()
    assert.equal(await field(p).inputValue(), "Личный черновик")
    assert.ok(await p.evaluate(() => calls.some((c) => c.kind === "draft" && c.chat === 2 && c.thread === 100 && c.text === "Личный черновик")))
    await p.locator(".dialog-row", { hasText: "Наши встречи" }).click()
    await p.waitForFunction(() => document.querySelector('textarea[aria-label="Сообщение"]')?.value === "Текст в группе")
  },
  async "comments: cancelled, competing and unavailable threads, permissions"(p) {
    await prepare(p, [post(10, "Вчера", 1), post(11, "Сегодня", 0), post(12, "Завтра", 3)])
    await p.evaluate(() => { discussions[12].lag = 350; discussions[11].dialog.write = false })
    await link(p, 12).click()
    await back(p).click()
    await p.waitForTimeout(400)
    assert.equal(await back(p).count(), 0)
    await link(p, 12).click()
    await link(p, 11).click()
    await p.getByText("Вы не можете комментировать эту публикацию").waitFor()
    await p.waitForTimeout(400)
    assert.equal(await p.locator('[data-mid="103"]').count(), 0)
    await p.evaluate(() => window.dispatchEvent(new MouseEvent("mouseup", { button: 3, clientY: 300, clientX: 500 })))
    await link(p, 12).click()
    await p.locator(".dialog-row", { hasText: "Наши встречи" }).click()
    await p.waitForTimeout(450)
    assert.equal(await back(p).count(), 0)
    assert.equal(await p.locator('[data-mid="103"]').count(), 0)
    await p.locator(".dialog-row", { hasText: "Дневник похода" }).click()
    await link(p, 10).click()
    await p.getByText(/Обсуждение недоступно/).waitFor()
  },
  async "comments: join, edit and delete in an empty thread"(p) {
    await prepare(p)
    await p.evaluate(() => {
      Object.assign(discussions[11].dialog, { member: false, write: false, draft: { text: "Когда выходим?", entities: [], answer: 0 } })
    })
    await link(p, 11).click()
    await p.getByRole("button", { name: "Вступить в группу", exact: true }).click()
    await p.waitForFunction(() => calls.some((c) => c.kind === "dialog" && c.chat === 2 && c.action.kind === "join"))
    await p.evaluate(() => {
      Object.assign(state.discussion.dialog, { member: true, write: true })
      bump()
    })
    await p.waitForFunction(() => document.querySelector('textarea[aria-label="Сообщение"]')?.value === "Когда выходим?")
    await field(p).press("Enter")
    const sent = p.locator(".bubble.out").last()
    await sent.waitFor()
    await p.evaluate(() => { state.discussion.dialog.online = true; bump() })
    await p.waitForTimeout(100)
    assert.equal(await field(p).inputValue(), "")
    await sent.click({ button: "right" })
    await p.locator(".sheet.context .row", { hasText: "Изменить" }).first().click()
    await p.locator(".context-line").waitFor()
    await field(p).fill("В котором часу выходим?")
    await field(p).press("Enter")
    await sent.getByText("В котором часу выходим?").waitFor()
    await sent.click({ button: "right" })
    await p.locator(".sheet.context .row", { hasText: "Удалить" }).first().click()
    await p.locator("dialog[open]").last().getByRole("button", { name: "Удалить", exact: true }).click()
    await sent.waitFor({ state: "detached" })
    await back(p).click()
    await link(p, 11).waitFor()
  },
  async "comments: older page, live update, original post and typing"(p) {
    await prepare(p)
    await p.evaluate(() => {
      const d = discussions[12]
      const row = (id) => ({ ...d.messages[1], id, text: "Комментарий " + id })
      d.messages = [d.messages[0], row(110), row(111)]
      d.count = 4
      window.lag = 400
      d.behind = [[row(107)]]
      window.comment = row(120)
    })
    await link(p, 12).click()
    await p.locator(".pin-main").waitFor()
    await p.locator('[data-mid="107"]').waitFor()
    await p.locator('[data-mid="100"]').waitFor()
    await p.evaluate(() => {
      state.typing = { name: "Аня", action: "печатает" }
      bump()
    })
    await p.getByText("Аня печатает").waitFor()
    await p.evaluate(() => {
      state.discussion.messages.push(window.comment)
      state.typing = null
      bump()
    })
    await p.locator('[data-mid="120"]').waitFor()
    await p.getByText("4 комментария", { exact: true }).waitFor()
  },
  async "comments: return to the same post in a long channel"(p) {
    const rows = Array.from({length: 120}, (_, i) => post(i + 1, "Запись " + (i + 1), 3))
    await prepare(p, rows.slice(0, 12))
    await p.evaluate((rows) => { chats[1] = rows; bump() }, rows)
    await link(p, 120).waitFor()
    await p.waitForTimeout(400)
    const scroller = p.locator("#timeline [data-virtuoso-scroller]")
    await scroller.evaluate((el) => el.scrollTop = 900)
    await link(p, 12).waitFor()
    await link(p, 12).evaluate((row) => row.scrollIntoView({ block: "center" }))
    await p.waitForTimeout(200)
    const before = (await link(p, 12).boundingBox()).y
    await link(p, 12).click()
    await p.locator('[data-mid="103"]').waitFor()
    await back(p).click()
    await link(p, 12).waitFor()
    await p.waitForTimeout(300)
    const after = (await link(p, 12).boundingBox()).y
    assert.ok(Math.abs(before - after) < 3, [before, after].join())
  },
}
