// The counter in the settings and the first visible notice, on invented data.
const assert = require("node:assert/strict")
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
const privacy = async (p) => {
  await p.getByRole("button", { name: "Настройки", exact: true }).click()
  await p.locator(".settings .row", { hasText: "Конфиденциальность" }).click()
  await p.locator(".settings.inner").getByText("Кому доступно").waitFor()
}
const label = "Отправлять анонимную статистику"
const asked = (p) => p.evaluate(() => window.invoked.filter(([c]) => c === "tally").map(([, o]) => o.enabled))
async function pending(p, welcome) {
  await p.addInitScript((welcome) => {
    if (welcome) {
      window.step = "phone"
      localStorage.removeItem("potsangram.met")
    }
    window.seen = 0
    window.tally = (_, shown) => {
      if (shown) window.seen++
      return { enabled: true, pending: !window.seen, failed: false }
    }
  }, welcome)
  await p.setViewportSize({ width: 380, height: 540 })
  await p.reload()
  const line = p.locator((welcome ? ".welcome" : ".fresh-news") + " .tally-notice")
  await line.waitFor()
  await p.waitForTimeout(900)
  assert.equal(await p.evaluate(() => window.seen), 0)
  assert.ok((await line.innerText()).includes("настройках конфиденциальности"))
  assert.ok(await line.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight && el.scrollHeight <= el.clientHeight + 1
  }))
  await shot(p, welcome ? "welcome-tally" : "fresh-tally")
  await p.mouse.move(102, 145)
  await p.waitForFunction(() => window.seen === 1)
  await p.mouse.move(170, 145)
  await p.waitForTimeout(100)
  assert.equal(await p.evaluate(() => window.seen), 1)
}
module.exports = {
  async "counter notice on welcome"(p) {
    await pending(p, true)
  },
  async "counter notice even if the version was recorded during an unseen launch"(p) {
    await pending(p, false)
    await p.locator(".fresh-news").getByLabel("Закрыть").click()
    await p.locator(".fresh-news").waitFor({state:"detached"})
  },
  async "counter is on initially, disk errors do not undo the stop"(p) {
    await p.evaluate(() => {
      window.counted = true
      window.tally = (enabled) => ({
        enabled: (window.counted = enabled ?? window.counted),
        pending: false,
        failed: window.full,
      })
    })
    await p.getByLabel("Меню").click()
    await privacy(p)
    const toggle = p.getByRole("switch", { name: label })
    await toggle.scrollIntoViewIfNeeded()
    assert.equal(await toggle.isChecked(), true)
    const words = await p.locator(".settings-page").innerText()
    for (const told of ["случайный номер установки", "версию", "IP-адрес", "не отправляются", "сотрётся"]) assert.ok(words.includes(told), told)
    assert.deepEqual(new Set(await asked(p)), new Set([null]))
    await shot(p, "tally")
    await p.evaluate(() => (window.full = true))
    await toggle.click()
    await p.getByText("Не удалось сохранить настройку").waitFor()
    assert.equal(await toggle.isChecked(), false)
    assert.equal(await p.evaluate(() => window.counted), false)
    await p.evaluate(() => (window.full = false))
    await toggle.click()
    await p.getByText("Не удалось сохранить настройку").waitFor({ state: "detached" })
    assert.equal(await toggle.isChecked(), true)
    await toggle.click()
    await p.waitForFunction(() => window.counted === false)
    assert.deepEqual((await asked(p)).filter((x) => x !== null), [false, true, false])
  },
  async "a build without a counter does not speak of it"(p) {
    await p.getByLabel("Меню").click()
    await privacy(p)
    await p.waitForFunction(() => window.invoked.some(([c]) => c === "tally"))
    await p.waitForTimeout(150)
    assert.equal(await p.getByText(label).count(), 0)
    assert.equal(await p.locator(".tally-notice").count(), 0)
  },
}
