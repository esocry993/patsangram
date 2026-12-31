import test, { mock } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import worker from "../server/worker.js"

const read = (path) => readFileSync(new URL("../server/" + path, import.meta.url), "utf8")
const DAY = 864e5
const LIMIT = { limit: async () => ({ success: true }) }
const KEY = "k".repeat(43)
const start = Date.UTC(2027, 0, 10, 23, 59)
const zero = Math.floor(start / DAY)
const id = (n) => n.toString(16).padStart(32, "0")

// The same SQLite that D1 is made of, with the few calls of it that the counter needs.
function base() {
  const db = new DatabaseSync(":memory:")
  db.exec(read("migrations/0001_start.sql"))
  db.exec(read("migrations/0002_daily.sql"))
  const prepare = (sql) => ({
    bind(...values) {
      const named = Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]))
      return { ...this, go: () => db.prepare(sql).all(named) }
    },
    go: () => db.prepare(sql).all(),
    async run() {
      return { results: this.go() }
    },
  })
  const DB = {
    prepare,
    async batch(list) {
      db.exec("BEGIN")
      try {
        const all = list.map((s) => ({ results: s.go() }))
        db.exec("COMMIT")
        return all
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
    },
  }
  return { db, env: { DB, LIMIT, ADMIN_KEY: KEY } }
}
const at = (path, options) => new Request("https://stats.example" + path, options)
const sent = (body, headers = { "content-type": "application/json" }) =>
  at("/v1/ping", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) })
const asked = (key = KEY) => at("/v1/stats", { headers: key ? { authorization: "Bearer " + key } : {} })
const counts = async (env) => (await worker.fetch(asked(), env)).json()
const day = (n) => mock.timers.setTime(start + n * DAY)
test.beforeEach(() => mock.timers.enable({ apis: ["Date"], now: start }))
test.afterEach(() => mock.timers.reset())

test("an installation is counted once a day", async () => {
  const { db, env } = base()
  const ping = async (n, version = "0.9.300") => assert.equal((await worker.fetch(sent({ id: id(n), version }), env)).status, 204)
  // Also when the same message comes twice at the same time.
  await Promise.all([ping(1), ping(1), ping(1)])
  await ping(1)
  await ping(2)
  let now = await counts(env)
  assert.deepEqual([now.total, now.active, now.came], [2, { day: 2, week: 2, month: 2 }, { day: 2, week: 2, month: 2 }])
  assert.deepEqual(now.days, [[zero, 2, 2, 2]])
  // A minute later it is another day, and the program has become newer.
  day(1)
  await ping(1, "0.9.401")
  await ping(1, "0.9.401")
  await ping(3, "0.9.401")
  now = await counts(env)
  assert.deepEqual([now.total, now.active, now.came], [3, { day: 2, week: 3, month: 3 }, { day: 1, week: 3, month: 3 }])
  assert.deepEqual(now.versions, [["0.9.401", 2], ["0.9.300", 1]])
  // Days without anybody are in the graph, a week and a month end where they should.
  day(6)
  assert.equal((await counts(env)).active.week, 3)
  day(7)
  now = await counts(env)
  assert.deepEqual([now.active, now.came], [{ day: 0, week: 2, month: 3 }, { day: 0, week: 1, month: 3 }])
  assert.deepEqual(now.days.slice(1, 4), [[zero + 1, 3, 1, 2], [zero + 2, 3, 0, 0], [zero + 3, 3, 0, 0]])
  assert.equal(now.days.length, 8)
  day(30)
  assert.deepEqual((await counts(env)).active, { day: 0, week: 0, month: 2 })
  // Nothing but the last day and the version is kept about each.
  assert.deepEqual(db.prepare("SELECT * FROM installs ORDER BY id").all().map((r) => ({ ...r })), [
    { id: id(1), seen: zero + 1, version: "0.9.401" },
    { id: id(2), seen: zero, version: "0.9.300" },
    { id: id(3), seen: zero + 1, version: "0.9.401" },
  ])
})

test("an empty counter has counts too", async () => {
  const none = { day: 0, week: 0, month: 0 }
  assert.deepEqual(await counts(base().env), { today: zero, total: 0, active: none, came: none, versions: [], days: [] })
})

test("old installations are forgotten, the counts stay", async () => {
  const { db, env } = base()
  await worker.fetch(sent({ id: id(1), version: "0.9.300" }), env)
  day(100)
  await worker.fetch(sent({ id: id(2), version: "0.9.300" }), env)
  day(179)
  await worker.scheduled({}, env)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 2)
  day(180)
  await worker.scheduled({}, env)
  assert.deepEqual(db.prepare("SELECT id FROM installs").all().map((r) => r.id), [id(2)])
  assert.equal((await counts(env)).total, 2)
  // The graph is a year long and begins with everybody who came before it.
  day(700)
  const { days } = await counts(env)
  assert.deepEqual([days.length, days[0], days.at(-1)], [366, [zero + 335, 2, 0, 0], [zero + 700, 2, 0, 0]])
})

