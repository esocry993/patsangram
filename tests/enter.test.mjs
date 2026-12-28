import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import {
  again,
  explained,
  grouped,
  lasting,
  nothing,
  sent,
} from "../src/auth.ts"
import { qr } from "../src/qr.ts"

test("a number is shown in groups, an unusual one as it is", () => {
  assert.equal(grouped("79000000000"), "+7 900 000 00 00")
  assert.equal(grouped("+1 212 555 01 23"), "+1 212 555 0123")
  assert.equal(grouped("380500000000").replace(/\s/g, ""), "+380500000000")
  assert.equal(grouped("888"), "+888")
  assert.equal(grouped("4915100000000"), "+49 151 000 000 00")
})

test("everything Telegram may say about the code has words", () => {
  const to = { ...nothing, phone: "79000000000" }
  assert.equal(
    sent({ ...to, way: "sms" }),
    "Код отправлен в SMS на +7 900 000 00 00.",
  )
  assert.equal(
    sent({ ...nothing, way: "missed", clue: "+7 900", length: 4 }),
    "Вам позвонят с номера на +7 900. Отвечать не нужно: код — последние цифры этого номера (4).",
  )
  assert.equal(
    sent({ ...nothing, way: "phrase", clue: "тихий" }),
    "Введите фразу из SMS. Она начинается с «тихий».",
  )
  for (const way of ["app", "sms", "word", "phrase", "call", "missed"])
    assert.match(sent({ ...to, way }), /^(Telegram|[А-Я]).+\.$/)
  assert.equal(sent(nothing), "Код отправлен.")
  assert.equal(again("sms"), "Отправить код в SMS")
  assert.equal(again("what is new"), "Отправить код ещё раз")
})

test("an error tells what to do, also one that is not known yet", () => {
  const view = (error, pause = 0) =>
    explained({
      error,
      pause,
      revision: 1,
      step: "code",
      busy: false,
      network: "online",
      details: nothing,
    })
  assert.equal(view(null), "")
  assert.equal(
    view("limit"),
    "Слишком много попыток. Подождите и попробуйте снова.",
  )
  assert.equal(
    view("limit", 90),
    "Слишком много попыток. Попробуйте через 2 мин.",
  )
  assert.equal(view("new"), "Не получилось. Попробуйте ещё раз.")
  assert.deepEqual([5, 60, 3600, 80000].map(lasting), [
    "5 с",
    "1 мин",
    "1 ч",
    "23 ч",
  ])
})

test("the codes that a strange decoder has read stay as they are", () => {
  const sum = (text) => {
    const m = qr(text)
    const all = m.map((row) => row.map(Number).join("")).join("\n")
    return [
      m.length,
      createHash("sha256").update(all).digest("hex").slice(0, 16),
    ]
  }
  const link = "tg://login?token="
  assert.deepEqual(sum(link + "aB3_-xYz9Q".repeat(4) + "k7w"), [
    33,
    "96d698f7cfb10f39",
  ])
  assert.deepEqual(sum(link + "x".repeat(89)), [41, "f4626dfb1d3fe3cb"])
  assert.throws(() => qr("x".repeat(107)))
})
