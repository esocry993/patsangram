// A draft follows its author, even when the chat or the account is opened anew.
const assert = require("node:assert/strict")
const field = (p) => p.getByLabel("Сообщение", { exact: true })
const chat = async (p, title) => {
  await p.locator(".dialog-row", { hasText: title }).click()
  await p
    .locator(".conversation:not([data-coming]) .chat-head", { hasText: title })
    .waitFor()
  await p.locator("[data-coming]").waitFor({ state: "detached" })
}
const draft = (p, text, answer = 0) =>
  p.evaluate(
    ([text, answer]) => {
      dialog.draft = { text, answer, entities: [], date: 1 }
      bump()
    },
    [text, answer],
  )
const shown = (p, text) =>
  p.waitForFunction(
    (text) => document.querySelector(".composer textarea")?.value === text,
    text,
  )

// The only session was closed on another device. Its slot is used again.
async function replace(p) {
  await p.evaluate(() => {
    roster.list[0].id = 0
    go("phone")
  })
  await field(p).waitFor({ state: "hidden" })
  await p.evaluate(() => {
    const invoke = __TAURI_INTERNALS__.invoke
    __TAURI_INTERNALS__.invoke = async (...args) => {
      if (args[1]?.request?.kind === "profile") throw "offline"
      const result = await invoke(...args)
      if (args[0] === "inbox") result.me = 42
      return result
    }
    window.card = {}
    window.calls.length = 0
    dialog.draft = undefined
    roster.list[0].id = 42
    go("ready")
  })
  await field(p).waitFor()
}

// The answer to what is sent waits until it is let go.
const hold = (p, refused = false) =>
  p.evaluate((refused) => {
    const invoke = __TAURI_INTERNALS__.invoke
    __TAURI_INTERNALS__.invoke = async (...args) => {
      const send = args[1]?.command?.kind === "send"
      if (send && refused) {
        await new Promise((done) => (window.finishSend = done))
        throw "offline"
      }
      const result = await invoke(...args)
      if (send) await new Promise((done) => (window.finishSend = done))
      return result
    }
  }, refused)
const words = (p) =>
  p.evaluate(() => calls.filter((c) => c.kind === "draft").map((c) => c.text))
const slot = async (p, n) => {
  await p.evaluate((n) => {
    if (!roster.list[1])
      roster.list.push({
        slot: 1,
        id: 101,
        step: "ready",
        name: "Другой",
        photo: 0,
        unread: 0,
      })
    roster.active = n
    muster()
  }, n)
  await p.waitForFunction(
    (n) => localStorage.getItem("potsangram.account") === String(n),
    n,
  )
}

