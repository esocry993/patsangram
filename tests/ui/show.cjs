// Pictures for the README. Everybody and everything on them is invented:
//   node tests/ui/show.cjs [folder]   (after npm run build)
const { start, message, entity: e, file, mini } = require("./mock.cjs")
const dir = process.argv[2] ?? "docs/images"
const now = Math.floor(Date.now() / 1000)
const wave = Buffer.from(Array.from({ length: 63 }, (_, i) => Math.round(120 + 110 * Math.sin(i / 3) * Math.cos(i / 7)))).toString("base64")
const inn = (more) => ({ out: false, sender: "Анна", ...more })
let t = now - 9000
const at = (add) => ({ date: (t += add) })
const rows = [
  message(1, "Привет! Как съездили?", [], inn(at(0))),
  message(2, "Отлично 😂 погода просто огонь 🔥", [], at(60)),
  message(3, "Фото", [], { ...at(20), plain: false, caption: "", attachment: file("photo", "photo1.jpg", { width: 1280, height: 860, mini: mini.photo1 }), reactions: [{ emoji: "❤️", count: 1, chosen: false }] }),
  message(4, "Голосовое сообщение", [], inn({ ...at(200), plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, waveform: wave }) })),
  message(5, "Я взял билеты на субботу, только никому не говори", [], inn({ ...at(1200), deleted: now - 500 })),
  message(6, "Поздно, уже видел 😎", [], { ...at(60), reply: 5 }),
  message(7, "Голосовое сообщение", [], inn({ ...at(20), deleted: now - 90, plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 31, waveform: wave }) })),
  message(8, "Тогда встречаемся в восемь у входа", [e(18, 8, "Bold")], { ...at(400) }),
]
const saved = {
  dialogs: [
    { id: 1, title: "Анна", avatar: 501, tick: "checks", preview: "Тогда встречаемся в восемь у входа", pinned: true, read: 10 },
    { id: -5, title: "Поход в горы 🏔", kind: "group", preview: "Аня: кто берёт палатку?", unread: 14 },
    { id: 7, title: "Избранное", saved: true, preview: "Список покупок" },
    { id: 2, title: "Иван Петров", avatar: 502, premium: true, muted: true, preview: "Голосовое сообщение" },
    { id: -9, title: "Новости города", kind: "channel", preview: "Завтра до +4", write: false, verified: true },
    { id: 3, title: "Мария", preview: "ок 👌" },
    { id: 4, title: "Кирилл", preview: "Скинь потом фотки", tick: "check" },
    { id: -6, title: "Настолки по пятницам 🎲", kind: "group", preview: "Лёша: сегодня в семь", unread: 3 },
  ],
}
// The site shows the same people, see site/pictures.cjs.
module.exports = { rows, saved }
if (require.main === module) (async () => {
  const { browser, page: p, errors } = await start(rows, {}, "", { ...saved, settings: { ...saved.settings, glass: true } })
  await p.setViewportSize({ width: 1100, height: 700 })
  const shot = async (name) => (await p.waitForTimeout(500), p.screenshot({ path: `${dir}/${name}.png` }))
  await p.locator('[data-mid="8"]').waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(900)
  await shot("chat")
  await p.locator('[data-mid="6"]').click({ button: "right", position: { x: 40, y: 20 } })
  await p.locator(".sheet.context").waitFor()
  await shot("menu")
  await p.keyboard.press("Escape")
  // Several accounts in the menu.
  await p.evaluate(() => {
    Object.assign(window.roster.list[0], { name: "Лёша", photo: 502 })
    window.roster.list.push({ slot: 1, id: 101, name: "Рабочий", photo: 0, step: "ready", unread: 5 }, { slot: 2, id: 102, name: "Магазин кепок", photo: 0, step: "ready", unread: 0 })
    window.muster()
  })
  await p.getByLabel("Меню").click()
  await p.locator(".accounts").waitFor()
  await shot("accounts")
  await p.getByRole("button", { name: "Настройки", exact: true }).click()
  await p.locator(".settings .row", { hasText: "Кастомизация" }).click()
  await shot("settings")
  await p.getByRole("button", { name: "Светлая", exact: true }).click()
  await p.getByRole("tab", { name: "Обои" }).click()
  await p.getByRole("button", { name: "Закат", exact: true }).click()
  await p.keyboard.press("Escape")
  await shot("light")
  // Glass over a photo, with a bot that offers its answers.
  await p.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("potsangram.settings"))
    localStorage.setItem("potsangram.settings", JSON.stringify({ ...s, theme: "telegram", glass: true, wallpaper: "own:1", pattern: false, dim: 0 }))
  })
  await p.reload()
  await p.locator('[data-mid="8"]').waitFor()
  await p.evaluate(() => {
    state.presence = { kind: "bot", at: 0, members: 0, online: 0 }
    window.commands = { commands: [{ name: "start", about: "Начать" }], button: "" }
    state.keyboard = { id: 8, once: false, force: false, hint: "", rows: [["❤️", "💌", "👎", "💤"].map((text) => ({ text, act: "text", style: "", icon: "" }))] }
    bump()
  })
  await shot("glass")
  await p.evaluate(() => {
    window.paint = { center: "#7a5cc9", edge: "#3a2a70", linear: false, ink: "#ffffff", symbol: "#1a1030", pattern: "77" }
    window.card = { tag: "Котик #42", rating: { level: 3, last: false, points: 780, from: 500, to: 1000 }, song: { title: "Утренняя дорога", artist: "Никто" }, stories: true }
    window.live = true
  })
  await p.getByLabel("Открыть профиль").click()
  await shot("profile")
  await p.addInitScript(() => (window.step = "phone"))
  await p.reload()
  await p.locator(".welcome").waitFor()
  await p.waitForTimeout(1200)
  await shot("welcome")
  await p.locator(".go").click()
  await p.getByLabel("Номер телефона").fill("900 123")
  await shot("phone")
  console.log(errors)
  await browser.close()
})()
