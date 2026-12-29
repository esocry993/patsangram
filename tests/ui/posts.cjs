// How wide a message is and where its time stands, on invented data. Run by rich.cjs.
const assert = require("node:assert/strict")
const LONG = "Обычная длинная подпись к фотографии, которая занимает несколько строк и должна переноситься по ширине снимка, а не раздвигать пузырь в сторону."

// Fills the open chat with messages of every shape. They are numbered in the order of the list.
const fill = async (p, kind, width = 1000) => {
  // The list draws only what is seen, so the window is as high as all of them.
  await p.setViewportSize({ width, height: 9000 })
  await p.evaluate(
    ([kind, long]) => {
      const channel = kind === "channel"
      Object.assign(dialogs[0], { kind, channel, title: channel ? "Городские новости" : "Мира", admin: false })
      const [wide, tall, small] = window.shots.map((s) => ({ ...s, ready: true, mini: window.mini }))
      const slim = { ...tall, width: 720, height: 1600 }
      const voice = (window.voiced ??= { ...chats[1][4].attachment, ready: true })
      const key = (text) => ({ text, emoji: "", tone: "", act: "url", value: "https://example.org/" })
      const like = (emoji, count) => ({ emoji, count, chosen: false, custom: null, paid: false, who: null })
      const list = [
        { caption: long, attachment: tall },
        { caption: long, attachment: slim },
        { caption: "Коротко", attachment: slim },
        { caption: long, attachment: wide },
        { caption: long, attachment: small },
        { caption: "Да", attachment: tall, reactions: [like("👍", 12), like("🔥", 340), like("❤️", 1200)] },
        { attachment: tall },
        { attachment: tall, reply: 100 },
        { caption: long, attachment: wide, forward: "Очень длинное название другого канала, которое не помещается в строку" },
        { text: "Город, 30 минут" },
        { text: "Что известно к вечеру\n\n5 домов на севере\n2 улицы у реки\n1 двор в центре", edited: true },
        { text: "Да", reply: 101 },
        { text: "Ответ с реакциями", reply: 110, reactions: [like("👍", 3), like("🔥", 5)] },
        { text: "Переслано сюда", forward: "Другой канал" },
        { attachment: voice, edited: true },
        { attachment: voice, caption: "Слова под голосовым", edited: true },
        { text: long + " " + long, edited: true },
        { caption: long, attachment: tall, album: "9" },
        { attachment: wide, album: "9" },
        { attachment: wide, album: "9" },
        { caption: long, attachment: tall, buttons: [[key("Читать дальше"), key("Подписаться")]] },
        { text: "Кнопки", buttons: [[key("Читать дальше"), key("Подписаться")]] },
        { caption: long, attachment: tall, link: { url: "https://example.org/", site: "Пример", title: "Заголовок статьи подлиннее, чем снимок", text: "О горах и о том, что за ними", large: false, above: false, video: false, duration: 0, photo: null } },
      ]
      chats[1] = list.map((m, i) => ({
        ...window.blank,
        id: 100 + i,
        date: 1766830000 + i * 400,
        sender: channel ? "Городские новости" : "Мира",
        from: channel ? 0 : 2,
        out: !channel && i % 3 === 1,
        views: channel ? 88900 + i : 0,
        plain: !m.attachment,
        text: "",
        ...m,
      }))
      bump()
    },
    [kind, LONG],
  )
  await row(p, 0).waitFor()
  await row(p, 22).waitFor()
  await p.waitForTimeout(500)
}
// Two of them are the second and the third photo of a post.
const all = [...Array(23).keys()].filter((i) => i !== 18 && i !== 19)
const row = (p, i) => p.locator(`.bubble[data-mid="${100 + i}"]`)
// Everything about one message in whole points, from the left and the top of its bubble.
const look = (p, i) =>
  row(p, i).evaluate((e) => {
    const own = e.getBoundingClientRect()
    const box = (x) => {
      if (!x) return null
      const r = x.getBoundingClientRect()
      return { left: r.left - own.left, top: r.top - own.top, right: r.right - own.left, bottom: r.bottom - own.top, width: r.width, height: r.height }
    }
    const words = e.querySelector(":scope > .rich")
    const range = document.createRange()
    if (words) range.selectNodeContents(words)
    const lines = words ? [...range.getClientRects()].map((r) => [r.left - own.left, r.top - own.top, r.right - own.left, r.bottom - own.top]) : []
    return {
      width: own.width,
      height: own.height,
      picture: box(e.querySelector(":scope > :is(.picture, .album)")),
      side: own.left < 0 || own.right > innerWidth,
      meta: box(e.querySelector(".meta")),
      row: box(e.querySelector(":scope > .reaction-row")),
      chips: [...e.querySelectorAll(":scope > .reaction-row button")].map(box),
      over: !!e.querySelector(".meta.over"),
      lines,
      text: lines.length ? { right: Math.max(...lines.map((l) => l[2])), bottom: Math.max(...lines.map((l) => l[3])) } : null,
    }
  })
