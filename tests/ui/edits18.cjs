// Edits 18, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const moving = (p) => p.evaluate(() => document.documentElement.removeAttribute("data-still"))
// Where the words of the empty field and everything under it are seen in every frame.
const film = (p, act) => p.evaluate(async (act) => {
  const field = document.querySelector('.seeker input')
  const seen = (e) => {
    let k = 1
    for (let n = e; n && n !== document.body; n = n.parentElement) k *= getComputedStyle(n).opacity
    return k
  }
  const frame = () => {
    const word = document.querySelector(".seeker > .rest > span")
    const letters = document.createRange()
    if (word) letters.selectNode(word.lastChild)
    const list = document.querySelector("aside > .dialog-list:not(.ebbing) [data-virtuoso-scroller]")
    const line = document.querySelector("aside > .folders:not(.ebbing) > i")
    return {
      pages: document.querySelectorAll("aside > .turned").length,
      // How far the strip of the folders and the line under the open one have come.
      strip: line && [Math.round(line.parentElement.scrollLeft), Math.round(line.getBoundingClientRect().left)].join(),
      first: list.querySelector(".dialog-row")?.getBoundingClientRect().top >= list.getBoundingClientRect().top - 1,
      word: word && seen(word) > 0.02 && word.checkVisibility({ visibilityProperty: true }) ? Math.round(letters.getBoundingClientRect().left * 10) / 10 : null,
      list: Math.round(list.getBoundingClientRect().top * 10) / 10,
      shown: Math.round(seen(list) * 100) / 100,
      parts: [...document.querySelectorAll("aside > :is(.folders, .find-more)")].map((e) => e.className + " " + Math.round(e.getBoundingClientRect().top) + " " + Math.round(seen(e) * 100) / 100),
    }
  }
  const write = (text) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  }
  const frames = [frame()]
  for (const [what, text] of act) what === "write" ? write(text) : field[what]()
  for (const end = performance.now() + 700; performance.now() < end; ) {
    await new Promise(requestAnimationFrame)
    frames.push(frame())
  }
  return frames
}, act)
// The longest way between two frames next to each other, as a part of the whole way.
const leap = (row) => {
  const all = row.filter((x) => x !== null)
  const whole = Math.abs(all.at(-1) - all[0])
  let most = 0
  for (let i = 1; i < row.length; i++) if (row[i] !== null && row[i - 1] !== null) most = Math.max(most, Math.abs(row[i] - row[i - 1]))
  return { whole, most }
}
// Nothing stands at once where it was not in the frame before. Under a load a frame may be
// long, so only the way that is made in one step is a jump.
const soft = (row, what) => {
  const { whole, most } = leap(row)
  assert.ok(whole > 5, what + " does not move: " + JSON.stringify(row.slice(0, 5)))
  assert.ok(most < whole * 0.7, what + " jumps by " + most + " of " + whole)
}
const folders = (p) => p.evaluate(() => {
  state.folders = [5, 6, 7, 8, 9].map((id) => ({ id, name: { text: "Папка " + id, entities: [] }, icon: "", color: 0, unread: 0, loud: true, more: false, chats: [1, 2], pinned: [] }))
  bump()
})
module.exports = {
  async "edits18: the word of the search goes to its place and back"(p) {
    await moving(p)
    const word = (f) => f.map((x) => x.word)
    const into = word(await film(p, [["focus"]])), out = word(await film(p, [["blur"]]))
    soft(into, "the word")
    soft(out, "the word")
    // It ends where the writing begins, and comes back to the middle.
    const field = await p.locator(".seeker").boundingBox()
    assert.ok(Math.abs(into.at(-1) - field.x - 15) < 1, "the word is not at the edge: " + (into.at(-1) - field.x))
    assert.equal(out.at(-1), into[0])
    // The first letter never lies over it.
    const written = word(await film(p, [["focus"], ["write", "ан"]]))
    assert.deepEqual(written.slice(1).filter((x) => x !== null), [])
    // The text goes away together with the focus: the word goes to the middle, it is not there at once.
    const left = word(await film(p, [["write", ""], ["blur"]]))
    soft(left, "the word after the text")
    assert.equal(left.at(-1), into[0])
  },
  async "edits18: the chats come back after a search without a jump"(p) {
    await moving(p)
    const top = (f) => f.map((x) => x.list)
    for (const text of ["ан", "", "ан", ""]) soft(top(await film(p, [["write", text]])), "the list")
    // Nothing of the former list is left.
    assert.equal(await p.locator("aside > .ebbing").count(), 0)
    // Turned back half way, it goes on from where it is.
    const turned = await p.evaluate(async () => {
      const field = document.querySelector(".seeker input")
      const list = () => document.querySelector("aside > .dialog-list:not(.ebbing) [data-virtuoso-scroller]").getBoundingClientRect().top
      const write = (text) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, text)
        field.dispatchEvent(new Event("input", { bubbles: true }))
      }
      write("ан")
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
      const before = list()
      write("")
      return [before, list()]
    })
    assert.ok(Math.abs(turned[0] - turned[1]) < 2, "a movement turned back jumps: " + turned)
  },
  async "edits18: the folders are at their places after a search"(p) {
    await moving(p)
    await folders(p)
    await p.locator(".folders button", { hasText: "Папка 9" }).click()
    await p.waitForTimeout(700)
    const stood = (await film(p, [])).at(-1).strip
    assert.ok(+stood.split(",")[0] > 0, "the strip has to be scrolled: " + stood)
    await film(p, [["write", "ан"]])
    const back = await film(p, [["write", ""]])
    assert.deepEqual([...new Set(back.map((f) => f.strip).filter(Boolean))], [stood])
  },
  async "edits18: a search in the archive turns no page"(p) {
    await p.evaluate(() => { dialogs[1].archived = true; bump() })
    await moving(p)
    await p.locator(".archive-head").click()
    await p.locator(".archive-head[data-in]").waitFor()
    await p.waitForTimeout(700)
    for (const text of ["ан", ""]) {
      const f = await film(p, [["write", text]])
      assert.equal(Math.max(...f.map((x) => x.pages)), 0, "a page turns at «" + text + "»")
    }
    await p.locator(".archive-head[data-in]").waitFor()
  },
  async "edits18: what was found is shown from its beginning"(p) {
    await p.evaluate(() => {
      for (let i = 100; i < 200; i++) dialogs.push({ ...structuredClone(dialogs[1]), id: i, peer: i, title: "Анна " + i, pinned: false })
      bump()
    })
    await moving(p)
    await p.locator("aside [data-virtuoso-scroller]").evaluate((e) => (e.scrollTop = 3000))
    await p.waitForTimeout(300)
    for (const text of ["анна", "анна 1", ""]) {
      const f = await film(p, [["write", text]])
      assert.equal(f.at(-1).first, true, "the beginning is not seen at «" + text + "»")
      assert.equal(await p.locator("aside [data-virtuoso-scroller]").evaluate((e) => e.scrollTop), 0)
    }
  },
}
