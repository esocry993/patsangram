// Run by rich.cjs against the same invented chats, including the separate photo page.
const assert = require("node:assert/strict")
const { file, message } = require("./mock.cjs")

const video = () =>
  file("video", "video.webm", { width: 480, height: 300, duration: 4 })
const photo = () => file("photo", "photo1.jpg")
const row = (id, attachment) =>
  message(id, "Тест", [], {
    plain: false,
    attachment,
    out: false,
    sender: "Тест " + id,
  })
async function viewer(p) {
  await p.goto(
    "http://localhost/?media18#view=" + "0".repeat(32) + "&account=0",
  )
  await p.waitForFunction(() =>
    window.invoked.some(([c]) => c === "viewer_album"),
  )
}
async function show(p, shots, chat = 0, full = false) {
  await p.evaluate(
    ({ shots, chat, full }) => {
      const title = "Альбом " + (window.turn = (window.turn ?? 0) + 1)
      window.album = {
        shots: shots.map((s) => ({ title, date: 0, ...s })),
        chat,
      }
      window.full = full
      window.dispatchEvent(
        new CustomEvent("view", { detail: shots[0].file.key }),
      )
    },
    { shots, chat, full },
  )
  await p.waitForFunction(() =>
    document
      .querySelector(".viewer-who")
      ?.textContent.includes("Альбом " + window.turn),
  )
}
const call = (p, state, video = false) =>
  p.evaluate(
    (c) => {
      window.state.call = c
      bump()
    },
    {
      id: 5,
      user: 1,
      title: "Тест",
      avatar: 0,
      out: true,
      video,
      state,
      reason: "",
      emojis: [],
    },
  )
const inside = async (p, selector) =>
  p.locator(selector).evaluateAll((nodes) =>
    nodes
      .filter((n) => {
        const b = n.getBoundingClientRect()
        return (
          b.left < 0 ||
          b.right > innerWidth ||
          b.bottom > innerHeight ||
          b.top < 0 ||
          !n.contains(
            document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
          )
        )
      })
      .map((n) => n.getAttribute("aria-label") || n.textContent),
  )

