// Collects the licenses of everything that gets into the program into one file:
//   node scripts/licenses.mjs <target of Rust> <output>
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const [target = "x86_64-pc-windows-gnu", output = "THIRD-PARTY-LICENSES.txt"] = process.argv.slice(2)
const read = (folder) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((n) => /^(licen[sc]e|copying|notice|unlicense)/i.test(n))
        .sort()
        .flatMap((n) => {
          try {
            return [readFileSync(join(folder, n), "utf8").trim()]
          } catch {
            return [] // a folder
          }
        })
    : []

const parts = []
// What the page is made of. Tools of the build do not get into the program.
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"))
const shipped = /^node_modules\/(@tauri-apps\/api|lottie-web|react|react-dom|react-virtuoso|scheduler|tailwindcss|prebuilt-tdlib)$/
for (const [path, p] of Object.entries(lock.packages))
  if (shipped.test(path)) parts.push([path.slice(13), p.version, p.license, read(join(root, path))])

const meta = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", target, "--manifest-path", join(root, "src-tauri/Cargo.toml")], { maxBuffer: 1 << 28 }),
)
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]))
const used = new Set()
const visit = (id) => {
  if (used.has(id)) return
  used.add(id)
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) visit(d.pkg)
}
visit(meta.resolve.root)
for (const p of meta.packages)
  if (used.has(p.id) && p.id !== meta.resolve.root)
    parts.push([p.name, p.version, p.license ?? "see below", read(dirname(p.manifest_path))])

// What is apart is not in the release: the program takes it from the network by itself.
parts.push(...JSON.parse(readFileSync(join(root, "docs/components.json"), "utf8")).filter((c) => !c.apart).map((c) => [c.name, c.version, c.license, [c.text]]))
parts.sort((a, b) => a[0].localeCompare(b[0]))

// The same text is written once, below the names of all who use it.
const texts = new Map()
for (const [name, version, , list] of parts)
  for (const text of list) texts.set(text, [...(texts.get(text) ?? []), `${name} ${version}`])
const line = "=".repeat(78)
writeFileSync(
  output,
  [
    "This program contains the work of other people. It is free thanks to them.",
    "The program itself: GPL-3.0-or-later, see LICENSE.",
    "",
    ...parts.map(([name, version, license]) => `${name} ${version}: ${license}`),
    ...[...texts].flatMap(([text, who]) => ["", line, who.join(", "), line, "", text]),
    "",
  ].join("\n"),
)
const odd = parts.filter(([, , l]) => !/MIT|Apache|BSD|ISC|Zlib|MPL-2\.0|Unicode|Unlicense|CC0|BSL-1\.0|0BSD|OFL|Public domain|BlueOak|CDLA-Permissive/i.test(l))
if (odd.length) {
  console.error("Look at these licenses: " + odd.map((o) => o.slice(0, 3).join(" ")).join(", "))
  process.exit(1)
}
console.log(`${parts.length} parts, ${texts.size} texts, ${output}`)
