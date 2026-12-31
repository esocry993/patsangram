// Telephone numbers of the world: which country it is, and how the digits are grouped.
// The table is made by scripts/countries.cjs, Telegram is not asked for anything here.
import table from "./countries.json" with { type: "json" }
// Made by scripts/mobiles.cjs.
import mobiles from "./mobiles.json" with { type: "json" }
import { lang, locale, say } from "./lang.ts"

type Table = Record<string, string>
const TEN = "0123456789"

export type Country = {
  id: string
  name: string
  codes: string[]
  // Has a code, but is no place: numbers from fragment.com and satellites.
  hidden: boolean
  words: string
}
const plain = (s: string) => s.toLowerCase().replaceAll("ё", "е")
// The table is in Russian, the browser knows the names in other languages. The short ones,
// but not "UK" and "US".
const regions = (style: "short" | "long") =>
  lang === "ru"
    ? undefined
    : new Intl.DisplayNames(locale, { type: "region", style })
const [short, long] = [regions("short"), regions("long")]
const called = (id: string) => {
  const name = short?.of(id)
  return name && name.length > 3 ? name : long?.of(id)
}
export const countries: Country[] = (
  table.list as [string, string, string, string, number?][]
).map(([id, name, other, codes, hidden]) => ({
  id,
  name: (!hidden && called(id)) || say(name),
  codes: codes.split(" "),
  hidden: !!hidden,
  words: plain(`${called(id) ?? ""} ${name} ${other}`.trim()),
}))
const shown = countries.filter((c) => !c.hidden)
if (lang !== "ru") shown.sort((a, b) => a.name.localeCompare(b.name, locale))
const byId = new Map(countries.map((c) => [c.id, c]))
export const country = (id: string) => byId.get(id)
const looks: Record<string, string> = table.looks
const parts: Record<string, Record<string, string>> = table.parts
// Whose code it is when nothing more is known. The large neighbour goes first.
const owner = new Map<string, string>(Object.entries(table.first))
for (const c of countries)
  for (const code of c.codes) if (!owner.has(code)) owner.set(code, c.id)
for (const [code, id] of [
  ["39", "IT"],
  ["44", "GB"],
  ["47", "NO"],
  ["61", "AU"],
  ["64", "NZ"],
  ["212", "MA"],
  ["262", "RE"],
  ["358", "FI"],
  ["590", "GP"],
])
  owner.set(code, id)
const LONGEST = 4

