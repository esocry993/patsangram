// Pictures of the iPhone version for the description and for AltStore, everything on them is
// invented:  node tests/ui/show-phone.cjs [folder]   (after npm run build)
const { start, message, file, mini } = require("./mock.cjs")
const dir = process.argv[2] ?? "docs/images"
const now = Math.floor(Date.now() / 1000)
const wave = Buffer.from(Array.from({ length: 63 }, (_, i) => Math.round(120 + 110 * Math.sin(i / 3) * Math.cos(i / 7)))).toString("base64")
const inn = (more) => ({ out: false, sender: "Анна", ...more })
let t = now - 9000
const at = (add) => ({ date: (t += add) })
const rows = [
  message(1, "Привет! Как съездили?", [], inn(at(0))),
  message(2, "Отлично 😂 погода просто огонь 🔥", [], at(60)),
  message(3, "Фото", [], { ...at(20), plain: false, caption: "Вид с первой стоянки", attachment: file("photo", "photo1.jpg", { width: 1280, height: 860, mini: mini.photo1 }), reactions: [{ emoji: "❤️", count: 1, chosen: false }] }),
  message(4, "Голосовое сообщение", [], inn({ ...at(200), plain: false, caption: "", attachment: file("voice", "voice.ogg", { duration: 7, waveform: wave }) })),
  message(5, "Я взял билеты на субботу, только никому не говори", [], inn({ ...at(1200), deleted: now - 500 })),
  message(6, "Поздно, уже видел 😎", [], { ...at(60), reply: 5 }),
  message(8, "Тогда встречаемся в восемь у входа", [], inn(at(400))),
]
const saved = {
  dialogs: [
    { id: 1, title: "Анна", avatar: 501, preview: "Тогда встречаемся в восемь у входа", pinned: true, read: 10 },
    { id: -5, title: "Поход в горы 🥾", kind: "group", preview: "Аня: кто берёт палатку?", unread: 14 },
    { id: 7, title: "Избранное", saved: true, preview: "Список покупок" },
    { id: 2, title: "Иван Петров", avatar: 502, premium: true, muted: true, preview: "Голосовое сообщение" },
    { id: -9, title: "Новости города", kind: "channel", preview: "Завтра до +4", write: false, verified: true },
    { id: 3, title: "Мария", preview: "ок 👌" },
    { id: 4, title: "Кирилл", preview: "Скинь потом фотки", tick: "check" },
    { id: -6, title: "Настолки по пятницам 🎲", kind: "group", preview: "Лёша: сегодня в семь", unread: 3 },
    { id: 8, title: "Оля", preview: "Спасибо! 🙏", tick: "checks" },
  ],
}
;(async () => {
  const { browser, page: p, errors } = await start(rows, {
    viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  }, "", saved)
  // The places of the clock and of the line at the bottom, as on the real screen.
  await p.addStyleTag({ content: ":root[data-phone] { --top: 50px; --bottom: 30px }" })
  const shot = async (name) => (await p.waitForTimeout(700), p.screenshot({ path: `${dir}/iphone-${name}.png` }))
  await p.locator('[data-mid="8"]').waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(900)
  await shot("chat")
  // A long press on the message that was deleted.
  const cdp = await p.context().newCDPSession(p)
  const b = await p.locator('[data-mid="6"] .bubble, .bubble[data-mid="6"]').first().boundingBox()
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] })
  await p.locator(".lift").waitFor()
  await p.waitForTimeout(300)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await shot("menu")
  await p.touchscreen.tap(30, 120)
  await p.locator(".lift").waitFor({ state: "detached" })
  await p.locator('[data-mid="3"] .picture').tap()
  await p.locator(".viewer [data-here] img").waitFor()
  await shot("photo")
  await p.locator(".viewer-close").tap()
  await p.locator(".viewer").waitFor({ state: "detached" })
  await p.evaluate(() => {
    state.strips = [{ id: 1, title: "Анна", avatar: 501, count: 3, fresh: 2 }, { id: 2, title: "Иван Петров", avatar: 502, count: 1, fresh: 1 }, { id: 4, title: "Кирилл", avatar: 0, count: 2, fresh: 2 }]
    bump()
  })
  await p.getByLabel("К списку чатов").tap()
  await p.locator(".conversation").waitFor({ state: "detached" })
  await shot("list")
  console.log(errors)
  await browser.close()
})()
