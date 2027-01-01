// Edits 20: the pictures of the emoji, see emoji.rs. Run by rich.cjs.
const assert = require("node:assert/strict")
const faces = (p) => p.evaluate(() => [...document.fonts].filter((f) => /Potsangram (Emoji|Keycaps)/.test(f.family)).map((f) => [f.family.replaceAll('"', ""), f.unicodeRange, f.status]))
const ready = (p) => p.evaluate(() => document.fonts.load("20px 'Potsangram Emoji'", "🙂"))
// The address of the font the page came with.
const font = (p) => p.evaluate(() => {
  for (const sheet of document.styleSheets)
    for (const rule of sheet.cssRules)
      if (rule instanceof CSSFontFaceRule && /Potsangram Emoji/.test(rule.cssText))
        return new URL(rule.style.getPropertyValue("src").match(/url\("?([^")]+)/)[1], sheet.href).pathname
})
module.exports = {
  async "edits20: the emoji get other pictures while the window is open, and better ones after them"(p) {
    await ready(p)
    const before = await faces(p)
    assert.equal(before.length, 2)
    const row = p.locator(".dialog-row").first()
    const was = await row.boundingBox()
    const path = await font(p)
    assert.match(path, /^\/assets\/emoji-[\w-]+\.ttf$/)
    for (const count of [1, 2]) {
      await p.waitForFunction((seen) => window.askedEmoji === seen, count - 1)
      const asked = p.waitForResponse((r) => r.url().endsWith(path + "?" + count))
      await p.evaluate(([count, path]) => window.freshEmoji([count, path]), [count, path])
      await asked
      await p.waitForFunction((seen) => window.askedEmoji === seen, count)
      // The former ones are gone: each of them is long.
      const all = await faces(p)
      assert.equal(all.length, 4)
      const after = all.slice(2)
      // The same letters as before, and the one on the screen is ready before it is shown.
      assert.deepEqual(after.map((f) => f.slice(0, 2)), before.map((f) => f.slice(0, 2)))
      assert.equal(after[0][2], "loaded")
      assert.deepEqual(await row.boundingBox(), was)
    }
  },
  async "edits20: a font that cannot be read leaves the emoji as they are, and the next one is taken"(_p, open) {
    // A page of its own: the browser writes down what it could not read.
    const { page: p, errors } = await open()
    await ready(p)
    const before = await faces(p)
    await p.waitForFunction(() => window.askedEmoji === 0)
    await p.evaluate(() => window.freshEmoji([1, "/assets/emoji-none.ttf"]))
    await p.waitForFunction(() => window.askedEmoji === 1)
    assert.deepEqual(await faces(p), before)
    assert.ok(errors.every((e) => e.includes("emoji-none.ttf")), errors.join())
    await p.evaluate((path) => window.freshEmoji([2, path]), await font(p))
    await p.waitForFunction(() => window.askedEmoji === 2)
    assert.equal((await faces(p)).length, 4)
  },
}
