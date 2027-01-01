// Edits 17, the small ones: faces under the mouse, moving pictures of a chat that is left, stickers
// without a name, the row of the archive, the bang of the first entrance. Run by rich.cjs.
const assert = require("node:assert/strict")
const { message, file, mini } = require("./mock.cjs")
const give = (p, list, chat = {}) => p.evaluate(([list, chat]) => {
  Object.assign(dialogs[0], chat)
  chats[1] = list
  bump()
}, [list, chat])
const moving = async (p) => {
  await p.evaluate(() => {
    const key = "potsangram.settings"
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), animations: true }))
  })
  await p.reload()
  await p.locator('[data-mid="9"]').waitFor({ timeout: 12000 })
  await p.waitForFunction(() => getComputedStyle(document.querySelector("#timeline .scroll-area")).opacity === "1")
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).last().click()

// How light the middle of a face is, as it is seen on the screen.
async function light(p, box) {
  const clip = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25, width: box.width * 0.5, height: box.height * 0.5 }
  const shot = (await p.screenshot({ clip })).toString("base64")
  return p.evaluate(async (shot) => {
    const image = new Image()
    image.src = "data:image/png;base64," + shot
    await image.decode()
    const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
    const g = c.getContext("2d")
    g.drawImage(image, 0, 0)
    const all = g.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < all.length; i++) if (i % 4 !== 3) sum += all[i]
    return sum / (all.length * 0.75)
  }, shot)
}
// Every face that is seen in this window keeps its colours under the mouse.
async function calm(p, where, within = "body") {
  const faces = await p.locator(`${within} .avatar`).all()
  let checked = 0
  for (const face of faces) {
    if (!(await face.isVisible())) continue
    const box = await face.boundingBox()
    const seen = await face.evaluate((e) => {
      const r = e.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return !!top && (e.contains(top) || top.contains(e))
    })
    if (!seen) continue
    await p.mouse.move(0, 0)
    await p.waitForTimeout(220)
    const before = await light(p, box)
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await p.waitForTimeout(260)
    const after = await light(p, box)
    assert.ok(Math.abs(after - before) < 0.7, `${where}: ${before.toFixed(1)} -> ${after.toFixed(1)}`)
    checked++
  }
  assert.ok(checked, where + ": no faces")
}

// The ways into a new installation. The last step is told by Telegram.
const code = { phone: "79000000000", way: "sms", length: 5 }
const ways = {
  code: [{ step: "code", details: code }],
  password: [{ step: "code", details: code }, { step: "password", details: { hint: "кличка" } }],
  "QR code": [{ step: "qr", details: { link: "tg://login?token=" + "1".repeat(43) } }],
  "QR code and password": [{ step: "qr", details: { link: "tg://login?token=" + "1".repeat(43) } }, { step: "password", details: {} }],
  mail: [{ step: "email" }, { step: "emailCode", details: { mail: "a***@example.com", length: 6 } }],
}
// The pictures of the bang that have been drawn, counted from the beginning of the page.
const count = (p) => p.evaluate(() => {
  window.fire = 0
  window.lit = 0
  const { clearRect } = CanvasRenderingContext2D.prototype
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.matches(".blast")) window.fire++
    return clearRect.apply(this, args)
  }
})
const fire = (p) => p.evaluate(() => window.fire)
const entrance = async (open, more = {}) => {
  const { page, errors } = await open([message(9, "Привет")], { bang: true, step: "phone", settings: { animations: true }, ...more })
  await page.evaluate(() => localStorage.setItem("potsangram.met", "1"))
  await page.locator("h1").first().waitFor()
  await count(page)
  return { page, errors }
}
const tell = (p, patch) => p.evaluate((x) => window.tell(x), patch)
const marked = (p) => p.evaluate(() => localStorage.getItem("potsangram.blast"))
const over = async (p) => {
  await p.locator(".blast").waitFor({ state: "attached" })
  await p.locator(".blast").waitFor({ state: "detached", timeout: 9000 })
}

