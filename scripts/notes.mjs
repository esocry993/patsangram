// The part of CHANGELOG.md about one version: node scripts/notes.mjs v1.2.3
// Fails when the version differs from the one inside the programs or is not described. The
// same in other languages follows in comments, the program shows it, see src/notes.ts.
import { readdirSync, readFileSync } from "node:fs"
import { called } from "./version.mjs"

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8")
const version = (process.argv[2] ?? "").replace(/^v/, "")
const places = {
  "package.json": JSON.parse(read("package.json")).version,
  "package-lock.json": JSON.parse(read("package-lock.json")).version,
  "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
  "src-tauri/Cargo.toml": /^version = "(.+)"/m.exec(read("src-tauri/Cargo.toml"))[1],
  "src-tauri/Cargo.lock": /name = "potsangram"\r?\nversion = "(.+)"/.exec(read("src-tauri/Cargo.lock"))[1],
}
const other = Object.entries(places).filter(([, found]) => found !== version)
const chapter = (path) =>
  read(path)
    .split(/^## /m)
    .find((part) => part.split(/\r?\n/)[0].split(" · ")[0].trim() === called(version))
    ?.split(/\r?\n/)
    .slice(1)
    .join("\n")
    .trim()
const points = (text) => text?.match(/^- /gm)?.length
const notes = chapter("CHANGELOG.md")
const languages = readdirSync(new URL("../words/news", import.meta.url)).map((f) => [f.slice(0, -3), chapter("words/news/" + f)])
const poor = languages.filter(([, text]) => points(text) !== points(notes))
if (other.length || !notes || poor.length) {
  for (const [place, found] of other) console.error(`${place}: ${found}, not ${version}`)
  if (!notes) console.error(`CHANGELOG.md does not describe ${called(version)}`)
  for (const [lang] of poor) console.error(`words/news/${lang}.md does not tell the same about ${called(version)}`)
  process.exit(1)
}
// Programs up to 0.9.2.1 read the page only to the line.
const page = [notes, "---", ...languages.map(([lang, text]) => `<!-- ${lang}\n${text}\n-->`)].join("\n\n")
// The program and GitHub read no further, the last languages would be left without their news.
if (page.length > 124_000) {
  console.error(`The page has ${page.length} letters, more than 124000`)
  process.exit(1)
}
console.log(page)
