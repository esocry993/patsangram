// The names of emoji in other languages: words/emoji/<language>.json.
//   node scripts/emoji-words.mjs <folder with en-annotations.json, en-annotationsDerived.json, …> [en de uk]
// The files are annotations.json of cldr-annotations-full and cldr-annotations-derived-full
// from https://github.com/unicode-org/cldr-json (Unicode License).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

const read = (path) => JSON.parse(readFileSync(path, "utf8"))
const bare = (emoji) => emoji.replaceAll("\ufe0f", "")
const list = read("src/assets/emoji.json").flat().map(([e]) => bare(e))
mkdirSync("words/emoji", { recursive: true })
const wanted = process.argv.slice(3)
for (const lang of wanted.length ? wanted : ["en", "de", "uk"]) {
  const known = Object.assign(
    {},
    ...["annotationsDerived", "annotations"].map((k) => read(`${process.argv[2]}/${lang}-${k}.json`)[k].annotations),
  )
  const words = {}, unknown = []
  for (const emoji of list) {
    const found = known[emoji]
    if (!found) {
      unknown.push(emoji)
      continue
    }
    const name = found.tts?.[0] ?? found.default[0]
    const said = new Set(name.toLowerCase().split(/\s+/))
    const more = (found.default ?? []).flatMap((w) => w.toLowerCase().split(/\s+/)).filter((w) => /[\p{L}\d]/u.test(w) && !said.has(w) && said.add(w))
    words[emoji] = [name.toLowerCase(), ...more].join(" ")
  }
  writeFileSync(`words/emoji/${lang}.json`, "{\n" + Object.entries(words).map((x) => x.map((s) => JSON.stringify(s)).join(":")).join(",\n") + "\n}\n")
  console.log(lang, Object.keys(words).length, "из", list.length, unknown.join(" "))
}