const tell = (i, l) => `${i}: ${JSON.stringify(l, (k, v) => (typeof v === "number" ? Math.round(v) : v))}`
// Nothing sticks out of the bubble and nothing covers anything else.
const tidy = (i, l) => {
  assert.ok(!l.side, "beyond the window " + tell(i, l))
  for (const part of [l.meta, l.row, l.picture, ...l.chips].filter(Boolean))
    assert.ok(part.left >= -0.5 && part.right <= l.width + 0.5 && part.top >= -0.5 && part.bottom <= l.height + 0.5, "sticks out " + tell(i, l))
  if (l.picture) assert.ok(l.picture.width >= l.width - 1, "space beside the picture " + tell(i, l))
  if (!l.meta || l.over) return
  assert.ok(l.height - l.meta.bottom >= 3 && l.width - l.meta.right >= 5, "the time is at the edge " + tell(i, l))
  for (const [a, b, c, d] of l.lines) assert.ok(!(a < l.meta.right && c > l.meta.left && b < l.meta.bottom - 1 && d > l.meta.top + 1), "the time is on the words " + tell(i, l))
  for (const c of l.chips) assert.ok(!(c.left < l.meta.right && c.right > l.meta.left && c.top < l.meta.bottom - 1 && c.bottom > l.meta.top + 1), "the time is on a reaction " + tell(i, l))
}

module.exports = {
  async "a message is as wide as what it holds"(p) {
    for (const kind of ["user", "channel"]) {
      await fill(p, kind)
      if (process.env.SHOTS) {
        const from = (await row(p, 0).boundingBox()).y - 30
        for (let i = 0; i < 6; i++)
          await p.screenshot({ path: `${process.env.SHOTS}/posts-${kind}-${i + 1}.png`, clip: { x: 300, y: from + i * 1180, width: 700, height: 1180 } })
      }
      for (const i of all) tidy(i, await look(p, i))
      // The words go under the picture and do not push the bubble wider than it.
      const [tall, slim, brief, wide] = [await look(p, 0), await look(p, 1), await look(p, 2), await look(p, 3)]
      assert.ok(Math.abs(tall.width - 315) <= 1, tell(0, tall))
      assert.ok(slim.width <= 301 && slim.picture.height <= 461, tell(1, slim))
      assert.ok(brief.width < 200, tell(2, brief))
      assert.ok(Math.abs(wide.width - 380) <= 1, tell(3, wide))
      // A short answer to a long message stays short.
      const answer = await look(p, 11)
      assert.ok(answer.width < 230, tell(11, answer))
      // Several photos and a post with buttons follow the same rule.
      const [album, keys] = [await look(p, 17), await look(p, 20)]
      assert.ok(Math.abs(album.width - 380) <= 1 && Math.abs(keys.width - 315) <= 1, tell(17, album) + tell(20, keys))
      // The narrowest window, and messages across the whole of it.
      await fill(p, kind, 380)
      for (const i of all) tidy(i, await look(p, i))
      await p.evaluate(() => document.documentElement.toggleAttribute("data-wide", true))
      await fill(p, kind, 1500)
      for (const i of all) tidy(i, await look(p, i))
      assert.ok(Math.abs((await look(p, 0)).width - 315) <= 1)
      await p.evaluate(() => document.documentElement.toggleAttribute("data-wide", false))
    }
  },
  async "a post has its views and time in a line of their own"(p) {
    await fill(p, "channel")
    for (const i of [0, 1, 2, 3, 4, 8, 9, 10, 11, 13, 15, 16, 17, 20, 21]) {
      const l = await look(p, i)
      // Under the last words, close to them, and at the right side.
      assert.ok(l.meta.top >= l.text.bottom - 2 && l.meta.top <= l.text.bottom + 8, "not under the words " + tell(i, l))
      assert.ok(l.width - l.meta.right <= 12 && l.height - l.meta.bottom <= 9, "not in the corner " + tell(i, l))
    }
    // With reactions they share one line: it is under the words already.
    for (const i of [5, 12]) {
      const l = await look(p, i)
      assert.ok(l.meta.top >= l.text.bottom - 2 && l.row.bottom - l.meta.bottom < 6, tell(i, l))
    }
    // A voice has its length and the time in one line, they never touch.
    const voice = await row(p, 14).evaluate((e) => {
      const box = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect() }
      const [long, meta] = [box(e.querySelector(".voice small").firstChild), box(e.querySelector(".meta"))]
      return [long.bottom - meta.bottom, meta.left - long.right]
    })
    assert.ok(Math.abs(voice[0]) < 3 && voice[1] > 8, voice.join())
    // In a talk between people the time stays in the last line of the words, if it fits.
    await fill(p, "user")
    const talk = await look(p, 9)
    assert.ok(talk.meta.top < talk.text.bottom && talk.height < 40, tell(9, talk))
  },
}
