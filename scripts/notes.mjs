// The part of CHANGELOG.md about one version: node scripts/notes.mjs v1.2.3
// Fails when the version differs from the one inside the programs or is not described.
import { readFileSync } from "node:fs"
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
const notes = read("CHANGELOG.md")
  .split(/^## /m)
  .find((part) => part.split(/\r?\n/)[0].split(" · ")[0].trim() === called(version))
if (other.length || !notes) {
  for (const [place, found] of other) console.error(`${place}: ${found}, not ${version}`)
  if (!notes) console.error(`CHANGELOG.md does not describe ${called(version)}`)
  process.exit(1)
}
console.log(notes.split(/\r?\n/).slice(1).join("\n").trim())
