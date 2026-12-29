const assert = require("node:assert/strict")
const { message, file } = require("./mock.cjs")

const voice = (id, duration, ready = true) => message(id, "Запись", [], {
  out: id % 2 === 0, plain: false,
  attachment: file("voice", duration > 60 ? "long.wav" : "voice.ogg", {
    duration, ready, size: 12000000,
    waveform: Buffer.from(Array.from({ length: 63 }, (_, i) => i * 4)).toString("base64"),
  }),
})

// Two minutes of silence, unsigned mono PCM. Use a real decoder and clock.
async function prepare(p) {
  const wav = Buffer.alloc(44 + 120 * 8000, 128)
  wav.write("RIFF")
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  await p.route("**/*long.wav", r => {
    const a = Number(r.request().headers().range?.match(/bytes=(\d+)/)?.[1] ?? 0)
    return r.fulfill({
      status: 206, body: wav.subarray(a), contentType: "audio/wav",
      headers: { "accept-ranges": "bytes", "content-range": `bytes ${a}-${wav.length - 1}/${wav.length}` },
    })
  })
  await p.evaluate(rows => {
    window.Audio = new Proxy(Audio, {
      construct(Base, args) {
        window.sound = new Base(...args)
        return window.sound
      },
    })
    chats[1] = rows
    bump()
  }, [voice(101, 7), voice(102, 120), voice(103, 7, false)])
  await p.locator('[data-mid="103"]').waitFor()
}

module.exports = {
  async "voice: stable bubbles across play, pause, switch and end"(p) {
    await prepare(p)
    await p.evaluate(() => document.documentElement.removeAttribute("data-still"))
    await p.waitForTimeout(500)
    await p.evaluate(() => {
      window.places = new Set()
      const watch = () => {
        places.add([...document.querySelectorAll("#timeline .bubble, .voice small, .voice .wave, .bubble .meta")]
          .map(e => {
            const r = e.getBoundingClientRect()
            return [r.x, r.y, r.width, r.height].map(Math.round)
          }).join())
        window.frame = requestAnimationFrame(watch)
      }
      watch()
    })
    const a = p.locator('[data-mid="101"]')
    const b = p.locator('[data-mid="102"]')
    for (let i = 0; i < 2; i++) {
      await a.getByLabel("Слушать").click()
      await a.getByLabel("Пауза").click()
    }
    await a.getByLabel("Слушать").click()
    await a.getByLabel("Пауза").waitFor()
    await b.locator(".wave").click()
    await b.getByLabel("Пауза").waitFor()
    await a.getByLabel("Слушать").waitFor()
    await p.locator(".player-speed").click()
    assert.equal(await p.locator(".voice .speed").count(), 0)
    assert.equal(await p.evaluate(() => sound.playbackRate), 1.5)
    if (process.env.SHOTS) {
      for (const theme of ["dark", "light", "violet", "black"]) {
        for (const glass of [true, false]) {
          await p.evaluate(([theme, glass]) => {
            document.documentElement.dataset.theme = theme
            document.documentElement.toggleAttribute("data-glass", glass)
          }, [theme, glass])
          await p.waitForTimeout(400)
          await p.screenshot({ path: process.env.SHOTS + "/playing-" + theme + (glass ? "-glass" : "") + ".png" })
        }
      }
    }
    await p.evaluate(() => { sound.currentTime = sound.duration - 0.12 })
    await p.locator(".player-bar").waitFor({ state: "detached" })
    await p.waitForTimeout(350)
    const places = await p.evaluate(() => {
      cancelAnimationFrame(frame)
      return [...window.places]
    })
    assert.equal(places.length, 1, JSON.stringify(places.slice(0, 3)))
  },
  async "voice: click anywhere and commit a drag only on release"(p) {
    await prepare(p)
    for (const id of [101, 102, 103]) {
      const b = p.locator(`.bubble[data-mid="${id}"]`)
      const wave = b.locator(".wave")
      const pause = b.getByLabel("Пауза")
      await (id === 101 ? wave : id === 102 ? b.locator(".meta") : b.locator(".voice small")).click()
      await pause.waitFor()
      assert.ok(await p.evaluate(() => sound.currentTime < 1))
      await pause.click()
      await b.getByLabel("Слушать").waitFor()
      await b.click({ position: { x: 6, y: 9 } })
      await pause.waitFor()
      const r = await wave.boundingBox()
      const move = (part, y = 2) => p.mouse.move(r.x + part * r.width, r.y + y)
      const value = async () => Number(await wave.getAttribute("aria-valuenow"))
      await move(0.7)
      await p.mouse.down()
      assert.ok(Math.abs(await value() - 70) < 2)
      await move(1.3, 80)
      assert.equal(await value(), 100)
      assert.ok(await p.evaluate(() => sound.currentTime < sound.duration / 2 && !sound.paused))
      // The original audio also runs out while the pointer is still held.
      await p.evaluate(() => { sound.currentTime = sound.duration - 0.12 })
      await p.waitForFunction(() => sound.ended)
      await pause.waitFor()
      await move(-0.2, -45)
      assert.equal(await value(), 0)
      assert.match(await b.locator(".voice small").innerText(), /^0:00/)
      await move(0.35, 22)
      if (id === 102) assert.match(await b.locator(".voice small").innerText(), /^0:4[12]/)
      await p.mouse.up()
      await p.waitForFunction(() => !sound.paused && sound.currentTime / sound.duration > 0.32)
      assert.ok(await value() < 50)
      assert.equal(await p.evaluate(() => getSelection().toString()), "")
      assert.equal(await p.locator(".pick-bar").count(), 0)
      await move(0.4)
      await p.mouse.down()
      await move(1.2)
      await p.mouse.up()
      await p.locator(".player-bar").waitFor({ state: "detached" })
      await wave.click()
      await pause.waitFor()
      await p.getByLabel("Закрыть плеер").click()
    }
  },
}
