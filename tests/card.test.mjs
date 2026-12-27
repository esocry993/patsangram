import assert from "node:assert/strict"
import test from "node:test"
import { cardReady, luhn, price } from "../src/card.ts"

const now = new Date(2026, 11, 27)
const card = {
  number: "4242 4242 4242 4242",
  until: "12/26",
  code: "123",
  name: "",
  country: "",
  zip: "",
}

test("a card is checked before it is sent", () => {
  assert.equal(luhn("4242424242424242"), true)
  assert.equal(luhn("4242424242424241"), false)
  assert.equal(luhn("0"), false)
  assert.equal(cardReady(card, {}, now), true)
  for (const bad of [
    { until: "11/26" },
    { until: "13/30" },
    { until: "1/30" },
    { code: "12" },
    { number: "4242 4242" },
  ])
    assert.equal(cardReady({ ...card, ...bad }, {}, now), false)
})
test("the payment system may ask for more", () => {
  assert.equal(cardReady(card, { zip: true }, now), false)
  assert.equal(cardReady({ ...card, zip: "8001" }, { zip: true }, now), true)
  assert.equal(
    cardReady({ ...card, country: "C" }, { country: true }, now),
    false,
  )
})
test("prices are counted in the units of their currency", () => {
  const plain = (s) => s.replace(/\s/g, " ")
  assert.equal(plain(price(999, "EUR")), "9,99 €")
  assert.equal(plain(price(1200, "JPY")), "1 200 ¥")
  assert.equal(plain(price(150, "???")), "1.50 ???")
})
