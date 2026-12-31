// Synthetic paste and drop events only. Never touch the system clipboard.
const assert = require("node:assert/strict")

async function setup(p) {
  await p.evaluate(async () => {
    const c = document.createElement("canvas")
    c.width = 2560
    c.height = 1440
    const g = c.getContext("2d")
    g.fillStyle = "#357"
    g.fillRect(0, 0, c.width, c.height)
    const png = await new Promise((done) => c.toBlob(done))
    // A large screenshot exercises the worker under the production CSP.
    window.shot = new Blob([png, new Uint8Array(550_000)], {
      type: "image/png",
    })
    // Files are taken over the open chat only.
    window.middle = () => {
      const r = document.querySelector(".conversation").getBoundingClientRect()
      return { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }
    }
    window.waitingFiles = {}
    window.stageFile = ({ name }) =>
      new Promise((resolve, reject) => {
        waitingFiles[name] = { resolve, reject }
      })
    let date = 1
    window.paste = (names, drop = false) => {
      const data = new DataTransfer()
      for (const [name, body] of names)
        data.items.add(
          new File([body ?? shot], name, {
            type: body == null ? "image/png" : "application/pdf",
            lastModified: date++,
          }),
        )
      const event = drop
        ? new DragEvent("drop", { dataTransfer: data, ...middle() })
        : new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          })
      window.dispatchEvent(event)
    }
  })
}
const tiles = ".attached-list > *"
const ready = async (p, n) =>
  p.waitForFunction(
    ([tiles, n]) =>
      document.querySelectorAll(tiles).length === n &&
      !document.querySelector(".attached-list [aria-busy=true]"),
    [tiles, n],
  )
const send = (p) => p.locator(".attached button.primary").click()
const sent = (p) =>
  p.evaluate(() =>
    window.calls.filter((c) => c.kind === "send").map((c) => c.attachments),
  )
const release = async (p, name, fail = false) => {
  await p.waitForFunction((name) => !!waitingFiles[name], name)
  await p.evaluate(
    ([name, fail]) => waitingFiles[name][fail ? "reject" : "resolve"](),
    [name, fail],
  )
}

