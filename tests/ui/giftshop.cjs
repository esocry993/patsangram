// The window where a gift is chosen and sent, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const cards = (p) => p.locator(".gifting .gift-page:not([hidden]) .gifts > button")
// Sixty gifts: every third of them is limited.
const open = async (p, moving) => {
  await p.evaluate((moving) => {
    if (moving) document.documentElement.removeAttribute("data-still")
    const inner = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (cmd, o, options) =>
      cmd === "inspect" && o?.request?.kind === "gifts"
        ? Array.from({ length: 60 }, (_, i) => ({ id: String(i), stars: 15 + i, sticker: { file: 700 + i, emoji: "🎁" }, premium: false, birthday: false, total: i % 3 ? 0 : 1000, left: i % 3 ? 0 : 250, direct: true, resale: 0, floor: 0, title: "" }))
        : inner(cmd, o, options)
    state.giving = { button: true, day: 0, month: 0 }
    state.stars = 500
    bump()
  }, moving)
  await p.getByLabel("Отправить подарок").click()
  await p.waitForFunction(() => document.querySelectorAll(".gifting .gifts > button").length === 60)
}
const box = (l) => l.evaluate((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x, y, width, height } })
const near = (a, b, by = 1.5) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) <= by)

module.exports = {
  async "a gift in the shop plays to its end wherever the pointer is"(p) {
    await open(p,true)
    const tile = cards(p).first()
    await tile.locator(".figure[data-there]").waitFor()
    await p.mouse.move(4,4)
    assert.equal(await p.locator(".figure .motion").count(),0)
    const other = cards(p).nth(1)
    for (const [i, button] of [tile, other].entries()) {
      await button.hover()
      await button.locator(".figure[data-moves]").waitFor()
      assert.equal(await p.locator(".figure .motion").count(), i + 1)
    }
    // Coming back while it plays does not begin it anew.
    await tile.locator(".motion").evaluate((e) => (e.dataset.same = ""))
    await tile.hover()
    assert.equal(await tile.locator(".motion[data-same]").count(), 1)
    await p.mouse.move(4,4)
    await p.waitForTimeout(150)
    assert.equal(await p.locator(".figure .motion").count(), 2)
    await p.locator(".figure .motion").first().waitFor({state:"detached"})
    await p.waitForFunction(() => !document.querySelector(".figure .motion"))
    // It is over: only a new arrival begins it again.
    await tile.hover()
    await tile.locator(".figure[data-moves]").waitFor()
    await p.waitForFunction(() => !document.querySelector(".figure .motion"))
    await p.waitForTimeout(200)
    assert.equal(await p.locator(".figure .motion").count(), 0)
  },
  async "the chosen gift flies out of its card and back into it"(p) {
    await open(p, true)
    const window_ = await box(p.locator(".gifting"))
    await p.locator(".gifting .sheet-body").evaluate((e) => (e.scrollTop = 700))
    const card = cards(p).nth(16)
    await p.waitForFunction(() => document.querySelectorAll(".gifting .gifts > button")[16].querySelector(".figure").hasAttribute("data-there"))
    const home = await box(card.locator(".figure"))
    // The first moment: the gift is still in its place, only the card has given it away.
    const begins = await card.evaluate((e) => {
      e.click()
      return new Promise((done) => requestAnimationFrame(() => {
        for (const a of document.getAnimations()) (a.pause(), (a.currentTime = 0))
        const { x, y, width, height } = document.querySelector(".gift-flies").getBoundingClientRect()
        done({ at: { x, y, width, height }, away: e.hasAttribute("data-away") })
      }))
    })
    assert.ok(begins.away)
    assert.ok(near(begins.at, home), JSON.stringify([begins.at, home]))
    await p.evaluate(() => document.getAnimations().forEach((a) => a.play()))
    await p.locator(".gift-show").hover()
    await p.locator(".gift-flies .figure[data-moves]").waitFor()
    const middle = await box(p.locator(".gift-flies"))
    assert.ok(Math.abs(middle.x + middle.width / 2 - window_.x - window_.width / 2) < 1)
    assert.ok(middle.width > home.width * 1.5)
    // The window itself stays as it was, and the list behind it is not scrolled.
    assert.ok(near(await box(p.locator(".gifting")), window_, 0.6))
    await p.mouse.move(window_.x + 200, window_.y + 200)
    await p.mouse.wheel(0, 600)
    await shot(p, "gift-chosen")
    await p.getByLabel("Назад", { exact: true }).click()
    await p.locator(".gift-scene").waitFor({ state: "detached" })
    assert.equal(await p.locator(".gifting .sheet-body").evaluate((e) => e.scrollTop), 700)
    assert.equal(await card.evaluate((e) => e.hasAttribute("data-away") || document.activeElement !== e), false)
  },
  async "a gift turned back on its way goes home from where it is"(p) {
    await open(p, true)
    await cards(p).nth(2).click()
    await p.waitForTimeout(60)
    await p.keyboard.press("Escape")
    // A second press belongs to the same way back and does not close the window.
    await p.keyboard.press("Escape")
    await p.locator(".gift-scene").waitFor({ state: "detached" })
    assert.equal(await p.locator(".gifting").count(), 1)
    await cards(p).nth(3).click()
    await p.getByRole("button", { name: "Подарить за 18" }).waitFor()
  },
  async "the gift window: balance, tabs, the rest and the wish"(p) {
    await open(p)
    const kinds = p.locator(".gifting .tabs button")
    assert.deepEqual(await kinds.allInnerTexts(), ["Все", "Лимитированные"])
    await kinds.nth(1).click()
    assert.equal(await cards(p).count(), 20)
    // Every card is inside of the window, none is wider than another.
    const wide = await cards(p).evaluateAll((l) => l.slice(0, 6).map((e) => Math.round(e.getBoundingClientRect().width)))
    assert.equal(new Set(wide).size, 1)
    assert.ok(await p.locator(".gifting .sheet-body").evaluate((e) => e.scrollWidth <= e.clientWidth))
    await cards(p).nth(1).click()
    await p.getByText("Осталось 250").waitFor()
    await p.locator(".gift-show").getByText("18").waitFor()
    await p.getByPlaceholder("Пожелание").fill("  Ура, лето!  ")
    assert.equal((await p.locator(".gift-show p").innerText()).trim(), "Ура, лето!")
    await p.getByRole("switch", { name: /Скрыть имя и текст/ }).click()
    await p.getByRole("button", { name: "Подарить за 18" }).click()
    await p.getByText("Подарок отправлен.").waitFor()
    assert.deepEqual(await p.evaluate(() => window.calls.at(-1)), { kind: "gift", user: 1, gift: "3", stars: 18, text: "  Ура, лето!  ", private: true })
    await p.getByLabel("Отправить подарок").click()
    // A long name does not reach the balance, whatever that is, and a price is whole.
    await p.evaluate(() => ((state.stars = 1234567890), bump()))
    await p.locator(".gifting .sheet-body").evaluate((e) => (e.scrollTop = 500))
    const [title, purse] = [await box(p.locator(".gifting > header strong")), await box(p.locator(".gift-balance"))]
    assert.ok(title.x + title.width <= purse.x, JSON.stringify([title, purse]))
    await p.getByLabel(/^Баланс: 1234567890/).click()
    await p.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 2)
  },
  async "the longest price fits its card, and Escape leads back to the card of the sales"(p) {
    await p.evaluate(() => {
      const inner = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = async (cmd, o, options) =>
        cmd === "inspect" && o?.request?.kind === "gifts"
          ? [25, 1250000, 1234567890].map((floor, i) => ({ id: String(i), stars: floor, sticker: { file: 700 + i, emoji: "🎁" }, premium: false, birthday: false, total: 1000, left: 0, direct: false, resale: 12345, floor, title: "Мишка" }))
          : inner(cmd, o, options)
      state.giving = { button: true, day: 0, month: 0 }
      bump()
    })
    await p.getByLabel("Отправить подарок").click()
    await cards(p).nth(2).waitFor()
    const loose = await cards(p).evaluateAll((l) => l.filter((c) => { const [a, b] = [c.getBoundingClientRect(), c.querySelector(".price").getBoundingClientRect()]; return b.left < a.left || b.right > a.right || c.querySelector(".price").scrollWidth > c.querySelector(".price").clientWidth }).length)
    assert.equal(loose, 0)
    await shot(p, "gift-prices")
    await cards(p).nth(1).focus()
    await p.keyboard.press("Enter")
    await p.locator(".market .gifts > button").first().waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".market").waitFor({ state: "detached" })
    assert.equal(await cards(p).nth(1).evaluate((e) => document.activeElement === e), true)
  },
  async "the gift window fits a small screen"(p) {
    await p.setViewportSize({ width: 820, height: 560 })
    await open(p)
    await cards(p).nth(3).click()
    const button = p.getByRole("button", { name: "Подарить за 18" })
    const [b, w, wish] = [await box(button), await box(p.locator(".gifting")), p.getByPlaceholder("Пожелание")]
    assert.ok(b.y + b.height <= w.y + w.height && w.y >= 0 && w.y + w.height <= 560)
    await wish.scrollIntoViewIfNeeded()
    await wish.fill("Тесно, но видно")
    // The button at the bottom does not lie on the field.
    const field = await box(wish)
    assert.ok(field.y + field.height <= (await box(button)).y, JSON.stringify(field))
    await shot(p, "gift-small")
    // The gift does not lie on its own name either.
    const [art, name] = [await box(p.locator(".gift-flies")), await box(p.locator(".gift-show h3"))]
    assert.ok(art.y + art.height <= name.y + 2, JSON.stringify([art, name]))
    await button.click()
    await p.getByText("Подарок отправлен.").waitFor()
  },
}
