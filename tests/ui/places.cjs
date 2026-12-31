// Whoever comes from Telegram Desktop finds everything where it was there. What only we have
// stands apart, after the usual.
const assert = require("node:assert/strict")

const menu = (p) => p.getByLabel("Меню", { exact: true }).click()
const names = (p, where) => p.locator(where).evaluateAll((all) => all.map((e) => e.innerText.split("\n")[0].trim()))

module.exports = {
  async "places: the menu, the settings and the head go as in Telegram"(p) {
    await menu(p)
    await p.locator(".drawer nav .row").first().waitFor()
    assert.deepEqual(await names(p, ".drawer nav .row"), ["Мой профиль", "Создать группу", "Создать канал", "Контакты", "Звонки", "Избранное", "Настройки", "Ночной режим", "Звёзды", "Удалённые сообщения"])
    await p.getByRole("button", { name: "Настройки", exact: true }).click()
    await p.locator(".settings .row").first().waitFor()
    assert.deepEqual(await names(p, ".settings .row"), ["Мой аккаунт", "Уведомления", "Конфиденциальность", "Настройки чатов", "Папки с чатами", "Кастомизация", "Устройства", "Язык", "Telegram Premium", "Звёзды", "Telegram Бизнес", "Удалённые сообщения", "О программе"])
    await p.keyboard.press("Escape")
    await p.locator("dialog[open]").waitFor({ state: "detached" })
    const head = await p.locator(".chat-head .head-side").last().locator("button").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label") ?? e.title))
    assert.deepEqual(head, ["Поиск в чате", "Позвонить", "Действия с чатом"])
  },
  async "places: the menu of a chat goes as in Telegram"(p) {
    await p.locator(".dialog-row", { hasText: "Иван" }).click({ button: "right" })
    await p.locator(".sheet.context .row").first().waitFor()
    const list = await names(p, ".sheet.context .row > span")
    const order = ["Открыть", "В архив", "Закрепить", "Профиль", "Без звука", "Заблокировать", "Очистить историю", "Удалить чат"]
    assert.deepEqual(list.filter((x) => order.includes(x)), order)
    // The words of a menu are smaller than those of a window.
    assert.equal(await p.locator(".sheet.context .row").first().evaluate((e) => getComputedStyle(e).fontSize), "13px")
  },
  async "places: the night is turned on and off from the menu"(p) {
    const theme = () => p.evaluate(() => document.documentElement.dataset.theme ?? "telegram")
    await p.evaluate(() => {
      const all = JSON.parse(localStorage.getItem("potsangram.settings"))
      localStorage.setItem("potsangram.settings", JSON.stringify({ ...all, theme: "violet" }))
    })
    await p.reload()
    await p.locator(".dialog-row").first().waitFor()
    await menu(p)
    const night = p.getByRole("switch", { name: "Ночной режим" })
    assert.equal(await night.getAttribute("aria-checked"), "true")
    await night.click()
    // The menu stays, so it can be turned back at once.
    assert.equal(await night.getAttribute("aria-checked"), "false")
    assert.equal(await theme(), "light")
    await night.click()
    // Not any dark theme, but the one that was there.
    assert.equal(await theme(), "violet")
  },
  async "places: the calls are listed, open their message and are made again"(p) {
    const open = async () => {
      await menu(p)
      await p.getByRole("button", { name: "Звонки", exact: true }).click()
      await p.locator(".calls .person-line").first().waitFor()
    }
    await open()
    // Two missed in a row make one line. The next page comes by itself, as the first is short.
    await p.waitForFunction(() => document.querySelectorAll(".calls .person-line").length === 4)
    const lines = await p.locator(".calls .person-line").allInnerTexts()
    assert.match(lines[0], /Иван[\s\S]*\(2\)/)
    assert.equal(await p.locator(".calls .missed").count(), 1)
    assert.deepEqual(await p.evaluate(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "calls").map(([, o]) => o.request.offset)), ["", "2"])
    await p.locator(".calls .person-line").nth(1).getByLabel("Позвонить").click()
    await p.waitForFunction(() => window.calls.some((c) => c.kind === "call"))
    assert.equal((await p.evaluate(() => window.calls.find((c) => c.kind === "call"))).action.user, 5)
  },
  async "places: the key up edits the last message, but never one made of blocks"(p) {
    const field = p.locator(".composer textarea")
    await p.evaluate(() => {
      const mine = (id, text, more) => ({ ...window.blank, id, text, plain: true, out: true, state: "sent", entities: [], date: 1766830000 + id, ...more })
      window.chats[1] = [mine(801, "Обычное"), mine(802, "Из блоков", { rich: true })]
      bump()
    })
    await p.locator('[data-mid="802"]').waitFor()
    await field.press("ArrowUp")
    await p.waitForFunction(() => document.querySelector(".composer textarea").value === "Обычное")
  },
  async "places: a menu over a photo is darker, the title of the window is read on any wallpaper"(p) {
    const wall = (colors) => p.evaluate((colors) => ((state.wall = { kind: "fill", key: "", ready: true, colors, angle: 0, blur: false, dim: 0, intensity: 0, inverted: false }), bump()), colors)
    const top = (v) => p.waitForFunction((v) => document.documentElement.dataset.top === v, v)
    const light = () => p.locator(".frame").evaluate((e) => Number(/\d+/.exec(getComputedStyle(e).color)[0]) > 128)
    await wall(["#fff1cf", "#dff3ff"])
    await top("pale")
    assert.equal(await light(), false)
    await wall(["#101820", "#0a0d12"])
    await top("dark")
    assert.equal(await light(), true)
    const photo = p.locator("#timeline .picture").first()
    await photo.waitFor()
    await photo.click({ button: "right" })
    await p.locator(".context.sheet[data-bright]").waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".context.sheet:not(.leaving)").waitFor({ state: "detached" })
    await p.locator(".dialog-row").nth(1).click({ button: "right" })
    await p.locator(".context.sheet").waitFor()
    assert.equal(await p.locator(".context.sheet[data-bright]").count(), 0)
  },
  async "places: many calls come part by part, a refused part can be asked for again"(p) {
    const asked = () => p.evaluate(() => window.invoked.filter(([c, o]) => c === "inspect" && o.request.kind === "calls").map(([, o]) => o.request.offset))
    const line = p.locator(".calls .person-line")
    await p.evaluate(() => { window.callParts = 5; window.noCalls = true })
    await menu(p)
    await p.getByRole("button", { name: "Звонки", exact: true }).click()
    const again = p.locator(".calls").getByRole("button", { name: "Не загрузилось. Повторить" })
    await again.waitFor()
    await p.evaluate(() => (window.noCalls = false))
    await again.click()
    await line.nth(49).waitFor()
    await p.waitForTimeout(250)
    // Without scrolling only the first part is there.
    assert.deepEqual(await asked(), ["", ""])
    // A call of several people says so and is not made again to one of them.
    assert.match(await line.first().innerText(), /Групповой звонок/)
    assert.deepEqual([await line.first().locator(".flat").count(), await line.nth(1).locator(".flat").count()], [0, 1])
    const body = p.locator(".calls .sheet-body")
    await p.evaluate(() => (window.noCalls = true))
    await body.evaluate((e) => (e.scrollTop = e.scrollHeight))
    await again.waitFor()
    assert.equal(await line.count(), 50)
    await p.evaluate(() => (window.noCalls = false))
    await again.click()
    await line.nth(99).waitFor()
    await p.waitForTimeout(200)
    assert.deepEqual(await asked(), ["", "", "1", "1"])
    for (const n of [150, 200, 250]) {
      await body.evaluate((e) => (e.scrollTop = e.scrollHeight))
      await line.nth(n - 1).waitFor()
    }
    await body.evaluate((e) => (e.scrollTop = e.scrollHeight))
    await p.waitForTimeout(150)
    assert.equal((await asked()).length, 7)
  },
}