module.exports = {
  async "edits17: no face turns lighter under the mouse"(p) {
    await p.evaluate(() => {
      Object.assign(dialogs[0], { avatar: 501, kind: "group" })
      Object.assign(dialogs[1], { avatar: 502 })
      dialogs.find((d) => d.id === 7).avatar = 501
      bump()
    })
    await give(p, [
      message(61, "Привет", [], { out: false, sender: "Аня", from: 11, avatar: 501 }),
      message(62, "И тебе", [], { out: false, sender: "Вера", from: 12, avatar: 502 }),
    ])
    await p.locator('[data-mid="62"] .author img').waitFor()
    await calm(p, "list of chats", ".dialog-list")
    await calm(p, "head of a chat", ".chat-head")
    await calm(p, "messages of a group", "#timeline")
    await p.locator(".dialog-row", { hasText: "Иван" }).click()
    await p.locator(".chat-head > .person", { hasText: "Иван" }).click()
    await p.locator(".portrait-photo img").waitFor()
    await calm(p, "profile", "dialog.profile")
    // It is still a button.
    assert.equal(await p.locator(".portrait-photo").first().evaluate((e) => getComputedStyle(e).cursor), "pointer")
    await p.keyboard.press("Escape")
    await p.locator("dialog.profile:not(.leaving)").waitFor({ state: "detached" })
    await p.getByLabel("Меню", { exact: true }).click()
    await calm(p, "menu", ".drawer")
    await click(p, "Настройки")
    await calm(p, "settings", "dialog[open]")
    await p.locator(".settings .row", { hasText: "Мой аккаунт" }).click()
    await p.locator(".own-photo .avatar").waitFor()
    await calm(p, "own account", ".own-photo")
    await p.locator("dialog[open] .step-back").last().click()
    await p.locator(".settings .me").click()
    await p.locator("dialog.profile .portrait-photo img").waitFor()
    await calm(p, "own profile", "dialog.profile")
    await p.keyboard.press("Escape")
    await p.locator(".settings .me").waitFor()
    await p.keyboard.press("Escape")
    await p.locator("dialog[open]").waitFor({ state: "detached" })
    await p.locator(".dialog-row", { hasText: "Тест" }).click()
    await p.locator(".chat-head > .person", { hasText: "Тест" }).click()
    await p.locator("dialog.profile .crewman").first().waitFor()
    await calm(p, "members of a group", "dialog.profile")
    await p.keyboard.press("Escape")
  },
  async "edits17: a moving picture leaves with its chat as it was"(p) {
    await moving(p)
    await p.evaluate((list) => (chats[2] = list), [message(21, "Следующий чат")])
    const more = { mini: mini.photo1, width: 480, height: 300, duration: 4 }
    const kinds = {
      gif: file("gif", "video.webm", more),
      video: file("video", "video.webm", more),
      "video sticker": file("clip", "video.webm", { width: 512, height: 512 }),
      "animated sticker": file("tgs", "x", { key: "good", width: 512, height: 512 }),
      round: file("round", "video.webm", { ...more, width: 384, height: 384, heard: true }),
    }
    for (const [kind, attachment] of Object.entries(kinds)) {
      const first = p.locator(".dialog-row", { hasText: "Тест" })
      if ((await first.getAttribute("aria-current")) !== "true") await first.click()
      await give(p, [message(11, "Файл", [], { plain: false, caption: "", attachment, out: false })])
      const shown = p.locator('#timeline [data-mid="11"] :is(video, canvas)').first()
      await shown.waitFor().catch((x) => assert.fail(kind + ": " + x.message))
      if (kind === "animated sticker") await p.waitForFunction(() => document.querySelector('[data-mid="11"] [data-drawn] canvas'))
      else await p.waitForFunction(() => document.querySelector('[data-mid="11"] video').readyState >= 2)
      await p.waitForTimeout(400)
      const seen = await p.evaluate(async () => {
        const picture = document.querySelector('#timeline [data-mid="11"] :is(video, canvas)')
        window.left = picture
        const alive = () =>
          picture.matches("video")
            ? !!picture.getAttribute("src") && picture.readyState >= 2 && picture.videoWidth > 0
            : !!picture.closest("[data-drawn]") && picture.width >= picture.offsetWidth * devicePixelRatio - 1
        const frames = [alive()]
        ;[...document.querySelectorAll(".dialog-row")].find((e) => e.textContent.includes("Иван")).click()
        for (const end = performance.now() + 700; performance.now() < end; ) {
          await new Promise(requestAnimationFrame)
          if (picture.isConnected) frames.push(alive())
        }
        return { frames: frames.length, bad: frames.filter((x) => !x).length, stays: picture.isConnected }
      })
      // The chat before is seen until the next one has been laid out, and then goes in one frame.
      assert.ok(seen.frames > 1, kind + " " + JSON.stringify(seen))
      assert.deepEqual([seen.bad, seen.stays], [0, false], kind + " " + JSON.stringify(seen))
      // Then it gives back what it held.
      if (kind !== "animated sticker") await p.waitForFunction(() => !window.left.getAttribute("src"))
    }
  },
  async "edits17: a round video that is heard leaves with its chat on its last frame"(p) {
    await moving(p)
    await p.evaluate((list) => (chats[2] = list), [message(21, "Следующий чат")])
    await give(p, [message(11, "Кружок", [], { plain: false, caption: "", out: false, attachment: file("round", "video.webm", { mini: mini.photo1, width: 384, height: 384, duration: 4, heard: true }) })])
    await p.getByLabel("Смотреть со звуком").click()
    await p.waitForFunction(() => document.querySelector('[data-mid="11"] .round-film video[data-seen]')?.currentTime > 0.4)
    const seen = await p.evaluate(async () => {
      const box = document.querySelector('#timeline [data-mid="11"] .round-film')
      ;[...document.querySelectorAll(".dialog-row")].find((e) => e.textContent.includes("Иван")).click()
      const frames = []
      for (const end = performance.now() + 700; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        if (!box.isConnected) continue
        const c = box.querySelector("canvas")
        const film = box.querySelector("video")
        frames.push(film ? "film" : c && c.width >= c.offsetWidth * devicePixelRatio && c.offsetWidth >= 200 ? "last" : "gone")
      }
      return [...new Set(frames)]
    })
    // The next chat comes in one frame: until then the film is there, running or on its last frame, never an empty circle.
    assert.ok(seen.length && !seen.includes("gone"), seen.join(" "))
    // The one that is heard goes on.
    await p.locator(".round-video.afloat video").waitFor()
    await p.getByLabel("Пауза").first().waitFor()
  },
  async "edits17: a sticker, a large emoji and a round video in a group have no name"(p) {
    const clip = { plain: false, caption: "", out: false }
    const list = [
      message(51, "Стикер", [], { ...clip, attachment: file("sticker", "ava1.png"), sender: "Аня", from: 11, avatar: 501 }),
      message(52, "🙂", [], { attachment: file("tgs", "x", { key: "good" }), out: false, sender: "Вера", from: 12, avatar: 502 }),
      message(53, "Кружок", [], { ...clip, attachment: file("round", "video.webm", { width: 384, height: 384, duration: 3, heard: true }), sender: "Глеб", from: 13 }),
      // Somebody writes in the name of a channel.
      message(54, "Стикер", [], { ...clip, attachment: file("sticker", "ava2.png"), sender: "Новости гор", from: 0, origin: { chat: -50 } }),
      message(55, "Привет", [], { out: false, sender: "Зоя", from: 14 }),
      message(56, "Стикер", [], { ...clip, attachment: file("sticker", "ava2.png"), sender: "Лена", from: 15, forward: "Пётр" }),
      message(57, "Фото", [], { ...clip, attachment: file("photo", "photo1.jpg", { width: 640, height: 430 }), sender: "Рома", from: 16 }),
    ]
    await p.setViewportSize({ width: 1080, height: 1900 })
    await give(p, list, { kind: "group" })
    await p.locator('[data-mid="51"] .sticker-art').waitFor()
    await p.locator('[data-mid="57"]').waitFor()
    const parts = (id) => p.locator(`[data-mid="${id}"]`).evaluate((e) => [".name", ".author .avatar", "time"].map((s) => e.querySelectorAll(s).length))
    for (const id of [51, 52, 53, 54, 56]) assert.deepEqual(await parts(id), [0, 1, 1], "message " + id)
    // Words and photos are signed as before.
    for (const id of [55, 57]) assert.deepEqual(await parts(id), [1, 1, 1], "message " + id)
    assert.equal(await p.locator('[data-mid="56"] .forwarded').count(), 1)
    // The picture begins where the message begins: there is no room left for a name.
    const [box, art] = await Promise.all([p.locator('[data-mid="51"]').boundingBox(), p.locator('[data-mid="51"] .sticker-art').boundingBox()])
    assert.ok(Math.abs(box.y - art.y) < 1, `${box.y} ${art.y}`)
    // The face is still the way to the person.
    await p.getByLabel("Профиль: Аня").click()
    await p.locator("dialog.profile").waitFor()
    await p.keyboard.press("Escape")
    // The same in a channel.
    await give(p, [message(58, "Стикер", [], { ...clip, attachment: file("sticker", "ava1.png"), sender: "Канал" }), message(59, "Привет", [], { out: false, sender: "Канал", date: 1.7e9 })], { kind: "channel", channel: true })
    await p.locator('[data-mid="58"] .sticker-art').waitFor()
    assert.equal(await p.locator('[data-mid="58"] .name').count(), 0)
  },
  async "edits17: only the sign of the archive moves, its words stand"(p) {
    await moving(p)
    await p.evaluate(() => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Старое", archived: true, unread: 4 })
      bump()
    })
    const row = p.locator("aside .archive-head")
    await row.waitFor()
    await p.mouse.move(600, 400)
    // Where the words are seen in every frame, and how many times they are.
    const film = (presses) => p.evaluate(async (presses) => {
      const frames = []
      const words = () => [...document.querySelectorAll("aside .archive-head b")].filter((e) => {
        for (let el = e; el; el = el.parentElement) if (+getComputedStyle(el).opacity < 0.05) return false
        return e.checkVisibility({ visibilityProperty: true })
      }).map((e) => {
        const r = e.getBoundingClientRect()
        let seen = 1
        for (let el = e; el; el = el.parentElement) seen *= +getComputedStyle(el).opacity
        return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(seen * 100) / 100]
      })
      const press = () => {
        const { x, y } = document.querySelector("aside .archive-head b").getBoundingClientRect()
        document.elementFromPoint(x + 5, y + 5).closest("button").click()
      }
      frames.push(words())
      const from = performance.now()
      let done = 0
      while (performance.now() - from < 900) {
        if (done < presses.length && performance.now() - from >= presses[done]) {
          press()
          done++
        }
        await new Promise(requestAnimationFrame)
        frames.push(words())
      }
      return [...new Set(frames.map((f) => JSON.stringify(f)))]
    }, presses)
    const inside = () => p.locator(".dialog-list:not(.turned *) .dialog-row", { hasText: "Старое" }).count()
    for (const [name, presses, end] of [["in", [0], 1], ["out", [0], 0], ["there and back", [0, 90], 0], ["three quick ones", [0, 60, 130], 1], ["out and in again", [0, 100], 1], ["out at last", [0], 0]]) {
      const seen = await film(presses)
      assert.equal(seen.length, 1, name + ": " + seen.slice(0, 6).join(" "))
      assert.equal(JSON.parse(seen[0]).length, 1, name)
      assert.equal(await inside(), end, name)
      assert.equal(await row.count(), 1, name)
    }
    // The number of chats with something new is there again, and the sign is the box.
    assert.equal(await row.locator("em").innerText(), "1")
    // From the archive to a folder: no such row is there, and the list begins where it was.
    await p.evaluate(() => {
      state.folders = [{ id: 5, name: { text: "Работа", entities: [] }, icon: "Work", unread: 0, loud: true, more: false, chats: [2], pinned: [] }]
      bump()
    })
    const tab = (name) => p.locator(".folders > button", { hasText: name })
    await tab("Работа").click()
    await p.locator(".turned").waitFor({ state: "detached" })
    const place = async () => Math.round((await p.locator(".dialog-list .dialog-row").first().boundingBox()).y)
    const y = await place()
    await tab("Все").click()
    await row.click()
    await p.waitForTimeout(700)
    await tab("Работа").click()
    await p.locator(".archive-head").waitFor({ state: "detached" })
    await p.locator(".turned").waitFor({ state: "detached" })
    assert.equal(await place(), y)
    // The same row under another tab: the words stand again.
    await tab("Все").click()
    await row.click()
    await p.waitForTimeout(700)
    await p.evaluate(() => (window.tab = [...document.querySelectorAll(".folders > button")].find((e) => e.textContent.includes("Все"))))
    const way = await p.evaluate(async () => {
      const seen = new Set()
      window.tab.click()
      for (const end = performance.now() + 700; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        const all = [...document.querySelectorAll("aside .archive-head b")].filter((e) => e.checkVisibility({ visibilityProperty: true }))
        seen.add(all.map((e) => Math.round(e.getBoundingClientRect().top)).join())
      }
      return [...seen]
    })
    assert.equal(way.length, 1, way.join(" "))
    // Nothing lies over the words either: slowed down, they are the same to the last point.
    const cdp = await p.context().newCDPSession(p)
    await cdp.send("Animation.enable")
    const clip = await row.locator("b").boundingBox()
    const shot = async () => (await p.screenshot({ clip })).toString("base64")
    const differs = (a, b) => p.evaluate(async (two) => {
      const [x, y] = await Promise.all(two.map(async (s) => {
        const image = new Image()
        image.src = "data:image/png;base64," + s
        await image.decode()
        const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
        c.getContext("2d").drawImage(image, 0, 0)
        return c.getContext("2d").getImageData(0, 0, c.width, c.height).data
      }))
      return x.reduce((most, v, i) => Math.max(most, Math.abs(v - y[i])), 0)
    }, [a, b])
    for (const name of ["in", "out"]) {
      const before = await shot()
      await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.05 })
      await p.evaluate(() => [...document.querySelectorAll("aside .archive-head")].at(-1).click())
      for (let i = 0; i < 3; i++) assert.ok((await differs(before, await shot())) < 24, name + ": something covers the words, picture " + i)
      await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 })
      await p.waitForTimeout(900)
      assert.ok((await differs(before, await shot())) < 24, name + ": the words are not the same afterwards")
    }
  },
  async "edits17: the row of the archive comes from where it was pressed in a scrolled list"(p) {
    await moving(p)
    await p.evaluate(() => {
      for (let i = 0; i < 20; i++) dialogs.push({ ...dialogs[1], id: 30 + i, peer: 30 + i, title: "Чат " + i, archived: i > 17 })
      bump()
    })
    await p.locator("aside .archive-head").waitFor()
    const y = (await p.locator("aside .archive-head b").boundingBox()).y
    const list = p.locator(".dialog-list [data-virtuoso-scroller]")
    await list.evaluate((e) => (e.scrollTop = 18))
    await p.waitForFunction((y) => document.querySelector("aside .archive-head b").getBoundingClientRect().top < y - 17, y)
    await p.waitForTimeout(300)
    const way = await p.evaluate(async () => {
      const seen = []
      document.querySelector("aside .archive-head").click()
      for (const end = performance.now() + 500; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        const all = [...document.querySelectorAll("aside .archive-head b")].filter((e) => e.checkVisibility({ visibilityProperty: true }))
        seen.push(all.length === 1 ? all[0].getBoundingClientRect().top : NaN)
      }
      return seen
    })
    assert.ok(way[0] < y - 8 && Math.abs(way.at(-1) - y) < 0.5, [y, way[0], way.at(-1)].join())
    assert.ok(way.every((at, i) => !i || at >= way[i - 1] - 0.1), way.join())
  },
  async "edits17: the sign of the archive turns into the arrow and back"(p) {
    await moving(p)
    await p.evaluate(() => {
      dialogs.push({ ...dialogs[1], id: 30, peer: 30, title: "Старое", archived: true })
      bump()
    })
    const row = p.locator("aside .archive-head")
    await row.waitFor()
    const signs = () => row.evaluate((e) => [...e.querySelectorAll("[data-icon]")].filter((i) => +getComputedStyle(i).opacity > 0.5).map((i) => i.dataset.icon))
    const between = () => p.evaluate(async () => {
      const seen = new Set()
      document.querySelector("aside .archive-head").click()
      for (const end = performance.now() + 500; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        for (const i of document.querySelectorAll("aside .archive-head [data-icon]")) if (i.checkVisibility({ visibilityProperty: true })) seen.add(Math.round(+getComputedStyle(i).opacity * 20))
      }
      return seen.size
    })
    assert.deepEqual(await signs(), ["box"])
    assert.ok(await between() > 5, "the sign changes at once")
    assert.deepEqual(await signs(), ["back"])
    assert.ok(await between() > 5, "the sign changes back at once")
    assert.deepEqual(await signs(), ["box"])
  },
  async "edits17: the first entrance ends with a bang, whatever way it goes"(_, open) {
    for (const [name, steps] of Object.entries(ways)) {
      const { page: q, errors } = await entrance(open)
      for (const s of steps) await tell(q, s)
      assert.equal(await marked(q), null, name)
      // The last thing the person did: a digit, or the mouse beside the code.
      await q.mouse.move(300, 300)
      await tell(q, { step: "ready" })
      await over(q)
      assert.ok((await fire(q)) > 7, name + ": " + (await fire(q)))
      assert.equal(await marked(q), "1", name)
      // A page that is loaded again is no new start.
      await q.evaluate(() => (window.step = "ready"))
      await q.addInitScript(() => (window.step = "ready"))
      await q.reload()
      await q.locator(".dialog-row").first().waitFor()
      await q.waitForTimeout(400)
      assert.equal(await q.locator(".blast").count(), 0, name)
      assert.deepEqual(errors, [], name)
    }
  },
  async "edits17: the first bang waits until somebody looks at the window"(_, open) {
    const { page: q } = await entrance(open)
    await tell(q, ways["QR code"][0])
    // The person is busy with the phone for a while.
    await q.waitForTimeout(5300)
    await tell(q, { step: "ready" })
    await q.locator(".dialog-row").first().waitFor()
    await q.waitForTimeout(700)
    assert.deepEqual([await q.locator(".blast").count(), await marked(q)], [0, null])
    // Another window lies over it: the mouse that goes by does not count.
    await q.evaluate(() => {
      window.away = true
      Object.defineProperty(document, "hidden", { configurable: true, get: () => window.away })
    })
    await q.mouse.move(400, 300)
    await q.waitForTimeout(300)
    assert.deepEqual([await q.locator(".blast").count(), await marked(q)], [0, null])
    await q.evaluate(() => (window.away = false))
    await q.mouse.move(420, 320)
    await over(q)
    assert.ok((await fire(q)) > 7)
    assert.equal(await marked(q), "1")
    await q.mouse.move(440, 320)
    await q.waitForTimeout(300)
    assert.equal(await q.locator(".blast").count(), 0)
  },
  async "edits17: the first bang is seen whole on a computer that is busy with the chats"(_, open) {
    const { page: q } = await entrance(open)
    await q.mouse.move(300, 300)
    // The first list of chats takes all the time of the page, longer than the bang itself.
    await q.evaluate(() => {
      new MutationObserver((_, eye) => {
        if (!document.querySelector(".blast")) return
        eye.disconnect()
        for (const wait of [0, 30]) setTimeout(() => {
          for (const end = performance.now() + 900; performance.now() < end; );
        }, wait)
      }).observe(document.body, { childList: true })
      window.tell({ step: "ready" })
    })
    await over(q)
    assert.ok((await fire(q)) > 7, "frames: " + (await fire(q)))
    assert.equal(await marked(q), "1")
  },
  async "edits17: a bang that was cut short comes again"(_, open) {
    const { page: q } = await entrance(open)
    await q.mouse.move(300, 300)
    await tell(q, { step: "ready" })
    await q.waitForFunction(() => window.fire > 2)
    await q.addInitScript(() => (window.step = "ready"))
    await q.reload()
    await count(q)
    assert.equal(await marked(q), null)
    await q.locator(".dialog-row").first().waitFor()
    await q.mouse.move(320, 300)
    await over(q)
    assert.equal(await marked(q), "1")
  },
  async "edits17: without movement in Windows the first bang is only fire, and without animations there is none"(_, open) {
    const { page: q } = await entrance(open)
    await q.emulateMedia({ reducedMotion: "reduce" })
    await q.mouse.move(300, 300)
    await q.evaluate(() => (window.pushes = undefined))
    await tell(q, { step: "ready" })
    await q.waitForFunction(() => window.fire > 1, undefined, { polling: 5 })
    // No flash over the whole window, and it does not shake.
    const white = await q.locator(".blast").evaluate((c) => {
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, 4)
      return data.reduce((sum, v, i) => (i % 4 === 3 ? sum + v : sum), 0) / (data.length / 4)
    })
    assert.ok(white < 30, "the edge is covered: " + white)
    await q.locator(".blast").waitFor({ state: "detached", timeout: 9000 })
    assert.equal(await q.evaluate(() => window.pushes), undefined)
    assert.equal(await marked(q), "1")
    // Turned off in the program itself: this is what the person has asked for.
    const { page: off } = await entrance(open, { settings: { animations: false } })
    await off.mouse.move(300, 300)
    await tell(off, { step: "ready" })
    await off.locator(".dialog-row").first().waitFor()
    await off.mouse.move(320, 300)
    await off.waitForTimeout(500)
    assert.deepEqual([await off.locator(".blast").count(), await marked(off)], [0, null])
  },
}
