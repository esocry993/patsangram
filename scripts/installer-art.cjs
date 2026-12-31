// Draws the windows of the installer: whole pages in Edge, then the parts that change.
//   scripts/installer/<percent>/*.png   the pictures for a screen of this scale
//   scripts/installer/<percent>/<language>/*.png   those with words
//   scripts/installer/layout.nsh        where every part stands, in points
// Needs playwright-core and Edge: NODE_PATH=<folder with it> node scripts/installer-art.cjs
// installer-bmp.mjs turns them into what NSIS can show.
const fs = require("node:fs")
const path = require("node:path")
const root = path.join(__dirname, "..")
const out = path.join(__dirname, "installer")

const W = 760
const H = 440
// The plate with the words, and the lines on it.
const plate = { x: 402, y: 40, w: 326, h: 360 }
const inner = { x: plate.x + 30, w: plate.w - 60 }
const parts = {
  // The words of a page, without the path that is written by the installer itself.
  words: { x: inner.x, y: 84, w: inner.w, h: 150 },
  button: { x: inner.x, y: 250, w: inner.w, h: 48 },
  path: { x: inner.x, y: 318, w: inner.w, h: 18 },
  change: { x: inner.x, y: 340, w: 120, h: 22 },
  bar: { x: inner.x, y: 271, w: inner.w, h: 6 },
  box: { x: inner.x, y: 318, w: inner.w, h: 44 },
  close: { x: W - 26 - 20, y: 14, w: 22, h: 22 },
}
const ru = {
  install: ["Potsangram", "Ставится за пару секунд.<br>Права администратора не нужны."],
  update: ["Обновимся?", "Вход, сообщения и настройки останутся на месте."],
  progress: ["Ставлю…", "Ещё пара секунд."],
  done: ["Стоит.", "Тут за слова отвечают."],
  remove: ["Уходишь?", "Вход, сохранённые сообщения и настройки лежат отдельно. Оставишь их, и после новой установки всё будет на месте."],
  removing: ["Убираю…", "Ещё пара секунд."],
  removed: ["Ну, бывай", "Программы здесь больше нет."],
}
const en = {
  install: ["Potsangram", "Takes a couple of seconds.<br>No administrator rights needed."],
  update: ["Update?", "Your login, messages and settings stay where they are."],
  progress: ["Installing…", "A couple more seconds."],
  done: ["All set.", "We stand by our words here."],
  remove: ["Leaving?", "Your login, saved messages and settings are kept separately. Leave them, and after installing again everything will be in place."],
  removing: ["Removing…", "A couple more seconds."],
  removed: ["So long", "The program is gone from here."],
}
const de = {
  install: ["Potsangram", "Dauert ein paar Sekunden.<br>Administratorrechte sind nicht nötig."],
  update: ["Update?", "Anmeldung, Nachrichten und Einstellungen bleiben, wo sie sind."],
  progress: ["Installiere…", "Noch ein paar Sekunden."],
  done: ["Fertig.", "Hier steht man zu seinem Wort."],
  remove: ["Gehst du?", "Anmeldung, Nachrichten und Einstellungen liegen getrennt. Lass sie da, dann findest du nach einer neuen Installation alles wieder."],
  removing: ["Entferne…", "Noch ein paar Sekunden."],
  removed: ["Mach's gut", "Das Programm ist hier nicht mehr."],
}
const uk = {
  install: ["Potsangram", "Встановиться за кілька секунд.<br>Права адміністратора не потрібні."],
  update: ["Оновимося?", "Вхід, повідомлення та налаштування залишаться на місці."],
  progress: ["Ставлю…", "Ще кілька секунд."],
  done: ["Стоїть.", "Тут за слова відповідають."],
  remove: ["Йдеш?", "Вхід, збережені повідомлення та налаштування лежать окремо. Залишиш їх, і після нового встановлення все буде на місці."],
  removing: ["Прибираю…", "Ще кілька секунд."],
  removed: ["Ну, бувай", "Програми тут більше немає."],
}
// The same languages as in words.rs, installer-view.nsh chooses among them.
const languages = {
  ru: { pages: ru, buttons: { install: "Установить", update: "Обновить", run: "Запустить", remove: "Удалить", bye: "Закрыть" }, folder: "Изменить папку", data: "Удалить и эти данные, вернуть их будет нельзя" },
  en: { pages: en, buttons: { install: "Install", update: "Update", run: "Launch", remove: "Uninstall", bye: "Close" }, folder: "Change folder", data: "Delete this data too, it cannot be brought back" },
  de: { pages: de, buttons: { install: "Installieren", update: "Aktualisieren", run: "Starten", remove: "Entfernen", bye: "Schließen" }, folder: "Ordner ändern", data: "Auch diese Daten löschen, sie lassen sich nicht zurückholen" },
  uk: { pages: uk, buttons: { install: "Установити", update: "Оновити", run: "Запустити", remove: "Видалити", bye: "Закрити" }, folder: "Змінити папку", data: "Видалити й ці дані, повернути їх не вийде" },
}

