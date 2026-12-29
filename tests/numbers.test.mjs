import test from "node:test"
import assert from "node:assert/strict"
import {
  complete,
  countries,
  country,
  find,
  finished,
  flag,
  group,
  here,
  missing,
  split,
  trimmed,
  whole,
  whose,
} from "../src/numbers.ts"

test("every country has a name, a flag and a code of its own or of a neighbour", () => {
  const seen = countries.filter((c) => !c.hidden)
  assert.ok(seen.length > 240)
  assert.equal(new Set(seen.map((c) => c.name)).size, seen.length)
  assert.equal(new Set(countries.map((c) => c.id)).size, countries.length)
  for (const c of countries) {
    assert.ok(
      c.codes.length && c.codes.every((k) => /^[1-9]\d{0,3}$/.test(k)),
      c.id,
    )
    for (const code of c.codes) {
      assert.deepEqual(split(code + "5"), { code, rest: "5" }, c.id)
      assert.ok(country(whose(code, "")), c.id)
      // Whoever is chosen from the list stays chosen.
      assert.equal(whose(code, "", c.id), c.id)
    }
  }
  assert.equal(flag("RU"), "🇷🇺")
  assert.equal(flag(""), "🌍")
})
test("one code of several countries is told by the next digits", () => {
  assert.equal(whose("7", ""), "RU")
  assert.equal(whose("7", "900"), "RU")
  assert.equal(whose("7", "701"), "KZ")
  assert.equal(whose("7", "", "KZ"), "KZ")
  assert.equal(whose("7", "9", "KZ"), "RU")
  assert.equal(whose("7", "7", "RU"), "KZ")
  assert.equal(whose("1", ""), "US")
  assert.equal(whose("1", "416"), "CA")
  assert.equal(whose("1", "212", "CA"), "US")
  // A choice holds as long as the digits may still belong to it.
  assert.equal(whose("1", "4", "CA"), "CA")
  assert.equal(whose("1", "41", "CA"), "CA")
  assert.equal(whose("1", "415", "CA"), "US")
  assert.equal(whose("1", "242555"), "BS")
  assert.equal(whose("44", "7", "JE"), "JE")
  assert.equal(whose("39", "3"), "IT")
  assert.equal(whose("38", ""), "")
  assert.equal(whose("999", "66"), "")
})
test("a code is over when nothing longer may follow", () => {
  for (const code of ["7", "1", "49", "380", "1242", "888"])
    assert.ok(complete(code), code)
  for (const code of ["", "3", "38", "42", "999", "8"])
    assert.ok(!complete(code), code)
  // No code but +1 is the beginning of another one, or it could never be typed.
  const all = countries.flatMap((c) => c.codes)
  assert.deepEqual([...new Set(all.filter((k) => !complete(k)))], [])
})
test("the digits are grouped as in their country", () => {
  assert.equal(group("9000000000", "7"), "900 000 00 00")
  assert.equal(group("9000", "7"), "900 0")
  assert.equal(group("900", "7"), "900")
  assert.equal(missing("9000", "7"), "00 00 00")
  assert.equal(missing("", "7"), "000 000 00 00")
  assert.equal(missing("9000000000", "7"), "")
  assert.equal(group("2125550123", "1"), "212 555 0123")
  // More digits than usual are kept, an unknown way of writing goes by three.
  assert.equal(group("90000000001", "7"), "900 000 00 001")
  assert.equal(group("15100000000", "49"), "151 000 000 00")
  assert.equal(missing("151", "49"), "")
})
test("a number may be typed in any usual way", () => {
  const ru = { code: "7", rest: "9000000000" }
  for (const typed of [
    "+7 900 000 00 00",
    " +7(900)000-00-00 ",
    "8 (900) 000-00-00",
    "0079000000000",
  ])
    assert.deepEqual(whole(typed), ru, typed)
  assert.deepEqual(whole("+49 151 0000000"), { code: "49", rest: "1510000000" })
  assert.deepEqual(whole("+84 912 345 678"), { code: "84", rest: "912345678" })
  assert.deepEqual(whole("+1 (242) 555-0100"), {
    code: "1242",
    rest: "5550100",
  })
  assert.deepEqual(whole("+999 66 12345"), { code: "999", rest: "6612345" })
  assert.deepEqual(whole("+49"), { code: "49", rest: "" })
  assert.equal(whole("+"), undefined)
  // Without a plus it may be only a part of a number.
  assert.equal(whole("900 000 00 00"), undefined)
  assert.equal(whole("привет"), undefined)
  assert.equal(trimmed("79000000000", "7", true), "9000000000")
  assert.equal(trimmed("89000000000", "7", true), "9000000000")
  assert.equal(trimmed("89000000000", "7", false), "9000000000")
  assert.equal(trimmed("9000000000", "7", true), "9000000000")
  assert.equal(trimmed("12125550123", "1", true), "2125550123")
  assert.equal(trimmed("491510000000", "49", true), "491510000000")
  // One digit too many by hand does not eat the first one.
  assert.equal(trimmed("70100000001", "7", false), "70100000001")
})
test("a country is found by a name, a part of it or a code", () => {
  const first = (q) => find(q)[0]?.name
  assert.equal(first("рос"), "Россия")
  assert.equal(first("+7"), "Казахстан")
  assert.deepEqual(
    find("+7").map((c) => c.id),
    [
      "KZ",
      "RU",
      ...find("+7")
        .slice(2)
        .map((c) => c.id),
    ],
  )
  assert.equal(first("380"), "Украина")
  assert.equal(first("germany"), "Германия")
  assert.equal(first("англия"), "Великобритания")
  assert.equal(first("тёркс"), first("теркс"))
  assert.equal(first("корея"), "Северная Корея")
  assert.ok(find("гвинея").length > 3)
  assert.deepEqual(find("абракадабра"), [])
  assert.equal(find("888").length, 0)
  assert.equal(find("").length, countries.filter((c) => !c.hidden).length)
})
test("the first country is that of the computer", () => {
  assert.equal(here("ru-RU"), "RU")
  assert.equal(here("ru"), "RU")
  assert.equal(here("kk"), "KZ")
  assert.equal(here("de-AT"), "AT")
  assert.equal(here("en-US"), "RU")
  assert.equal(here("?"), "RU")
})
test("a whole number is known by its length and its first digits", () => {
  const is = (code, rest, sure) => assert.equal(finished(code, rest), sure, code + " " + rest)
  // Russia and Kazakhstan, the United States, Ukraine, Switzerland: one length.
  is("7", "900000000", "no")
  is("7", "9000000000", "yes")
  is("7", "90000000000", "no")
  is("7", "7010000000", "yes")
  is("1", "2000000000", "no")
  is("1", "2002000000", "yes")
  is("380", "50000000", "no")
  is("380", "500000000", "yes")
  is("41", "790000000", "yes")
  // The code of the Bahamas is typed as one part or as two.
  is("1242", "2000000", "yes")
  is("1", "2422000000", "yes")
  // Germany has both ten and eleven digits after 17, but only eleven after 15.
  is("49", "170000000", "no")
  is("49", "1700000000", "maybe")
  is("49", "17000000000", "yes")
  is("49", "1510000000", "no")
  is("49", "15100000000", "yes")
  // In Austria anything from seven to thirteen digits is right.
  is("43", "6640000", "no")
  is("43", "664000000", "no")
  is("43", "6640000000", "maybe")
  // Nothing is said about what is no mobile number, no country or not there yet.
  is("49", "300000000", "no")
  is("999", "6612345", "no")
  is("888", "00000000", "no")
  is("", "", "no")
  is("7", "", "no")
})