module.exports = {
  async "kept: what was sent does not come back with its account"(p) {
    await hold(p)
    await field(p).fill("Первое")
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await slot(p, 1)
    await p.evaluate(() => finishSend())
    await p.waitForTimeout(300)
    await slot(p, 0)
    await p.locator(".bubble", { hasText: "Первое" }).waitFor()
    await shown(p, "")
    assert.deepEqual(await words(p), [])
  },
  async "kept: the answer finds the account that is shown once more"(p) {
    await hold(p)
    await field(p).fill("Первое")
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await slot(p, 1)
    await slot(p, 0)
    await shown(p, "Первое")
    // It is on its way: it does not go twice.
    await field(p).press("Enter")
    await p.waitForTimeout(200)
    await p.evaluate(() => finishSend())
    await shown(p, "")
    assert.equal(
      await p.evaluate(() => calls.filter((c) => c.kind === "send").length),
      1,
    )
  },
  async "kept: what was sent is no draft of a closed chat"(p) {
    await hold(p)
    await p.evaluate(() => {
      const invoke = __TAURI_INTERNALS__.invoke
      __TAURI_INTERNALS__.invoke = async (...args) => {
        const result = await invoke(...args)
        const c = args[1]?.command
        if (c?.kind === "draft") {
          dialogs[0].draft = c.text
            ? { text: c.text, entities: c.entities, answer: 0, date: 10 }
            : undefined
          bump()
        }
        return result
      }
    })
    await field(p).fill("Первое")
    // Long enough to be saved as a draft before it is sent.
    await p.waitForFunction(() => !!dialogs[0].draft)
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await chat(p, "Иван")
    await p.evaluate(() => finishSend())
    await p.waitForFunction(() => !dialogs[0].draft)
    await chat(p, "Тест")
    await p.locator(".bubble", { hasText: "Первое" }).waitFor()
    await shown(p, "")
  },
  async "kept: what was refused is a draft again, in a closed chat too"(p) {
    await hold(p, true)
    await field(p).fill("Первое")
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await chat(p, "Иван")
    assert.deepEqual(await words(p), [])
    await p.evaluate(() => finishSend())
    await p.waitForFunction(() => calls.some((c) => c.kind === "draft"))
    assert.deepEqual(await words(p), ["Первое"])
    await chat(p, "Тест")
    await shown(p, "Первое")
  },
  async "kept: a draft that was not saved is saved once more"(p) {
    await p.evaluate(() => {
      const invoke = __TAURI_INTERNALS__.invoke
      window.tries = 0
      __TAURI_INTERNALS__.invoke = async (...args) => {
        if (args[1]?.command?.kind === "draft" && ++window.tries === 1)
          throw "busy"
        return invoke(...args)
      }
    })
    await field(p).fill("Набросок")
    await p.waitForFunction(() => window.tries === 1)
    await chat(p, "Иван")
    await p.waitForFunction(() => calls.some((c) => c.kind === "draft"))
    await chat(p, "Тест")
    await shown(p, "Набросок")
    assert.deepEqual(await words(p), ["Набросок"])
  },
  async "kept: a new account in the same slot gets no old draft"(p) {
    await field(p).fill("Набросок")
    await replace(p)
    assert.equal(await field(p).inputValue(), "")
    await chat(p, "Иван")
    assert.ok(
      !(await p.evaluate(() =>
        calls.some((c) => c.kind === "draft" && c.text),
      )),
    )
  },
  async "kept: a connection made anew takes nothing away"(p) {
    await field(p).fill("Набросок")
    // The words would come back from Telegram, the chosen files would not. So the field has to be
    // the same one all the time.
    await field(p).evaluate((e) => (e.same = true))
    await p.evaluate(() => {
      const invoke = __TAURI_INTERNALS__.invoke
      window.nobody = true
      __TAURI_INTERNALS__.invoke = async (...args) => {
        const result = await invoke(...args)
        if (args[0] === "inbox" && window.nobody) result.me = 0
        return result
      }
      roster.list[0].id = 0
      muster()
      // The question that is on its way already goes past the new answer.
      bump()
    })
    await p.waitForTimeout(200)
    await p.evaluate(() => bump())
    await p.waitForTimeout(300)
    await p.evaluate(() => {
      window.nobody = false
      roster.list[0].id = 7
      muster()
      bump()
    })
    await p.waitForTimeout(400)
    assert.equal(await field(p).inputValue(), "Набросок")
    assert.ok(await field(p).evaluate((e) => e.same))
  },
  async "kept: words that were sent do not stay, whatever is answered by now"(
    p,
  ) {
    await p.evaluate(() => {
      const invoke = __TAURI_INTERNALS__.invoke
      __TAURI_INTERNALS__.invoke = async (...args) => {
        if (args[1]?.command?.kind === "send") {
          __TAURI_INTERNALS__.invoke = invoke
          await new Promise((done) => (window.finishSend = done))
        }
        return invoke(...args)
      }
    })
    await field(p).fill("Первое")
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await chat(p, "Иван")
    await chat(p, "Тест")
    // The phone answers something in the meantime, the sent words are still in the field.
    await draft(p, "Первое", 7)
    await p.evaluate(() => finishSend())
    await p.locator(".bubble", { hasText: "Первое" }).waitFor()
    await shown(p, "")
  },
  async "kept: the next account cannot see a private profile note"(p) {
    await p.evaluate(
      () => (window.card = { note: "Заметка прежнего владельца" }),
    )
    const open = p.getByLabel("Открыть профиль")
    const note = p.getByText("Заметка прежнего владельца", { exact: true })
    await open.click()
    await note.waitFor()
    await p.keyboard.press("Escape")
    await replace(p)
    await open.click()
    await p.locator("dialog.profile").waitFor()
    await p
      .locator("dialog.profile")
      .getByText(/Заметка прежнего владельца|Профиль сейчас недоступен/)
      .first()
      .waitFor()
    assert.equal(await note.count(), 0)
  },
  async "kept: a late send does not erase the next message"(p) {
    await p.evaluate(() => {
      const invoke = __TAURI_INTERNALS__.invoke
      __TAURI_INTERNALS__.invoke = async (...args) => {
        if (args[1]?.command?.kind === "send") {
          __TAURI_INTERNALS__.invoke = invoke
          await new Promise((done) => (window.finishSend = done))
        }
        return invoke(...args)
      }
    })
    await field(p).fill("Первое")
    await field(p).press("Enter")
    await p.waitForFunction(() => !!window.finishSend)
    await chat(p, "Иван")
    await chat(p, "Тест")
    await field(p).fill("Второе")
    await p.evaluate(() => finishSend())
    await p.locator(".bubble", { hasText: "Первое" }).waitFor()
    assert.equal(await field(p).inputValue(), "Второе")
    await p.evaluate(() => (window.refuse = "offline"))
    await field(p).press("Enter")
    await p.getByText("Не удалось отправить", { exact: false }).waitFor()
    assert.equal(await field(p).inputValue(), "Второе")
  },
  async "kept: another device updates a draft while the chat is closed"(p) {
    await field(p).fill("Первое")
    await chat(p, "Иван")
    await draft(p, "С телефона")
    await chat(p, "Тест")
    await shown(p, "С телефона")
    await chat(p, "Иван")
    assert.deepEqual(
      await p.evaluate(() =>
        calls.filter((c) => c.kind === "draft").map((c) => c.text),
      ),
      ["Первое"],
    )
  },
  async "kept: a chat update cannot restore a draft just cleared"(p) {
    await draft(p, "Удалить")
    await shown(p, "Удалить")
    await field(p).fill("")
    await p.evaluate(() => {
      dialog.title = "Смена имени"
      bump()
    })
    await p.locator(".chat-head", { hasText: "Смена имени" }).waitFor()
    assert.equal(await field(p).inputValue(), "")
    await chat(p, "Иван")
    assert.equal(
      await p.evaluate(() => calls.findLast((c) => c.kind === "draft")?.text),
      "",
    )
  },
  async "kept: a new reply from the phone clears the previous quote"(p) {
    const part = p.locator('.bubble[data-mid="1"] strong')
    await part.evaluate((word) => {
      const range = document.createRange()
      range.selectNodeContents(word)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })
    await part.click({ button: "right" })
    await p.getByText("Ответить на цитату", { exact: true }).click()
    await p.locator(".context-line", { hasText: "Ответ на цитату" }).waitFor()
    await p.waitForFunction(() =>
      calls.some((c) => c.kind === "draft" && c.answer === 1),
    )
    await draft(p, "Новый ответ", 7)
    await shown(p, "Новый ответ")
    await field(p).press("Enter")
    await p.waitForFunction(() => calls.some((c) => c.kind === "send"))
    const sent = await p.evaluate(() =>
      calls.findLast((c) => c.kind === "send"),
    )
    assert.equal(sent.answer, 7)
    assert.equal(sent.quote, undefined)
  },
  async "kept: replacing a link restores its preview on send"(p) {
    await p.evaluate(
      () =>
        (window.told = {
          preload: (r) => ({
            url: r.text,
            site: r.text,
            title: "Статья",
            text: "Текст",
          }),
        }),
    )
    await field(p).fill("https://example.com/a")
    await p.getByLabel("Без предпросмотра ссылки").click()
    await field(p).fill("https://example.com/b")
    await p
      .locator(".context-line", { hasText: "https://example.com/b" })
      .waitFor()
    await field(p).press("Enter")
    await p.waitForFunction(() => calls.some((c) => c.kind === "send"))
    assert.equal(
      await p.evaluate(() => calls.findLast((c) => c.kind === "send").plain),
      false,
    )
  },
}