const file = (name) => fs.readFileSync(path.join(root, name))
const font = (name) => `url(data:font/woff2;base64,${file(name).toString("base64")})`
const rect = (r) => `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`
const page = ({ lang = "ru", words = "install", button = "", hover = false, box = "", change = false, close = false }) => `<!doctype html>
<style>
@font-face{font-family:Dela;src:${font("src/assets/dela/latin.woff2")}}
@font-face{font-family:Dela;src:${font("src/assets/dela/cyrillic.woff2")};unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:Inter;font-weight:100 900;src:${font("src/assets/inter/latin.woff2")}}
@font-face{font-family:Inter;font-weight:100 900;src:${font("src/assets/inter/cyrillic.woff2")};unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
*{box-sizing:border-box;margin:0}
body{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:radial-gradient(90% 120% at 20% 30%,#24486b,#132233 58%,#0c141d);color:#fff;font:15px/1.45 Inter}
.doodles{position:absolute;inset:0;background:url(data:image/svg+xml;base64,${file("src/assets/doodles.svg").toString("base64")}) 0 0/420px;opacity:.07;filter:invert(1)}
.lad{position:absolute;left:14px;top:66px;width:382px}
/* On the greeting they blink and shine, here nothing moves. */
.lad-lids,.lad-glint{display:none}
.plate{position:absolute;${rect(plate)};border-radius:28px;background:linear-gradient(160deg,rgb(46 74 102/62%),rgb(18 30 43/78%));backdrop-filter:blur(18px) saturate(1.5);box-shadow:inset 0 0 0 1px rgb(255 255 255/9%),inset 0 1px 0 rgb(255 255 255/22%),0 22px 60px rgb(0 0 0/45%)}
/* What the installer writes itself needs one plain colour under it. */
.quiet{position:absolute;left:${plate.x}px;top:${parts.path.y - 104}px;width:${plate.w}px;height:${plate.y + plate.h - parts.path.y + 104}px;border-radius:0 0 28px 28px;background:linear-gradient(#17283900,#172839 100px);box-shadow:inset 0 -1px 0 rgb(255 255 255/7%)}
.words{position:absolute;${rect(parts.words)}}
h1{font:31px/1.15 Dela;letter-spacing:-.01em;margin-bottom:10px}
p{color:#b9c8d6}
.button{position:absolute;${rect(parts.button)};display:grid;place-items:center;border-radius:15px;background:linear-gradient(#3f9bee,#2b84da);box-shadow:inset 0 1px 0 rgb(255 255 255/30%);font-weight:600;font-size:16px}
.button.hover{background:linear-gradient(#54a9f5,#3891e6)}
.button.red{background:linear-gradient(#ee6059,#d9443e)}
.button.red.hover{background:linear-gradient(#f5756e,#e4524c)}
.change{position:absolute;${rect(parts.change)};color:#69b4f5;font-size:13.5px;line-height:${parts.change.h}px}
.change.hover{color:#a4d3fb}
.box{position:absolute;${rect(parts.box)};display:flex;gap:11px;align-items:flex-start;color:#b9c8d6;font-size:13px;line-height:1.4}
.box i{flex:none;width:20px;height:20px;margin-top:-1px;border-radius:6px;box-shadow:inset 0 0 0 1.5px #60788e}
.box .on{background:#d9443e url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M5 10.4l3.4 3.4L15 6.9" fill="none" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>');box-shadow:none}
.close{position:absolute;${rect(parts.close)};border-radius:50%;background:#ff5f57}
.close.hover{background:#ff5f57 url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22"><path d="M7.6 7.6l6.8 6.8M14.4 7.6l-6.8 6.8" stroke="%23711a16" stroke-width="1.7" stroke-linecap="round"/></svg>')}
</style>
<div class="doodles"></div>
<div class="lad">${file("src/assets/lad.svg")}</div>
<div class="plate"></div><div class="quiet"></div>
${words ? `<div class="words"><h1>${languages[lang].pages[words][0]}</h1><p>${languages[lang].pages[words][1]}</p></div>` : ""}
${button ? `<div class="button${button === "remove" ? " red" : ""}${hover ? " hover" : ""}">${languages[lang].buttons[button]}</div>` : ""}
${change ? `<div class="change${hover ? " hover" : ""}">${languages[lang].folder}</div>` : ""}
${box ? `<div class="box"><i class="${box}"></i>${languages[lang].data}</div>` : ""}
${close ? `<div class="close${hover ? " hover" : ""}"></div>` : ""}`

