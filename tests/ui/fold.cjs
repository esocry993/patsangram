// The top of a profile turns into the title of its window together with the scrolling.
const assert = require("node:assert/strict")

const paint = { center: "#7a5cc9", edge: "#3a2a70", linear: false, ink: "#ffffff", symbol: "#1a1030", pattern: "77" }
const profile = async (p, card = {}, painted = true) => {
  await p.evaluate(([card, paint]) => { window.card = card; window.paint = paint }, [{ avatar: 501, big: 501, song: { artist: "Группа", title: "Песня" }, ...card }, painted ? paint : null])
  await p.getByLabel("Открыть профиль").click()
  await p.locator(".profile .hero[data-folds] .card-actions").waitFor()
}
// Where everything is at one place of the scrolling, from the upper edge of the window.
const at = (p, y) => p.evaluate(async (y) => {
  const box = document.querySelector(".profile > .sheet-body")
  box.scrollTop = y
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const top = box.getBoundingClientRect()
  const see = (s) => { const e = document.querySelector(".profile " + s), r = e.getBoundingClientRect(); return { y: r.top + r.height / 2 - top.top, x: r.left - top.left, w: r.width, right: top.right - r.right, alpha: Number(getComputedStyle(e).opacity), blur: Number(/blur\(([\d.]+)/.exec(getComputedStyle(e).filter)?.[1] ?? 0) } }
  return { y: box.scrollTop, fold: parseFloat(document.querySelector(".profile .hero").style.getPropertyValue("--fold")), max: box.scrollHeight - box.clientHeight, face: see(".portrait-face"), name: see(".portrait h2"), under: see(".portrait > small"), row: see(".card-actions"), cross: see("> header .flat:last-child"), hero: document.querySelector(".profile .hero").getBoundingClientRect().bottom - top.top }
}, y)

module.exports = {
  async "fold: every step of the way is between its neighbours, and back it is the same"(p) {
    // Nothing goes on by itself while the places are looked at.
    await p.evaluate(() => addEventListener("scrollend", (e) => e.stopImmediatePropagation(), true))
    for (const painted of [true, false]) {
      await profile(p, {}, painted)
      const { fold } = await at(p, 0)
      const way = []
      for (let y = 0; y <= fold; y += 4) way.push(await at(p, y))
      for (let i = 1; i < way.length; i++) {
        const [a, b] = [way[i - 1], way[i]]
        // No leap: nothing moves further than the page itself did, sizes change little by little.
        assert.ok(b.name.y <= a.name.y + 0.1 && a.name.y - b.name.y < 5, "name at " + b.y)
        assert.ok(b.face.w <= a.face.w + 0.1 && a.face.w - b.face.w < 4, "face at " + b.y)
        assert.ok(b.face.alpha <= a.face.alpha && a.face.alpha - b.face.alpha < 0.06, "alpha at " + b.y)
        assert.ok(b.face.blur >= a.face.blur, "blur at " + b.y)
        assert.ok(b.row.alpha <= a.row.alpha && a.row.alpha - b.row.alpha < 0.06, "row at " + b.y)
        // The words never lie on the buttons that are still seen.
        assert.ok(b.row.alpha < 0.12 || b.row.y - b.under.y > 26, "words over buttons at " + b.y)
        assert.deepEqual(b.cross, a.cross)
      }
      const half = way[Math.floor(way.length / 4)]
      assert.ok(half.face.alpha > 0.2 && half.face.alpha < 1 && half.face.blur > 2 && half.face.w > 30, JSON.stringify(half.face))
      const end = await at(p, fold)
      assert.ok(Math.abs(end.name.y - 19) < 1 && Math.abs(end.under.y - 37) < 1.5 && Math.abs(end.hero - 56) < 1, JSON.stringify([end.name.y, end.under.y, end.hero]))
      assert.equal(end.face.alpha, 0)
      // Further on the title stays where it is.
      const far = await at(p, end.max)
      assert.ok(Math.abs(far.name.y - end.name.y) < 0.6 && Math.abs(far.hero - 56) < 1)
      for (let i = way.length - 1; i >= 0; i -= 6) {
        const back = await at(p, way[i].y)
        assert.ok(Math.abs(back.name.y - way[i].name.y) < 0.2 && Math.abs(back.face.w - way[i].face.w) < 0.2, "back at " + way[i].y)
      }
      await at(p, 0)
      await p.keyboard.press("Escape")
      await p.locator(".profile").waitFor({ state: "detached" })
    }
  },
  async "fold: a long name leaves the buttons free and a short page folds to the end"(p) {
    await p.evaluate(() => addEventListener("scrollend", (e) => e.stopImmediatePropagation(), true))
    await profile(p, { title: "Очень длинное имя человека, которое не помещается в одну строку" })
    const { fold } = await at(p, 0)
    const end = await at(p, fold)
    assert.ok(end.name.right > 44 && end.name.x > 44, JSON.stringify(end.name))
    assert.ok(end.name.y > 10 && end.name.y < 24 && end.under.y - end.name.y > 12, JSON.stringify([end.name.y, end.under.y]))
    // A window that is almost as high as its page has only a little to scroll.
    for (const height of [1000, 940, 900, 860]) {
      await p.setViewportSize({ width: 1080, height })
      await p.waitForTimeout(120)
      const now = await at(p, 0)
      assert.ok(now.max === 0 || now.max >= now.fold - 1, height + ": " + now.max + " of " + now.fold)
    }
  },
  async "fold: a card that came late and a window that got narrower fold as any other"(p) {
    await p.evaluate(() => addEventListener("scrollend", (e) => e.stopImmediatePropagation(), true))
    const places = [0, 40, 90, 130, 170]
    const all = async () => { const list = []; for (const y of places) { const a = await at(p, y); list.push([a.fold, a.name.y, a.under.y, a.face.w, a.row.y].map((n) => Math.round(n * 2) / 2)) } await at(p, 0); return list }
    const shut = async () => { await p.keyboard.press("Escape"); await p.locator(".profile").waitFor({ state: "detached" }) }
    const title = "Очень длинное имя человека, которое не помещается в одну строку"
    await p.setViewportSize({ width: 350, height: 740 })
    // While the answer is on its way there is nothing to scroll yet.
    await p.evaluate(() => (window.slow = true))
    await p.evaluate(([card]) => (window.card = card), [{ avatar: 501, big: 501, song: { artist: "Группа", title: "Песня" }, title }])
    await p.getByLabel("Открыть профиль").click()
    await p.locator(".profile").getByText("Загрузка…").first().waitFor()
    await p.waitForTimeout(200)
    await p.evaluate(() => { window.late(); window.slow = false })
    await p.locator(".profile .hero[data-folds] .card-actions").waitFor()
    const late = await all()
    await shut()
    await profile(p, { title })
    const plain = await all()
    assert.deepEqual(late, plain)
    await shut()
    await p.setViewportSize({ width: 1080, height: 740 })
    await profile(p, { title })
    const wide = await all()
    await p.setViewportSize({ width: 350, height: 740 })
    await p.waitForTimeout(200)
    assert.deepEqual(await all(), plain)
    assert.notDeepEqual(wide, plain)
  },
  async "fold: the wheel folds it in one movement, half way nothing stays"(_p, open) {
    const { page: p } = await open([], { settings: { animations: true } })
    await profile(p)
    await p.waitForTimeout(500)
    const box = await p.locator(".profile > .sheet-body").boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height - 60)
    const top = () => p.locator(".profile > .sheet-body").evaluate((e) => e.scrollTop)
    const fold = await p.locator(".profile .hero").evaluate((e) => parseFloat(e.style.getPropertyValue("--fold")))
    const rest = async (y) => p.waitForFunction((y) => Math.abs(document.querySelector(".profile > .sheet-body").scrollTop - y) < 0.6, y).catch(async () => assert.fail("rests at " + (await top()) + ", not at " + y))
    await p.evaluate(() => { window.seen = []; const b = document.querySelector(".profile > .sheet-body"); const go = () => (window.seen.push(b.scrollTop), requestAnimationFrame(go)); go() })
    await p.mouse.wheel(0, 120)
    await rest(fold)
    const seen = await p.evaluate(() => window.seen.filter((y, i, a) => i && y !== a[i - 1]))
    assert.ok(seen.length > 8 && seen.every((y, i) => !i || y > seen[i - 1]), seen.join())
    await p.mouse.wheel(0, -120)
    await rest(0)
    // Let go half way, it goes on where it was going.
    await p.locator(".profile > .sheet-body").evaluate((e) => (e.scrollTop = 90))
    await rest(fold)
    await p.locator(".profile > .sheet-body").evaluate((e) => (e.scrollTop = 120))
    await rest(0)
    // The keyboard brings the buttons back.
    await p.mouse.wheel(0, 120)
    await rest(fold)
    await p.keyboard.press("Tab")
    await p.locator(".profile .card-actions button").first().focus()
    await rest(0)
    assert.equal(await top(), 0)
  },
}
