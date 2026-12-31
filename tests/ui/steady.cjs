const assert = require("node:assert/strict")
const { file, message } = require("./mock.cjs")
module.exports = {
  async "a profile has the name and the photo of the list before the answer comes"(p) {
    await p.evaluate(() => (window.slow = true))
    await p.getByLabel("Открыть профиль").click()
    const sheet = p.locator(".sheet.profile")
    const place = () => sheet.locator(".portrait h2 span").first().boundingBox()
    await sheet.locator(".portrait h2", { hasText: "Тест" }).waitFor()
    await sheet.getByText("Загрузка…").waitFor()
    await p.waitForTimeout(300)
    const before = await place()
    await p.evaluate(() => window.late())
    await sheet.getByText("Имя пользователя").waitFor()
    const after = await place()
    assert.ok(Math.abs(before.y - after.y) < 1 && Math.abs(before.height - after.height) < 1, JSON.stringify([before, after]))
  },
  async "steady media while scrolling"(p) {
    let loads = 0
    await p.route("**/*photo1.jpg*", async (r) => {
      await new Promise((f) => setTimeout(f, 50 + 50 * (loads++ % 8)))
      await r.fallback()
    })
    const rows = Array.from({ length: 360 }, (_, i) => {
      const k = i % 12,
        id = 1000 + i
      const photo = file("photo", "photo1.jpg", {
        width: [1280, 420, 0, 751, 640][i % 5],
        height: [713, 890, 0, 521, 640][i % 5],
      })
      const attachment =
        k < 5
          ? photo
          : k === 5
            ? file("video", "video.webm", {
                width: 720,
                height: 400,
                duration: 4,
              })
            : k === 6
              ? file("sticker", "ava1.png", { width: 160, height: 160 })
              : k === 7
                ? file("voice", "voice.ogg", { duration: 7 })
                : null
      return message(id, "Запись " + i, [], {
        date: 1766830000 + i * 1800,
        out: k === 10,
        avatar: 501,
        plain: !attachment,
        attachment,
        album: k < 3 ? String(100 + i - k) : "",
        caption: k === 3 ? "Снимок с подписью" : null,
        reply: k === 8 ? id - 4 : 0,
        link:
          k === 9
            ? {
                site: "Пример",
                title: "Горы",
                url: "https://example.com/",
                large: true,
                photo,
              }
            : null,
        reactions: k === 4 ? [{ emoji: "❤", count: 3, chosen: false }] : [],
      })
    })
    await p.evaluate((rows) => {
      document.documentElement.removeAttribute("data-still")
      // Every turn is one leap here, so that any other movement is seen: without the spring.
      document.addEventListener("wheel", (e) => e.stopPropagation())
      dialogs.find((d) => d.id === 1).kind = "group"
      chats[1] = rows.slice(-36)
      window.earlier = rows.slice(0, -36)
      bump()
    }, rows)
    await p.locator('.bubble[data-mid="1359"]').waitFor()
    await p.waitForTimeout(800)
    const box = await p.locator("#timeline").boundingBox()
    await p.mouse.move(box.x + box.width - 40, box.y + box.height / 2)
    await p.evaluate(() => {
      const s = document.querySelector("#timeline [data-virtuoso-scroller]")

      // A resize may trigger another layout in the same frame. Keep the last one before paint.
      const frames = []
      const probe = document.createElement("div")
      probe.style.cssText = "position:fixed;top:0;visibility:hidden"
      document.body.append(probe)
      let n = 0
      const observer = new ResizeObserver(() => {
        const rows = {}
        const view = s.getBoundingClientRect()
        for (const b of s.querySelectorAll(".bubble")) {
          const r = b.getBoundingClientRect()
          if (r.bottom > view.top && r.top < view.bottom)
            rows[b.dataset.mid] = [r.top, r.height]
        }
        frames[n] = { rows, scroll: s.scrollTop, step: window.step }
      })
      observer.observe(probe)
      observer.observe(s.querySelector("[data-testid=virtuoso-item-list]"))
      window.step = 0
      window.framesSeen = frames
      function draw() {
        probe.style.width = 1 + (n++ % 2) + "px"
        requestAnimationFrame(draw)
      }
      draw()
    })
    await p.waitForFunction(() => framesSeen.length > 3)
    for (let i = 1; i <= 60; i++) {
      if (i === 20) {
        await p.evaluate(() => {
          chats[1].unshift(...earlier)
          bump()
        })
        await p.waitForTimeout(180)
      }
      const before = await p.evaluate((i) => {
        window.step = i
        return framesSeen.at(-1).scroll
      }, i)
      await p.mouse.wheel(0, i <= 40 ? -173 : 173)
      // Keep wheel events separate even when rendering is slow.
      await p.waitForFunction((top) => framesSeen.at(-1).scroll !== top, before)
      await p.waitForTimeout(35)
    }
    await p.waitForTimeout(500)
    const frames = await p.evaluate(() => framesSeen.filter(Boolean))
    let peak = 0,
      height = 0,
      missing = 0,
      travel = 0
    for (let i = 1; i < frames.length; i++) {
      const { rows, step } = frames[i],
        prev = frames[i - 1]
      let common = false
      for (const [id, [y, h]] of Object.entries(rows)) {
        if (!prev.rows[id]) continue
        const [top, old] = prev.rows[id]
        const movement = y - top
        // Virtuoso also changes scrollTop to account for rows measured above the viewport.
        const expected = step <= 40 ? 173 : -173
        peak = Math.max(
          peak,
          Math.min(Math.abs(movement), Math.abs(movement - expected)),
        )
        height = Math.max(height, Math.abs(h - old))
        if (!common) travel += Math.abs(movement)
        common = true
      }
      if (!common) missing++
    }
    const stats = { peak, height, missing, travel, loads }
    console.log(stats)
    assert.ok(
      loads >= 10 && travel > 9500 && missing === 0 && height < 1 && peak < 3,
      JSON.stringify(stats),
    )
  },
}
