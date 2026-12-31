const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")

const round = (id, more = {}) => message(id, "Кружок", [], {
  out: id % 2 === 0, plain: false,
  attachment: file("round", "video.webm", { width: 384, height: 384, duration: 3, size: 900000, heard: id % 2 === 0, ...more }),
})
const voice = (id) => message(id, "Запись", [], {
  out: false, plain: false,
  attachment: file("voice", "voice.ogg", { duration: 7, size: 12000, waveform: Buffer.from(Array.from({ length: 63 }, (_, i) => i * 4)).toString("base64") }),
})
// The one video that is heard now, wherever it stands.
const film = () => document.querySelector(".round-film video, body > div[hidden] > video")

async function prepare(p, rows) {
  await p.evaluate(([rows, film]) => {
    window.film = new Function("return (" + film + ")()")
    chats[1] = rows
    bump()
  }, [rows, film.toString()])
  await p.locator(`[data-mid="${rows.at(-1).id}"]`).waitFor()
}
const open = (p, id) => p.locator(`.bubble[data-mid="${id}"]`)
const share = (b) => b.locator(".round-around").getAttribute("aria-valuenow").then(Number)

module.exports = {
  async "a round video has the bar of a voice, with a pause and a speed"(p) {
    await prepare(p, [voice(101), round(102), round(103)])
    const b = open(p, 103)
    // It moves without a sound first, and nothing is told about it.
    await p.waitForFunction(() => document.querySelector('[data-mid="103"] video')?.currentTime > 0.1)
    assert.equal(await p.locator(".player-bar").count(), 0)
    assert.equal(await b.locator(".length").innerText(), "0:03")
    assert.ok(await b.locator(".unheard").evaluate((e) => e.getBoundingClientRect().width > 5))
    assert.equal(await open(p, 102).locator(".unheard").evaluate((e) => e.getBoundingClientRect().width), 0)
    const box = await b.locator(".round-video").boundingBox()
    const middle = [box.x + 110, box.y + 110]
    await p.mouse.click(...middle)
    await p.waitForFunction(() => film()?.currentTime > 0.15 && !film().muted && "seen" in film().dataset)
    // From the start, in its own circle, and the silent one waits under it.
    assert.ok(await p.evaluate(() => film().currentTime < 1.5))
    assert.ok(await p.evaluate(() => film().closest('[data-mid="103"]') !== null))
    assert.ok(await p.evaluate(() => document.querySelector('[data-mid="103"] button > video').paused))
    assert.ok(await p.evaluate(() => calls.some((c) => c.kind === "act" && c.id === 103 && c.action.kind === "listen")))
    await p.locator(".player-bar").waitFor()
    assert.equal(await p.locator(".player-name small").innerText() !== "", true)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/round-plays.png" })
    await p.getByLabel("Скорость 1×").click()
    await p.getByLabel("Скорость 1.5×").click()
    assert.equal(await p.evaluate(() => film().playbackRate), 2)
    await p.mouse.click(...middle)
    await p.waitForFunction(() => film().paused)
    await b.getByLabel("Продолжить").waitFor()
    const at = await p.evaluate(() => film().currentTime)
    await p.waitForTimeout(200)
    assert.equal(await p.evaluate(() => film().currentTime), at)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/round-paused.png" })
    await p.mouse.click(...middle)
    await p.waitForFunction((at) => !film().paused && film().currentTime > at, at)
    // The end gives the circle back to the silent one.
    await p.locator(".player-bar").waitFor({ state: "detached" })
    await p.waitForFunction(() => !film() && !document.querySelector('[data-mid="103"] video').paused)
    // The next ones take the place of each other.
    await p.getByLabel("Смотреть со звуком").first().click()
    await p.waitForFunction(() => film()?.closest('[data-mid="102"]'))
    await open(p, 101).getByLabel("Слушать").click()
    await p.waitForFunction(() => !film())
    await open(p, 101).getByLabel("Пауза").waitFor()
    assert.equal(await p.getByLabel("Смотреть со звуком").count(), 2)
  },
  async "a round video is led around its circle"(p) {
    await prepare(p, [round(103)])
    const b = open(p, 103)
    const box = await b.locator(".round-video").boundingBox()
    const spot = (turn, r = 98) => [box.x + 110 + r * Math.sin(turn * 2 * Math.PI), box.y + 110 - r * Math.cos(turn * 2 * Math.PI)]
    // The band is a part of the button until something is heard.
    await p.mouse.click(...spot(0.25))
    await p.waitForFunction(() => film()?.currentTime > 0 && film().duration > 0)
    const whole = await p.evaluate(() => film().duration)
    const now = () => p.evaluate(() => film().currentTime)
    await p.mouse.move(...spot(0.25))
    await p.mouse.down()
    assert.ok(Math.abs(await share(b) - 25) < 2, String(await share(b)))
    // The frame goes with the hand, the time does not go by itself.
    await p.mouse.move(...spot(0.5), { steps: 6 })
    await p.waitForFunction((to) => Math.abs(film().currentTime - to) < 0.15 && film().paused, whole / 2)
    await p.waitForTimeout(250)
    assert.ok(Math.abs(await share(b) - 50) < 2)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/round-led.png" })
    // Over the top it stays at the end, and comes back the same way.
    for (const to of [0.7, 0.9, 1.05, 1.2]) await p.mouse.move(...spot(to), { steps: 3 })
    assert.equal(await share(b), 100)
    for (const to of [1.05, 0.9, 0.6]) await p.mouse.move(...spot(to), { steps: 3 })
    assert.ok(Math.abs(await share(b) - 60) < 2, String(await share(b)))
    // Also at the other end, and far from the circle.
    for (const to of [0.4, 0.2, 0.05, -0.1, -0.3]) await p.mouse.move(...spot(to, 180), { steps: 3 })
    assert.equal(await share(b), 0)
    for (const to of [-0.1, 0.05, 0.3]) await p.mouse.move(...spot(to, 180), { steps: 3 })
    assert.ok(Math.abs(await share(b) - 30) < 2, String(await share(b)))
    await p.mouse.up()
    await p.waitForFunction((from) => !film().paused && film().currentTime > from, whole * 0.3)
    assert.equal(await p.locator(".pick-bar").count(), 0)
    // A paused one stays paused at its new place.
    await p.mouse.click(box.x + 110, box.y + 110)
    await p.waitForFunction(() => film().paused)
    await p.mouse.click(...spot(0.4))
    await p.waitForTimeout(150)
    assert.ok(Math.abs(await now() - whole * 0.4) < 0.1, String(await now()))
    assert.ok(await p.evaluate(() => film().paused))
    // The line above leads it as well.
    const line = await p.locator(".player-line").boundingBox()
    await p.mouse.click(line.x + line.width * 0.7, line.y + 6)
    await p.waitForFunction((to) => Math.abs(film().currentTime - to) < 0.1, whole * 0.7)
    // A lost pointer returns it to where it was.
    await p.mouse.move(...spot(0.7))
    await p.mouse.down()
    await p.mouse.move(...spot(0.2), { steps: 3 })
    await p.evaluate(() => window.dispatchEvent(new Event("blur")))
    await p.waitForFunction((to) => Math.abs(film().currentTime - to) < 0.1, whole * 0.7)
    await p.mouse.up()
    // Let go at the end, it ends.
    await p.mouse.click(box.x + 110, box.y + 110)
    await p.waitForFunction(() => !film().paused)
    await p.mouse.move(...spot(0.8))
    await p.mouse.down()
    for (const to of [0.9, 1.05]) await p.mouse.move(...spot(to), { steps: 3 })
    await p.mouse.up()
    await p.locator(".player-bar").waitFor({ state: "detached" })
  },
  async "a round video goes on when its message is away"(p) {
    await prepare(p, [round(103)])
    const b = open(p, 103)
    await b.getByLabel("Смотреть со звуком").click()
    await p.waitForFunction(() => film()?.currentTime > 0.05)
    await p.evaluate(() => { film().loop = true; window.same = film() })
    // The message is drawn anew, then its chat is left and opened again.
    await p.evaluate(() => { window.kept = chats[1]; chats[1] = []; bump() })
    await p.locator('[data-mid="103"]').waitFor({ state: "detached" })
    await p.waitForTimeout(200)
    // It hangs under the bar then, and is stopped by a press as well.
    assert.ok(await p.evaluate(() => film() === same && !same.paused && !!same.closest(".afloat")))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/round-afloat.png" })
    await p.locator(".afloat button").click()
    await p.waitForFunction(() => same.paused)
    await p.locator(".afloat button").click()
    await p.waitForFunction(() => !same.paused)
    await p.evaluate(() => { chats[1] = kept; bump() })
    await p.waitForFunction(() => same.closest('.bubble[data-mid="103"]') && !same.paused)
    await p.locator(".afloat").waitFor({ state: "detached" })
    // The same when it is only scrolled away.
    await p.evaluate(() => { chats[1] = [...kept, ...Array.from({ length: 30 }, (_, i) => ({ ...kept[0], id: 200 + i, text: "Строка " + i, plain: true, attachment: null }))]; bump() })
    await p.locator('.bubble[data-mid="229"]').waitFor()
    await p.waitForFunction(() => { const s = document.querySelector("#timeline, [data-virtuoso-scroller]"); s.scrollTop = s.scrollHeight; return same.closest(".afloat") && !same.paused })
    await p.locator(".player-name").click()
    await p.waitForFunction(() => same.closest('.bubble[data-mid="103"]') && !same.paused)
    await p.locator(".afloat").waitFor({ state: "detached" })
    // It starts in its message and never flies through the corner.
    await p.getByLabel("Закрыть плеер").click()
    await p.waitForFunction(() => !film() && same.paused && !same.isConnected)
    await p.evaluate(() => {
      window.flown = 0
      new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.querySelector?.(".afloat")) flown++ }).observe(document.body, { childList: true, subtree: true })
    })
    await b.getByLabel("Смотреть со звуком").click()
    await p.waitForFunction(() => film()?.currentTime > 0.1)
    assert.equal(await p.evaluate(() => flown + document.querySelectorAll(".afloat").length), 0)
  },
  async "voices and round videos have a level of their own"(p) {
    await prepare(p, [voice(101), round(103)])
    const saved = () => p.evaluate(() => { const s = JSON.parse(localStorage.getItem("potsangram.settings")); return [s.voice, s.music] })
    await open(p, 103).getByLabel("Смотреть со звуком").click()
    await p.waitForFunction(() => film()?.currentTime > 0)
    await p.evaluate(() => { film().loop = true })
    const bar = p.locator(".player-bar")
    await bar.getByLabel("Выключить звук").hover()
    const level = bar.getByLabel("Громкость")
    await level.fill("0.4")
    assert.equal(await p.evaluate(() => film().volume), 0.4)
    assert.deepEqual(await saved(), [0.4, 1])
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/voice-loud.png" })
    await bar.getByLabel("Выключить звук").click()
    assert.equal(await p.evaluate(() => film().volume), 0)
    await bar.getByLabel("Включить звук").click()
    assert.equal(await p.evaluate(() => film().volume), 0.4)
    await p.mouse.wheel(0, -100)
    await p.waitForFunction(() => Math.abs(film().volume - 0.45) < 0.001)
    // The next voice is as loud.
    await p.evaluate(() => {
      window.Audio = new Proxy(Audio, { construct: (Base, args) => (window.sound = new Base(...args)) })
    })
    await open(p, 101).getByLabel("Слушать").click()
    await p.waitForFunction(() => window.sound && !sound.paused)
    assert.equal(await p.evaluate(() => sound.volume), 0.45)
    await bar.getByLabel("Выключить звук").waitFor()
  },
}