if (require.main === module)
  (async () => {
    const { chromium } = require("playwright-core")
    const browser = await chromium.launch({ channel: "msedge" })
    fs.rmSync(out, { recursive: true, force: true })
    let quiet
    for (const percent of [100, 125, 150, 200]) {
      const dir = path.join(out, String(percent))
      fs.mkdirSync(dir, { recursive: true })
      const p = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: percent / 100 })
      const shot = async (name, look, part) => {
        await p.setContent(page(look))
        await p.evaluate(() => document.fonts.ready)
        const clip = part && { x: parts[part].x, y: parts[part].y, width: parts[part].w, height: parts[part].h }
        await p.screenshot({ path: path.join(dir, name + ".png"), clip })
      }
      await shot("back", { words: "" })
      for (const hover of [false, true]) await shot("close" + (hover ? "-hover" : ""), { close: true, hover }, "close")
      for (const [lang, { pages, buttons }] of Object.entries(languages)) {
        fs.mkdirSync(path.join(dir, lang))
        for (const words of Object.keys(pages)) await shot(lang + "/words-" + words, { lang, words }, "words")
        for (const hover of [false, true]) {
          const end = hover ? "-hover" : ""
          for (const button of Object.keys(buttons)) await shot(lang + "/button-" + button + end, { lang, button, hover }, "button")
          await shot(lang + "/change" + end, { lang, change: true, hover }, "change")
        }
        await shot(lang + "/box-off", { lang, box: "off" }, "box")
        await shot(lang + "/box-on", { lang, box: "on" }, "box")
        // The whole pages, to look at them.
        if (process.argv[2] && percent === 100)
          for (const [name, look] of Object.entries({
            install: { button: "install", change: true, close: true },
            update: { words: "update", button: "update", close: true },
            done: { words: "done", button: "run", close: true },
            remove: { words: "remove", button: "remove", box: "on", close: true },
          }))
            await p.setContent(page({ lang, ...look })).then(() => p.evaluate(() => document.fonts.ready)).then(() => p.screenshot({ path: path.join(process.argv[2], `setup-${lang}-${name}.png`) }))
      }
      quiet = "172839"
      await p.close()
    }
    const lines = Object.entries(parts).flatMap(([name, r]) => Object.entries(r).map(([k, v]) => `!define ${name.toUpperCase()}_${k.toUpperCase()} ${v}`))
    fs.writeFileSync(path.join(out, "layout.nsh"), ["; Made by installer-art.cjs", `!define WIDE ${W}`, `!define HIGH ${H}`, `!define QUIET 0x${quiet}`, ...lines, ""].join("\n"))
    await browser.close()
  })()
