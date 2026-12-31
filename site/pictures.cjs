// Pictures of the program for the site. Everybody on them is invented, see tests/ui/show.cjs.
//   DIST=<built page> NODE_PATH=<folder with playwright-core> node site/pictures.cjs
const fs = require("node:fs")
const path = require("node:path")
const { start } = require("../tests/ui/mock.cjs")
const { rows, saved } = require("../tests/ui/show.cjs")
const dir = path.join(__dirname, "pictures")

;(async () => {
  fs.mkdirSync(dir, { recursive: true })
  const { browser, page: p, errors } = await start(rows, { viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 }, "", { ...saved, settings: { ...saved.settings, glass: true } })
  const painter = await browser.newPage()
  const shot = async (name, part, quality = 0.86) => {
    await p.waitForTimeout(700)
    const png = await (part ? p.locator(part).first() : p).screenshot()
    const webp = await painter.evaluate(async ([data, quality]) => {
      const image = new Image()
      image.src = "data:image/png;base64," + data
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = image.width
      canvas.height = image.height
      canvas.getContext("2d").drawImage(image, 0, 0)
      return canvas.toDataURL("image/webp", quality).split(",")[1]
    }, [png.toString("base64"), quality])
    fs.writeFileSync(path.join(dir, name + ".webp"), Buffer.from(webp, "base64"))
  }
  const settings = (more) =>
    p.evaluate((more) => {
      const s = JSON.parse(localStorage.getItem("potsangram.settings"))
      localStorage.setItem("potsangram.settings", JSON.stringify({ ...s, ...more }))
    }, more)
  const again = async () => {
    await p.reload()
    await p.locator('[data-mid="8"]').waitFor()
    await p.evaluate(() => document.fonts.ready)
  }
  await p.locator('[data-mid="8"]').waitFor()
  await p.evaluate(() => document.fonts.ready)
  // The same window with the clearest glass and with none.
  await settings({ theme: "telegram", wallpaper: "own:1", pattern: false, dim: 0, solid: 40 })
  await again()
  await shot("glass-clear")
  await settings({ solid: 100 })
  await again()
  await shot("glass-solid")
  await settings({ solid: 76 })
  await again()
  await p.evaluate(() => {
    window.paint = { center: "#c2453d", edge: "#5c0d1d", linear: false, ink: "#ffffff", symbol: "#2a0710", pattern: "77" }
    window.card = { tag: "Кепка #42", rating: { level: 3, last: false, points: 780, from: 500, to: 1000 }, song: { title: "Утренняя дорога", artist: "Никто" }, stories: true }
    window.live = true
  })
  await p.getByLabel("Открыть профиль").click()
  await p.waitForTimeout(600)
  await shot("profile", "dialog.profile")
  await p.keyboard.press("Escape")
  await p.evaluate(() => {
    Object.assign(window.roster.list[0], { name: "Лёша", photo: 502 })
    window.roster.list.push({ slot: 1, id: 101, name: "Рабочий", photo: 0, step: "ready", unread: 5 }, { slot: 2, id: 102, name: "Магазин кепок", photo: 0, step: "ready", unread: 0 })
    window.muster()
  })
  await p.getByLabel("Меню").click()
  await p.locator(".accounts").waitFor()
  await shot("accounts", ".drawer")
  console.log(errors, fs.readdirSync(dir).map((f) => f + " " + Math.round(fs.statSync(path.join(dir, f)).size / 1024) + " KB").join(", "))
  await browser.close()
})()