module.exports = {
  async "media18: a camera turned off while the microphone wakes stays off"(p) {
    await p.evaluate(() => {
      window.line = new Promise(() => {})
      window.eyes = []
      navigator.mediaDevices.getUserMedia = async (wish) => {
        if (wish.audio)
          return new Promise((done) => {
            window.finishMic = () =>
              done(new AudioContext().createMediaStreamDestination().stream)
          })
        const stream = document.createElement("canvas").captureStream()
        eyes.push(stream.getVideoTracks()[0])
        return stream
      }
      state.call = {
        ...{ id: 5, user: 1, title: "Тест", avatar: 0, out: false },
        ...{ video: true, state: "ready", reason: "", emojis: [] },
      }
      bump()
    })
    await p.waitForFunction(() => !!window.finishMic)
    const camera = p.locator(".call-buttons button").first()
    await camera.click()
    await p.locator(".call video").first().waitFor()
    await camera.click()
    await p.locator(".call video").waitFor({ state: "detached" })
    await p.evaluate(() => finishMic())
    await p.waitForFunction(() =>
      invoked.some(([c, o]) => c === "inspect" && o.request.kind === "line"),
    )
    assert.deepEqual(await p.evaluate(() => eyes.map((t) => t.readyState)), [
      "ended",
    ])
  },
  async "media18: a video with a long caption leaves every button in reach"(p) {
    await viewer(p)
    const f = video()
    for (const [width, height, full] of [
      [360, 300, false],
      [360, 300, true],
      [360, 420, true],
      [540, 300, true],
      [540, 420, true],
      [700, 300, true],
      [1080, 740, true],
      [1080, 740, false],
    ]) {
      await p.setViewportSize({ width, height })
      const caption = "Длинная подпись. ".repeat(50)
      const thumb = photo().key
      await show(
        p,
        [
          { file: f, caption, thumb },
          { file: photo(), caption, thumb },
        ],
        0,
        full,
      )
      await p.locator(".controls").waitFor()
      await p.mouse.move(width / 2, 60)
      await p.waitForTimeout(300)
      if (process.env.SHOTS)
        await p.screenshot({
          path: `${process.env.SHOTS}/long-${width}-${height}-${full}.png`,
        })
      const missed = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            ".viewer button, .viewer .controls input",
          ),
        ]
          .filter((e) => !e.disabled && e.offsetWidth && !e.closest(".strip"))
          .filter((e) => {
            const r = e.getBoundingClientRect()
            const at = document.elementFromPoint(
              r.x + r.width / 2,
              r.y + r.height / 2,
            )
            return r.y < 0 || r.right > innerWidth || !e.contains(at)
          })
          .map((e) => e.getAttribute("aria-label") || e.className),
      )
      assert.deepEqual(missed, [], width + "x" + height + " " + full)
      await p.locator(".side.right").click()
      await p.locator(".stage img").waitFor()
      assert.equal(await p.locator("dialog[open]").count(), 0)
    }
  },
  async "media18: the wheel reaches every tool of a narrow window"(p) {
    await viewer(p)
    await p.setViewportSize({ width: 360, height: 420 })
    await show(p, [{ file: photo() }])
    await p.getByLabel("Рисовать").click()
    await p.locator(".easel-bar .primary:enabled").waitFor()
    for (const [row, last] of [
      [".paints", "Толщина"],
      [".easel-bar > div", "Вернуть"],
    ]) {
      await p.locator(row).hover({ position: { x: 20, y: 20 } })
      await p.mouse.wheel(0, 900)
      await p.waitForFunction(
        (row) => document.querySelector(row).scrollLeft > 20,
        row,
      )
      assert.deepEqual(await inside(p, `[aria-label="${last}"]`), [])
    }
  },
  async "media18: call muted before the answer stays muted"(p) {
    await p.evaluate(() => {
      window.line = new Promise(() => {})
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = new AudioContext().createMediaStreamDestination().stream
        window.mic = stream.getAudioTracks()[0]
        return stream
      }
    })
    await call(p, "ringing")
    const mic = p.locator(".call-buttons button").nth(1)
    await mic.click()
    assert.equal(await mic.getAttribute("aria-pressed"), "true")
    await call(p, "ready")
    await p.waitForFunction(() =>
      window.invoked.some(
        ([c, o]) => c === "inspect" && o.request.kind === "line",
      ),
    )
    assert.equal(await p.evaluate(() => mic.enabled), false)
    await mic.click()
    assert.equal(await p.evaluate(() => mic.enabled), true)
  },

  async "media18: call releases a camera that answers after the end"(p) {
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () =>
        new Promise((done) => {
          window.cameraReady = () => {
            const stream = document.createElement("canvas").captureStream()
            window.track = stream.getVideoTracks()[0]
            done(stream)
          }
        })
    })
    await call(p, "ringing", true)
    await p.waitForFunction(() => !!window.cameraReady)
    await call(p, "ended", true)
    await p.locator(".call-buttons").waitFor({ state: "detached" })
    await p.evaluate(() => window.cameraReady())
    assert.equal(await p.evaluate(() => track.readyState), "ended")
    assert.equal(await p.locator(".call video").count(), 0)
  },

  async "media18: a late microphone stops after the call disappears"(p) {
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () =>
        new Promise((done) => {
          window.answer = () => {
            const stream = new AudioContext().createMediaStreamDestination()
              .stream
            window.mic = stream.getAudioTracks()[0]
            done(stream)
          }
        })
    })
    await call(p, "ready")
    await p.waitForFunction(() => !!window.answer)
    await p.evaluate(() => {
      state.call = null
      bump()
    })
    await p.locator(".call").waitFor({ state: "detached" })
    await p.evaluate(() => window.answer())
    assert.equal(await p.evaluate(() => mic.readyState), "ended")
  },

  async "media18: a late story deletion leaves the next album alone"(p) {
    await viewer(p)
    await show(p, [{ file: photo(), story: { chat: 7, id: 11, erase: true } }])
    await p.evaluate(() => {
      const ipc = window.__TAURI_INTERNALS__,
        invoke = ipc.invoke
      ipc.invoke = (cmd, args, ...rest) =>
        args?.command?.name === "deleteStory"
          ? new Promise((done) => (window.deleted = done))
          : invoke(cmd, args, ...rest)
    })
    await p.getByLabel("Ещё", { exact: true }).click()
    await p.getByText("Удалить историю", { exact: true }).click()
    await p.waitForFunction(() => !!window.deleted)
    await show(p, [{ file: photo() }])
    await p.evaluate(() => window.deleted())
    await p.waitForTimeout(250)
    assert.equal(
      await p.locator(".viewer:not(.leaving-view) .stage img").count(),
      1,
    )
    assert.equal(
      await p.evaluate(() => invoked.some(([c]) => c === "close_viewer")),
      false,
    )
  },

  async "media18: voice and round downloads honour the last press"(p) {
    const pending = { duration: 7, ready: false, size: 90000000 }
    const rows = [
      row(31, file("voice", "voice.ogg", pending)),
      row(
        32,
        file("round", "video.webm", { ...pending, width: 320, height: 320 }),
      ),
    ]
    await p.evaluate((rows) => {
      window.offline = true
      chats[1].push(...rows)
      bump()
    }, rows)
    await p.locator('[data-mid="31"] .voice .round-button').click()
    await p.locator('[data-mid="32"] .round-video > button').click()
    for (const id of [31, 32]) {
      await p.evaluate((id) => {
        chats[1].find((x) => x.id === id).attachment.ready = true
        bump()
      }, id)
      await p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      )
    }
    await p.locator(".player-name b").waitFor()
    assert.equal(await p.locator(".player-name b").innerText(), "Тест 32")
    assert.deepEqual(
      await p.evaluate(() =>
        calls.filter((c) => c.action?.kind === "listen").map((c) => c.id),
      ),
      [32],
    )
  },

  async "media18: music unmuted in the other player keeps its level"(p) {
    await p.evaluate(
      (m) => {
        chats[1].push(m)
        bump()
      },
      row(31, file("audio", "voice.ogg", { duration: 7 })),
    )
    await p.locator('[data-mid="31"] .song-art').click()
    const level = p.locator(".player-bar .deck-loud input").first()
    await p.locator(".player-bar .deck-loud").hover()
    await level.fill("0.23")
    await p.locator(".player-bar .deck-loud button").first().click()
    assert.equal(await level.inputValue(), "0")
    await p.locator(".player-name").first().click()
    await p.locator(".deck .deck-loud button").click()
    assert.equal(await level.inputValue(), "0.23")
  },

  async "media18: video unmuted from zero keeps sound on reopening"(p) {
    await viewer(p)
    const shots = [{ file: video() }]
    await show(p, shots)
    await p.locator(".controls").getByLabel("Громкость").fill("0")
    await p.locator(".controls").getByLabel("Включить звук").click()
    const volume = () => p.locator(".stage video").evaluate((v) => v.volume)
    assert.equal(await volume(), 1)
    await p.locator(".viewer-close").click()
    await p.locator(".viewer").waitFor({ state: "detached" })
    await show(p, shots)
    await p.waitForFunction(
      () => document.querySelector(".stage video")?.readyState > 2,
    )
    assert.equal(await volume(), 1)
  },

  async "media18: narrow photo and drawing actions fit the window"(p) {
    await viewer(p)
    await p.setViewportSize({ width: 360, height: 300 })
    await show(p, [{ file: photo() }])
    const tools = await inside(p, ".viewer-tools button")
    if (process.env.SHOTS) {
      await p.setViewportSize({ width: 540, height: 420 })
      await p.waitForTimeout(400)
      await p.screenshot({ path: process.env.SHOTS + "/narrow-photo.png" })
    }
    await p.getByLabel("Рисовать").click()
    await p.locator(".easel-bar .primary:enabled").waitFor()
    for (const width of [360, 540, 700]) {
      await p.setViewportSize({ width, height: 300 })
      assert.deepEqual(
        await inside(p, ".easel-bar > button, .easel-bar > span button"),
        [],
      )
      const redo = p.locator(".easel-bar [aria-label='Вернуть']")
      await redo.scrollIntoViewIfNeeded()
      assert.deepEqual(await inside(p, ".easel-bar [aria-label='Вернуть']"), [])
      if (process.env.SHOTS) {
        await p.setViewportSize({ width, height: 420 })
        await p.waitForTimeout(300)
        await p.screenshot({
          path: process.env.SHOTS + "/narrow-draw-" + width + ".png",
        })
      }
    }
    assert.deepEqual(tools, [])
  },

  async "media18: full screen video controls clear the photo strip"(p) {
    await viewer(p)
    await show(
      p,
      [1, 2].map(() => ({
        file: { ...video(), kind: "gif" },
        thumb: photo().key,
      })),
      0,
      true,
    )
    await p.locator(".strip button").first().waitFor()
    await p.waitForFunction(() =>
      document.querySelector(".viewer").style.getPropertyValue("--foot"),
    )
    for (const width of [1080, 540, 360]) {
      await p.setViewportSize({ width, height: width === 1080 ? 740 : 300 })
      await p.mouse.move(width / 2, 70)
      assert.deepEqual(await inside(p, ".controls button, .controls input"), [])
      if (process.env.SHOTS)
        await p.screenshot({
          path: process.env.SHOTS + "/film-strip-" + width + ".png",
        })
    }
    await p.getByLabel("В маленьком окне").click()
    await p.getByLabel("Вернуть большое окно").click()
    await p.locator(".controls").waitFor()
  },

  async "media18: video keys leave the forward field and sliders alone"(p) {
    await viewer(p)
    const f = video()
    await p.evaluate(
      (row) => {
        chats[1].push(row)
        bump()
      },
      row(31, f),
    )
    await show(
      p,
      [
        { file: f, id: 31 },
        { file: photo(), id: 32 },
      ],
      1,
    )
    const film = p.locator(".stage video")
    await p.waitForFunction(
      () => document.querySelector(".stage video")?.readyState > 2,
    )
    await film.evaluate((v) => v.pause())
    await p.locator(".viewer-tools [aria-label='Ещё']").click()
    await p.getByText("Переслать", { exact: true }).first().click()
    const q = p.locator("dialog input[type=search]")
    await q.click()
    await p.keyboard.type("ab cd")
    assert.equal(await q.inputValue(), "ab cd")
    assert.equal(await film.evaluate((v) => v.paused), true)
    await q.fill("")
    await p.keyboard.press("Escape")
    await q.waitFor({ state: "hidden" })
    const level = p.locator(".controls input[aria-label='Громкость']")
    await level.fill("0.4")
    // The slider follows the sound, and the sound tells about itself a moment later.
    await p.waitForFunction(() => document.querySelector(".stage video").volume === 0.4 && document.querySelector(".controls input[aria-label='Громкость']")?.value === "0.4")
    await p.waitForTimeout(100)
    await level.press("ArrowRight")
    await p.waitForFunction(
      () =>
        document.querySelector(".controls input[aria-label='Громкость']")
          ?.value === "0.42",
    )
    assert.equal(await film.count(), 1)
  },

  async "media18: failed corner video still has a way out"(p) {
    await viewer(p)
    await show(p, [{ file: video() }])
    await p.waitForFunction(
      () => document.querySelector(".stage video")?.readyState > 2,
    )
    await p.getByLabel("В маленьком окне").click()
    await p.locator(".corner").waitFor()
    // A sound track with no decodable picture.
    await p.locator(".stage video").evaluate((v) => {
      Object.defineProperty(v, "videoWidth", { value: 0 })
      v.dispatchEvent(new Event("loadedmetadata"))
    })
    await p.locator(".viewer-wait").waitFor()
    await p.keyboard.press("Space")
    await p
      .locator(
        ".viewer-close:visible, .corner [aria-label='Закрыть видео']:visible",
      )
      .first()
      .click({ timeout: 1200 })
    await p.locator(".viewer").waitFor({ state: "detached" })
  },

  async "media18: a new profile photo starts upright and at normal size"(p) {
    await viewer(p)
    const face = () => ({
      file: photo(),
      face: "http://rgmedia.localhost/photo1.jpg",
    })
    await show(p, [face()])
    await p.getByLabel("Повернуть").click()
    await p.keyboard.press("Control+Equal")
    const transform = () =>
      p.locator(".stage img").evaluate((i) => i.style.transform)
    assert.match(await transform(), /scale\(1\.3\) rotate\(-90deg\)/)
    await show(p, [face()])
    assert.match(await transform(), /scale\(1\) rotate\(0deg\)/)
  },
}
