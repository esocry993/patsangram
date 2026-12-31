// Puts the counter on Cloudflare: the database, its tables, the key of the administrator, the
// program and a look whether all of it works. Run again, it only brings what has changed.
//   node server/setup.mjs             needs a free account of Cloudflare, asks to enter it
//   node server/setup.mjs --new-key   another key, the one before stops working
// The folder local gets the address of the counter (stats.txt, it goes into the program) and a new
// key (stats-key.txt, only for the panel). Neither is ever in Git, and the key is not printed.
import { spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const WRANGLER = "wrangler@4.177.0"
const NAME = "potsangram-stats"
const here = fileURLToPath(new URL(".", import.meta.url))
const local = fileURLToPath(new URL("../local/", import.meta.url))
const own = join(local, "stats")
const config = join(own, "wrangler.json")
const secrets = join(own, "secrets.json")
const told = join(own, "deploy.ndjson")
const [address, keyFile] = [join(local, "stats.txt"), join(local, "stats-key.txt")]

const stop = (text) => {
  throw new Error(text)
}
// Set the ACL while the newly created file is still empty. No secret goes
// through a command line, the terminal or a file with inherited permissions.
function privateFile(path, value) {
  writeFileSync(path, "", { flag: "wx", mode: 0o600 })
  if (process.platform === "win32") {
    const system = join(process.env.SystemRoot, "System32")
    const who = spawnSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" })
    const sid = who.status === 0 && /S-1-\d+(?:-\d+)+/.exec(who.stdout)?.[0]
    if (!sid || spawnSync(join(system, "icacls.exe"), [path, "/inheritance:r", "/grant:r", "*" + sid + ":F"]).status !== 0)
      stop("Не удалось ограничить доступ к ключу. Ключ не записан.")
  }
  writeFileSync(path, value)
}
const npx = join(dirname(process.execPath), "node_modules/npm/bin/npx-cli.js")
// Asked aloud it may talk with a person, otherwise its answer comes back.
function wrangler(args, aloud = false) {
  const [program, first] = existsSync(npx) ? [process.execPath, [npx]] : ["npx", []]
  const made = spawnSync(program, [...first, "--yes", WRANGLER, ...args], {
    encoding: "utf8",
    stdio: aloud ? "inherit" : ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", WRANGLER_OUTPUT_FILE_PATH: told },
  })
  return { good: made.status === 0, text: made.stdout ?? "", error: made.stderr ?? "" }
}
const need = (what, args, aloud) => {
  const made = wrangler(args, aloud)
  if (!made.good) stop(`Не получилось: ${what}.\n${made.error || made.text}`)
  return made.text
}
// Before the answer there may be a line of news.
const list = (text) => JSON.parse(text.slice(text.search(/^\[/m)))

mkdirSync(own, { recursive: true })
// Remove leftovers from an interrupted earlier run.
rmSync(secrets, { force: true })
if (!wrangler(["whoami", "--json"]).good) {
  console.log("Сейчас откроется браузер: войдите в Cloudflare и разрешите доступ.")
  need("вход в Cloudflare", ["login"], true)
}

const base = () => list(need("список баз", ["d1", "list", "--json"])).find((d) => d.name === NAME)
if (!base()) need("новая база", ["d1", "create", NAME, "--jurisdiction", "eu"])
const { uuid } = base() ?? stop("База создана, но в списке её нет. Запустите ещё раз.")
const plan = JSON.parse(readFileSync(join(here, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""))
plan.main = join(here, "worker.js")
Object.assign(plan.d1_databases[0], { database_id: uuid, migrations_dir: join(here, "migrations") })
writeFileSync(config, JSON.stringify(plan, null, 2))
need("таблицы базы", ["d1", "migrations", "apply", NAME, "--remote", "--config", config])

// The first time there is no such program yet, and so no list.
const known = wrangler(["secret", "list", "--config", config])
if (!known.good && !/10007|worker does not exist|not found/i.test(known.error + known.text))
  stop("Не удалось проверить прежний ключ. Ключ не менялся.")
const has = known.good && list(known.text).some((s) => s.name === "ADMIN_KEY")
const key = !has || process.argv.includes("--new-key") ? randomBytes(32).toString("base64url") : ""
rmSync(told, { force: true })
try {
  if (key) privateFile(secrets, JSON.stringify({ ADMIN_KEY: key }))
  need("отправка программы", ["deploy", "--config", config, ...(key ? ["--secrets-file", secrets] : [])], true)
} finally {
  rmSync(secrets, { force: true })
}
if (key) {
  const temporary = keyFile + ".tmp"
  try {
    rmSync(temporary, { force: true })
    privateFile(temporary, key + "\n")
    renameSync(temporary, keyFile)
  } finally {
    rmSync(temporary, { force: true })
  }
  console.log("Ключ для панели в local\\stats-key.txt доступен только вам. Введите его в панели и удалите файл.")
}
const deploy = readFileSync(told, "utf8").trim().split("\n").map((l) => JSON.parse(l)).findLast((e) => e.type === "deploy")
const host = deploy?.targets?.map((t) => /^(?:https:\/\/)?([\w-]+(?:\.[\w-]+)+)\/?$/.exec(t)?.[1]).find(Boolean)
if (!host) stop("Программа отправлена, но её адрес не найден. Посмотрите его в кабинете Cloudflare.")

// The same name as the program has: Cloudflare refuses some others before the counter sees them.
const ask = (path, options = {}) =>
  fetch(`https://${host}${path}`, { ...options, redirect: "error", headers: { "user-agent": "Potsangram", ...options.headers } }).then((r) => r.status, () => 0)
async function works() {
  const refused = await ask("/v1/stats")
  // An empty message counts nobody.
  const empty = await ask("/v1/ping", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
  const open = key ? await ask("/v1/stats", { headers: { authorization: "Bearer " + key } }) : 200
  return [refused, empty, open].join() === "401,400,200" ? "" : [refused, empty, open].join(", ")
}
// A new address is known everywhere only after a while.
let wrong
for (let tries = 0; tries < 12; tries++) {
  wrong = await works()
  if (!wrong) break
  await new Promise((f) => setTimeout(f, 10_000))
}
if (wrong) stop(`Сервер отправлен, но отвечает не так: ${wrong} вместо 401, 400, 200. Запустите ещё раз через несколько минут.`)
writeFileSync(address, host + "\n")
console.log(`
Готово. Адрес сервера: ${host} (записан в local\\stats.txt, в программе он виден всем).
${key ? "" : "Ключ прежний."}
Дальше: docs\\internal\\stats.md, «Включить».`)
