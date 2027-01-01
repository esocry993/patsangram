// What the audit before 0.9.3.1 has found, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const path = require("node:path")
const sound = path.join(__dirname, "media/voice.ogg")
const settings = async (p, section) => {
  await p.getByLabel("Меню", { exact: true }).click()
  await p.locator(".drawer").getByText("Настройки", { exact: true }).click()
  await p.locator(".settings .row", { hasText: section }).first().click()
}
// Out of a page of the settings, then out of the window.
const leave = async (p) => {
  while (await p.locator("dialog[open]").count()) {
    await p.keyboard.press("Escape")
    await p.waitForTimeout(150)
  }
}
// Every call of the page goes through this first. What it returns is the answer.
const answer = (p, body) => p.evaluate((body) => {
  const real = window.__TAURI_INTERNALS__.invoke
  const Async = (async () => {}).constructor
  const own = new Async("cmd", "args", "options", "real", body)
  window.__TAURI_INTERNALS__.invoke = async (cmd, args, options) => {
    const said = await own(cmd, args, options, () => real(cmd, args, options))
    return said === undefined ? real(cmd, args, options) : said
  }
}, body)
const ownSound = async (p) => {
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.getByText("Свой звук…").click()])
  await chooser.setFiles(sound)
}

module.exports = {
  async "once: a recording is sent once, however often the button is pressed"(p) {
    await answer(p, `if (args?.command?.kind === "voice") await new Promise((r) => setTimeout(r, 500))`)
    await p.getByLabel("Записать голосовое").press("Enter")
    await p.getByLabel("Остановить и посмотреть").waitFor()
    await p.waitForTimeout(1300)
    await p.getByLabel("Остановить и посмотреть").click()
    await p.locator(".recorded").waitFor()
    await p.getByLabel("Отправить запись").dblclick()
    await p.waitForTimeout(700)
    assert.equal(await p.evaluate(() => calls.filter((c) => c.kind === "voice").length), 1)
  },
  async "once: a recording that was not sent can be sent again"(p) {
    await p.evaluate(() => (window.bad = true))
    await answer(p, `if (args?.command?.kind === "voice" && window.bad) throw "failed"`)
    await p.getByLabel("Записать голосовое").press("Enter")
    await p.getByLabel("Остановить и посмотреть").waitFor()
    await p.waitForTimeout(1300)
    await p.getByLabel("Остановить и посмотреть").click()
    await p.getByLabel("Отправить запись").click()
    await p.getByText("Не удалось отправить.").waitFor()
    await p.evaluate(() => (window.bad = false))
    await p.getByLabel("Отправить запись").click()
    await p.waitForFunction(() => calls.some((c) => c.kind === "voice"))
  },
  async "once: the button pressed while the recording is made ready sends it"(p) {
    await p.evaluate(() => {
      const real = OfflineAudioContext.prototype.decodeAudioData
      OfflineAudioContext.prototype.decodeAudioData = async function (...a) {
        await new Promise((r) => setTimeout(r, 250))
        return real.apply(this, a)
      }
    })
    await p.getByLabel("Записать голосовое").press("Enter")
    await p.getByLabel("Остановить и посмотреть").waitFor()
    await p.waitForTimeout(1300)
    await p.evaluate(() => {
      document.querySelector('[aria-label="Остановить и посмотреть"]').click()
      setTimeout(() => document.querySelector('[aria-label="Отправить запись"]').click(), 60)
    })
    await p.waitForFunction(() => calls.some((c) => c.kind === "voice"))
    await p.waitForTimeout(500)
    assert.equal(await p.evaluate(() => calls.filter((c) => c.kind === "voice").length), 1)
  },
  async "once: the settings that are reset take the own sound back too"(p) {
    await settings(p, "Уведомления")
    await ownSound(p)
    await p.getByRole("button", { name: "voice", exact: true }).waitFor()
    await leave(p)
    await p.evaluate(() => localStorage.setItem("potsangram.viewer", "small"))
    const owner = await p.evaluate(() => JSON.parse(localStorage["potsangram.settings"]).owner)
    await settings(p, "О программе")
    await p.getByText("Сбросить настройки").click()
    await p.waitForFunction(() => JSON.parse(localStorage["potsangram.settings"]).alertTune === "")
    const sent = await p.evaluate(() => invoked.filter(([c]) => c === "own_chime").map(([, a]) => a.data))
    assert.equal(sent.length, 2)
    assert.equal(sent[1], null)
    // Whose settings these are is no setting.
    assert.equal(await p.evaluate(() => JSON.parse(localStorage["potsangram.settings"]).owner), owner)
    assert.equal(await p.evaluate(() => localStorage.getItem("potsangram.viewer")), "full")
    // The file could not be taken away: the name stays, and it is said.
    await leave(p)
    await settings(p, "Уведомления")
    await ownSound(p)
    await p.getByRole("button", { name: "voice", exact: true }).waitFor()
    await leave(p)
    await answer(p, `if (cmd === "own_chime") throw "failed"`)
    await settings(p, "О программе")
    await p.getByText("Сбросить настройки").click()
    await p.getByText("Не удалось вернуть стандартный звук").waitFor()
    assert.equal(await p.evaluate(() => JSON.parse(localStorage["potsangram.settings"]).alertTune), "voice")
  },
  async "once: a sound that was being made ready is not for the next account"(p) {
    await p.evaluate(() => {
      const real = OfflineAudioContext.prototype.startRendering
      OfflineAudioContext.prototype.startRendering = async function (...a) {
        await new Promise((r) => (window.release = r))
        return real.apply(this, a)
      }
    })
    await settings(p, "Уведомления")
    await ownSound(p)
    await p.waitForFunction(() => !!window.release)
    await p.evaluate(() => {
      roster.list.push({ slot: 1, id: 101, step: "ready", name: "Тест2", unread: 0, photo: 0 })
      roster.active = 1
      muster()
    })
    await p.waitForFunction(() => localStorage["potsangram.account"] === "1")
    await p.evaluate(() => release())
    await p.waitForTimeout(500)
    assert.equal(await p.evaluate(() => invoked.filter(([c]) => c === "own_chime").length), 0)
    assert.equal(await p.evaluate(() => JSON.parse(localStorage["potsangram.settings.1"] ?? "{}").alertTune || ""), "")
  },
  async "once: nobody is missing in a long list of the blocked"(p) {
    await p.evaluate(() => (window.blocked = Array.from({ length: 101 }, (_, i) => ({ user_id: 31 + i }))))
    await answer(p, `
      const r = args?.request
      if (r?.name === "getBlockedMessageSenders") return { total_count: window.blocked.length, senders: window.blocked.slice(r.args.offset, r.args.offset + r.args.limit) }
      if (args?.command?.name === "setMessageSenderBlockList") window.blocked.shift()`)
    await settings(p, "Конфиденциальность")
    await p.locator(".settings .row", { hasText: "Заблокированные" }).click()
    await p.getByText("Разблокировать", { exact: true }).first().click()
    await p.waitForFunction(() => document.querySelectorAll(".person-line").length === 99)
    await p.getByText("Показать ещё", { exact: true }).click()
    await p.waitForFunction(() => document.querySelectorAll(".person-line").length === 100)
    assert.equal(await p.getByText("Показать ещё", { exact: true }).count(), 0)
  },
  async "once: the same tab of the members pressed again keeps its list"(p) {
    await p.evaluate(() => {
      Object.assign(dialog, { kind: "group", title: "Клуб", admin: true })
      window.card = { manage: true }
      window.may = { me: 7, info: true, restrict: true, group: 44, title: "Клуб", username: "", about: "", members: 4, admins: 4 }
      const rows = Array.from({ length: 4 }, (_, i) => ({ id: 31 + i, title: "Гость " + i, avatar: 0, status: { kind: "recently" }, role: "admin", tag: "" }))
      window.told = { members: () => ({ total: rows.length, rows }) }
      bump()
    })
    await p.getByLabel("Открыть профиль").click()
    await p.getByRole("button", { name: "Ещё", exact: true }).click()
    await p.getByText("Управление группой", { exact: true }).click()
    await p.getByRole("button", { name: /Участники/ }).last().click()
    const tab = p.locator(".members").getByText("Админы", { exact: true })
    await tab.click()
    await p.getByText("Гость 3", { exact: true }).waitFor()
    await tab.click()
    await p.waitForTimeout(600)
    assert.equal(await p.getByText("Гость 3", { exact: true }).count(), 1)
    assert.equal(await p.getByText("Здесь никого нет").count(), 0)
  },
  async "once: a search that was closed does not close the next window"(p) {
    await answer(p, `
      if (cmd === "find_messages") return { hits: [{ chat: 1, id: 9, date: 1, title: "X", text: "Test" }], next: "" }
      if (args?.command?.kind === "jump") await new Promise((r) => (window.release = r))`)
    await p.keyboard.press("Control+f")
    await p.getByLabel("Текст сообщения").fill("Test")
    await p.getByLabel("Текст сообщения").press("Enter")
    await p.locator(".find .hit").first().click()
    await p.waitForFunction(() => !!window.release)
    await leave(p)
    await settings(p, "Кастомизация")
    await p.evaluate(() => release())
    await p.waitForTimeout(300)
    assert.equal(await p.locator(".settings[open]").count(), 1)
  },
  async "once: the night comes back to the dark theme that was chosen last"(p) {
    await settings(p, "Кастомизация")
    await p.getByText("Чёрная", { exact: true }).click()
    await p.getByText("Светлая", { exact: true }).click()
    await leave(p)
    await p.getByLabel("Меню", { exact: true }).click()
    await p.getByText("Ночной режим", { exact: true }).click()
    await p.waitForFunction(() => document.documentElement.dataset.theme === "black")
  },
  async "once: the settings show the new name and number of devices on the way back"(p) {
    await answer(p, `
      const c = args?.command
      if (c?.edit?.kind === "name") window.card = { title: c.edit.first, first: c.edit.first }
      if (args?.request?.kind === "sessions" && calls.some((c) => c.kind === "terminate")) return (await real()).slice(0, 1)`)
    await settings(p, "Мой аккаунт")
    await p.locator(".settings .row").filter({ has: p.getByText("Имя", { exact: true }) }).click()
    await p.getByLabel("Имя", { exact: true }).filter({ visible: true }).last().fill("Новое имя")
    await p.getByText("Сохранить", { exact: true }).click()
    await p.waitForTimeout(600)
    await p.getByLabel("Назад к настройкам").click()
    await p.locator(".settings .me").getByText("Новое имя", { exact: true }).waitFor()
    const number = p.locator(".settings .row", { hasText: "Устройства" }).locator("em")
    assert.equal(await number.innerText(), "2")
    await p.locator(".settings .row", { hasText: "Устройства" }).click()
    await p.getByText("Завершить", { exact: true }).click()
    await p.getByText("Точно завершить").click()
    await p.waitForFunction(() => document.querySelectorAll(".session").length === 1)
    await p.getByLabel("Назад к настройкам").click()
    await p.waitForFunction(() => [...document.querySelectorAll(".settings .row")].find((e) => e.textContent.includes("Устройства"))?.querySelector("em")?.textContent === "1")
  },
  async "once: the middle light says what it does now"(p) {
    await p.evaluate(() => (window.whole = false))
    await answer(p, `if (cmd === "whole") return window.whole`)
    const light = p.locator('.frame [name="size"]')
    assert.equal(await light.getAttribute("title"), "Развернуть")
    await p.evaluate(() => { window.whole = true; dispatchEvent(new Event("resize")) })
    await p.locator('.frame [name="size"][title="Свернуть в окно"]').waitFor({ state: "attached" })
    await p.evaluate(() => { window.whole = false; dispatchEvent(new Event("resize")) })
    await p.locator('.frame [name="size"][title="Развернуть"]').waitFor({ state: "attached" })
  },
  async "once: a long word to look for stays in one line"(p) {
    const top = () => p.locator("[aria-label='Чаты'] , .dialog-row").first().evaluate((e) => e.getBoundingClientRect().top)
    await p.evaluate(() => document.querySelector("aside").style.setProperty("width", "250px"))
    const search = p.getByPlaceholder("Поиск").or(p.locator("aside input[type=search]")).first()
    const line = p.locator(".find-more")
    const tall = () => line.evaluate((e) => e.offsetHeight)
    await search.fill("а")
    await line.waitFor()
    const one = await tall()
    await search.fill("слово ".repeat(80))
    await p.waitForTimeout(200)
    assert.equal(await tall(), one)
    assert.ok(await line.locator("span").evaluate((e) => e.scrollWidth > e.clientWidth))
  },
  async "once: the first Escape clears the search of the emojis, the second closes them"(p) {
    await p.getByLabel("Эмодзи и стикеры").click()
    const search = p.getByLabel("Поиск эмодзи", { exact: true })
    await search.fill("см")
    await search.press("Escape")
    await p.waitForTimeout(300)
    assert.equal(await search.inputValue(), "")
    await search.press("Escape")
    await search.waitFor({ state: "hidden" })
  },
}
