// Looks for personal data before anything is published. Stops with an error when it finds some.
//   node scripts/privacy.mjs                 files that are in Git or about to be added
//   node scripts/privacy.mjs --history       every version of every file in the whole history
//   node scripts/privacy.mjs --files <path>  built programs, folders and archives
// Words of one's own (a name, a phone number, a channel) go into local/private-words.txt,
// one in a line. That file never gets into Git.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { homedir, userInfo } from "node:os"
import { basename, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { inflateRawSync } from "node:zlib"

const root = fileURLToPath(new URL("..", import.meta.url))
const git = (...args) =>
  execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd: root, maxBuffer: 1 << 30 })

// Where the program and TDLib keep what belongs to the user, and what opens an account.
const names = [
  /(^|\/)(dev\.(rustgram|potsangram)\.desktop|EBWebView|WebKit|saved|td)\//i,
  /(^|\/)archive-\d+/i,
  /\.(sqlite|db)(3|-wal|-shm|-journal)?$/i,
  /\.(dpapi|binlog|pem|p8|p12|pfx|mobileprovision|keystore|dmp|log|env)$/i,
  /(^|\/)(\.env[^/]*|id_rsa|id_ed25519|wallpaper|sound\.wav|notifications\.off|tally\.(json|off|tmp)|stats-key\.txt(\.tmp)?|secrets\.json|private-words\.txt)$/i,
]
const media = /\.(jpe?g|png|gif|webp|heic|bmp|mp4|mov|webm|mkv|ogg|oga|opus|mp3|m4a|flac|wav|tgs)$/i
// Pictures of the program itself, drawn for the tests or made from them.
const known = /^(src-tauri\/icons|docs\/images|scripts\/installer|scripts\/signs|site\/pictures|tests\/ui\/media|ios\/Assets\.xcassets)\//
const starts = {
  "a SQLite database": Buffer.from("SQLite format 3\0"),
  "a secret of Windows DPAPI": Buffer.from("01000000d08c9ddf0115d1118c7a00c04fc297eb", "hex"),
}
const texts = {
  "a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "a token of GitHub": /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/,
  "a token of a bot": /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/,
  "an API hash of Telegram": /api_?hash["'\s:=]{1,6}["'][0-9a-f]{32}["']/i,
  "a phone number": /\+(7|49|41|43|44|380|375|1)[ (-]{0,2}\d{3}[ )-]{0,2}\d{3}[ -]?\d{2}[ -]?\d{2}\b/,
  "a home folder": /([A-Z]:\\+Users\\+|\/Users\/|\/home\/)(?!(runner|runneradmin|user|name|you|\.\.\.|<|%|\$|claude)\b)[A-Za-z0-9_.-]{3,}[\\/]/i,
}
// Numbers that belong to nobody: placeholders, those kept for films (555-01) and test
// numbers of the payment systems.
const harmless = /\+7[ (]{0,2}(900|701)[ )]{0,2}000[ -]?00[ -]?00|\+49[ (]{0,2}(151|170)[ )]{0,2}000[ -]?00[ -]?00|\+1[ (]{0,2}(212|242)[ )]{0,2}555[ -]?01 ?\d\d/g

const own = existsSync(join(root, "local/private-words.txt"))
  ? readFileSync(join(root, "local/private-words.txt"), "utf8").split(/\r?\n/)
  : []
const machine = [userInfo().username, basename(homedir())].filter(
  (n) => n.length > 3 && !/^(root|runner|runneradmin|user|admin|administrator)$/i.test(n),
)
const words = [...new Set([...own, ...machine].map((w) => w.trim().toLowerCase()))].filter((w) => w.length > 2)

const found = []
const tell = (where, what) => found.push(`${where}: ${what}`)

function content(where, bytes, built) {
  for (const [what, head] of Object.entries(starts))
    if (built ? bytes.subarray(0, 64).includes(head) : bytes.includes(head)) tell(where, what)
  const plain = bytes.toString("latin1")
  // A program keeps texts in two bytes a letter as well.
  const wide = built ? bytes.toString("utf16le") + bytes.subarray(1).toString("utf16le") : ""
  const utf8 = bytes.toString("utf8")
  for (const text of [plain.replace(harmless, ""), wide])
    for (const [what, sign] of Object.entries(texts)) {
      // Long digits in a program are not telephone numbers.
      if (built && what === "a phone number") continue
      if (sign.test(text)) tell(where, what)
    }
  const low = (utf8 + "\n" + wide).toLowerCase()
  // The word itself is not printed: a report of GitHub Actions is public.
  words.forEach((w, i) => low.includes(w) && tell(where, `private word no. ${i + 1}`))
}
function file(path, bytes) {
  if (names.some((n) => n.test(path))) tell(path, "a file of the user, judging by its name")
  if (media.test(path) && !known.test(path)) tell(path, "a picture or a sound that is not known")
  if (bytes) content(path, bytes, false)
}

function zip(where, bytes) {
  let at = bytes.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"))
  if (at < 0) return tell(where, "an archive that cannot be read")
  const count = bytes.readUInt16LE(at + 10)
  at = bytes.readUInt32LE(at + 16)
  for (let i = 0; i < count; i++) {
    const [method, packed] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20)]
    const [name, extra, more] = [28, 30, 32].map((n) => bytes.readUInt16LE(at + n))
    const local = bytes.readUInt32LE(at + 42)
    const title = bytes.toString("utf8", at + 46, at + 46 + name)
    at += 46 + name + extra + more
    if (title.endsWith("/")) continue
    const from = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    const data = bytes.subarray(from, from + packed)
    built(`${where} > ${title}`, title, method ? inflateRawSync(data) : data)
  }
}
let looked = 0
function built(where, path, bytes) {
  looked++
  if (names.some((n) => n.test(path))) tell(where, "a file of the user, judging by its name")
  if (/\.(zip|ipa)$/i.test(path)) zip(where, bytes)
  content(where, bytes, true)
}
function walk(path) {
  if (statSync(path).isDirectory()) for (const n of readdirSync(path)) walk(join(path, n))
  else built(relative(process.cwd(), path) || path, path.replaceAll("\\", "/"), readFileSync(path))
}

const [mode, ...paths] = process.argv.slice(2)
if (mode === "--files") paths.forEach(walk)
else if (mode === "--history") {
  const seen = new Set()
  for (const line of git("rev-list", "--objects", "--all").toString().split("\n")) {
    const [id, ...rest] = line.split(" ")
    const path = rest.join(" ")
    if (!path || seen.has(line)) continue
    seen.add(line)
    if (git("cat-file", "-t", id).toString().trim() !== "blob") continue
    looked++
    file(path, git("cat-file", "blob", id))
  }
  content("messages and authors of the commits", git("log", "--all", "--format=%an %ae %cn %ce %B"), false)
} else {
  const list = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").toString().split("\0")
  for (const path of new Set(list.filter(Boolean))) {
    if (!existsSync(join(root, path))) continue
    looked++
    file(path, readFileSync(join(root, path)))
  }
}

if (found.length) {
  console.error("Personal data may be here, nothing should be published:\n  " + [...new Set(found)].join("\n  "))
  process.exit(1)
}
console.log(`No personal data in ${looked} files${words.length ? `, ${words.length} private words looked for` : ""}.`)
