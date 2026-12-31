const assert = require("node:assert/strict")
const { message } = require("./mock.cjs")

// Four times slower, so that a busy computer still draws the steps in between.
async function slowly(p) {
  await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
  const cdp = await p.context().newCDPSession(p)
  await cdp.send("Animation.enable")
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.25 })
}
// What `read` tells about every frame while something is done.
async function frames(p, read, act, wait = 1700) {
  await p.evaluate((read) => {
    const look = new Function("return " + read)()
    window.seen = []
    const id = (window.watching = (window.watching ?? 0) + 1)
    const step = () => {
      if (watching !== id) return
      // After everything that follows a change of sizes, as it is drawn.
      setTimeout(() => watching === id && seen.push(look()))
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, read.toString())
  await p.waitForTimeout(80)
  await act()
  await p.waitForTimeout(wait)
  return p.evaluate(() => (watching++, seen))
}
// It goes from one number to the other: some steps lie between, none of them is the most of the way.
function smooth(list, name) {
  const [from, to] = [list[0], list.at(-1)], way = Math.abs(to - from)
  assert.ok(way > 3, name + ": nothing has changed, " + from)
  const between = new Set(list.filter((n) => Math.abs(n - from) > 1 && Math.abs(n - to) > 1).map(Math.round))
  assert.ok(between.size >= 3, name + ": at once, " + JSON.stringify([...new Set(list)]))
  const over = list.map((n) => (n - from) / (to - from))
  assert.ok(over.every((n) => n > -0.15 && n < 1.15), name + ": goes astray, " + JSON.stringify([...new Set(list)]))
}
const none = (p) => p.locator(".ebbing, .part-gone, [data-growing]").count()
const field = (p) => p.getByRole("textbox", { name: "Сообщение", exact: true })
const answer = async (p) => {
  await p.locator('.bubble[data-mid="1"]').click({ button: "right", position: { x: 14, y: 12 } })
  await p.locator("dialog[open].context .row", { hasText: "Ответить" }).click()
}

module.exports = {
  async "flow: the rows of the settings come and go smoothly"(calm, open) {
    // Where the first row of the next part stands.
    const read = () => {
      const all = [...document.querySelectorAll(".settings .option:not(.ebbing, .ebbing *)")]
      const own = all.findIndex((el) => el.textContent.startsWith("Первой в меню сообщения"))
      const next = all.slice(own + 1).find((el) => !/^(Реакция|Двойной щелчок)/.test(el.textContent))
      return Math.round(next.getBoundingClientRect().top)
    }
    const prepare = async (p) => {
      await p.getByLabel("Меню", { exact: true }).click()
      await p.getByRole("button", { name: "Настройки", exact: true }).click()
      await p.locator(".settings .row", { hasText: "Настройки чатов" }).first().click()
      const turn = p.getByRole("switch", { name: "Первой в меню сообщения" })
      await turn.waitFor()
      await p.waitForTimeout(900)
      // A press from here does not scroll the page first.
      return () => turn.evaluate((el) => el.click())
    }
    // Without movement it is all there at once.
    let press = await prepare(calm)
    const seen = await frames(calm, read, press, 400)
    assert.equal(new Set(seen).size, 2, JSON.stringify([...new Set(seen)]))
    assert.equal(await none(calm), 0)

    const { page: p } = await open([message(1, "Привет")], { settings: { animations: true } })
    press = await prepare(p)
    await slowly(p)
    // The page is longer than the window: there everything moves by itself.
    for (const height of [740, 1400]) {
      await p.setViewportSize({ width: 1000, height })
      await p.waitForTimeout(300)
      smooth(await frames(p, read, press), "rows go, " + height)
      smooth(await frames(p, read, press), "rows come, " + height)
      const was = await p.evaluate(read)
      await press()
      await p.waitForTimeout(200)
      await press()
      await p.waitForTimeout(1700)
      assert.equal(await p.evaluate(read), was)
      assert.equal(await none(p), 0)
    }
  },
  async "flow: an answered message comes into the field and leaves it"(p) {
    const read = () => document.querySelector(".composer .line-pill").getBoundingClientRect().height
    const low = () => p.evaluate(() => document.querySelector(".composer .line-pill").getBoundingClientRect().bottom)
    await field(p).waitFor()
    await slowly(p)
    const [tall, floor] = [await p.evaluate(read), await low()]
    smooth(await frames(p, read, () => answer(p), 2600), "answer comes")
    assert.equal(await p.locator(".context-line:not(.ebbing)").count(), 1)
    assert.equal(await low(), floor)
    await field(p).focus()
    smooth(await frames(p, read, () => p.keyboard.press("Escape")), "answer goes")
    // Closed again before it has come.
    await answer(p)
    await p.locator(".context-line:not(.ebbing)").waitFor()
    await field(p).focus()
    await p.keyboard.press("Escape")
    await p.waitForTimeout(1700)
    assert.equal(await p.evaluate(read), tall)
    assert.equal(await low(), floor)
    assert.equal(await none(p), 0)
  },
  async "flow: a message grows together with its reactions, tasks and answers"(p) {
    await p.evaluate(() => {
      const task = (id, text) => ({ id, text, entities: [], at: 0, by: "" })
      const option = (text) => ({ text, percent: 0, chosen: false, right: false, busy: false })
      const more = { ...blank, date: Math.floor(Date.now() / 1000), out: false, plain: false }
      chats[1].push(
        { ...more, id: 301, text: "Опрос", poll: { question: "Куда едем?", options: [option("Горы"), option("Море")], total: 0, anonymous: true, quiz: false, multiple: false, closed: false, seen: false } },
        { ...more, id: 302, text: "Список", todo: { title: "На дачу", entities: [], add: true, mark: true, tasks: [task(1, "Уголь"), task(2, "Плед")] } },
      )
      bump()
    })
    await p.locator('[data-mid="302"]').waitFor()
    const down = p.locator(".jump")
    if (await down.count()) await down.click()
    await slowly(p)
    // What has come lately moves in now.
    await p.waitForTimeout(2600)
    // How tall the message is, and how far the end of the chat is from the lower edge.
    const read = () => {
      const pane = document.querySelector("#timeline [data-virtuoso-scroller]")
      const tall = (id) => document.querySelector(`#timeline .bubble[data-mid="${id}"]`).getBoundingClientRect().height
      return [tall(301), tall(302), Math.round(pane.scrollHeight - pane.scrollTop - pane.clientHeight)]
    }
    const change = (what) => () => p.evaluate((what) => (new Function(what)(), bump()), what)
    const list = "const m = chats[1].at(-1), poll = chats[1].at(-2).poll;"
    for (const [name, part, what] of [
      ["a task comes", 1, "m.todo.tasks.push({ id: 3, text: 'Вода', entities: [], at: 0, by: '' })"],
      ["a task goes", 1, "m.todo.tasks.pop()"],
      ["a reaction comes", 1, "m.reactions = [{ emoji: '🔥', custom: null, paid: false, count: 1, chosen: true }]"],
      ["a reaction goes", 1, "m.reactions = []"],
      ["an answer of a poll", 0, "poll.total = 4; poll.seen = true; Object.assign(poll.options[0], { percent: 25 }); Object.assign(poll.options[1], { percent: 75, chosen: true })"],
    ]) {
      const seen = await frames(p, read, change(list + what))
      if (part) smooth(seen.map((s) => s[part]), name)
      assert.ok(seen.every((s) => Math.abs(s[2]) <= 1), name + ": the end is lost, " + JSON.stringify([...new Set(seen.map((s) => s[2]))]))
      assert.equal(await none(p), 0, name)
    }
    assert.deepEqual(await p.locator('[data-mid="301"] .poll em').allTextContents(), ["25%", "75%"])
  },
}
