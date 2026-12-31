// The program in other languages, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message, entity: e, file, mini } = require("./mock.cjs")
const now = Math.floor(Date.now() / 1000)
const other = (more) => ({ out: false, sender: "Anna", ...more })
const talk = () => [
  message(1, "Hello! How was the trip?", [], other({ date: now - 200000 })),
  message(2, "Photo", [], { date: now - 90000, plain: false, caption: "", attachment: file("photo", "photo1.jpg", { width: 1280, height: 860, mini: mini.photo1 }) }),
  message(3, "I took tickets for Saturday", [], other({ date: now - 1200, deleted: now - 500 })),
  message(4, "Too late, I have seen it", [e(0, 8, "Bold")], { date: now - 900, reply: 3, edited: true }),
]
const saved = (words) => ({
  words,
  dialogs: [
    { id: 1, title: "Anna", preview: "See you at eight", tick: "checks", read: 10 },
    { id: -5, title: "Hiking", kind: "group", preview: "Bob: who has a tent?", unread: 14, admin: true },
    { id: -9, title: "City news", kind: "channel", channel: true, preview: "Rain tomorrow", write: false },
    { id: 7, title: "Saved", saved: true, preview: "" },
  ],
})
// What Telegram and people say in the mock.
const own = /^(Русский|Українська|Л|Лёша|Люблю горы.*|Подписка до [\s\S]*|alt: 🔥)$/
// What is still in Russian on the screen, and words that do not fit into their place.
// Ukrainian has the same letters: there a phrase is known by itself, or by a letter it has not.
const same = Object.entries(require("../../words/uk.json")).filter(([ru, uk]) => ru !== uk && ru.length > 1).map(([ru]) => ru)
const look = (p, lang) =>
  p.evaluate(({ lang, same }) => {
    const known = new Set(same)
    const russian = (text) => (lang === "uk" ? /[ыэёъ]/i.test(text) || known.has(text) : /[а-яё]/i.test(text))
    const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const left = new Set(), cut = new Set()
    // The name of the program may be one's own, see local/name.txt.
    const name = document.title
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement, text = walk.currentNode.data.trim()
      if (!text || !seen(el) || el.closest("script,style,svg")) continue
      if (russian(text) && text !== name) left.add(text)
      const css = getComputedStyle(el)
      if (el.scrollWidth > el.clientWidth + 1 && css.overflowX !== "visible" && css.overflowX !== "auto" && !el.closest(".dialog-row, .bubble")) cut.add(text)
    }
    // No window moves sideways.
    for (const el of document.querySelectorAll("dialog[open] .sheet-body"))
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) cut.add("sideways " + el.scrollWidth + " > " + el.clientWidth)
    for (const el of document.querySelectorAll("[aria-label],[title],[placeholder],[alt]"))
      for (const name of ["aria-label", "title", "placeholder", "alt"])
        if (russian(el.getAttribute(name) ?? "")) left.add(name + ": " + el.getAttribute(name))
    return { left: [...left], cut: [...cut] }
  }, { lang, same: lang === "uk" ? same : [] }).then(({ left, cut }) => ({ left: left.filter((t) => !own.test(t)), cut }))

