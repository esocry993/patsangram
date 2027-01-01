// Edits 20: the pictures of the emoji, see emoji.rs. Run by rich.cjs.
const assert = require("node:assert/strict")
const faces = (p) => p.evaluate(() => [...document.fonts].filter((f) => /Potsangram (Emoji|Keycaps)/.test(f.family)).map((f) => [f.family.replaceAll('"', ""), f.unicodeRange, f.status]))
// The address of the font the page came with.
const font = (p) => p.evaluate(() => {
  for (const sheet of document.styleSheets)
    for (const rule of sheet.cssRules)
      if (rule instanceof CSSFontFaceRule && /Potsangram Emoji/.test(rule.cssText))
        return new URL(rule.style.getPropertyValue("src").match(/url\("?([^")]+)/)[1], sheet.href).pathname
})
module.exports = {
  async "edits20: the emoji get other pictures while the window is open"(p) {
    await p.evaluate(() => document.fonts.load("20px 'Potsangram Emoji'", "🙂"))
    const before = await faces(p)
    assert.equal(before.length, 2)
    const row = p.locator(".dialog-row").first()
    const was = await row.boundingBox()
    const path = await font(p)
    assert.match(path, /^\/assets\/emoji-[\w-]+\.ttf$/)
    const asked = p.waitForRequest((r) => r.url().endsWith(path + "?new"))
    await p.evaluate((path) => window.freshEmoji(path), path)
    await asked
    await p.waitForFunction(() => [...document.fonts].filter((f) => /Potsangram (Emoji|Keycaps)/.test(f.family)).length === 4)
    const after = (await faces(p)).slice(2)
    // The same letters as before, and the one on the screen is ready before it is shown.
    assert.deepEqual(after.map((f) => f.slice(0, 2)), before.map((f) => f.slice(0, 2)))
    assert.equal(after[0][2], "loaded")
    assert.deepEqual(await row.boundingBox(), was)
  },
  async "edits20: a font that cannot be read leaves the emoji as they are"(_p, open) {
    // A page of its own: the browser writes down what it could not read.
    const { page: p, errors } = await open()
    await p.evaluate(() => document.fonts.load("20px 'Potsangram Emoji'", "🙂"))
    const before = await faces(p)
    const failed = p.waitForEvent("requestfailed", (r) => r.url().endsWith("/assets/emoji-none.ttf?new"))
    await p.evaluate(() => window.freshEmoji("/assets/emoji-none.ttf"))
    await failed
    await p.waitForTimeout(100)
    assert.deepEqual(await faces(p), before)
    assert.ok(errors.every((e) => e.includes("emoji-none.ttf")), errors.join())
  },
}
