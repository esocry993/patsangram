// Choosing messages by dragging over them, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const bar = (p) => p.locator(".pick-bar:not(.leaving)")
const chosen = (p) => p.locator('.entry[aria-selected="true"] .bubble').evaluateAll((l) => l.map((e) => Number(e.dataset.mid)))
const fill = (p, n) =>
  p.evaluate((n) => {
    chats[1] = Array.from({ length: n }, (_, i) => ({ ...window.blank, id: 1000 + i, date: 1766830000 + i * 20, out: i % 5 === 4, text: i % 7 ? "Строка номер " + i : "Длинная строка номер " + i + ", в которой есть что выделить мышью и прочитать", plain: true }))
    bump()
  }, n)
const row = (p, id) => p.locator(`.bubble[data-mid="${id}"]`)
// The empty place beside a message.
const beside = async (p, id) => {
  const [b, list] = [await row(p, id).boundingBox(), await p.locator("#timeline").boundingBox()]
  const right = b.x + b.width < list.x + list.width - 60
  return [right ? list.x + list.width - 24 : list.x + 24, b.y + b.height / 2]
}
const middle = async (p, id) => {
  const b = await row(p, id).boundingBox()
  return [b.x + b.width / 2, b.y + b.height / 2]
}
const words = async (p, id) => {
  const b = await row(p, id).locator(".rich").boundingBox()
  return [b.x + 30, b.y + 10]
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

module.exports = {
  async "dragging beside the messages chooses them one after another"(p) {
    await fill(p, 40)
    await row(p, 1039).waitFor()
    await p.waitForTimeout(500)
    await p.mouse.move(...(await beside(p, 1036)))
    await p.mouse.down()
    // A press that is not quite still chooses nothing.
    await p.mouse.move((await beside(p, 1036))[0] + 4, (await beside(p, 1036))[1] + 3)
    await p.waitForTimeout(60)
    assert.deepEqual(await chosen(p), [])
    for (const id of [1035, 1034, 1033, 1032]) {
      await p.mouse.move(...(await middle(p, id)))
      await p.waitForFunction((n) => document.querySelectorAll('.entry[aria-selected="true"]').length === n, 1037 - id)
    }
    assert.deepEqual(await chosen(p), range(1032, 1036))
    await bar(p).getByText("5 сообщений").waitFor()
    await shot(p, "sweep")
    // Back again, and past the place where it began.
    await p.mouse.move(...(await middle(p, 1035)))
    await p.waitForFunction(() => document.querySelectorAll('.entry[aria-selected="true"]').length === 2)
    await p.mouse.move(...(await middle(p, 1038)))
    await p.waitForFunction(() => document.querySelectorAll('.entry[aria-selected="true"]').length === 3)
    await p.mouse.up()
    assert.deepEqual(await chosen(p), range(1036, 1038))
    // Then with Shift and by single presses, as before.
    await row(p, 1034).click()
    await bar(p).getByText("4 сообщения").waitFor()
    // From a chosen one the same movement takes them away, and the last of them ends it all.
    await p.mouse.move(...(await middle(p, 1038)))
    await p.mouse.down()
    await p.mouse.move(...(await middle(p, 1037)), { steps: 3 })
    await p.mouse.up()
    assert.deepEqual(await chosen(p), [1034, 1036])
    await row(p, 1034).click()
    await bar(p).getByText("1 сообщение").waitFor()
    await row(p, 1036).click()
    await bar(p).waitFor({ state: "detached" })
    await p.locator(".composer textarea").waitFor()
    assert.equal(await p.locator("#timeline[data-picking]").count(), 0)
  },
  async "words are selected inside a message, and messages outside of it"(p) {
    await fill(p, 40)
    await row(p, 1035).waitFor()
    await p.waitForTimeout(500)
    const picked = () => p.evaluate(() => getSelection().toString())
    const [x, y] = await words(p, 1035)
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + 90, y, { steps: 5 })
    const top = (await row(p, 1035).boundingBox()).y
    const some = await picked()
    assert.ok(some.length > 5 && "Длинная строка номер 35".includes(some.slice(0, 5)), some)
    assert.deepEqual(await chosen(p), [])
    // The cursor leaves the message: now the messages are chosen and no words.
    await p.mouse.move(...(await middle(p, 1033)), { steps: 4 })
    await bar(p).getByText("3 сообщения").waitFor()
    assert.equal(await picked(), "")
    // The line for a message has become another one, the chat has not moved.
    assert.ok(Math.abs((await row(p, 1035).boundingBox()).y - top) < 0.6)
    // And back in it the words are selected again.
    await p.mouse.move(x + 60, y, { steps: 4 })
    await bar(p).waitFor({ state: "detached" })
    assert.ok((await picked()).length > 3)
    await p.mouse.up()
    await p.waitForTimeout(80)
    assert.ok((await picked()).length > 3)
    assert.deepEqual(await chosen(p), [])
    // Words are copied as before.
    await p.keyboard.press("Control+c")
    assert.ok("Длинная строка номер 35".includes((await p.evaluate(() => navigator.clipboard.readText())).slice(0, 4)))
  },
  async "near the edge the list goes on by itself while messages are chosen"(p) {
    await fill(p, 260)
    await row(p, 1259).waitFor()
    await p.waitForTimeout(500)
    const list = p.locator("#timeline [data-virtuoso-scroller]")
    const top = () => list.evaluate((e) => e.scrollTop)
    const from = await top()
    const [x, y] = await beside(p, 1257)
    const head = await p.locator(".chat-head").boundingBox()
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x, head.y + head.height + 40, { steps: 6 })
    await p.waitForTimeout(350)
    const slow = from - (await top())
    await p.mouse.move(x, 2, { steps: 2 })
    await p.waitForTimeout(350)
    const fast = from - slow - (await top())
    assert.ok(slow > 20 && fast > slow, [slow, fast].join())
    const n = async () => Number((await bar(p).locator("b").innerText()).match(/\d+/)[0])
    assert.ok((await n()) > 12, String(await n()))
    // Telegram takes a hundred at once, the ones next to the beginning.
    await p.waitForFunction(() => /^100 /.test(document.querySelector(".pick-bar b").innerText), null, { timeout: 8000 })
    await p.mouse.move(x, 300)
    await p.waitForTimeout(120)
    const still = await top()
    await p.waitForTimeout(250)
    assert.equal(await top(), still)
    await p.mouse.up()
    const left = await n()
    assert.ok(left > 80 && left <= 100, String(left))
    await p.keyboard.press("Escape")
    await bar(p).waitFor({ state: "detached" })
  },
  async "a photo is not opened by a drag, and a voice is not chosen by its slider"(p) {
    const photo = p.locator(".bubble .picture").first()
    await photo.scrollIntoViewIfNeeded()
    await p.waitForTimeout(400)
    const b = await photo.boundingBox()
    const at = [b.x + b.width / 2, b.y + b.height / 2]
    await p.mouse.move(...at)
    await p.mouse.down()
    await p.mouse.move(at[0], at[1] + 30, { steps: 4 })
    await bar(p).getByText("1 сообщение").waitFor()
    await p.mouse.up()
    await p.waitForTimeout(150)
    assert.equal(await p.evaluate(() => window.invoked.filter(([c]) => c === "viewer").length), 0)
    await bar(p).getByText("1 сообщение").waitFor()
    // The bar goes away softly, over the message line that is there at once.
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    await photo.click()
    await p.locator(".pick-bar.leaving").waitFor()
    assert.equal(await p.locator(".composer textarea").count(), 1)
    const low = () => p.evaluate(() => document.querySelector(".conversation").style.getPropertyValue("--low"))
    const during = await low()
    await p.locator(".pick-bar").waitFor({ state: "detached" })
    assert.equal(await low(), during)
    // A press without a movement opens the photo as always.
    await photo.click()
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "viewer"))
    const wave = p.locator(".voice [role=slider], .voice input").first()
    if (await wave.count()) {
      const w = await wave.boundingBox()
      await p.mouse.move(w.x + 5, w.y + w.height / 2)
      await p.mouse.down()
      await p.mouse.move(w.x + 60, w.y + 60, { steps: 4 })
      await p.mouse.up()
      assert.deepEqual(await chosen(p), [])
    }
  },
}
