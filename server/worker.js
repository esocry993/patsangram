// Counts how many installations of Potsangram are in use. It runs on Cloudflare Workers with a
// D1 database, how it gets there is in setup.mjs.
//
// What comes in is a random number of an installation and the version of the program. The day is
// the server's own. Nothing else is accepted, looked at or kept: a request with one field more is
// refused, the address it came from is never read, and nothing is written to any journal (see
// observability in wrangler.jsonc, and there is no console here on purpose).
//   POST /v1/ping   {"id":"<32 hex digits>","version":"0.9.300"}          204
//   GET  /v1/stats  Authorization: Bearer <the key of the administrator>  the counts
const DAY = 864e5
// An installation that was not seen for so many days is forgotten, only the counts stay.
const KEEP = 180
// So many new ones a day at most: whoever makes numbers up cannot fill the database.
const MOST = 10_000
// The bytes of a whole message, a good one takes 65.
const LONG = 256
// The days of the graph.
const PAST = 366

const today = () => Math.floor(Date.now() / DAY)
const answer = (status, body = null) =>
  new Response(body && JSON.stringify(body), {
    status,
    headers: { "cache-control": "no-store", ...(body && { "content-type": "application/json" }) },
  })

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    const [method, run] = { "/v1/ping": ["POST", ping], "/v1/stats": ["GET", stats] }[pathname] ?? []
    if (!run) return answer(404)
    if (request.method !== method) return answer(405)
    try {
      // A separate bucket per route and Cloudflare location, no user data.
      if (!(await env.LIMIT.limit({ key: pathname })).success) return answer(429)
      return await run(request, env)
    } catch {
      // The database is away or its day is used up. The program tries again some hours later.
      return answer(503)
    }
  },
  async scheduled(_, env) {
    await env.DB.prepare("DELETE FROM installs WHERE seen <= ?1").bind(today() - KEEP).run()
  },
}

// The body, read no further than allowed whatever its header says.
async function short(request) {
  const reader = request.body?.getReader()
  if (!reader) return ""
  const parts = []
  for (let size = 0; ; ) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > LONG) {
      await reader.cancel().catch(() => {})
      return null
    }
    parts.push(...value)
  }
  return new TextDecoder().decode(new Uint8Array(parts))
}
function read(text) {
  let it
  try {
    it = JSON.parse(text)
  } catch {
    return null
  }
  if (!it || typeof it !== "object" || Object.keys(it).sort().join() !== "id,version") return null
  const { id, version } = it
  const good = (value, form) => typeof value === "string" && form.test(value)
  return good(id, /^[0-9a-f]{32}$/) && good(version, /^\d{1,3}\.\d{1,3}\.\d{1,4}$/) ? it : null
}

async function ping(request, { DB }) {
  // A page of somebody else cannot send this type without asking first, and is not answered.
  if (request.headers.get("content-type") !== "application/json") return answer(415)
  const text = await short(request)
  if (text === null) return answer(413)
  const it = read(text)
  if (!it) return answer(400)
  const day = today()
  // The cap, insert/update and daily totals (0002_daily.sql) are atomic.
  // Only a new ID consumes a slot. A duplicate does not fire either trigger.
  await DB.prepare(
    `INSERT INTO installs (id, seen, version)
     SELECT ?1, ?2, ?3
     WHERE EXISTS (SELECT 1 FROM installs WHERE id = ?1)
        OR COALESCE((SELECT came FROM days WHERE day = ?2), 0) < ?4
     ON CONFLICT (id) DO UPDATE SET seen = excluded.seen, version = excluded.version
     WHERE seen < excluded.seen`,
  ).bind(it.id, day, it.version, MOST).run()
  return answer(204)
}

// Compared by their sums and to the end, so that the time of the answer tells nothing.
async function allowed(request, key) {
  if (typeof key !== "string" || key.length < 32) return false
  const [, given] = /^Bearer ([\w-]{32,200})$/.exec(request.headers.get("authorization") ?? "") ?? []
  if (!given) return false
  const sum = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))
  const [a, b] = [await sum(given), await sum(key)]
  return a.reduce((other, byte, i) => other | (byte ^ b[i]), 0) === 0
}
async function stats(request, { DB, ADMIN_KEY }) {
  if (!(await allowed(request, ADMIN_KEY))) return answer(401)
  const day = today()
  const [{ results: versions }, { results: days }] = await DB.batch([
    // The last 1, 7 and 30 days, today is one of them.
    DB.prepare(
      `SELECT version, SUM(seen >= ?1) AS day, SUM(seen >= ?1 - 6) AS week, COUNT(*) AS month
       FROM installs WHERE seen >= ?1 - 29 GROUP BY version ORDER BY month DESC, version DESC`,
    ).bind(day),
    DB.prepare("SELECT day, came, active FROM days ORDER BY day"),
  ])
  const all = (list, name) => list.reduce((n, row) => n + row[name], 0)
  const came = (since) => all(days.filter((d) => d.day > day - since), "came")
  // A day without anybody is a day too.
  const known = new Map(days.map((d) => [d.day, d]))
  const history = []
  const first = Math.max(days[0]?.day ?? day + 1, day - PAST + 1)
  let total = all(days.filter((d) => d.day < first), "came")
  for (let at = first; at <= day; at++) {
    const { came = 0, active = 0 } = known.get(at) ?? {}
    history.push([at, (total += came), came, active])
  }
  return answer(200, {
    today: day,
    total: all(days, "came"),
    active: { day: all(versions, "day"), week: all(versions, "week"), month: all(versions, "month") },
    came: { day: came(1), week: came(7), month: came(30) },
    versions: versions.slice(0, 50).map((v) => [v.version, v.month]),
    // The day since 1970, all by then, new and active ones.
    days: history,
  })
}
