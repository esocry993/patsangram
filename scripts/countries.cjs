// Makes src/countries.json out of what Telegram knows about the countries:
//   COUNTRIES=<raw.json> cargo test list_of_countries -- --ignored
//   node scripts/countries.cjs <raw.json>
const fs = require("node:fs")
const path = require("node:path")
const { countries, numbers } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"))
const X = (s) => s.replace(/[\d-]/g, "0")
const say = new Intl.DisplayNames("ru", { type: "region", style: "short" })
// Where the common name is another one, or nobody would find the official one.
const names = {
  AE: "ОАЭ",
  BA: "Босния и Герцеговина",
  BL: "Сен-Бартелеми",
  CD: "ДР Конго",
  CG: "Республика Конго",
  CF: "ЦАР",
  FM: "Микронезия",
  FT: "Анонимный номер",
  GB: "Великобритания",
  HK: "Гонконг",
  KP: "Северная Корея",
  KR: "Южная Корея",
  MF: "Сен-Мартен",
  MK: "Северная Македония",
  MM: "Мьянма",
  MO: "Макао",
  PS: "Палестина",
  SZ: "Эсватини",
  US: "США",
  XG: "Спутниковая связь",
  XK: "Косово",
  XV: "Международные сети",
  ZA: "ЮАР",
}
// What else people call them when they search.
const also = {
  AE: "Эмираты",
  BY: "Белоруссия",
  CD: "Конго",
  CF: "Центральноафриканская Республика",
  CI: "Берег Слоновой Кости",
  CZ: "Чешская",
  GB: "Англия Британия Шотландия UK",
  KG: "Кыргызстан",
  KP: "КНДР",
  MD: "Молдавия",
  MM: "Бирма",
  NL: "Голландия",
  SZ: "Свазиленд",
  TL: "Тимор",
  TM: "Туркмения",
  US: "Америка Соединённые Штаты USA",
  ZA: "Южная Африка",
}
// Telegram counts these to their neighbours. They have the same code.
const more = {
  AX: "358",
  BL: "590",
  CC: "61",
  CX: "61",
  EH: "212",
  GG: "44",
  IM: "44",
  JE: "44",
  MF: "590",
  PN: "64",
  SJ: "47",
  VA: "39",
  YT: "262",
}
const list = countries
  .filter((c) => c.country_code !== "YL")
  .map((c) => ({ id: c.country_code, codes: c.calling_codes, en: c.english_name, hidden: c.is_hidden }))
const has = new Set(list.map((c) => c.id))
const english = new Intl.DisplayNames("en", { type: "region" })
for (const [id, code] of Object.entries(more)) if (!has.has(id)) list.push({ id, codes: [code], en: english.of(id) })
for (const c of list) {
  const name = (names[c.id] ?? say.of(c.id)).replace("о-ва", "острова").replace("о-в", "остров")
  c.name = name[0].toUpperCase() + name.slice(1)
  if (also[c.id]) c.en += " " + also[c.id]
}
list.sort((a, b) => a.name.localeCompare(b.name, "ru"))

// The country is known by the first digits after the code, where one code serves several.
const owners = {}
for (const c of countries) for (const code of c.calling_codes) (owners[code] ??= []).push(c.country_code)
const parts = {}
const first = { 1: "US", 7: "RU", 599: "BQ" }
for (const [code, who] of Object.entries(owners)) {
  if (who.length < 2) continue
  const found = {}
  const walk = (begin) => {
    const [id] = numbers[code + begin]
    const inner = Object.entries(numbers).filter(([k]) => k.startsWith(code + begin) && k.length <= code.length + 3 && numbers[k][1] === code)
    if (inner.every(([, v]) => v[0] === id)) return id !== first[code] && id && begin && (found[begin] = id)
    if (begin.length < 3) for (let i = 0; i < 10; i++) if (numbers[code + begin + i][1] === code) walk(begin + i)
  }
  walk("")
  parts[code] = found
}
// How the digits after the code are usually grouped.
const looks = {}
for (const code of Object.keys(owners)) {
  const all = Object.entries(numbers)
    .filter(([k, v]) => k.startsWith(code) && v[1] === code && v[2].includes(" "))
    .map(([, v]) => X(v[2]))
  const sizes = [...new Set(all)].sort((a, b) => all.filter((x) => x === b).length - all.filter((x) => x === a).length)
  if (sizes.length) looks[code] = sizes[0]
}
// As it is written in Russia, and as the program writes it everywhere else.
looks[7] = "000 000 00 00"
const rows = list.map((c) => JSON.stringify([c.id, c.name, c.en, c.codes.join(" "), ...(c.hidden ? [1] : [])]))
fs.writeFileSync(
  path.join(__dirname, "../src/countries.json"),
  `{\n"first": ${JSON.stringify(first)},\n"parts": ${JSON.stringify(parts)},\n"looks": ${JSON.stringify(looks)},\n"list": [\n${rows.join(",\n")}\n]\n}\n`,
)
console.log(list.length, "стран", Object.keys(looks).length, "образцов")