export const digits = (s: string) => s.replace(/\D/g, "")
// The code at the beginning of a whole number, the longest of those that fit.
export function split(all: string) {
  for (let n = Math.min(LONGEST, all.length); n > 0; n--)
    if (owner.has(all.slice(0, n)))
      return { code: all.slice(0, n), rest: all.slice(n) }
}
// After +1 more may follow, but it is as good a part of the number.
export const complete = (code: string) => {
  if (!owner.has(code)) return false
  return (
    code === "1" ||
    ![...owner.keys()].some((k) => k !== code && k.startsWith(code))
  )
}
// The country of a code and of the first digits after it. What was chosen by hand stays, as
// long as the digits do not say otherwise.
export function whose(code: string, rest: string, chosen = "") {
  const long = split(code + rest)
  if (long && long.code.length > code.length) return owner.get(long.code)!
  const main = owner.get(code)
  if (!main) return ""
  const own = Object.entries(parts[code] ?? {})
  const exact = own.find(([k]) => rest.startsWith(k))?.[1]
  if (exact) return exact
  if (!byId.get(chosen)?.codes.includes(code)) return main
  // Somebody has chosen Kazakhstan and types a number of Russia. But a 4 may still become
  // the 416 of the chosen Canada.
  const mine = own.filter(([, id]) => id === chosen)
  return !mine.length || mine.some(([k]) => k.startsWith(rest)) ? chosen : main
}
export const look = (code: string) => looks[code] ?? ""
// Telegram allows more digits than usual, they stay at the end of the last group.
export function group(rest: string, code: string) {
  const model = look(code) || (rest.length > 4 ? "000 000 000 000 000" : "0")
  let out = ""
  let at = 0
  for (const c of model) {
    if (at >= rest.length) return out
    out += c === "0" ? rest[at++] : c
  }
  return out + rest.slice(at)
}
// What is still missing, for the pale digits after the typed ones.
export const missing = (rest: string, code: string) => {
  const model = look(code)
  return model.slice(group(rest, code).length)
}
// A number that came with its code again, or as it is dialled inside of Russia. Digit by digit
// only the second is meant: one digit too many is not a code.
export function trimmed(rest: string, code: string, pasted: boolean) {
  const usual = digits(look(code)).length
  if (code === "7" && /^8[3-9]\d{9}$/.test(rest)) return rest.slice(1)
  return pasted &&
    usual &&
    rest.length === usual + code.length &&
    rest.startsWith(code)
    ? rest.slice(code.length)
    : rest
}
// How sure it is that nothing more will be typed. In most countries a mobile number has one
// length. In some it varies: then a whole number may still be the beginning of a longer one,
// and where it varies much nothing can be said until it is as long as it usually is.
export type Whole = "no" | "maybe" | "yes"
const mobile = new Map<string, RegExp>()
const USUAL: Record<string, number> = { 43: 10 }
export function finished(code: string, rest: string): Whole {
  const all = code + rest
  const own = [1, 2, 3].map((n) => all.slice(0, n)).find((k) => k in mobiles)
  if (!own) return "no"
  if (!mobile.has(own))
    mobile.set(own, new RegExp(`^(?:${(mobiles as Table)[own]})$`))
  const fits = (n: string) => mobile.get(own)!.test(n)
  const number = all.slice(own.length)
  if (!fits(number)) return "no"
  const longer = (some: string[]) =>
    some.flatMap((n) => [...TEN].map((d) => n + d))
  const one = longer([number])
  const far = longer(one).some(fits)
  if (!far) return one.some(fits) ? "maybe" : "yes"
  return number.length >= (USUAL[own] ?? Infinity) ? "maybe" : "no"
}
// A whole number in any writing: "+49 151…", "0049 151…", "8 (900) 000-00-00".
export function whole(text: string) {
  const all = digits(text).replace(/^00(?=[1-9])/, "")
  // No country has a longer code, so an unknown one is not mixed up with the number either.
  if (/^\s*(\+|00[1-9])/.test(text) && all)
    return split(all) ?? { code: all.slice(0, 3), rest: all.slice(3) }
  if (/^8[3-9]\d{9}$/.test(all)) return { code: "7", rest: all.slice(1) }
}
export function find(query: string) {
  const q = plain(query.trim())
  const n = digits(q)
  if (n && !/\p{L}/u.test(q)) {
    const exact = (c: Country) => (c.codes.includes(n) ? 0 : 1)
    return shown
      .filter((c) => c.codes.some((k) => k.startsWith(n)))
      .sort((a, b) => exact(a) - exact(b))
  }
  const at = (c: Country) =>
    c.words.startsWith(q)
      ? 0
      : c.words.split(/[\s(«-]+/).some((w) => w.startsWith(q)) ||
          c.words.includes(" " + q)
        ? 1
        : 2
  return q
    ? shown.filter((c) => at(c) < 2).sort((a, b) => at(a) - at(b))
    : [...shown]
}
// The country of the computer, until Telegram tells where it is. English tells nothing: half
// of the Windows computers here speak it.
export function here(language: string) {
  try {
    if (/^en\b/i.test(language)) return "RU"
    const { region } = new Intl.Locale(language).maximize()
    if (region && byId.has(region)) return region
  } catch {}
  return "RU"
}
export const flag = (id: string) =>
  id === "FT"
    ? "💎"
    : id === "XG"
      ? "🛰️"
      : id === "XV" || !id
        ? "🌍"
        : String.fromCodePoint(...[...id].map((c) => c.charCodeAt(0) + 127397))
