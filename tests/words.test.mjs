import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { rust, translate } from "../scripts/words.mjs"
import { chapters, told } from "../src/notes.ts"

const at = (path) => new URL("../" + path, import.meta.url)
const read = (path) => readFileSync(at(path), "utf8").replaceAll("\r\n", "\n")
const files = (folder, end) =>
  readdirSync(at(folder), { recursive: true })
    .map((f) => folder + "/" + String(f).replaceAll("\\", "/"))
    .filter((f) => end.test(f))
const languages = readdirSync(at("words"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))

// Ukrainian has no such letters, the others have none of Russian at all.
const russian = (lang) => (lang === "uk" ? /[ыэёъ]/i : /[а-яё]/i)

const said = new Map()
const note = (phrase, file) => said.has(phrase) || said.set(phrase, file)
for (const file of files("src", /\.tsx?$/)) for (const p of translate(read(file), file).phrases) note(p, file)
const bare = []
for (const file of files("src-tauri/src", /(?<!tests)\.rs$/)) {
  const found = rust(read(file))
  for (const p of found.phrases) note(p, file)
  bare.push(...found.bare.map((p) => file + ": " + p))
}
// Three rows of the list of countries are no places, so nobody else knows how to call them.
for (const [, name, , , hidden] of JSON.parse(read("src/countries.json")).list) if (hidden) note(name, "src/countries.json")

test("a phrase, its values and its spaces are found in the sources", () => {
  const { code, phrases } = translate(
    'const a = `Осталось ${n + `${"из"}`}  `\nconst b = <p title="Да&nbsp;нет">\n  Первая\n  вторая {x} и\n</p>\nconst c = n.toLocaleString("ru")',
    "src/x.tsx",
  )
  assert.deepEqual(phrases.toSorted(), ["Да\u00a0нет", "Осталось {0}", "Первая вторая", "и", "из"].toSorted())
  assert.match(code, /_say\("Осталось \{0\}", n \+ `\$\{_say\("из"\)\}`\) \+ " {2}"/)
  assert.match(code, /title=\{_say\("Да\u00a0нет"\)\}/)
  assert.match(code, /toLocaleString\(_locale\)/)
  assert.equal(code.split("\n").length, 6)
})
test("Rust says nothing in Russian past the dictionary", () => assert.deepEqual(bare, []))
for (const lang of languages) {
  const words = JSON.parse(read(`words/${lang}.json`))
  test(`${lang}: every phrase is translated and none is left over`, () => {
    // The last of two would win without a word.
    const keys = [...read(`words/${lang}.json`).matchAll(/^\s+("(?:[^"\\]|\\.)*"):/gm)].map(([, k]) => k)
    assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [])
    assert.deepEqual([...said].filter(([p]) => !Object.hasOwn(words, p)).map(([p, file]) => `${file}: ${p}`), [])
    assert.deepEqual(Object.keys(words).filter((p) => !said.has(p)), [])
  })
  test(`${lang}: values stay in their places and nothing is left in Russian`, () => {
    const places = (s) => (s.match(/\{\d\}/g) ?? []).toSorted().join()
    const wrong = Object.entries(words).filter(([p, t]) => !t.trim() || t !== t.trim() || places(p) !== places(t) || russian(lang).test(t))
    assert.deepEqual(wrong, [])
  })
  test(`${lang}: every emoji has a name`, () => {
    const names = JSON.parse(read(`words/emoji/${lang}.json`))
    const list = JSON.parse(read("src/assets/emoji.json")).flat().map(([e]) => e.replaceAll("\ufe0f", ""))
    assert.deepEqual(list.filter((e) => !names[e]), [])
  })
}
test("the page of a release tells its news in every language", () => {
  const { version } = JSON.parse(read("package.json"))
  const page = execFileSync(process.execPath, ["scripts/notes.mjs", "v" + version], { cwd: at("."), encoding: "utf8" })
  const points = (lang) => told(page, lang).filter((l) => l.kind === "point")
  assert.ok(points("ru").length > 0)
  assert.ok(points("ru").every((l) => /[а-яё]/i.test(l.text)))
  for (const lang of languages) {
    assert.equal(points(lang).length, points("ru").length, lang)
    assert.ok(points(lang).every((l) => !russian(lang).test(l.text)), lang)
    const [first] = chapters(read(`words/news/${lang}.md`)), [own] = chapters(read("CHANGELOG.md"))
    assert.equal(first.version, own.version)
  }
  assert.deepEqual(told("- Новое", "en"), [])
  assert.deepEqual(told("- Новое\n\n---\n\n<!-- en\n- News\n-->", "de"), [{ kind: "point", text: "News" }])
})
test("the page, Rust and the folder know the same languages", () => {
  const page = [...read("src/lang.ts").matchAll(/\{ id: "(\w+)"/g)].map((m) => m[1])
  const program = [...read("src-tauri/src/words.rs").matchAll(/\("(\w+)", (?:"|include)/g)].map((m) => m[1])
  assert.deepEqual(page, program)
  assert.deepEqual(page.toSorted(), ["ru", ...languages].toSorted())
})
