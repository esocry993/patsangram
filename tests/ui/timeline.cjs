const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")
const shot = (p, name) =>
  process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + name + ".png" })

async function themes(p, check) {
  for (const theme of ["dark", "light", "violet", "black"]) {
    for (const glass of [true, false]) {
      await p.evaluate(([theme, glass]) => {
        const root = document.documentElement
        root.dataset.theme = theme
        root.toggleAttribute("data-glass", glass)
      }, [theme, glass])
      await p.waitForTimeout(350)
      await check(theme + (glass ? "-glass" : ""))
    }
  }
}

module.exports = {
  async "news: told once after an update, and kept in the settings"(_p, open) {
    const { page: p, errors } = await open([message(1, "Привет")], { before: "0.8.0", settings: { animations: true, glass: true } })
    const card = p.locator(".fresh-news")
    await card.waitFor()
    await card.getByText(/Potsangram \d+\.\d+\.\d+/).waitFor()
    // A small version has fewer news than there is room for.
    const told = require("node:fs").readFileSync(require("node:path").join(__dirname, "../../CHANGELOG.md"), "utf8").split(/^## /m)[1].match(/^- /gm).length
    assert.equal(await card.locator("li").count(), Math.min(3, told))
    await p.waitForTimeout(600)
    await shot(p, "fresh")
    // Nobody has come to the window yet, so it waits.
    await p.waitForTimeout(5400)
    assert.equal(await card.count(), 1)
    // Under the pointer it stays, then it goes by itself.
    await card.hover()
    await p.waitForTimeout(5600)
    assert.equal(await card.count(), 1)
    await p.mouse.move(700, 300)
    const from = Date.now()
    await card.waitFor({ state: "detached", timeout: 7000 })
    assert.ok(Date.now() - from > 3500, String(Date.now() - from))
    await p.reload()
    await p.locator(".dialog-row").first().waitFor()
    await p.waitForTimeout(700)
    assert.equal(await card.count(), 0)
    await p.getByLabel("Меню").click()
    await p.getByRole("button", { name: "Настройки" }).click()
    await p.getByRole("button", { name: "О программе" }).click()
    // This version alone, and all that were before it with their days.
    const heads = p.locator(".sheet:not(.leaving) .news-list h3")
    await p.getByRole("button", { name: "Что нового" }).click()
    await heads.first().waitFor()
    assert.equal(await heads.count(), 1)
    const latest = await heads.innerText()
    assert.match(latest, /^\d+\.\d+\.\d+(\.\d+)? \d\d\.\d\d\.\d{4}$/)
    await p.keyboard.press("Escape")
    await p.getByRole("button", { name: "История изменений" }).click()
    await heads.filter({ hasText: "0.8.0" }).waitFor()
    assert.ok((await heads.count()) >= 7)
    assert.ok((await heads.allInnerTexts()).every((t) => t !== latest && /\d\d\.\d\d\.\d{4}$/.test(t)))
    await shot(p, "fresh-all")
    assert.deepEqual(errors, [])
  },
  async "themes: a question is read with any accent"(_p, open) {
    const accents = ["#ffe600", "#101030", "#ffffff", "#000000", "#00ff88", "#ff2d55"]
    for (const theme of ["telegram", "violet", "black", "light"])
      for (const glass of [false, true]) {
        const { page: p } = await open([message(1, "Закрепи меня", [], { out: true })], { settings: { animations: false, glass, theme, accent: accents[0] } })
        await p.waitForTimeout(500)
        await p.locator("#timeline [data-mid='1']").click({ button: "right" })
        await p.locator(".context .row", { hasText: "Закрепить" }).click()
        const box = p.locator("dialog.box[open]")
        await box.locator(".buttons").waitFor()
        for (const accent of accents) {
          await p.evaluate((accent) => {
            const key = Object.keys(localStorage).find((k) => k.startsWith("potsangram.settings"))
            localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), accent }))
            window.dispatchEvent(new StorageEvent("storage", { key }))
          }, accent)
          await p.waitForTimeout(60)
          const bad = await box.evaluate((box) => {
            const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })
            const rgba = (c) => (canvas.clearRect(0, 0, 1, 1), (canvas.fillStyle = c), canvas.fillRect(0, 0, 1, 1), [...canvas.getImageData(0, 0, 1, 1).data])
            const over = (top, under) => top.slice(0, 3).map((x, i) => (x * top[3] + under[i] * (255 - top[3])) / 255)
            const lum = (c) => c.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0)
            const ratio = (a, b) => ([a, b] = [lum(a), lum(b)].sort((x, y) => y - x), (a + 0.05) / (b + 0.05))
            const light = document.documentElement.dataset.theme === "light"
            const ground = (e) => {
              const chain = []
              for (let x = e; x && box.contains(x); x = x.parentElement) chain.unshift(rgba(getComputedStyle(x).backgroundColor))
              return chain.reduce((under, top) => over(top, under), light ? [190, 190, 190] : [40, 40, 40])
            }
            return [...box.querySelectorAll("*")]
              .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility())
              .map((e) => [e.textContent.trim().slice(0, 20), ratio(over(rgba(getComputedStyle(e).color), ground(e)), ground(e))])
              .filter(([, r]) => r < 3)
              .map(([t, r]) => t + " " + r.toFixed(1))
          })
          assert.deepEqual(bad, [], [theme, glass, accent].join(" "))
          if (accent === "#ffe600") await shot(p, "pin-" + theme + (glass ? "-glass" : ""))
        }
        await p.close()
      }
  },
  async "glass: every window is read over any background"(_p, open) {
    const looks = [
      ["telegram", "own:1"],
      ["violet", "own:1"],
      ["black", "own:1"],
      ["light", "own:1"],
    ]
    for (const [theme] of looks) {
      const { page: p } = await open([], { settings: { animations: false, glass: true, glassSide: true, theme } })
      // The worst that can lie behind: a white and a black picture.
      const worst = async (where, veil) => (await p.locator(where).first().waitFor(), p.evaluate(([where, veil]) => {
        const box = document.querySelector(where)
        const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })
        const rgba = (c) => (canvas.clearRect(0, 0, 1, 1), (canvas.fillStyle = c), canvas.fillRect(0, 0, 1, 1), [...canvas.getImageData(0, 0, 1, 1).data])
        const style = getComputedStyle(box)
        const probe = box.appendChild(document.createElement("i"))
        const color = (v) => ((probe.style.color = v), rgba(getComputedStyle(probe).color))
        const over = (top, under) => top.slice(0, 3).map((x, i) => (x * top[3] + under[i] * (255 - top[3])) / 255)
        const lum = (c) => c.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0)
        const ratio = (a, b) => ([a, b] = [lum(a), lum(b)].sort((x, y) => y - x), (a + 0.05) / (b + 0.05))
        const result = {}
        const tone = Number(/brightness\(([\d.]+)\)/.exec(style.backdropFilter)?.[1] ?? 1)
        for (const [name, back] of [["white", [255, 255, 255]], ["black", [0, 0, 0]]]) {
          const dimmed = (veil ? over(rgba(getComputedStyle(box, "::backdrop").backgroundColor), back) : back).map((x) => Math.min(255, x * tone))
          const pane = over(rgba(style.backgroundColor), dimmed)
          const card = over(color("var(--card)"), pane)
          for (const [at, ground] of [["pane", pane], ["card", card]])
            result[name + " " + at] = [ratio(color("var(--text)").slice(0, 3), ground), ratio(color("var(--dim)").slice(0, 3), ground)].map((x) => Math.round(x * 10) / 10)
        }
        probe.remove()
        return { alpha: rgba(style.backgroundColor)[3], blur: style.backdropFilter, inner: [...box.querySelectorAll("*")].filter((e) => getComputedStyle(e).backdropFilter !== "none").length, result }
      }, [where, veil]))
      // From the clearest glass to none at all, as the slider in the settings goes.
      const check = async (name, where, veil) => {
        const alphas = []
        // The wallpaper is as bad for the words as it can be.
        await p.waitForFunction(() => document.documentElement.style.getPropertyValue("--behind"))
        await p.evaluate((behind) => document.documentElement.style.setProperty("--behind", behind), theme === "light" ? "0" : "1")
        for (const solid of [40, 50, 60, 68, 76, 88, 100]) {
          await p.evaluate((solid) => document.documentElement.style.setProperty("--solid", solid), String(solid))
          const r = await worst(where, veil)
          alphas.push(r.alpha)
          one(name + " " + solid, r)
        }
        await p.evaluate(() => document.documentElement.style.setProperty("--solid", "76"))
        assert.ok(alphas.every((a, i) => !i || a >= alphas[i - 1]) && alphas[0] < alphas[4] && alphas[4] < 250 && alphas[6] === 255, [theme, name, alphas].join(" "))
      }
      const one = (name, r) => {
        assert.ok(r.blur !== "none", name + " is not glass")
        assert.equal(r.inner, 0, name + " blurs inside of itself")
        for (const [where, [text, dim]] of Object.entries(r.result)) {
          assert.ok(text >= 4.5, [theme, name, where, "text", text].join(" "))
          assert.ok(dim >= 3, [theme, name, where, "dim", dim].join(" "))
        }
      }
      await check("side", "aside", false)
      await p.getByLabel("Меню").click()
      await check("drawer", ".drawer", false)
      await shot(p, "glass-drawer-" + theme)
      await p.getByRole("button", { name: "Настройки" }).click()
      await p.locator(".settings").waitFor()
      await check("settings", ".settings", true)
      await shot(p, "glass-settings-" + theme)
      await p.keyboard.press("Escape")
      await p.locator("dialog").first().waitFor({ state: "detached" })
      await p.getByLabel("Открыть профиль").click()
      await p.locator(".profile .facts").waitFor()
      await check("profile", ".sheet.profile", true)
      await shot(p, "glass-profile-" + theme)
      await p.evaluate(() => document.documentElement.removeAttribute("data-glass"))
      assert.equal(await p.locator(".sheet.profile").evaluate((e) => getComputedStyle(e).backdropFilter), "none")
      await p.close()
    }
  },
  async "sidebar: folds to the pictures and comes back"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats.list ??= 0
      Object.assign(window.dialog, { unread: 7 })
      bump()
    })
    const aside = p.locator("aside")
    const width = () => aside.evaluate((e) => e.offsetWidth)
    const pull = async (to, steps = 12, up = true) => {
      const g = await p.locator(".grip").boundingBox()
      await p.mouse.move(g.x + 4, 300)
      await p.mouse.down()
      await p.mouse.move(g.x + 4 + to, 300, { steps })
      if (up) await p.mouse.up()
      return g.x + 4
    }
    const start = await width()
    // It follows the pointer exactly, below its least width as well.
    await pull(-150, 10, false)
    assert.equal(await width(), start - 150)
    const halves = await aside.evaluate((e) => [getComputedStyle(e.querySelector(".detail")).opacity, getComputedStyle(e.querySelector(".spot")).opacity].map(Number))
    // The number in the row goes before the one at the picture comes.
    assert.ok(halves[0] < 1 && (halves[0] <= 0.02 || halves[1] <= 0.02), halves.join())
    const shape = () => aside.evaluate((e) => {
      const row = e.querySelector('.dialog-row[aria-current="true"]'), s = getComputedStyle(row, "::before")
      return [getComputedStyle(row).backgroundColor, s.content, Math.round(parseFloat(s.borderRadius)), Math.round(parseFloat(s.left))]
    })
    const there = await shape()
    assert.ok(there[0] === "rgba(0, 0, 0, 0)" && there[1] !== "none" && there[2] > 12 && there[3] > 0, there.join())
    await p.mouse.up()
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 250)
    await pull(-140)
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 80)
    await p.waitForTimeout(450)
    await shot(p, "slim")
    const at = await aside.evaluate((e) => {
      const r = (s) => e.querySelector(s).getBoundingClientRect(), own = e.getBoundingClientRect()
      return { left: r(".avatar").left - own.left, right: own.right - r(".avatar").right, seen: getComputedStyle(e.querySelector(".detail")).opacity, spot: e.querySelector(".spot").textContent, title: e.querySelector(".dialog-row").title }
    })
    assert.ok(Math.abs(at.left - at.right) <= 1, JSON.stringify(at))
    assert.deepEqual([at.seen, at.spot], ["0", "7"])
    assert.ok(at.title)
    // The mark of the open chat is the picture itself, a little larger on every side.
    await p.waitForFunction(() => !document.querySelector("aside").hasAttribute("data-settling"))
    for (const square of [false, true]) {
      const ring = await aside.evaluate((e, square) => {
        document.documentElement.toggleAttribute("data-square", square)
        const row = e.querySelector('.dialog-row[aria-current="true"]')
        const own = row.getBoundingClientRect(), face = row.querySelector(".avatar").getBoundingClientRect()
        const s = getComputedStyle(row, "::before"), px = (v) => parseFloat(v)
        const r = getComputedStyle(row.querySelector(".avatar")).borderRadius
        const wide = [face.left - own.left - px(s.left), own.right - face.right - px(s.right), face.top - own.top - px(s.top), own.bottom - face.bottom - px(s.bottom)]
        const ring = { wide, round: px(s.borderRadius), face: r.includes("%") ? (px(r) / 100) * face.width : px(r), none: getComputedStyle(row).backgroundColor, fill: s.backgroundColor }
        document.documentElement.removeAttribute("data-square")
        return ring
      }, square)
      for (const w of ring.wide) assert.ok(Math.abs(w - 5) <= 1, JSON.stringify(ring))
      assert.ok(Math.abs(ring.round - ring.face - 5) <= 1.5, JSON.stringify(ring))
      assert.equal(ring.none, "rgba(0, 0, 0, 0)")
      assert.notEqual(ring.fill, ring.none)
    }
    assert.equal(await p.evaluate(() => JSON.parse(Object.entries({ ...localStorage }).find(([k, v]) => v.includes('"slim"'))[1]).slim), true)
    // The archive, folders and quiet chats have a place in it too.
    await p.evaluate(() => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Скидки", archived: true, unread: 5 }, { ...dialogs[1], id: 32, peer: 32, title: "Новости", muted: true, unread: 1480 }, { ...dialogs[1], id: 33, peer: 33, title: "Анна", mentions: 2, unread: 4 })
      state.folders = [{ id: 5, name: { text: "Работа", entities: [] }, icon: "", unread: 3, loud: true }]
      bump()
    })
    const line = p.locator(".archive-head")
    await line.waitFor()
    const box = await line.boundingBox(), own = await aside.boundingBox()
    assert.ok(box.x >= own.x && box.x + box.width <= own.x + own.width + 1)
    await shot(p, "slim-full")
    for (const [theme, glass] of [["light", true], ["light", false], ["telegram", true]]) {
      await p.evaluate(([theme, glass]) => { document.documentElement.dataset.theme = theme; document.documentElement.toggleAttribute("data-glass", glass) }, [theme, glass])
      await shot(p, "slim-" + theme + (glass ? "-glass" : ""))
    }
    // A single-pane window needs the search and names. Widening it restores the preference.
    await p.setViewportSize({width:380,height:560})
    await p.keyboard.press("Escape")
    await p.waitForFunction(() => !document.querySelector("aside").hasAttribute("data-slim"))
    await aside.getByRole("searchbox").waitFor()
    assert.equal(await aside.locator(".detail").first().evaluate(e => getComputedStyle(e).opacity), "1")
    await shot(p, "slim-single")
    await p.setViewportSize({width:1080,height:740})
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 80)
    // Neither the archive label nor its counter may wrap and move the list.
    await p.evaluate(() => {
      window.layoutSamples = []
      const sample = () => {
        const r = s => document.querySelector(s).getBoundingClientRect()
        layoutSamples.push([r("aside").width, r(".archive-head").height, r(".dialog-row").top, r(".dialog-row").height])
        window.sampleId = requestAnimationFrame(sample)
      }
      sample()
    })
    // A short pull does nothing, a longer one opens it where the pointer is.
    await pull(20)
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 80)
    await pull(240)
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 320)
    await p.locator(".grip").dblclick({ position: { x: 4, y: 200 } })
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 80)
    await p.waitForTimeout(450)
    await p.getByRole("button", { name: "Развернуть список и искать" }).click()
    await p.waitForFunction(() => document.querySelector("aside").offsetWidth === 320)
    // Without transitions the width is final before the next frame gives focus to search.
    await p.waitForFunction(() => document.querySelector("aside input[type=search]") === document.activeElement, null, { timeout: 2000 })
    const samples = await p.evaluate(() => (cancelAnimationFrame(sampleId), layoutSamples))
    assert.ok(samples.some(([w]) => w > 90 && w < 230))
    assert.ok(samples.every(([,h,y,row]) => h === 40 && y === samples[0][2] && row === 72), JSON.stringify(samples))
  },
  async "timeline: a protected chat is seen, but nothing is taken from it"(p) {
    const locked = { ready: true, locked: true }
    await p.evaluate((rows) => {
      Object.assign(window.dialog, { protected: true })
      window.rights = { copy: false, forward: false }
      chats[1] = rows.map((m, i) => ({ ...blank, id: i + 1, out: false, ...m }))
      bump()
    }, [
      { text: "", plain: false, attachment: file("photo", "photo1.jpg", { ...locked, width: 1280, height: 860 }) },
      { text: "", plain: false, attachment: file("file", "отчёт.pdf", locked) },
      { text: "Слова закрытого чата" },
    ])
    await p.locator('[data-mid="1"] .picture').waitFor()
    assert.equal(await p.locator('[data-mid="2"] .document').isDisabled(), true)
    // The picture cannot be carried out of the window, the words do not get to the clipboard.
    const stopped = (selector, make) =>
      p.evaluate(([selector, make]) => {
        const e = make === "drag" ? new DragEvent("dragstart", { bubbles: true, cancelable: true }) : new ClipboardEvent("copy", { bubbles: true, cancelable: true })
        return !document.querySelector(selector).dispatchEvent(e)
      }, [selector, make])
    assert.equal(await stopped('[data-mid="1"] .picture', "drag"), true)
    assert.equal(await stopped('[data-mid="3"]', "copy"), true)
    await p.getByText("В этом чате нельзя копировать.").waitFor()
    assert.equal(await stopped('[data-mid="3"]', "drag"), true)
    await p.locator('[data-mid="3"]').click({ button: "right" })
    await p.getByRole("button", { name: "Выбрать", exact: true }).click()
    const bar = p.locator(".pick-bar")
    for (const name of ["Копировать текст", "Переслать"]) assert.ok(await bar.getByLabel(name).isDisabled())
    await bar.getByLabel("Отменить выбор").click()
    await p.locator('[data-mid="1"]').click({ button: "right" })
    await p.getByRole("button", { name: "Ответить" }).last().waitFor()
    for (const name of ["Копировать изображение", "Сохранить как…", "Переслать"])
      assert.equal(await p.getByRole("button", { name }).count(), 0, name)
    await p.keyboard.press("Escape")
    await p.getByLabel("Открыть профиль").click()
    await p.getByRole("button", { name: "Фотографии 23" }).click()
    const tile = p.locator(".shared .shots button").first()
    await tile.waitFor()
    assert.ok(await stopped(".shared .shots button", "drag"))
    await tile.click({button:"right"})
    await p.getByRole("button", {name:"Выбрать",exact:true}).click()
    assert.ok(await bar.getByLabel("Переслать").isDisabled())
    assert.ok(await bar.getByLabel("Удалить").isEnabled())
    await bar.getByLabel("Отменить выбор").click()
    await p.getByLabel("Назад к профилю").click()
    await p.getByRole("button", {name:"Файлы 12"}).click()
    await p.locator(".shared .line").first().waitFor()
    assert.ok(await p.locator(".shared .line").first().isDisabled())
  },
  async "timeline: typing preserves the text pointer and selection"(_, open) {
    const { page: p, errors } = await open([message(1, "Текст")], {
      args: ["--disable-features=HideCursorWhileTyping"],
    })
    const field = p.getByLabel("Сообщение", { exact: true })
    await field.click()
    await p.keyboard.type("hello")
    await p.keyboard.press("Shift+ArrowLeft")
    assert.deepEqual(await field.evaluate(e => [
      getComputedStyle(e).cursor, e.selectionStart, e.selectionEnd, e === document.activeElement,
    ]), ["text", 4, 5, true])
    await p.keyboard.type("a")
    assert.equal(await field.inputValue(), "hella")
    assert.deepEqual(errors, [])
  },
  async "timeline: only sending returns from history to the end"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats[1] = Array.from({length:100},(_,i)=>({...blank,id:i+20,text:"Запись " + i, out:false}))
      bump()
    })
    await p.locator('[data-mid="119"]').waitFor()
    const scroller = p.locator("#timeline [data-virtuoso-scroller]")
    const input = p.getByLabel("Сообщение",{exact:true})
    for (const distance of [530, 1800, 75]) {
      await scroller.evaluate((s,d) => { s.scrollTop = s.scrollHeight - s.clientHeight - d },distance)
      await p.locator(".jump").waitFor()
      // Rows that turn out lower than they were taken for move the count, not the chat on the
      // screen: a line is followed, not scrollTop.
      const start = await scroller.evaluate(async s => {
        for (let i=0;i<4;i++) await new Promise(requestAnimationFrame)
        window.line = [...s.querySelectorAll("[data-mid]")].find(e => e.getBoundingClientRect().top > 200)
        return line.getBoundingClientRect().top
      })
      await p.evaluate(() => {
        chats[1].push({...blank, id:chats[1].at(-1).id + 1, out:false,text:"Ответ собеседника"})
        bump()
      })
      await scroller.evaluate(async s => {
        for (let i=0;i<12;i++) await new Promise(requestAnimationFrame)
        window.trace = [s.scrollTop]
        s.onscroll = () => trace.push(s.scrollTop)
      })
      const stays = await p.evaluate(() => line.getBoundingClientRect().top)
      assert.ok(Math.abs(start - stays) < 2, start + " → " + stays)
      await input.fill(distance === 1800 ? "Длинная запись ".repeat(50) : "Новая запись")
      await input.press("Enter")
      await p.waitForFunction(() => {
        const s=document.querySelector("#timeline [data-virtuoso-scroller]")
        return s.scrollHeight - s.clientHeight - s.scrollTop < 2 && chats[1].at(-1).out
      }).catch(async err => { throw Error(err.message + JSON.stringify(await scroller.evaluate(s=>[s.scrollHeight,s.clientHeight,s.scrollTop,trace.slice(-20)]))) })
      const result = await scroller.evaluate(async s => {
        for (let i=0;i<10;i++) await new Promise(requestAnimationFrame)
        const last = s.querySelector('[data-mid="' + chats[1].at(-1).id + '"]')
        return {positions:new Set(trace).size, gap:document.querySelector(".composer").getBoundingClientRect().top - last.getBoundingClientRect().bottom}
      })
      assert.ok(result.positions > 2 && result.gap >= 3 && result.gap < 7,JSON.stringify(result))
    }
  },
  async "timeline: long history fades under the closest bars"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats[1] = Array.from({length:145},(_,i)=>({...blank,id:i+20,text:"Запись " + i + ". " + "Прогулка по набережной, встреча у моста. ".repeat(2), out:!!(i%2)}))
      bump()
    })
    await p.locator('[data-mid="164"]').waitFor()
    const s = p.locator("#timeline [data-virtuoso-scroller]")
    for (const pinned of [true,false]) {
      await p.evaluate(pin => {
        state.pins = pin ? {1:[{id:42,text:"Маршрут прогулки",mini:""}]} : {}
        bump()
      },pinned)
      await p.locator(".pinned").waitFor({state:pinned?"visible":"detached"})
      await s.evaluate(e => {e.scrollTop = 3600})
      await themes(p,async name => {
        const mask = await s.evaluate(e => {
          const area = e.closest(".scroll-area")
          const style = getComputedStyle(area)
          const high = parseFloat(style.getPropertyValue("--high"))
          const low = parseFloat(style.getPropertyValue("--low"))
          const top = area.getBoundingClientRect().top
          const rim = [parseFloat(style.getPropertyValue("--rim-high")), parseFloat(style.getPropertyValue("--rim-low"))]
          return {image:style.maskImage,high,low,rim,fade:top+high-rim[0]-1,
            end:document.querySelector(".pinned, .chat-head > .person")&&[...document.querySelectorAll(".pinned, .chat-head > .person")].at(-1).getBoundingClientRect().bottom,
            pin:document.querySelector(".pinned")?.getBoundingClientRect().top}
        })
        // Between the plates only the wallpaper, through them the messages: see plates.ts.
        assert.ok(mask.image.includes((mask.high - mask.rim[0] - 1) + "px"),mask.image)
        assert.ok(Math.abs(mask.fade + 1 - mask.end) <= 1 && mask.rim[1] === 2,JSON.stringify(mask))
        assert.equal(mask.image.split("%3Crect").length - 1, pinned ? 6 : 5)
        if (pinned) assert.ok(mask.fade >= mask.pin,JSON.stringify(mask))
        if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/history-" + (pinned?"pin-":"") + name + ".png" })
      })
    }
  },
  async "timeline: actual end after sending and resizing"(p) {
    const input = p.getByLabel("Сообщение", { exact: true })
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats[1] = Array.from({ length: 45 }, (_, i) => ({ ...blank, id: i + 10, text: "Сообщение " + i }))
      bump()
    })
    await p.locator('[data-mid="54"]').waitFor()
    // While the field grows the messages go along with it, a pixel or a few behind.
    const settled = async (moving) => {
      const gaps = await p.evaluate(async () => {
        const gaps = []
        for (let i = 0; i < 10; i++) {
          await new Promise(requestAnimationFrame)
          const s = document.querySelector("#timeline [data-virtuoso-scroller]")
          const last = s.querySelector(`[data-mid="${chats[1].at(-1).id}"]`)
          const line = document.querySelector(".composer").getBoundingClientRect().top
          gaps.push([Math.round(line - last?.getBoundingClientRect().bottom),
            Math.round(s.scrollHeight - s.scrollTop - s.clientHeight)])
        }
        return gaps
      })
      const [low, high] = moving ? [-6, 12] : [3, 6]
      assert.ok(gaps.every(([gap, left]) => gap >= low && gap <= high && Math.abs(left) <= 1), JSON.stringify(gaps))
    }
    const send = async text => {
      await input.fill(text)
      await input.press("Enter")
      await p.waitForFunction(text => chats[1].at(-1).text === text, text)
    }
    await p.waitForTimeout(500)
    for (const height of [740, 420]) {
      await p.setViewportSize({ width: 900, height })
      await input.fill("Раз\nДва\nТри\nЧетыре")
      await p.waitForTimeout(100)
      await settled(true)
      await p.waitForTimeout(500)
      await settled()
      for (const text of ["Раз", "Два", "Большое письмо ".repeat(40).trim(), "Ещё"]) await send(text)
      await p.waitForTimeout(800)
      await settled()
      for (const attachment of [
        file("photo", "photo1.jpg", { width: 900, height: 540 }),
        file("voice", "voice.ogg", { duration: 5 }),
      ]) {
        await p.evaluate(attachment => {
          chats[1].push({ ...blank, id: 1000 + state.revision, plain: false, out: true, attachment })
          bump()
        }, attachment)
        await p.waitForTimeout(800)
        await settled()
      }
    }
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/end.png" })
    const scroller = p.locator("#timeline [data-virtuoso-scroller]")
    await scroller.evaluate(s => { s.scrollTop -= 480 })
    await p.waitForTimeout(150)
    const at = await scroller.evaluate(s => s.scrollTop)
    await input.fill("Поле\nрастёт\nна несколько строк")
    await p.waitForTimeout(200)
    assert.ok(Math.abs(at - await scroller.evaluate(s => s.scrollTop)) < 2)
  },
  async "timeline: quick reply beside the lower corner"(p) {
    await p.setViewportSize({ width: 800, height: 2400 })
    const rows = ["text", "photo", "gif", "video", "voice", "buttons"].flatMap((kind, i) =>
      [false, true].map((out, j) => {
        const plain = kind === "text" || kind === "buttons"
        const name = kind === "voice" ? "voice.ogg" : kind === "photo" ? "photo1.jpg" : "video.webm"
        return message(100 + i * 2 + j, "Текст сообщения ".repeat(6), [], {
          plain, out, from: out ? 7 : 2, sender: "Мира",
          attachment: plain ? null : file(kind, name, { width: 480, height: 220, duration: 5 }),
          reactions: i === 0 ? [{ emoji: "👍", count: 3, chosen: false }] : [],
          buttons: i === 5 ? [[{ text: "Открыть", act: "url", value: "https://example.org/" }]] : [],
        })
      }))
    await p.evaluate(rows => {
      dialogs[0].kind = "group"
      chats[1] = rows
      document.documentElement.toggleAttribute("data-wide", true)
      bump()
    }, rows)
    await p.locator('[data-mid="111"]').waitFor()
    for (const { id, out } of rows) {
      const b = p.locator(`.bubble[data-mid="${id}"]`)
      await b.hover()
      const r = b.locator(".quick-reply")
      const [box, reply, list] = await Promise.all([b.boundingBox(), r.boundingBox(), p.locator("#timeline").boundingBox()])
      const where = JSON.stringify({ id, box, reply, list })
      assert.ok(Math.abs(box.y + box.height - reply.y - reply.height) <= 1, where)
      assert.ok(out ? reply.x + reply.width < box.x : reply.x > box.x + box.width, where)
      assert.ok(reply.x >= list.x && reply.x + reply.width <= list.x + list.width, where)
      await r.evaluate(async e => { await Promise.all(e.getAnimations().map(a => a.finished)) })
      assert.equal(await r.evaluate(e => getComputedStyle(e).color), "rgb(255, 255, 255)", where)
      if (id === 108 && process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + "/reply.png", clip: { x: list.x, y: box.y - 250, width: list.width, height: 600 } })
    }
    await p.locator('[data-mid="111"] .quick-reply').click()
    await p.locator(".composer .context-line").waitFor()
  },
  async "timeline: first visible frame already at the measured end"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      state.fetching = true
      state.pins = { 2: [{ id: 100, text: "Встреча", mini: "" }] }
    })
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.locator("#timeline .ghosts").waitFor()
    const rows = Array.from({ length: 70 }, (_, i) =>
      message(100 + i, "Строка ".repeat(i % 4 === 1 ? 45 : 1), [], {
        out: i % 2 === 0,
        ...(i % 8 === 3 && {
          plain: false,
          attachment: file("photo", "photo1.jpg", { width: 800, height: 400 }),
        }),
      }))
    const frames = await p.evaluate(async rows => {
      chats[2] = rows
      state.fetching = false
      bump()
      const frames = []
      for (let i = 0; i < 36; i++) {
        await new Promise(requestAnimationFrame)
        const area = document.querySelector("#timeline > .scroll-area:not(.cover)")
        const s = area.querySelector("[data-virtuoso-scroller]")
        const list = s?.querySelector("[data-testid=virtuoso-item-list]")
        if (!list || !list.checkVisibility({ visibilityProperty: true })) {
          if (!document.querySelector(".ghosts")) throw Error("No visible list or outlines")
          continue
        }
        const top = document.querySelector(".pinned").getBoundingClientRect().bottom
        const end = document.querySelector(".composer").getBoundingClientRect().top
        const style = getComputedStyle(area)
        const high = parseFloat(style.getPropertyValue("--high")), low = parseFloat(style.getPropertyValue("--low"))
        const frame = area.getBoundingClientRect()
        if (!style.maskImage.startsWith("linear-gradient") || frame.top + high < top - 1 || frame.bottom - low > end + 1)
          throw Error("Unexpected boundaries of the message fade")
        const visible = [...s.querySelectorAll(".bubble")].map(b => [b.dataset.mid, b.getBoundingClientRect()])
          .filter(([, b]) => b.bottom > top && b.top < end)
        if (!visible.length) continue
        const [id, first] = visible[0]
        const [last, rect] = visible.at(-1)
        frames.push([id, Math.round(first.top), last, Math.round(end - rect.bottom)])
      }
      return frames
    }, rows)
    assert.ok(frames.length > 1)
    assert.ok(frames.every(([id, y, last, gap]) =>
      id === frames[0][0] && Math.abs(y - frames[0][1]) < 2 && last === "169" && gap >= 3 && gap < 7),
      JSON.stringify(frames.slice(0, 10)))
  },
  async "timeline: hover leaves the head and pin unchanged"(p) {
    await p.evaluate(() => {
      document.documentElement.removeAttribute("data-still")
      chats[1] = [1, 2, 3].map(id => ({ ...blank, id, text: "Встречаемся в парке", out: id !== 2 }))
      state.pins = { 1: [{ id: 1, text: "Встречаемся в парке", mini: "" }] }
      bump()
    })
    const pin = await p.locator(".pinned").boundingBox()
    const clip = { x: pin.x, y: pin.y - 24, width: pin.width, height: 44 }
    await themes(p, async name => {
      const sample = async () => p.evaluate(async png => {
        const image = new Image()
        image.src = "data:image/png;base64," + png
        await image.decode()
        const c = document.createElement("canvas")
        c.width = image.width
        c.height = image.height
        const ctx = c.getContext("2d")
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, c.width, c.height).data
        if (!window.beforeHover) window.beforeHover = pixels
        return pixels.reduce((n, v, i) => n + (Math.abs(v - beforeHover[i]) > 8), 0)
      }, (await p.screenshot({ clip })).toString("base64"))
      await p.evaluate(() => { window.beforeHover = null })
      await sample()
      await p.locator('.bubble[data-mid="3"]').hover()
      for (let i = 0; i < 3; ++i)
        assert.ok((await sample()) < 24, name)
      if (process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + "/hover-" + name + ".png" })
      await p.mouse.move(5, 5)
    })
  },
}
