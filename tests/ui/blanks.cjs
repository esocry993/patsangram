const assert = require("node:assert/strict")
const { message, entity } = require("./mock.cjs")

// What is typed is drawn under the field, so both have to break and end at the same places.
const apart = (p, root) =>
  p.evaluate((root) => {
    const box = document.querySelector(root + " .editor")
    const [field, words] = [box.querySelector("textarea"), box.querySelector(".mirror")].map((e) => {
      const s = getComputedStyle(e)
      const names = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderLeftWidth", "borderTopWidth", "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "wordSpacing", "textIndent", "textTransform", "fontKerning"]
      return { ...Object.fromEntries(names.map((n) => [n, s[n]])), width: e.clientWidth, height: e.scrollHeight }
    })
    return Object.keys(field).filter((k) => field[k] !== words[k]).map((k) => [k, field[k], words[k]])
  }, root)

module.exports = {
  async "text: the caret stands right after the last letter in every field"(p) {
    const long = "Подпись, которая не помещается в одну строку и переносится. ".repeat(4)
    const field = p.getByLabel("Сообщение", { exact: true })
    for (const text of ["пробела нету", long, "строка\nещё  одна 🙂 "]) {
      await field.fill(text)
      assert.deepEqual(await apart(p, ".composer"), [], text.slice(0, 12))
    }
    await field.fill("")
    await p.evaluate(async () => {
      const c = document.createElement("canvas")
      c.width = c.height = 300
      c.getContext("2d").fillRect(0, 0, 300, 300)
      const d = new DataTransfer()
      d.items.add(new File([await new Promise((f) => c.toBlob(f))], "a.png", { type: "image/png" }))
      document.querySelector(".composer textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }))
    })
    const caption = p.locator(".sheet.attached .editor textarea")
    await caption.waitFor()
    for (const text of ["пробела нету", long, "строка\nещё  одна 🙂 "]) {
      await caption.fill(text)
      assert.deepEqual(await apart(p, ".sheet.attached"), [], text.slice(0, 12))
    }
  },
  async "text: nothing is added to a message, whatever its style is"(p) {
    const text = "Пишет @people, и дальше слова"
    const kinds = ["Mention", "Hashtag", "Cashtag", "BotCommand", "Url", "TextUrl", "MentionName", "Spoiler", "Italic", "Underline", "Strikethrough", "Code", "Bold"]
    // Signs without a picture of their own take no place.
    const hidden = ["\u200b", "\u200d", "\u200e", "\u200f", "\u2060", "\u2063", "\u2069", "\ufeff", "\ufe0f", "\u00ad"]
    const rows = [
      message(10, "словослово"),
      ...hidden.map((c, i) => message(20 + i, "слово" + c + "слово")),
      ...kinds.map((k, i) => message(40 + i, text, [entity(6, 7, k, { url: "https://example.com", user_id: 5 })])),
      message(70, "раз  два   три\n\n  четыре 🙂 пять"),
    ]
    await p.setViewportSize({ width: 1100, height: 2400 })
    await p.evaluate((rows) => {
      chats[1] = rows
      bump()
    }, rows)
    await p.locator('[data-mid="70"] .rich').waitFor()
    await p.waitForTimeout(300)
    const seen = await p.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("[data-mid]")].map((m) => {
          const rich = m.querySelector(".rich")
          const walk = document.createTreeWalker(rich, NodeFilter.SHOW_TEXT)
          const parts = []
          while (walk.nextNode()) {
            const r = document.createRange()
            r.selectNodeContents(walk.currentNode)
            parts.push(r.getBoundingClientRect())
          }
          const whole = document.createRange()
          whole.selectNodeContents(rich)
          return [m.dataset.mid, { text: rich.textContent, width: whole.getBoundingClientRect().width, gaps: parts.slice(1).map((r, i) => Math.round((r.left - parts[i].right) * 10) / 10) }]
        }),
      ),
    )
    for (const m of rows) assert.equal(seen[m.id].text, m.text)
    hidden.forEach((c, i) => assert.ok(Math.abs(seen[20 + i].width - seen[10].width) < 0.3, "u" + c.charCodeAt(0).toString(16)))
    kinds.forEach((k, i) => assert.deepEqual(seen[40 + i].gaps, [0, 0], k))
  },
}
