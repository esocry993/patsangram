const assert = require("node:assert/strict")
const { message } = require("./mock.cjs")

module.exports = {
  async "a wheel carries a list by one spring"(p) {
    await p.evaluate(() => { chats[1] = Array.from({ length: 160 }, (_, i) => ({ ...chats[1][0], id: 100 + i, text: "Строка " + i, out: i % 3 === 0 })); bump() })
    await p.locator('[data-mid="259"]').waitFor()
    await p.waitForTimeout(400)
    const list = "#timeline [data-virtuoso-scroller]"
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    const r = await p.locator("#timeline").boundingBox()
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    // The events of a real wheel: 120 for a turn. What a touchpad sends goes to the browser.
    const turn = (by, more = {}) => p.evaluate(([list, by, more]) => {
      const e = new WheelEvent("wheel", { deltaY: by, bubbles: true, cancelable: true, ...more })
      Object.defineProperty(e, "wheelDeltaY", { value: more.notch ?? -Math.sign(by) * 120 })
      return !document.querySelector(list).firstElementChild.dispatchEvent(e)
    }, [list, by, more])
    // Looked at as the last thing before the frame is painted, see watch in history.cjs.
    const film = (ms) => p.evaluate(([list, ms]) => {
      window.way = new Promise((done) => {
        const l = [...document.querySelectorAll(list + " [data-mid]")].find((e) => e.getBoundingClientRect().top > 100), o = []
        const probe = document.createElement("div")
        probe.style.cssText = "position:fixed;top:0;visibility:hidden"
        document.body.append(probe)
        let n = 0, now = 0
        const look = new ResizeObserver(() => (o[n] = [now, l.getBoundingClientRect().top]))
        look.observe(probe)
        look.observe(document.querySelector(list + ' [data-testid="virtuoso-item-list"]'))
        const t0 = performance.now()
        const go = (t) => {
          now = t - t0
          if (now > ms) return look.disconnect(), probe.remove(), done(o.filter(Boolean))
          probe.style.width = 1 + (++n % 2) + "px"
          requestAnimationFrame(go)
        }
        requestAnimationFrame(go)
      })
    }, [list, ms])
    const row = () => p.evaluate((list) => { const all = [...document.querySelectorAll(list + " [data-mid]")]; window.mark = window.mark?.isConnected ? mark : all.find((e) => e.getBoundingClientRect().top > 200); return mark.getBoundingClientRect().top }, list)
    // Away from the end first, so that the rows are measured.
    assert.equal(await turn(-600), true)
    await p.waitForTimeout(700)
    await film(700)
    await turn(-100)
    const one = await p.evaluate(() => way)
    const gone = one.map(([t, y]) => [t, y - one[0][1]])
    assert.ok(Math.abs(gone.at(-1)[1] - 100) <= 1.5, String(gone.at(-1)[1]))
    assert.ok(gone.every(([, y], i) => !i || y >= gone[i - 1][1] - 1), "назад " + gone.map((g) => g.map((v) => Math.round(v * 10) / 10).join(":")).join(" "))
    // It is soon under way, and rests softly.
    const when = (y) => gone.find((s) => s[1] >= y)[0] - gone.find((s) => s[1] > 0)[0]
    assert.ok(when(50) < 150 && when(96) > 170 && when(96) < 480, [when(50), when(96)].join())
    // Turns one after another are one way.
    await film(1100)
    for (let i = 0; i < 5; i++) { await turn(-100); await p.waitForTimeout(80) }
    const many = await p.evaluate(() => way)
    assert.ok(Math.abs(many.at(-1)[1] - many[0][1] - 500) <= 8, String(many.at(-1)[1] - many[0][1]))
    // A touchpad, a turn with Ctrl or Shift, a page without movement: as in the browser.
    assert.equal(await turn(-30, { notch: 33 }), false)
    assert.equal(await turn(-100, { ctrlKey: true }), false)
    assert.equal(await turn(-100, { shiftKey: true }), false)
    await p.evaluate(() => document.documentElement.setAttribute("data-still", ""))
    assert.equal(await turn(-100), false)
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    // A hand on the list stops it.
    await turn(-600)
    await p.waitForTimeout(60)
    await p.evaluate((list) => document.querySelector(list).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })), list)
    const held = await row()
    await p.waitForTimeout(200)
    const rest = await row()
    assert.ok(Math.abs(rest - held) <= 1, held + " → " + rest)
    // To the very end, where a new message is followed again.
    for (let i = 0; i < 40; i++) { await turn(400); await p.waitForTimeout(25) }
    await p.waitForTimeout(700)
    assert.ok(await p.evaluate((list) => { const l = document.querySelector(list); return l.scrollHeight - l.clientHeight - l.scrollTop <= 1 }, list))
    await p.evaluate(() => { chats[1] = [...chats[1], { ...chats[1][0], id: 400, text: "Новое" }]; bump() })
    await p.locator('[data-mid="400"]').waitFor()
    await p.waitForTimeout(500)
    assert.ok(await p.evaluate((list) => { const l = document.querySelector(list); return l.scrollHeight - l.clientHeight - l.scrollTop <= 1 }, list))
  },
}
