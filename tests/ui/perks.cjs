// What the subscription gives, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const has = { premium: true, speech: 86400, caption: 4096, door: true, styles: [], effects: [], stealth: [0, 0], tags: [] }
const media = (id, kind, more = {}) =>
  message(id, "Запись", [], {
    out: id % 2 === 0, plain: false,
    attachment: file(kind, kind === "round" ? "video.webm" : "voice.ogg", {
      duration: 7, ready: true, size: 12000,
      waveform: Buffer.from(Array.from({ length: 63 }, (_, i) => i * 4)).toString("base64"), ...more,
    }),
  })
const give = (p, rows, perks = has) =>
  p.evaluate(([rows, perks]) => {
    window.perks = perks
    window.chats[1] = rows
    window.bump()
  }, [rows, perks])
const say = (p, id, speech) =>
  p.evaluate(([id, speech]) => {
    window.chats[1].find((m) => m.id === id).attachment.speech = speech
    window.bump()
  }, [id, speech])
const moving = (p, on = true) => p.evaluate((on) => document.documentElement.toggleAttribute("data-still", !on), on)

module.exports = {
  async "a voice and a round video are read as words with the subscription"(p) {
    await give(p, [media(101, "voice"), media(102, "voice"), media(103, "round")])
    const row = (id) => p.locator(`[data-mid="${id}"]`)
    await row(103).waitFor()
    const button = (id) => row(id).locator(".hear")
    assert.equal(await p.locator(".hear").count(), 3)
    const before = await row(101).boundingBox()
    await moving(p)
    const film = row(101).evaluate(async (e) => {
      const high = []
      for (const end = performance.now() + 700; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        high.push(e.getBoundingClientRect().height)
      }
      return high
    })
    await button(101).click()
    await say(p, 101, { state: "wait", text: "Привет, я" })
    const high = await film
    assert.ok(new Set(high.map(Math.round)).size > 4, "opens at once: " + high.map(Math.round))
    assert.deepEqual(await p.evaluate(() => window.calls.filter((c) => c.kind === "set").at(-1).args), { chat_id: 1, message_id: 101 })
    assert.equal(await row(101).locator(".hear-dots").count(), 1)
    await shot(p, "hear-wait")
    await say(p, 101, { state: "done", text: "Привет, я сегодня задержусь минут на двадцать, начинайте без меня." })
    await row(101).getByText("начинайте без меня").waitFor()
    assert.equal(await row(101).locator(".hear-dots").count(), 0)
    // The message is not wider, and the words do not lie under the time.
    const after = await row(101).boundingBox()
    assert.ok(Math.abs(after.width - before.width) < 1.5 && after.height > before.height + 30, JSON.stringify([before, after]))
    // Not asked twice: it closes and opens again with what is known.
    const asked = () => p.evaluate(() => window.calls.filter((c) => c.name === "recognizeSpeech").length)
    await button(101).click()
    await row(101).locator(".heard-words").waitFor({ state: "detached" })
    assert.ok(Math.abs((await row(101).boundingBox()).height - before.height) < 1)
    await button(101).click()
    await row(101).getByText("начинайте без меня").waitFor()
    assert.equal(await asked(), 1)
    // Telegram can refuse.
    await button(102).click()
    await say(p, 102, { state: "fail", text: "long" })
    await row(102).getByText("Слишком длинное").waitFor()
    // Beside a round video the button stands next to it, the words come below.
    await say(p, 103, { state: "done", text: "Смотрите, какой закат!" })
    await button(103).click()
    await row(103).getByText("какой закат").waitFor()
    await p.waitForTimeout(400)
    const circle = await row(103).locator(".round-video").boundingBox()
    const words = await row(103).locator(".heard-words").boundingBox()
    assert.ok(words.y >= circle.y + circle.height - 1, JSON.stringify([circle, words]))
    await shot(p, "hear")
    // Without the subscription Telegram gives a few tries, and then there is no button.
    // What is open can still be closed.
    await p.evaluate(() => ((window.perks = { ...window.perks, premium: false, speech: 5 }), window.bump()))
    await button(102).click()
    await p.waitForFunction(() => document.querySelectorAll(".hear").length === 2)
  },
  async "a message and a whole chat are read in the own language"(p) {
    await p.evaluate(() => {
      window.translate = async (r) => (await new Promise((f) => setTimeout(f, 250)), { text: "Перевод " + r.id + ": это длинный текст, который стал заметно длиннее, чем был до перевода.", entities: [] })
    })
    const text = (id, words) => message(id, words, [], { out: id === 202 })
    const foreign = [text(201, "Good morning! How are you doing today?"), text(202, "Привет, у меня всё хорошо"), text(203, "What are your plans for the evening?"), text(204, "We could go to the cinema with them")]
    await give(p, foreign, { ...has, premium: false, speech: 0 })
    const row = (id) => p.locator(`[data-mid="${id}"]`)
    await row(204).waitFor()
    assert.equal(await p.locator(".interpreter").count(), 0)
    // One message by its menu, the own language is not offered.
    await row(202).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Копировать текст" }).waitFor()
    assert.equal(await p.locator(".context .row", { hasText: "Перевести" }).count(), 0)
    await p.keyboard.press("Escape")
    await p.locator(".context").waitFor({ state: "detached" })
    await moving(p)
    await row(201).click({ button: "right" })
    const film = row(201).evaluate(async (e) => {
      const wide = []
      for (const end = performance.now() + 2600; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        { const r = e.getBoundingClientRect(); wide.push(Math.round(r.width) + "x" + Math.round(r.height)) }
      }
      return [...new Set(wide)]
    })
    await p.locator(".context .row", { hasText: "Перевести" }).click()
    await row(201).getByText("Перевод 201").waitFor()
    const wide = await film
    assert.ok(wide.length > 4, "jumps to its size: " + wide)
    await moving(p, false)
    await row(201).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Показать оригинал" }).click()
    await row(201).getByText("Good morning").waitFor()
    assert.equal(await p.evaluate(() => window.asked.length), 1)
    // The whole chat, with the subscription.
    await p.evaluate((has) => ((window.perks = has), window.bump()), has)
    const bar = p.locator(".interpreter")
    await bar.getByText("Перевести на русский").waitFor()
    await shot(p, "tongue-offer")
    await bar.locator(".pin-main").click()
    for (const id of [201, 203, 204]) await row(id).getByText("Перевод " + id).waitFor()
    await row(202).getByText("всё хорошо").waitFor()
    await bar.getByText("Показать оригинал").waitFor()
    await shot(p, "tongue-on")
    // It is remembered for the next start, and what comes is translated as well.
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem("potsangram.settings")).translated), ["1"])
    await p.evaluate((m) => (window.chats[1].push(m), window.bump()), text(205, "And what do you think about it?"))
    await row(205).getByText("Перевод 205").waitFor()
    await bar.locator(".pin-main").click()
    await row(203).getByText("What are your plans").waitFor()
    // A language that is understood is not offered any more.
    await bar.getByLabel("Настройки перевода").click()
    await p.locator(".context .row", { hasText: "Не переводить: английский" }).click()
    await bar.waitFor({ state: "detached" })
  },
  async "an effect, a rewritten text and a list of things to do"(p) {
    await p.evaluate(() => {
      window.effect = async (id) => ({ id, emoji: id === "1" ? "🔥" : "❤️", premium: id === "2", icon: null, art: null, play: 900 })
      window.reword = async (r) => (await new Promise((f) => setTimeout(f, 150)), { text: r.to ? "I will be late" : r.style ? "Позвольте сообщить: я задержусь" : "Я опоздаю 🙂", entities: [] })
    })
    const todo = message(303, "", [], { out: false, plain: false, todo: { title: "На дачу", entities: [], add: true, mark: true, tasks: [{ id: 1, text: "Купить уголь", entities: [], at: 0, by: "" }, { id: 2, text: "Взять плед и термос", entities: [], at: 5, by: "Аня" }] } })
    await give(p, [message(301, "Поздравляю!", [], { out: false, effect: "1" }), todo], { ...has, premium: false, effects: ["1", "2"], styles: [{ name: "formal", title: "Официально", custom: null }] })
    const box = p.getByLabel("Сообщение", { exact: true })
    const send = p.getByLabel("Отправить", { exact: true })
    // It has just come, so it is shown once by itself, and once more by a press.
    await p.locator('[data-mid="301"] .fx-mark').waitFor()
    await moving(p)
    const flown = p.evaluate(async () => {
      localStorage.setItem("potsangram.settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("potsangram.settings")), animations: true }))
      window.dispatchEvent(new StorageEvent("storage", { key: "potsangram.settings" }))
      for (const end = performance.now() + 3000; performance.now() < end; ) {
        const one = document.querySelector(".fx > span")
        if (one) return one.getBoundingClientRect().width
        await new Promise(requestAnimationFrame)
      }
    })
    await p.locator('[data-mid="301"] .fx-mark').click()
    assert.ok((await flown) > 200, "nothing flies: " + (await flown))
    assert.equal(await p.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest(".fx")), null)
    await moving(p, false)
    // Without the subscription only the free effects are offered.
    await box.click()
    await p.keyboard.type("Я опоздаю")
    await send.click({ button: "right" })
    await p.locator(".context .row", { hasText: "С эффектом" }).click()
    const grid = p.locator(".fx-grid")
    await grid.getByLabel("Эффект 🔥").waitFor()
    assert.equal(await grid.locator("button").count(), 1)
    await shot(p, "fx-pick")
    const pick = await p.locator("dialog.fx-pick").boundingBox()
    assert.ok(pick.x + pick.width <= 1080 && pick.x > 0, JSON.stringify(pick))
    await grid.getByLabel("Эффект 🔥").click()
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "send")
    assert.deepEqual(await p.evaluate(() => window.calls.at(-1).how), { effect: "1" })
    await grid.waitFor({ state: "detached" })
    // Another language, then another tone: the text changes only when it is taken.
    await box.click()
    await p.keyboard.type("Я опоздаю")
    await send.click({ button: "right" })
    await p.locator(".context .row", { hasText: "Перевести или переписать" }).click()
    const sheet = p.locator("dialog.rewrite")
    await sheet.getByRole("button", { name: "Официально" }).click()
    await sheet.getByText("Позвольте сообщить").waitFor()
    await shot(p, "rewrite")
    assert.equal(await box.inputValue(), "Я опоздаю")
    await sheet.locator("select").selectOption("en")
    await sheet.getByText("I will be late").waitFor()
    await sheet.getByRole("button", { name: "Взять этот текст" }).click()
    await sheet.waitFor({ state: "detached" })
    assert.equal(await box.inputValue(), "I will be late")
    // Without the subscription a list is only read.
    const list = p.locator('[data-mid="303"] .todo')
    await list.getByText("Сделано 1 из 2").waitFor()
    assert.equal(await list.getByRole("checkbox").first().isDisabled(), true)
    await p.evaluate(() => ((window.perks = { ...window.perks, premium: true }), window.bump()))
    await list.getByRole("checkbox", { name: "Купить уголь" }).click()
    assert.deepEqual(await p.evaluate(() => window.calls.at(-1)), { kind: "tick", chat: 1, id: 303, done: [1] })
    await list.getByText("Сделано 2 из 2").waitFor()
    await list.getByRole("button", { name: "Добавить дело" }).click()
    await p.keyboard.type("Собрать грибы")
    await p.keyboard.press("Enter")
    await p.waitForFunction(() => window.calls.at(-1)?.add?.[0] === "Собрать грибы")
    await shot(p, "todo")
    // A new one: the next empty line comes by itself.
    await p.getByLabel("Действия с чатом").click()
    await p.locator(".context .row", { hasText: "Новый список дел" }).click()
    const maker = p.locator("dialog", { hasText: "Новый список дел" })
    await maker.getByLabel("Название").fill("Переезд")
    await maker.getByLabel("Дело 1").fill("Коробки")
    await maker.getByLabel("Дело 2").fill("Грузчики")
    await maker.getByLabel("Дело 3").waitFor()
    await shot(p, "todo-new")
    await maker.getByRole("button", { name: "Отправить" }).click()
    await maker.waitFor({ state: "detached" })
    assert.deepEqual(await p.evaluate(() => window.calls.at(-1)), { kind: "checklist", chat: 1, list: { title: "Переезд", tasks: ["Коробки", "Грузчики"], add: true, mark: true } })
  },
  async "marks of the saved messages, own colours and who may write first"(p) {
    await p.evaluate((has) => {
      window.got = {
        ...window.got,
        getNewChatPrivacySettings: { allow_new_chats_from_unknown_users: true, incoming_paid_message_star_count: 0 },
        getArchiveChatListSettings: { archive_and_mute_new_chats_from_unknown_users: false, keep_unmuted_chats_archived: true, keep_chats_from_folders_archived: false },
      }
      // Telegram is silent about the tags until somebody asks for them.
      window.got.getSavedMessagesTags = [{ emoji: "❤", custom: null, label: "Важно", count: 4 }, { emoji: "👍", custom: null, label: "", count: 2 }]
      window.perks = { ...has, toll: 100, hush: true, tags: [] }
      window.bump()
    }, has)
    const last = () => p.evaluate(() => { const c = window.calls.filter((c) => c.kind === "set").at(-1); return [c.name, c.args] })
    await p.getByRole("button", { name: /Избранное/ }).first().click()
    await p.locator("main header", { hasText: "Избранное" }).first().waitFor()
    await p.getByLabel("Поиск в чате").click()
    const marks = p.locator(".find-tags button")
    await marks.first().waitFor()
    assert.equal(await marks.count(), 2)
    await marks.first().click()
    await p.waitForFunction(() => window.invoked.some(([c, o]) => c === "find_messages" && o.query.tag?.emoji === "❤"))
    assert.equal(await marks.first().getAttribute("aria-pressed"), "true")
    await shot(p, "find-tags")
    await marks.nth(1).click({ button: "right" })
    await p.getByRole("textbox", { name: "Название метки" }).fill("Рецепты")
    await p.getByRole("button", { name: "Сохранить", exact: true }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setSavedMessagesTagLabel"))
    assert.deepEqual(await last(), ["setSavedMessagesTagLabel", { tag: { "@type": "reactionTypeEmoji", emoji: "👍" }, label: "Рецепты" }])
    // Then it tells of every change by itself.
    await p.evaluate(() => {
      window.got.getSavedMessagesTags[1].label = "Рецепты"
      window.perks = { ...window.perks, tags: structuredClone(window.got.getSavedMessagesTags) }
      window.bump()
    })
    await marks.filter({ hasText: "Рецепты" }).waitFor()
    await p.keyboard.press("Escape")
    // The colours of the own name and profile.
    await p.getByLabel("Меню").click()
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.getByRole("button", { name: "Мой аккаунт" }).click()
    await p.locator(".row", { hasText: "Цвета имени и профиля" }).click()
    await p.locator("dialog", { hasText: "Мои цвета" }).last().waitFor()
    await p.waitForTimeout(400)
    await shot(p, "my-colours")
  },
  async "a video becomes the photo of the profile, and all chats have a place among the folders"(p) {
    await p.evaluate((has) => {
      window.perks = { ...has, home: 1 }
      state.folders = [{ id: 5, name: { text: "Работа", entities: [] }, icon: "Work", unread: 0, loud: true, more: false, chats: [1], pinned: [] }, { id: 6, name: { text: "Дом", entities: [] }, icon: "", unread: 0, loud: false, more: false, chats: [2], pinned: [] }]
      window.bump()
    }, has)
    const tabs = p.locator(".folders > button")
    await tabs.nth(2).waitFor()
    assert.deepEqual((await tabs.allInnerTexts()).map((t) => t.trim()), ["Работа", "Все", "Дом"])
    await p.getByLabel("Меню").click()
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.getByRole("button", { name: /Папки с чатами/ }).click()
    const rows = p.locator(".folder-row")
    await rows.nth(2).waitFor()
    await rows.nth(1).locator("button").focus()
    await p.keyboard.press("Alt+ArrowDown")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "reorderChatFolders"))
    assert.deepEqual(await p.evaluate(() => window.calls.find((c) => c.name === "reorderChatFolders").args), { chat_folder_ids: [5, 6], main_chat_list_position: 2 })
    await p.getByLabel("Назад").click()
    await p.getByRole("button", { name: "Мой аккаунт" }).click()
    const chooser = p.waitForEvent("filechooser")
    await p.getByRole("button", { name: "Новое фото" }).click()
    await (await chooser).setFiles(require("path").join(__dirname, "media/video.webm"))
    const sheet = p.locator("dialog", { hasText: "Видео профиля" }).last()
    await sheet.getByText("первые 10 секунд").waitFor()
    await p.waitForFunction(() => !document.querySelector(".crop .primary").disabled)
    // What is chosen is seen while it plays.
    await p.waitForFunction(() => {
      const c = document.querySelector(".crop canvas")
      return c.getContext("2d").getImageData(140, 140, 1, 1).data[3] > 0
    })
    await shot(p, "film")
    await sheet.getByRole("button", { name: "Поставить" }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.edit?.kind === "film"), undefined, { timeout: 20000 })
    const film = await p.evaluate(async () => {
      const { video } = window.calls.find((c) => c.edit?.kind === "film").edit
      const v = document.createElement("video")
      v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(video), (c) => c.charCodeAt(0))], { type: "video/mp4" }))
      await new Promise((ok, no) => ((v.onloadeddata = ok), (v.onerror = () => no(Error("not a video")))))
      v.currentTime = v.duration / 2
      await new Promise((ok) => (v.onseeked = ok))
      return [v.videoWidth, v.videoHeight, v.duration, video.length]
    })
    assert.ok(film[0] === 640 && film[1] === 640 && film[2] > 1 && film[2] <= 10.2 && film[3] < 2.7e6, film.join(" "))
    await sheet.waitFor({ state: "detached" })
  },
  async "the names of folders in the list, and a message that is repeated"(p) {
    await p.evaluate((has) => {
      window.got = { ...window.got, getChatFolder: { "@type": "chatFolder", name: { text: { text: "Работа", entities: [] } }, color_id: 3, pinned_chat_ids: [], included_chat_ids: [1], excluded_chat_ids: [] } }
      window.perks = { ...has, labels: true }
      state.folders = [{ id: 5, name: { text: "Работа", entities: [] }, icon: "Work", color: 3, unread: 0, loud: true, more: false, chats: [1, 2], pinned: [] }, { id: 6, name: { text: "Дом", entities: [] }, icon: "", color: 0, unread: 0, loud: false, more: false, chats: [2], pinned: [] }]
      window.bump()
    }, has)
    const names = (n) => p.locator(".dialog-row").nth(n).locator(".labels > small")
    await names(1).nth(1).waitFor()
    assert.deepEqual([await names(0).allInnerTexts(), await names(1).allInnerTexts(), await names(2).allInnerTexts()], [["Работа"], ["Работа", "Дом"], []])
    // The rows keep their height, and the names lie inside of them, below the words.
    const [row, words, name] = await p.locator(".dialog-row").nth(1).evaluate((r) => [r, r.querySelector(".last-words > span > span"), r.querySelector(".labels > small")].map((e) => e.getBoundingClientRect().toJSON()))
    assert.ok(row.height === 72 && name.top >= words.bottom - 1 && name.bottom <= row.bottom - 6, JSON.stringify([row, words, name]))
    await shot(p, "labels")
    await p.locator(".folders > button", { hasText: "Дом" }).click()
    await p.waitForFunction(() => document.querySelectorAll(".dialog-row").length === 1)
    assert.deepEqual(await names(0).allInnerTexts(), ["Работа"])
    // The colour of a folder.
    await p.locator(".folders > button", { hasText: "Работа" }).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Изменить папку" }).click()
    const sheet = p.locator("dialog.folder-sheet")
    assert.equal(await sheet.getByRole("radio", { name: "Цвет 4" }).getAttribute("aria-checked"), "true")
    await sheet.getByRole("radio", { name: "Цвет 6" }).click()
    await p.waitForTimeout(300)
    await shot(p, "paints")
    await sheet.getByRole("button", { name: "Сохранить" }).click()
    await p.waitForFunction(() => window.calls.some((c) => c.name === "editChatFolder"))
    assert.equal(await p.evaluate(() => window.calls.find((c) => c.name === "editChatFolder").args.folder.color_id), 5)
    await sheet.waitFor({ state: "detached" })
    for (let i = 0; i < 4 && (await p.locator("dialog[open]").count()); i++) await p.keyboard.press("Escape"), await p.waitForTimeout(80)
    // Marks in the text can become headings and lists, a plain text is not asked about it.
    const field = p.getByLabel("Сообщение", { exact: true })
    await field.fill("Просто слова")
    await p.getByLabel("Отправить", { exact: true }).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Отправить позже" }).waitFor()
    assert.equal(await p.locator(".context .row", { hasText: "Как статью" }).count(), 0)
    await p.keyboard.press("Escape")
    await p.locator(".context").waitFor({ state: "detached" })
    await field.fill("# Поездка\n- билеты\n- палатка")
    await p.getByLabel("Отправить", { exact: true }).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Как статью" }).click()
    await p.waitForFunction(() => window.calls.at(-1)?.how?.rich)
    // Every week from now on.
    await p.locator(".folders > button", { hasText: "Все" }).click()
    await p.getByLabel("Сообщение", { exact: true }).click()
    await p.keyboard.type("Полить цветы")
    await p.getByLabel("Отправить", { exact: true }).click({ button: "right" })
    await p.locator(".context .row", { hasText: "Отправить позже" }).click()
    const when = p.locator("dialog.when")
    await when.locator("select").selectOption({ label: "Каждую неделю" })
    await p.waitForTimeout(300)
    // The time is typed as it comes, the arrows change it.
    const clock = when.getByLabel("Время")
    await clock.click()
    await p.waitForTimeout(60)
    await p.keyboard.type("2359")
    await clock.press("Tab")
    assert.equal(await clock.inputValue(), "23:59")
    await clock.click()
    await p.waitForTimeout(60)
    await clock.press("ArrowDown")
    assert.equal(await clock.inputValue(), "22:59")
    await shot(p, "again")
    await when.locator(".primary").click()
    await p.waitForFunction(() => window.calls.at(-1)?.kind === "send")
    assert.equal((await p.evaluate(() => window.calls.at(-1).how)).every, 7 * 86400)
  },
  async "who may write first and what goes to the archive"(p) {
    await p.evaluate((has) => {
      window.got = {
        ...window.got,
        getNewChatPrivacySettings: { allow_new_chats_from_unknown_users: true, incoming_paid_message_star_count: 0 },
        getArchiveChatListSettings: { archive_and_mute_new_chats_from_unknown_users: false, keep_unmuted_chats_archived: true, keep_chats_from_folders_archived: false },
      }
      window.perks = { ...has, toll: 100, hush: true }
      window.bump()
    }, has)
    const last = () => p.evaluate(() => { const c = window.calls.filter((c) => c.kind === "set").at(-1); return [c.name, c.args] })
    await p.getByLabel("Меню").click()
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.getByRole("button", { name: "Конфиденциальность" }).click()
    const door = p.locator("label", { hasText: "Кто может написать мне первым" }).locator("select")
    await door.scrollIntoViewIfNeeded()
    await shot(p, "door")
    await door.selectOption("own")
    await p.waitForFunction(() => window.calls.some((c) => c.name === "setNewChatPrivacySettings"))
    assert.deepEqual(await last(), ["setNewChatPrivacySettings", { settings: { "@type": "newChatPrivacySettings", allow_new_chats_from_unknown_users: false, incoming_paid_message_star_count: 0 } }])
    // Without the right to choose there is no such line.
    await p.evaluate(() => ((window.perks = { ...window.perks, door: false, toll: 0 }), window.bump()))
    await door.waitFor({ state: "detached" })
  },
}