test("nothing but a number and a version is taken", async () => {
  const { db, env } = base()
  const good = { id: id(1), version: "0.9.300" }
  const status = async (...args) => (await worker.fetch(sent(...args), env)).status
  for (const bad of [
    "", "{", "null", "[]", "1", '"text"', {}, { id: id(1) }, { version: "0.9.300" },
    { ...good, name: "x" }, { ...good, day: zero }, { ...good, id: 5 }, { ...good, id: id(1).toUpperCase() + "A" },
    { ...good, id: "g".repeat(32) }, { ...good, id: id(1) + "\n" }, { ...good, id: [id(1)] }, { ...good, version: "0.9" },
    { ...good, version: "0.9.300 beta" }, { ...good, version: ["0.9.300"] }, { ...good, version: "0.9.300'; DROP TABLE installs" },
  ])
    assert.equal(await status(bad), 400, JSON.stringify(bad))
  assert.equal(await status({ ...good, version: "1".repeat(300) }), 413)
  // The size is what has really come, not what the header says.
  const endless = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(100).fill(32)) })
  const long = at("/v1/ping", { method: "POST", headers: { "content-type": "application/json", "content-length": "5" }, body: endless, duplex: "half" })
  assert.equal((await worker.fetch(long, env)).status, 413)
  assert.equal(await status(good, { "content-type": "text/plain" }), 415)
  assert.equal(await status(good, {}), 415)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 0)
  for (const [path, method, code] of [
    ["/", "GET", 404], ["/v1/ping", "GET", 405], ["/v1/ping", "OPTIONS", 405], ["/v1/stats", "POST", 405],
    ["/v1/stats/", "GET", 404], ["/constructor", "GET", 404], ["/__proto__", "GET", 404],
  ])
    assert.equal((await worker.fetch(at(path, { method }), env)).status, code, method + path)
})

test("numbers that are made up do not fill the database", async () => {
  const { db, env } = base()
  await worker.fetch(sent({ id: id(1), version: "0.9.300" }), env)
  day(1)
  db.prepare("INSERT INTO days VALUES (?, 10000, 10000)").run(zero + 1)
  // The answer tells nothing, and who was there before is still counted.
  for (const n of [1, 2]) assert.equal((await worker.fetch(sent({ id: id(n), version: "0.9.300" }), env)).status, 204)
  assert.deepEqual({ ...db.prepare("SELECT came, active FROM days WHERE day = ?").get(zero + 1) }, { came: 10000, active: 10001 })
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1)
})

test("the counts are only for the key", async () => {
  const { env } = base()
  const status = async (key, own = env) => (await worker.fetch(asked(key), own)).status
  assert.equal(await status(KEY), 200)
  for (const key of ["", "k", KEY.slice(1), KEY + "k", KEY.toUpperCase(), "undefined"]) assert.equal(await status(key), 401, key)
  // A counter without a key, or with a weak one, is closed for everybody.
  for (const ADMIN_KEY of [undefined, "", "k".repeat(31)]) {
    assert.equal(await status(KEY, { ...env, ADMIN_KEY }), 401)
    assert.equal(await status(String(ADMIN_KEY), { ...env, ADMIN_KEY }), 401)
  }
  const refused = await worker.fetch(asked("k"), env)
  assert.deepEqual([await refused.text(), refused.headers.get("cache-control")], ["", "no-store"])
  assert.equal((await worker.fetch(at("/v1/stats?key=" + KEY), env)).status, 401)
})

test("a broken database is not told about", async () => {
  const env = { LIMIT, DB: { prepare: () => ({ bind: () => ({}) }), batch: () => Promise.reject(Error("secret")) }, ADMIN_KEY: KEY }
  for (const request of [sent({ id: id(1), version: "0.9.300" }), asked()]) {
    const back = await worker.fetch(request, env)
    assert.deepEqual([back.status, await back.text()], [503, ""])
  }
})

test("the address of the sender is neither read nor written down", () => {
  const code = read("worker.js").replace(/^\s*\/\/.*$/gm, "")
  assert.doesNotMatch(code, /console|connecting|forwarded|real-ip|request\.cf|user-agent/i)
  assert.deepEqual([...code.matchAll(/headers\.get\("([^"]+)"\)/g)].map((m) => m[1]).sort(), ["authorization", "content-type"])
  const own = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""))
  assert.deepEqual(own.observability, { enabled: false, logs: { enabled: false, invocation_logs: false }, traces: { enabled: false } })
  assert.equal(own.logpush, false)
  assert.equal(own.d1_databases[0].database_id, "")
  assert.deepEqual([...read("migrations/0001_start.sql").matchAll(/^ {2}(\w+)/gm)].map((m) => m[1]), ["id", "seen", "version", "day", "came", "active"])
})

test("the two last arrivals share one remaining slot, failed totals roll back", async () => {
  const { db, env } = base()
  db.prepare("INSERT INTO days VALUES (?,9999,9999)").run(zero)
  const ping = (n) => worker.fetch(sent({id:id(n),version:"0.9.300"}),env)
  await Promise.all([ping(1),ping(2)])
  assert.equal(db.prepare("SELECT came FROM days").get().came, 10000)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1)
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON days BEGIN SELECT RAISE(ABORT,'failure'); END;")
  day(1)
  assert.equal((await ping(3)).status,503)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM installs").get().n, 1)
  assert.match(db.prepare("EXPLAIN QUERY PLAN DELETE FROM installs WHERE seen <= ?").get(zero).detail,/installs_seen/)
})
test("frequency is checked by route alone before any database access", async () => {
  const keys = []
  const env = { ADMIN_KEY: KEY, LIMIT: { limit: async (o) => (keys.push(o), {success:false}) } }
  for (const req of [sent({id:id(1),version:"0.9.300"}),asked()])
    assert.equal((await worker.fetch(req,env)).status,429)
  assert.deepEqual(keys,[{key:"/v1/ping"},{key:"/v1/stats"}])
  assert.match(read("wrangler.jsonc"),/"name": "LIMIT"/)
})