module.exports = {
  async "paste: three screenshots while busy, then an intentional repeat"(p) {
    await setup(p)
    await p.evaluate(() => {
      for (let i = 0; i < 3; i++) paste([[""]])
    })
    await p.locator(".attached-list [aria-busy=true]").waitFor()
    assert.equal(await p.locator(tiles).count(), 1)
    await p.waitForFunction(
      () => document.querySelector(".attached-photo")?.naturalWidth === 1100,
    )
    await p.waitForFunction(
      () =>
        Number(
          getComputedStyle(
            document.querySelector(".attached-list > *"),
            "::after",
          ).opacity,
        ) > 0,
    )
    await release(p, "image.png")
    await ready(p, 1)
    // The first is ready, but the hand is still in a hurry.
    await p.evaluate(() => {
      window.stageFile = null
      paste([[""]])
    })
    await ready(p, 1)
    await p.waitForTimeout(800)
    await p.evaluate(() => paste([[""]]))
    await ready(p, 2)
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    assert.deepEqual(await sent(p), [["t1", "t2"]])
  },
  async "paste: early send waits for all files in paste order"(p) {
    await setup(p)
    await p.evaluate(() =>
      paste([["счёт %.pdf", "one"], ["второй.pdf", "two"], [""]]),
    )
    await p.getByText("счёт %.pdf").waitFor()
    assert.equal(await p.locator(tiles).count(), 3)
    await send(p)
    await release(p, "второй.pdf")
    await release(p, "image.png")
    assert.deepEqual(await sent(p), [])
    await release(p, "счёт %.pdf")
    await p.locator(".attached").waitFor({ state: "detached" })
    const names = await p.evaluate(() =>
      invoked.filter(([cmd]) => cmd === "paste_file").map(([, f]) => f.name),
    )
    assert.deepEqual(
      (await sent(p))[0].map((t) => names[Number(t.slice(1)) - 1]),
      ["счёт %.pdf", "второй.pdf", "image.png"],
    )
  },
  async "paste: repeating a batch while the last file is pending"(p) {
    await setup(p)
    await p.evaluate(() => {
      window.batch = [
        ["first.pdf", "1"],
        ["last.pdf", "2"],
      ]
      paste(batch)
    })
    await release(p, "first.pdf")
    await p.waitForFunction(
      () =>
        document.querySelectorAll(".attached-list [aria-busy=true]").length ===
        1,
    )
    await p.evaluate(() => {
      window.stageFile = null
      paste(batch)
    })
    await release(p, "last.pdf")
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    assert.equal((await sent(p))[0].length, 2)
    assert.equal(await p.evaluate(() => window.pasted), 2)
  },
  async "paste: equal metadata and different bytes, then drop"(p) {
    await setup(p)
    await p.evaluate(() => {
      window.stageFile = null
      paste([["a.pdf", "1"]])
      paste([["a.pdf", "2"]])
      paste([["b.pdf", "3"]], true)
    })
    await ready(p, 3)
    assert.deepEqual(await p.locator(".attached-file b").allTextContents(), [
      "a.pdf",
      "a.pdf",
      "b.pdf",
    ])
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    const bytes = await p.evaluate(() =>
      invoked.filter(([cmd]) => cmd === "paste_file").map(([, f]) => f.head[0]),
    )
    assert.deepEqual(
      (await sent(p))[0].map((t) => bytes[Number(t.slice(1)) - 1]),
      [49, 50, 51],
    )
  },
  async "paste: removing a pending file discards its late token"(p) {
    await setup(p)
    await p.evaluate(() =>
      paste([
        ["a.pdf", "1"],
        ["b.pdf", "2"],
      ]),
    )
    await p.waitForFunction(() => !!waitingFiles["a.pdf"])
    await p.getByLabel("Убрать a.pdf").click()
    await release(p, "a.pdf")
    await release(p, "b.pdf")
    await ready(p, 1)
    await p.waitForFunction(() =>
      calls.some((c) => c.kind === "discard" && c.token),
    )
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    const [removed, kept] = await p.evaluate(() => [
      calls.find((c) => c.kind === "discard").token,
      calls.find((c) => c.kind === "send").attachments[0],
    ])
    assert.notEqual(removed, kept)
  },
  async "paste: a row stays the same when its file is ready"(p) {
    await setup(p)
    await p.evaluate(() =>
      paste([
        ["a.pdf", "1"],
        ["b.pdf", "2"],
        ["c.pdf", "3"],
      ]),
    )
    await p.waitForFunction(() => !!waitingFiles["a.pdf"])
    await p.evaluate(
      () => (window.rows = [...document.querySelectorAll(".attached-file")]),
    )
    for (const name of ["a.pdf", "b.pdf", "c.pdf"]) await release(p, name)
    await ready(p, 3)
    const same = () =>
      p.evaluate(() =>
        [...document.querySelectorAll(".attached-file:not(.withdrawn)")].map(
          (el) => rows.indexOf(el),
        ),
      )
    assert.deepEqual(await same(), [0, 1, 2])
    if (process.env.MOVE) {
      await p.waitForTimeout(500)
      await p.evaluate(() => {
        document.querySelector('[aria-label="Убрать b.pdf"]').click()
        for (const a of document.getAnimations()) a.pause()
      })
      for (const at of [0, 40, 80, 120]) {
        await p.evaluate((at) => {
          for (const a of document.getAnimations()) a.currentTime = at
        }, at)
        await p.locator(".attached").screenshot({
          path: process.env.SHOTS + "/row" + at + ".png",
        })
      }
      await p.evaluate(() => {
        for (const a of document.getAnimations()) a.play()
      })
    } else await p.getByLabel("Убрать b.pdf").click()
    await p.locator(".withdrawn").waitFor({ state: "detached" })
    assert.deepEqual(await same(), [0, 2])
  },
  async "paste: one error prevents a partial send and allows retry"(p) {
    await setup(p)
    await p.evaluate(() =>
      paste([
        ["a.pdf", "1"],
        ["b.pdf", "2"],
      ]),
    )
    await send(p)
    await release(p, "a.pdf", true)
    await release(p, "b.pdf")
    await p.getByText("Не удалось прикрепить файл.").waitFor()
    await ready(p, 1)
    assert.deepEqual(await sent(p), [])
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    assert.equal((await sent(p))[0].length, 1)
  },
  async "paste: a file from the disk goes by its place, a picture by small pieces"(p) {
    await setup(p)
    await p.evaluate(() => {
      window.stageFile = null
      window.handed = new Map()
      ;(window.chrome ??= {}).webview = {
        postMessageWithAdditionalObjects(id, [file]) {
          // The picture of the screen lies nowhere.
          if (file.type === "image/png") throw TypeError("not on the disk")
          handed.set(id, file)
        },
      }
      paste([
        ["big.7z", new Uint8Array(50 * 1024 * 1024 + 1)],
        ["a.pdf", "1"],
        ["", null],
      ])
    })
    await ready(p, 3)
    assert.equal(await p.getByText("Больше 50 МБ").count(), 0)
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    assert.equal((await sent(p))[0].length, 3)
    const by = (cmd) =>
      p.evaluate(
        (cmd) => invoked.filter(([c]) => c === cmd).map(([, f]) => f.name),
        cmd,
      )
    assert.deepEqual((await by("take_file")).sort(), ["a.pdf", "big.7z"])
    assert.deepEqual(await by("paste_file"), ["image.png"])
    // Nothing of it was read into the page: the picture alone came in pieces, whole.
    assert.equal(
      await p.evaluate(
        () => invoked.find(([c]) => c === "paste_file")[1].size === shot.size,
      ),
      true,
    )
  },
  async "paste: the size and batch limits"(p) {
    await setup(p)
    await p.evaluate(() =>
      paste([["big.pdf", new Uint8Array(50 * 1024 * 1024 + 1)]]),
    )
    await p.getByText("Больше 50 МБ: big.pdf. Такие прикрепляйте скрепкой.").waitFor()
    // Only the one that is too big stays outside, not those after it.
    await p.evaluate(() => {
      window.stageFile = null
      paste([
        ["до.pdf", "1"],
        ["big.pdf", new Uint8Array(50 * 1024 * 1024 + 1)],
        ["после.pdf", "2"],
      ])
    })
    await ready(p, 2)
    await p.getByText(/Такие прикрепляйте кнопкой «Добавить»/).waitFor()
    await p.keyboard.press("Escape")
    await p.locator(".attached").waitFor({ state: "detached" })
    await p.evaluate(() =>
      paste(Array.from({ length: 51 }, (_, i) => [i + ".pdf", "test"])),
    )
    await p.locator(".attached").waitFor()
    assert.equal(await p.locator(tiles).count(), 50)
    await p.getByText("За один раз отправляется до 50 файлов").waitFor()
    assert.equal(await p.locator(".attached-add").isDisabled(), true)
    await p.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(["1"], "лишний.pdf"))
      window.dispatchEvent(new DragEvent("dragenter", { dataTransfer: data, ...middle() }))
    })
    await p.locator(".drop-area").getByText("Здесь уже 50 файлов").waitFor()
    // Escape belongs to what is carried, the chosen files stay.
    await p.keyboard.press("Escape")
    await p.locator(".drop-area").waitFor({ state: "hidden" })
    assert.equal(await p.locator(tiles).count(), 50)
    await p.keyboard.press("Escape")
    await p.locator(".attached").waitFor({ state: "detached" })
  },
  async "paste: nothing goes until it is known how many files there are"(p) {
    await setup(p)
    await p.evaluate(() => {
      // The comparing takes as long as the test needs.
      const real = Worker.prototype.postMessage
      const held = []
      Worker.prototype.postMessage = function (...a) {
        if (a[0]?.compare) held.push(() => real.apply(this, a))
        else real.apply(this, a)
      }
      window.compare = () => {
        Worker.prototype.postMessage = real
        held.forEach((f) => f())
      }
      paste([["a.pdf", "1"]])
      paste([["a.pdf", "2"]])
      paste([["a.pdf", "2"]])
    })
    await release(p, "a.pdf")
    await ready(p, 1)
    const button = p.locator(".attached button.primary")
    assert.equal(await button.isDisabled(), true)
    assert.equal(await button.getAttribute("aria-busy"), "true")
    // The ring stands instead of the word, not over it.
    await p.waitForFunction(() => {
      const b = document.querySelector(".attached button.primary")
      const ring = getComputedStyle(b, "::before")
      return /, 0\)$/.test(getComputedStyle(b).color) && Number(ring.opacity) > 0.5
    })
    await p.keyboard.press("Enter")
    assert.deepEqual(await sent(p), [])
    await p.evaluate(() => {
      window.stageFile = null
      compare()
    })
    await ready(p, 2)
    await send(p)
    await p.locator(".attached").waitFor({ state: "detached" })
    // Two are seen and two go: the third is the second once more.
    assert.deepEqual((await sent(p)).map((a) => a.length), [2])
  },
  async "paste: a long name keeps its end, the caption keeps the keys"(p) {
    await setup(p)
    const long = "очень длинное имя отчёта ".repeat(8) + "итог.pages"
    await p.evaluate((long) => {
      window.stageFile = null
      paste([[long, "1"], ["b.pdf", "2"], ["c.pdf", "3"]])
    }, long)
    await ready(p, 3)
    const name = p.locator(".file-name").first()
    assert.equal(await name.textContent(), long)
    assert.equal(await name.getAttribute("title"), long)
    const [box, end] = await name.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el.lastChild)
      return [el.getBoundingClientRect().right, r.getBoundingClientRect().right]
    })
    assert.ok(end <= box + 1, end + " > " + box)
    const focused = () => p.evaluate(() => document.activeElement.getAttribute("aria-label"))
    await p.getByLabel("Убрать b.pdf").click()
    await ready(p, 2)
    assert.equal(await focused(), "Подпись")
    await p.getByLabel("Эмодзи", { exact: true }).click()
    await p.locator(".emoji-sheet .panel-list button").first().click()
    await p.keyboard.press("Escape")
    await p.locator(".emoji-sheet").waitFor({ state: "detached" })
    // The caption gets the keys a moment after the panel is gone.
    await p.waitForFunction((name) => document.activeElement.getAttribute("aria-label") === name, "Подпись")
  },
  async "the whole chat takes files that are carried over it"(p) {
    const at = () => p.evaluate(() => [...document.querySelectorAll(".bubble, .composer form")].map((e) => e.getBoundingClientRect().top).join())
    const fire = (kind, names, x, y) => p.evaluate(([kind, names, x, y]) => {
      const data = new DataTransfer()
      for (const n of names) data.items.add(new File([n], n))
      const to = document.querySelector("dialog[open]") ?? document.querySelector(".conversation")
      const r = document.querySelector(".conversation").getBoundingClientRect()
      to.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x ?? r.x + r.width / 2, clientY: y ?? r.y + r.height / 2 }))
    }, [kind, names, x, y])
    const before = await at()
    const area = p.locator(".drop-area")
    await fire("dragenter", ["а.pdf", "б.pdf"])
    await area.getByText("Отпустите 2 файла").waitFor()
    const [chat, over] = await p.evaluate(() => [".conversation", ".drop-area"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) }))
    assert.deepEqual(over, chat)
    assert.equal(await at(), before)
    // Over the list of chats nobody takes them, and the area goes away.
    await fire("dragover", ["а.pdf"], 85, 190)
    await area.waitFor({ state: "hidden" })
    await fire("drop", ["а.pdf"], 85, 190)
    assert.equal(await p.locator(".attached").count(), 0)
    // The window changes its size while they are carried.
    const size = p.viewportSize()
    await fire("dragenter", ["а.pdf"])
    await area.getByText("Отпустите файл").waitFor()
    await p.setViewportSize({ width: size.width - 220, height: size.height - 90 })
    await p.waitForFunction(() => {
      const [a, b] = [".conversation", ".drop-area"].map((s) => document.querySelector(s).getBoundingClientRect())
      return Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2 && Math.abs(a.x - b.x) < 2
    })
    await p.setViewportSize(size)
    // The end was not told: the pointer is back, so nothing is carried any more.
    await p.mouse.move(size.width / 2, size.height / 2)
    await p.mouse.move(size.width / 2 + 5, size.height / 2)
    await area.waitFor({ state: "hidden" })
    await fire("dragenter", ["а.pdf", "б.pdf"])
    await area.getByText("Отпустите 2 файла").waitFor()
    // Away with it: nothing is attached.
    await fire("dragleave", ["а.pdf"])
    await area.waitFor({ state: "hidden" })
    assert.equal(await p.locator(".attached").count(), 0)
    await fire("dragenter", ["а.pdf"])
    await fire("drop", ["а.pdf"])
    await area.waitFor({ state: "hidden" })
    const list = p.locator(".attached .attached-file")
    await list.waitFor()
    // Nothing goes by itself, and more files are taken into the open window.
    assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "send")), false)
    await fire("dragenter", ["б.pdf"])
    await area.getByText("Добавим к выбранным, там уже 1 файл").waitFor()
    await p.waitForFunction(() => getComputedStyle(document.querySelector("dialog.attached")).opacity === "0")
    await fire("drop", ["б.pdf"])
    await p.waitForFunction(() => document.querySelectorAll(".attached .attached-file").length === 2)
    // An emoji for the caption.
    await p.getByLabel("Подпись").fill("Лови ")
    await p.getByLabel("Эмодзи", { exact: true }).click()
    await p.locator(".emoji-sheet .panel-list button").first().click()
    await p.keyboard.press("Escape")
    await p.locator(".emoji-sheet").waitFor({ state: "detached" })
    assert.match(await p.getByLabel("Подпись").inputValue(), /^Лови \p{Extended_Pictographic}/u)
    // One by one they are taken away, and the window closes with the last of them.
    await p.getByLabel("Убрать а.pdf").click()
    await p.getByLabel("Убрать б.pdf").click()
    await p.locator(".attached").waitFor({ state: "detached" })
      // Cancelling after the caption and both drops must leave the chat untouched.
      assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "send")), false)
    // Another window is open: a drop would be lost, so nothing invites to it.
    await p.getByLabel("Меню", { exact: true }).click()
    await p.locator(".drawer").waitFor()
    await fire("dragenter", ["а.pdf"])
    await p.waitForTimeout(150)
    assert.equal(await area.isVisible(), false)
  },
}