const walk = (lang, words) => async (p, open) => {
  const { page, errors } = await open(talk(), saved(lang))
  const left = {}, cut = {}
  const check = async (name) => {
    await page.waitForTimeout(120)
    const found = await look(page, lang)
    if (found.left.length) left[name] = found.left
    if (found.cut.length) cut[name] = found.cut
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${lang}-${name}.png` })
  }
  await page.locator('[data-mid="4"]').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.lang.slice(0, 2)), lang)
  await check("chat")
  await page.locator('[data-mid="4"]').click({ button: "right", position: { x: 40, y: 16 } })
  await page.locator(".context").first().waitFor()
  await check("message")
  await page.keyboard.press("Escape")
  await page.locator(".dialog-row").nth(1).click({ button: "right" })
  await check("chat-menu")
  await page.keyboard.press("Escape")
  await page.getByLabel(words.menu, { exact: true }).click()
  await page.locator(".drawer").first().waitFor()
  await check("drawer")
  await page.getByRole("button", { name: words.settings, exact: true }).click()
  await page.locator(".settings .row").first().waitFor()
  await check("settings")
  const count = await page.locator(".settings .row").count()
  for (let i = 0; i < count; i++) {
    const row = page.locator(".settings .row").nth(i)
    const name = (await row.locator("span").first().innerText()).replace(/[^\p{L}\d]+/gu, "-").toLowerCase()
    // Stars have a window of their own.
    if (await row.locator("em").count() && /stars|sterne|зірки/.test(name)) continue
    await row.click()
    await page.locator(".settings.inner").waitFor()
    await check("settings-" + name)
    await page.locator(".step-back").click()
    await page.locator(".settings:not(.inner)").waitFor()
  }
  await page.keyboard.press("Escape")
  await page.locator(".settings").waitFor({ state: "detached" })
  if (process.env.TELL) console.log(JSON.stringify({ left, cut }, null, 1))
  assert.deepEqual(left, {})
  assert.deepEqual(errors, [])
}

module.exports = {
  "the program in English, nothing is left in Russian": walk("en", { menu: "Menu", settings: "Settings" }),
  "the program in German, nothing is left in Russian": walk("de", { menu: "Menü", settings: "Einstellungen" }),
  "the program in Ukrainian, nothing is left in Russian": walk("uk", { menu: "Меню", settings: "Налаштування" }),
  async "the language is chosen in the settings and the program begins anew"(p) {
    const list = async (menu, settings, language) => {
      await p.getByLabel(menu, { exact: true }).click()
      await p.getByRole("button", { name: settings, exact: true }).click()
      await p.locator(".settings .row", { hasText: language }).click()
    }
    await list("Меню", "Настройки", "Язык")
    const box = p.locator(".sheet", { hasText: "Сменить язык?" })
    await p.getByRole("radio", { name: "Deutsch" }).click()
    // Given up: the old one is chosen again.
    await box.getByRole("button", { name: "Отмена" }).click()
    await box.waitFor({ state: "detached" })
    assert.equal(await p.getByRole("radio", { name: "Русский" }).isChecked(), true)
    // What cannot be done is said, and may be tried once more.
    await p.evaluate(() => (window.mute = true))
    await p.getByRole("radio", { name: "Deutsch" }).click()
    await box.getByRole("button", { name: "Перезапустить" }).click()
    await box.getByRole("alert").waitFor()
    await p.evaluate(() => (window.mute = false))
    await box.getByRole("button", { name: "Перезапустить" }).click()
    await p.waitForFunction(() => document.documentElement.lang === "de")
    await p.locator('[data-mid="9"]').waitFor()
    await list("Menü", "Einstellungen", "Sprache")
    assert.equal(await p.getByRole("radio", { name: "Deutsch" }).isChecked(), true)
    // Names of months keep their capital letter, numbers and forms are of the language.
    await p.getByRole("radio", { name: "Englisch" }).waitFor()
  },
  async "the first screen and the entrance offer other languages"(p, open) {
    const { page, errors } = await open([], {})
    await page.addInitScript(() => (window.step = "phone"))
    await page.evaluate(() => localStorage.removeItem("potsangram.met"))
    await page.reload()
    await page.locator(".welcome").waitFor()
    await page.waitForTimeout(1200)
    await page.locator(".welcome .tongues").getByRole("button", { name: "English" }).focus()
    await page.keyboard.press("Enter")
    await page.waitForFunction(() => document.documentElement.lang === "en-GB")
    // The screen is still the first one: Enter was for the language.
    await page.getByRole("button", { name: "Start messaging" }).waitFor()
    if (process.env.SHOTS) await page.waitForTimeout(1200), await page.screenshot({ path: process.env.SHOTS + "/en-welcome.png" })
    await page.locator(".go").click()
    await page.locator(".login .tongues").waitFor()
    if (process.env.SHOTS) await page.waitForTimeout(700), await page.screenshot({ path: process.env.SHOTS + "/en-login.png" })
    assert.deepEqual((await look(page)).left, [])
    assert.deepEqual(errors, [])
  },
}
