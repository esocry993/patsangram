// Shared Tauri IPC mock: fake data only, never touches a Telegram account.
const { chromium } = require("playwright-core"),
  fs = require("fs"),
  path = require("path")
const root = path.resolve(__dirname, "../..")
const media = path.join(__dirname, "media")
const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures.json")),
)
const mini = JSON.parse(fs.readFileSync(path.join(media, "mini.json")))
const csp = JSON.parse(
  fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json")),
).app.security.csp
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".ogg": "audio/ogg",
  ".webm": "video/webm",
}
const data = (name) =>
  `data:image/png;base64,${fs.readFileSync(path.join(media, name)).toString("base64")}`

// The commands that belong to one account, as the program itself declares them.
const bound = (() => {
  const dir = path.join(root, "src-tauri/src")
  const all = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".rs")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
  const list = all.flatMap((t) => [...t.matchAll(/#\[tauri::command[^\]]*\]\s*(?:pub(?:\(\w+\))? )?(?:async )?fn (\w+)(?:<[^>]*>)?\(([^{]*?)\)\s*(?:->|\{)/g)])
  return list.filter((m) => /\bMine\b/.test(m[2])).map((m) => m[1])
})()

exports.fixtures = fixtures
exports.mini = mini
exports.start = async (messages, options = {}, hash = "", saved = {}) => {
  // As the program does, see main.rs.
  // UI_ARGS=--disable-gpu: a game takes the graphics card, and frames come half a second late.
  const asked = process.env.UI_ARGS?.split(" ") ?? []
  saved = { ...saved, args: [...(saved.args ?? []), "--disable-accelerated-video-encode", ...asked] }
  const browser = await chromium.launch(
    process.env.CHROME
      ? {
          executablePath: process.env.CHROME,
          args: [...(saved.args ?? []), "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        }
      : {
          channel: "msedge",
          headless: !saved.headed,
          args: [...(saved.args ?? []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        },
  )
  // Until start returns, the caller has no browser to close in its finally block.
  try {
    return await prepare(browser, messages, options, hash, saved)
  } catch (error) {
    await browser.close().catch(() => {})
    throw new Error("Не удалось запустить страницу. " + error.message, { cause: error })
  }
}
async function prepare(browser, messages, options, hash, saved) {
  // WORDS=en: the same page in another language, see src/lang.ts.
  saved = { words: process.env.WORDS, version: require("../../scripts/version.mjs").called(require("../../package.json").version), ...saved }
  const page = await browser.newPage({
    viewport: { width: 1080, height: 740 },
    locale: "ru-RU",
    ...options,
  })
  page.setDefaultTimeout(4000)
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  // A clip removed while loading logs a revoked blob: harmless. An error on a clip
  // that is still on the page is not, so media is checked by its own event.
  page.on("console", (m) => {
    const url = m.location().url
    if (m.type() === "error" && !url.startsWith("blob:"))
      errors.push(m.text() + " " + url)
  })
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await page.exposeFunction("mediaError", (src) => errors.push("media " + src))
  // INIT=file.js NOTES=out.txt: a script of a check looks on, see abrupt.js.
  if (process.env.INIT) {
    await page.exposeFunction("note", (s) => fs.appendFileSync(process.env.NOTES, s + "\n"))
    await page.addInitScript({ path: process.env.INIT })
  }
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url())
    if (url.hostname === "rgmedia.localhost") {
      // The key ends with the name of a local file, as the real one leads to a cached file.
      const name = decodeURIComponent(url.pathname.slice(1)).replace(/^[0-9a-f]{0,32}-/, "")
      const file = path.join(media, name === "wallpaper" ? "photo2.jpg" : name)
      if (!fs.existsSync(file)) return r.fulfill({ status: 404 })
      const body = fs.readFileSync(file)
      const range = r.request().headers().range?.match(/bytes=(\d+)-(\d*)/)
      const headers = { "content-type": types[path.extname(file)], "accept-ranges": "bytes", "access-control-allow-origin": "*" }
      if (!range) return r.fulfill({ body, headers })
      const [a, b] = [Number(range[1]), Number(range[2] || body.length - 1)]
      return r.fulfill({ status: 206, body: body.subarray(a, b + 1), headers: { ...headers, "content-range": `bytes ${a}-${b}/${body.length}` } })
    }
    if (url.hostname !== "localhost") return r.abort()
    if (url.pathname === "/favicon.ico") return r.fulfill({ status: 204 })
    const file = path.join(process.env.DIST ?? path.join(root, "dist"), url.pathname === "/" ? "index.html" : url.pathname)
    if (!fs.existsSync(file)) return r.abort()
    // The production policy, so that lazy chunks, fonts and media are checked against it.
    return r.fulfill({
      body: fs.readFileSync(file),
      headers: {
        "content-type": types[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": csp,
      },
    })
  })
  await exports.installFixtures(page, messages, saved)
  await page.goto("http://localhost/" + hash, { timeout: 12000 })
  return { browser, page, errors }
}
exports.installFixtures = async (page, messages, saved) => {
  // MOVE=1: the same scenarios as users see them, with movement.
  if (process.env.MOVE) saved = { ...saved, settings: { animations: true, ...saved.settings } }
  await page.addInitScript(
    ({ messages, fixtures, avatars, saved, bound }) => {
      window.words = sessionStorage.getItem("words") ?? saved.words
      // The bang of the start would shake everything that is measured.
      if (!saved.bang) sessionStorage.setItem("potsangram.bang", "1")
      // A new installation begins with the entrance and has not seen the bang yet.
      if (saved.step) window.step ??= saved.step
      else localStorage.setItem("potsangram.blast", "1")
      // It is over in a moment, so its pushes are kept to be looked at one by one.
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, how) {
        if (this.classList.contains("messenger")) window.pushes = { frames, how, marked: "shaken" in this.dataset }
        return animate.call(this, frames, how)
      }
      // Without movement the checks do not have to wait for it.
      if (!localStorage.getItem("potsangram.settings"))
        localStorage.setItem("potsangram.settings", JSON.stringify({ look: 4, animations: false, glass: false, glassSide: false, ...saved.settings }))
        if (!saved.before) localStorage.setItem("potsangram.version", saved.version)
        else if (!localStorage.getItem("potsangram.version")) localStorage.setItem("potsangram.version", saved.before)
      const now = Math.floor(Date.now() / 1000)
      const dialog = (id, title, more) => ({ id, title, kind: "user", peer: id, online: false, preview: "Привет", date: now - id * 4000, avatar: 0, unread: 0, pinned: false, channel: false, saved: false, read: 0, emoji: "", premium: false, verified: false, muted: false, marked: false, write: true, member: true, admin: false, contact: true, blocked: false, tick: "", thumb: 0, archived: false, ...more })
      const dialogs = saved.dialogs?.map((d) => dialog(d.id, d.title, d)) ?? [
        dialog(1, "Тест"),
        dialog(2, "Иван"),
        dialog(7, "Избранное", { preview: "", date: 0, saved: true }),
      ]
      window.dialog = dialogs[0]
      window.dialogs = dialogs
      const chats = { 1: messages, 2: [], 7: [], ...saved.chats }
      const state = { active: saved.active ?? 1, revision: 1, waiting: [], presence: { kind: "offline", at: now - 300, members: 0, online: 0 }, typing: null }
      window.state = state
      document.addEventListener("error", (e) => ["VIDEO", "IMG"].includes(e.target.tagName) && !e.target.matches(".attached-photo") && window.mediaError(e.target.src), true)
      window.calls = []
// What a button of a reaction means: in the open build it is a picture of Telegram, not a letter.
window.said = (e) => e.textContent.trim() || e.querySelector("img")?.alt || ""
      window.invoked = []
      window.art = { 77: "good", 78: "broken", 79: "external", 80: "webm", ...saved.kinds }
      const inbox = () => structuredClone({ me: 7, live: state.live ?? [0, 0], presence: state.presence, typing: state.typing, alerts_ready: true, discussion: state.discussion, current: state.discussion?.dialog ?? dialogs.find((d) => d.id === state.active) ?? null, anchor: state.anchor ?? 0, mark: state.mark ?? 0, perks: window.perks, revision: state.revision, dialogs, active: state.active, loading: false, more: false, failed: false, messages: structuredClone(state.discussion?.messages ?? chats[state.active] ?? []), ads: [], fetching: !!state.fetching, older: !!window.behind?.length, newer: !!state.newer, leading: false, problem: false, wall: state.wall ?? null, call: state.call ?? null, room: state.room ?? null, stars: state.stars === undefined ? 120 : state.stars, quick: state.quick === undefined ? { emoji: "❤", custom: null } : state.quick, giving: state.giving ?? null, stowed: !!state.stowed, stowed_unread: state.waits, folders: state.folders ?? [], pins: state.pins?.[state.active] ?? [], keyboard: state.keyboard ?? null })
      // Several accounts, see accounts.rs. Everything above is of the first one, the others
      // have one chat each.
      const roster = { revision: 1, active: 0, list: [{ slot: 0, id: 7, name: "Тест", photo: 0, step: "ready", unread: 0 }, ...(saved.accounts ?? [])], waiting: [] }
      window.roster = roster
      window.muster = () => {
        roster.revision++
        roster.waiting.splice(0).forEach((f) => f())
      }
      // The list and the entrance never say different things: in the program they are one.
      const begun = () => {
        const own = roster.list.find((a) => !a.slot)
        if (own && !views[0]) own.step = view(0).step
      }
      const rostered = () => begun() ?? structuredClone({ revision: roster.revision, active: roster.active, list: roster.list })
      const views = {}
      const details = { link: "", phone: "", way: "", next: "", wait: 0, length: 0, clue: "", hint: "", recover: false, mail: "", country: "" }
      const view = (slot) => (views[slot] ??= { step: (slot ? roster.list.find((a) => a.slot === slot)?.step : window.step) ?? "ready", revision: 1, busy: false, error: null, pause: 0, network: "online", details, waiting: [] })
      const viewed = ({ waiting, ...rest }) => structuredClone(rest)
      // The entrance goes on: what Telegram would say next.
      window.tell = (patch, slot = roster.active) => {
        const v = view(slot)
        Object.assign(v, { busy: false, error: null }, patch, { details: { ...details, ...patch.details }, revision: v.revision + 1 })
        v.waiting.splice(0).forEach((f) => f(viewed(v)))
        const row = roster.list.find((a) => a.slot === slot)
        if (row && row.step !== v.step) (row.step = v.step), window.muster()
      }
      window.go = (step) => window.tell({ step })
      window.submitted = []
      window.accounted = []
      const worlds = {}
      const world = (slot) => (worlds[slot] ??= { revision: 1, active: 0, waiting: [], dialogs: [dialog(50 + slot, "Чат аккаунта " + slot)] })
      window.world = world
      const inboxOf = (slot) => {
        const w = world(slot)
        const current = w.dialogs.find((d) => d.id === w.active) ?? null
        return { ...inbox(), me: 100 + slot, revision: w.revision, dialogs: structuredClone(w.dialogs), active: w.active, current, messages: current ? [{ ...structuredClone(window.blank), id: 1, text: "Письмо аккаунту " + slot }] : [], folders: [], pins: [], call: null }
      }
      window.bump = () => {
        state.revision++
        state.waiting.splice(0).forEach((f) => f(inbox()))
      }
      window.chats = chats
      window.shots = saved.shots
      window.mini = saved.mini
      // Mirrors messages/format.rs: TDLib returns sorted textEntity objects.
      const formatted = (list) =>
        list
          .map((e) => ({ "@type": "textEntity", offset: e.offset, length: e.length, type: e.type }))
          .sort((a, b) => a.offset - b.offset || b.length - a.length)
      const base = { enabled: true, failed: false, limit: 20971520, count: 3, bytes: 5242880, rows: [] }
      window.base = base
      // Answers of Telegram to plain questions, see manage.rs.
      const rule = (name, more) => ({ "@type": "userPrivacySettingRule" + name, ...more })
      window.got = {
        getUserPrivacySettingRules: { rules: [rule("AllowAll")] },
        getUserPrivacySettingRulesuserPrivacySettingShowStatus: { rules: [rule("AllowUsers", { user_ids: [31] }), rule("AllowContacts")] },
        getUserPrivacySettingRulesuserPrivacySettingShowPhoneNumber: { rules: [rule("RestrictAll")] },
        getBlockedMessageSenders: { total_count: 2, senders: [{ "@type": "messageSenderUser", user_id: 31 }, { "@type": "messageSenderUser", user_id: 32 }] },
        getReadDatePrivacySettings: { show_read_date: true },
        getAccountTtl: { days: 548 },
    getCloseFriends: { "@type": "users", total_count: 1, user_ids: [31] },
        getPremiumFeatures: {
          features: ["IncreasedLimits", "CustomEmoji", "EmojiStatus", "Business", "LastSeenTimes"].map((n) => ({ "@type": "premiumFeature" + n })),
          limits: [["PinnedChatCount", 5, 10], ["BioLength", 70, 140]].map(([n, a, b]) => ({ type: { "@type": "premiumLimitType" + n }, default_value: a, premium_value: b })),
        },
        getTimeZones: { time_zones: [{ id: "Europe/Moscow", name: "Moscow", utc_time_offset: 10800 }, { id: "Europe/Zurich", name: "Zurich", utc_time_offset: 3600 }] },
        getBusinessChatLinks: { links: [{ link: "https://t.me/m/abc", title: "Заказ", view_count: 7 }] },
        getSuitablePersonalChats: { chat_ids: [31, 32] },
        ...(() => {
          const day = 864e5
          const start = Math.floor(Date.now() / day) * day - 89 * day
          const x = Array.from({ length: 90 }, (_, i) => start + i * day)
          const wave = (k, h) => x.map((_, i) => Math.max(0, Math.round(h * (1 + Math.sin(i / k) + ((i * 7) % 5) / 4 - 0.6))))
          const graph = (columns, more) => ({ "@type": "statisticalGraphData", zoom_token: "", json_data: JSON.stringify({ columns: [["x", ...x], ...columns.map(([, , , v], i) => ["y" + i, ...v])], types: { x: "x", ...Object.fromEntries(columns.map(([t], i) => ["y" + i, t])) }, names: Object.fromEntries(columns.map(([, n], i) => ["y" + i, n])), colors: Object.fromEntries(columns.map(([, , c], i) => ["y" + i, c])), ...more }) })
          const value = (value, previous_value) => ({ value, previous_value, growth_rate_percentage: ((value - previous_value) / previous_value) * 100 })
          const hours = { "@type": "statisticalGraphData", json_data: JSON.stringify({ columns: [["x", ...Array.from({ length: 24 }, (_, i) => i * 36e5)], ["y0", ...Array.from({ length: 24 }, (_, i) => Math.round(40 + 30 * Math.sin(i / 4)))]], types: { x: "x", y0: "line" }, names: { y0: "Views" }, colors: { y0: "BLUE#327FE5" } }) }
          const few = x.map((_, i) => [2, 0, 1, 0, 0, 0, 0, 1, 2, 1, 1, 1][i % 12])
          return {
            getMessageStatistics: { message_interaction_graph: graph([["area", "Views", "BLUE#327FE5", few.map((v, i) => v * (window.wide ? 90 : 2) + (i % 3))], ["area", "Shares", "GOLDEN#D3A03B", few.map((_, i) => [0, 0, 1, 0, 0, 2, 0][i % 7])]], { stacked: true, y_scaled: true }), message_reaction_graph: { "@type": "statisticalGraphAsync", token: "later" } },
            getStatisticalGraph: graph([["bar", "👍", "GREEN#55A85A", wave(6, 2)], ["bar", "🔥", "GOLDEN#D3A03B", wave(9, 1)]], { stacked: true }),
            getChatStatistics: {
              "@type": "chatStatisticsChannel", member_count: value(1234, 1200), mean_message_view_count: value(410, 455), mean_message_share_count: value(7, 5), mean_message_reaction_count: value(21, 18), enabled_notifications_percentage: 43.6,
              member_count_graph: graph([["line", "Total followers", "BLUE#327FE5", x.map((_, i) => 1100 + i * 1.5 + (i % 7))]]),
              view_count_by_hour_graph: hours,
              language_graph: graph([["area", "Russian", "BLUE#327FE5", wave(9, 60)], ["area", "Ukrainian", "GREEN#55A85A", wave(5, 20)], ["area", "English", "GOLDEN#D3A03B", wave(7, 9)]], { percentage: true, stacked: true }),
              message_interaction_graph: graph([["line", "Views", "BLUE#327FE5", wave(8, 400)], ["line", "Shares", "GOLDEN#D3A03B", wave(5, 6)]], { y_scaled: true }),
              mute_graph: { "@type": "statisticalGraphError", error_message: "x" },
              recent_interactions: [{ object_type: { "@type": "chatStatisticsObjectTypeMessage", message_id: 40 }, view_count: 300, forward_count: 4, reaction_count: 12 }, { object_type: { "@type": "chatStatisticsObjectTypeStory", story_id: 2 }, view_count: 3, forward_count: 0, reaction_count: 0 }],
            },
          }
        })(),
        getPhoneNumberInfo: { country_calling_code: "7", formatted_phone_number: "900 000 00 00" },
        canPostStory: { "@type": "canPostStoryResultOk", story_count: 3 },
        getChatBoostStatus: { boost_url: "https://t.me/boost/x", applied_slot_ids: [], level: 2, boost_count: 14, current_level_boost_count: 10, next_level_boost_count: 20 },
        getChatBoostFeatures: {
          features: Array.from({ length: 10 }, (_, i) => ({ level: i + 1, accent_color_count: 7 + i })),
          min_background_custom_emoji_boost_level: 4,
          min_profile_background_custom_emoji_boost_level: 5,
          min_emoji_status_boost_level: 8,
          min_chat_theme_background_boost_level: 9,
          min_custom_background_boost_level: 10,
          min_custom_emoji_sticker_set_boost_level: 4,
        },
        getDisallowedChatEmojiStatuses: { custom_emoji_ids: ["536832417067129200"] },
        getDefaultChatEmojiStatuses: { custom_emoji_ids: ["77", "81", "82", "83"] },
        getAvailableChatBoostSlots: { slots: [{ slot_id: 5, currently_boosted_chat_id: 0, cooldown_until_date: 0 }] },
      }
      window.replies = [{ id: 1, name: "hello", text: "Привет! Скоро отвечу", count: 1 }, { id: 3, name: "price", text: "Цены на сайте", count: 1 }]
      window.callbacks = {}
      const ipc = {
        transformCallback: (f) => {
          const id = Object.keys(window.callbacks).length + 1
          window.callbacks[id] = f
          return id
        },
        unregisterCallback: (id) => delete window.callbacks[id],
        convertFileSrc: (p, s) => "http://" + s + ".localhost/" + p,
        invoke: async (cmd, o, options) => {
          const named = options?.headers?.account
          if (bound.includes(cmd) && !/^\d+$/.test(named)) console.error("без аккаунта: " + cmd)
          const slot = Number(named ?? 0)
          if (cmd === "roster") {
            if (o.after === roster.revision) await new Promise((f) => roster.waiting.push(f))
            return rostered()
          }
          if (/^account_/.test(cmd)) {
            if (window.barred) throw window.barred
            if (cmd !== "account_arrange") await window.slowly
            if (cmd === "account_switch") roster.active = o.slot
            if (cmd === "account_add") {
              const slot = Math.max(...roster.list.map((a) => a.slot)) + 1
              roster.list.push({ slot, id: 0, name: "", photo: 0, step: "phone", unread: 0 })
              roster.active = slot
            }
            window.accounted.push([cmd, structuredClone(o)])
            if (cmd === "account_arrange") roster.list = o.order.map((n) => roster.list.find((a) => a.slot === n))
            if (cmd === "account_drop" || cmd === "account_leave") {
              // The last one stays in the list and is entered again.
              if (roster.list.length === 1) return roster.active
              roster.list = roster.list.filter((a) => a.slot !== o.slot)
              delete views[o.slot]
              if (roster.active === o.slot) roster.active = roster.list[0].slot
            }
            window.muster()
            return roster.active
          }
          if (cmd === "snapshot") {
            const v = view(slot)
            return o.after === v.revision ? new Promise((f) => v.waiting.push(f)) : viewed(v)
          }
          if (cmd === "submit") {
            window.submitted.push([slot, structuredClone(o.action)])
            return
          }
          if (slot && cmd === "inbox") return o.after === world(slot).revision ? new Promise((f) => world(slot).waiting.push(() => f(inboxOf(slot)))) : inboxOf(slot)
          if (slot && cmd === "active_chat") return world(slot).active
          if (slot && cmd === "messaging") {
            const w = world(slot)
            window.calls.push({ ...structuredClone(o.command), account: slot })
            if (["open", "back"].includes(o.command.kind)) w.active = o.command.chat ?? 0
            w.revision++
            return w.waiting.splice(0).forEach((f) => f())
          }
          if (cmd === "inbox") return o.after === state.revision ? new Promise((f) => state.waiting.push(f)) : inbox()
          if (cmd === "tray_look") return void (window.trayLook = o.look)
          if (cmd === "take_file") {
            window.invoked.push([cmd, { ...o }, slot])
            // Only a file that lies on the disk has a place, see paste.cjs.
            const file = window.handed?.get(o.id)
            if (!file) return null
            return { token: "t" + (window.pasted = (window.pasted ?? 0) + 1), name: o.name, size: file.size, format: "file" }
          }
          if (cmd === "paste_file") {
            const { chat, name, id, at, size } = options.headers
            if (!(o instanceof Uint8Array) || !Number(chat) || /[^ -~]/.test(name + id) || o.length > 256 * 1024) throw Error("paste")
            const pieces = (window.pieces ??= new Map()), whole = pieces.get(id) ?? { got: 0, head: Array.from(o.subarray(0, 4)) }
            if (whole.got !== Number(at)) throw Error("order")
            whole.got += o.length
            pieces.set(id, whole)
            if (whole.got < Number(size)) return null
            pieces.delete(id)
            const file = { chat: Number(chat), name: decodeURIComponent(name), size: whole.got, head: whole.head }
            window.invoked.push([cmd, file, slot])
            const token = "t" + (window.pasted = (window.pasted ?? 0) + 1)
            await window.stageFile?.(file, token)
            return { token, name: file.name, size: file.size, format: /[.](png|jpe?g|webp)$/i.test(file.name) ? "photo" : "file" }
          }
          // Tauri serializes the album as JSON, omitting absent optional story fields.
          window.invoked.push([cmd, cmd === "viewer" ? JSON.parse(JSON.stringify(o)) : structuredClone(o ?? null), slot])
          if (cmd === "animation") return fixtures[o.key] ?? Promise.reject()
          if (cmd === "avatar") return avatars[o.id] ?? null
          if (cmd === "ghost") {
            if (window.stuck) throw "failed"
            return (window.ghosted = o.on ?? window.ghosted ?? false)
          }
          if (cmd === "alerts") return o.enabled ?? !window.silenced
        // Nothing: this build has nowhere to send it, see tally.rs.
        if (cmd === "tally") return window.tally ? window.tally(o.enabled, o.shown) : null
          if (cmd === "popups") return (window.news ?? []).splice(0)
          if (cmd === "close_popups") return true
          if (cmd === "rest") return window.away ?? 0
          if (["place_popups", "chime", "own_chime", "front", "sample_popup"].includes(cmd)) return
          if (cmd === "speak") {
          if (window.mute) throw "restart"
          sessionStorage.setItem("words", o.language)
          return void setTimeout(() => location.reload(), 50)
        }
        if (cmd === "wallpaper") return true
          if (cmd === "save_picture") return true
          if (cmd === "watch") return window.invoked.length
          if (cmd === "active_chat") return state.active
          if (cmd === "unveil" || cmd === "picture_shown") return
          if (cmd === "expand_viewer") return void (window.wide = o.full)
          if (cmd === "dock_viewer" || cmd === "ready_viewer") return
          if (cmd === "viewer_album") return window.given ?? null
          if (cmd === "close_viewer") return o?.turn === window.turn
          // The answer comes when the font is ready, see emoji.rs.
  if (cmd === "emoji") return new Promise((f) => ((window.askedEmoji = o.after), (window.freshEmoji = f)))
  if (cmd === "release") return window.release ?? null
          if (cmd === "fetch_release") {
            const tell = window.callbacks[o.progress.id]
            tell({ index: 0, message: 40 })
            await new Promise((f) => (window.fetched = f))
            if (window.torn) throw window.torn
            tell({ index: 1, message: 100 })
            return null
          }
          if (cmd === "update_ready") return !!window.updated
          if (cmd === "update") return window.stuck ? Promise.reject() : new Promise(() => {})
          if (cmd === "signals") return new Promise((f) => (window.signal = f))
          if (cmd === "staged_photo") return window.staged?.(o) ?? null
          if (cmd === "find_messages") return { hits: [{ chat: 1, id: 1, date: now, title: "Тест", text: "Привет, " + o.query.text }], next: "" }
          if (cmd === "archive") {
            const r = o.request
            if (r.kind === "toggle") base.enabled = r.enabled
            if (r.kind === "media") base.limit = r.limit
            const row = (seq, text, more) => ({ chat: 1, id: 5, seq, sent: now - 900, received: now - 900, deleted: null, captured: now - 60 * seq, count: 2, content: { title: "Тест", sender: "Тест", text }, ...more })
            if (r.kind === "history" && window.versions) {
              return { ...base, rows: window.versions.filter((x) => !r.before || x.seq < r.before).slice(0, 30).map((x) => row(x.seq, x.text, { captured: now - 300 + x.seq, deleted: x.deleted })) }
            }
            if (r.kind === "history") return { ...base, rows: [row(1, "Встретимся в восемь"), row(9, "Встретимся в семь")] }
            if (r.kind === "forget") (window.forgotten ??= []).push(r.id)
            if (r.kind === "list") {
              const all = window.records?.map((x) => row(x.seq, "", { deleted: now - 40, ...x })) ?? [row(1, "Это я удалил", { deleted: now - 40, count: 1 }), row(2, "Встретимся в восемь", { id: 6 }), row(3, "Просто сообщение", { id: 7, count: 1 })]
              const fits = { deleted: (x) => x.deleted, edited: (x) => x.count > 1, all: () => true }[r.view]
              return { ...base, rows: all.filter((x) => fits(x) && !window.forgotten?.includes(x.id)).map((x) => r.view === "edited" && x.deleted ? { ...x, content: { ...x.content, text: window.versions[1].text } } : x) }
            }
            return { ...base }
          }
          if (cmd === "card_token") return '{"type":"card","token":"t1"}'
          if (cmd === "pay_page") return new Promise((f) => (window.leave = f))
          if (cmd === "export_start") return window.nowhere ? null : { token: "t1", path: "D:\\Чаты\\" + o.name }
          if (cmd === "export_file") return o.id + " файл.jpg"
          if (cmd === "room_piece") return window.pieced(o, options.headers.from)
          if (cmd === "inspect") {
            const r = o.request
            if (r.kind === "get") return structuredClone(window.got[r.name + (r.args.setting?.["@type"] ?? "")] ?? window.got[r.name]) ?? Promise.reject("failed")
            // Questions with one prepared answer, or a function of the question.
            if (window.told?.[r.kind] !== undefined) return structuredClone(await (typeof window.told[r.kind] === "function" ? window.told[r.kind](r) : window.told[r.kind]))
            if (r.kind === "names") return r.ids.map((id) => window.authors?.[id] ?? ({ id, title: { 31: "Аня", 32: "Пётр" }[id] ?? "Кто-то", username: id === 31 ? "anya" : "", avatar: id === 31 ? 501 : 0 }))
            if (r.kind === "replies") return window.replies
            if (r.kind === "tools" && window.pendingTools) await window.pendingTools
            if (r.kind === "tools") return { info: false, story: false, stories: false, owner: false, boost: false, poll: false, export: true, protected: false, sign: false, clear: true, revoke: false, group: null, discussion: 0, direct: 0, reactions: { all: true, emoji: [], custom: [], limit: 11, known: ["👍", "👎", "❤️", "🔥", "🥰", "👏", "😁", "🤔", "🤯", "😱", "🤬", "😢", "🎉", "🤩", "🤮", "💩", "🙏", "👌", "🕊", "🤡", "🥱", "🥴", "😍", "🐳"] }, stickers: "", symbols: "", title: dialogs.find((d) => d.id === r.chat).title, avatar: 501, username: "", about: "", link: "", admins: 0, members: 0, ...window.may }
            // How a channel or a group looks, with the colours to choose from, see style in dialogs.rs.
            if (r.kind === "style") {
              const d = dialogs.find((x) => x.id === r.chat)
              const channel = d.kind === "channel"
              const names = [1, 4, 2, 3, 6, 0, 5].map((tone, id) => ({ id, tone, dark: [], light: [] }))
              const more = [["#e15052", "#f9ae63"], ["#e0802b", "#fac534"], ["#a05ff3", "#f48fff"], ["#27a910", "#a7dc57"], ["#27acce", "#82e8d6"], ["#3391d4", "#7dd3f0"], ["#dd4371", "#ffbe9f"], ["#247bed", "#f04856", "#ffffff"]].map((c, i) => ({ id: 7 + i, tone: i % 7, dark: c, light: c, level: 5 + i }))
              const grounds = [["#a34d57", "#8f3b45"], ["#9c6b33", "#8a5a23"], ["#7a59b3", "#6547a0"], ["#4e8a3a", "#3e782b"], ["#3c8596", "#2c7384"], ["#3b75a6", "#2a6393"], ["#a3507c", "#8f3f6a"], ["#6d7c88", "#5a6975"]]
              const profiles = grounds.map((ground, id) => ({ id, dark: id % 2 ? ground : [ground[0]], light: [], ground, level: 3 + id }))
              const themes = [["🏠", "#7b9fc4", "#3e6a8f"], ["🐥", "#d9b45a", "#8b6b1f"], ["⛄", "#6fa5d8", "#2f5f96"], ["💎", "#9a6fd8", "#54309a"], ["🌷", "#d87aa0", "#8f2f5c"], ["🎮", "#5a5fd9", "#1f237a"]].map(([name, a, b]) => ({ name, colors: [a, b], angle: 45 }))
              return { channel, group: 44, title: d.title, avatar: d.avatar, emoji: d.emoji, worn: null, name: { id: 5, sign: "" }, profile: { id: -1, sign: "" }, names: channel ? names.concat(more) : [], profiles, themes, wall: { theme: "", own: false }, sets: true, stickers: "", symbols: "", ...window.look }
            }
            if (r.kind === "stories") {
              const kept = window.kept ?? 3
              // A long archive comes in parts, every fourth story is a video.
              if (window.long && !r.page) {
                const at = r.from ? window.long - r.from + 1 : 0
                const part = Array.from({ length: Math.min(30, window.long - at) }, (_, i) => ({ id: window.long - at - i, date: now - 86400 * (at + i), file: { ...saved.shots[i % 2], key: String(at + i).padStart(32, "0") + saved.shots[i % 2].key.slice(32), duration: i % 4 ? 0 : 28 }, thumb: null, text: "", caption: "", links: [], out: true, sender: "", kept: i % 5 === 0, album: true, albums: [], toggle: true, erase: true }))
                return { items: part, next: part.at(-1)?.id ?? 0, total: window.long }
              }
              const list = saved.shots.slice(0, r.limit || 9).map((f, i) => ({ id: 40 + i, date: now - 86400 * i, file: { ...f, ...window.lock }, thumb: null, text: "", caption: "", links: [], out: true, sender: "", kept: !!r.page, album: true, albums: [], toggle: true, erase: true }))
              return { items: r.from || r.page && !kept || r.album ? [] : list, next: 0, total: r.page ? kept : 100 }
            }
            if (r.kind === "albums") return window.albums ?? []
            if (r.kind === "live") return window.live ? { read: window.readStory ?? 0, items: saved.shots.slice(0, 2).map((f, i) => ({ id: 70 + i, date: now - 3600 * (2 - i), file: { ...f, ready: true }, thumb: null, text: "", caption: i ? "Второй день в горах" : "", links: [], out: false, sender: "" })) } : { read: 0, items: [] }
            if (r.kind === "songs") return { total: 2, next: 2, items: r.from ? [] : [["Утренняя дорога", "Никто", "0"], ["Два берега", "Соседи", "1"]].map(([title, artist, k]) => ({ ...saved.shots[0], key: k.repeat(32) + "-voice.ogg", kind: "audio", name: title + ".mp3", duration: 7, size: 5e6, ready: false, song: { title, artist, cover: false } })) }
            if (r.kind === "commands") return window.commands ?? { commands: [], button: "" }
            if (r.kind === "press") return window.answered?.(r) ?? Promise.reject()
            if (r.kind === "premium") return { text: "Подписка до 5 июня 2027 года", entities: [], options: [] }
            if (r.kind === "offers") return window.offers ?? [[50, 99], [100, 199], [250, 499], [500, 999], [1000, 1999], [2500, 4999, true], [10000, 19999, true]].map(([stars, amount, more]) => ({ stars, amount, currency: "EUR", more: !!more }))
            if (r.kind === "checkout") return { id: "77", currency: r.currency, total: r.amount, provider: { kind: "smart", token: "pub", url: "", test: false }, seller: "Smart Glocal", pages: [], cards: [], save: true, terms: "https://telegram.org/tos", test: false, ...window.checkout }
            if (r.kind === "pay") return window.paid?.shift() ?? { done: true }
            if (r.kind === "thumb") return saved.mini
            if (r.kind === "peek") {
              if (window.peeked) return window.peeked(r)
              return { messages: structuredClone(chats[r.chat] ?? []), next: 0 }
            }
            if (r.kind === "properties") return { edit: true, copy: true, forward: true, local: true, all: true, read: false, pin: true, ...window.rights }
            if (r.kind === "translate") return (window.asked = (window.asked ?? []).concat(r)), window.translate(r)
            if (r.kind === "reword") return (window.asked = (window.asked ?? []).concat(r)), window.reword(r)
            if (r.kind === "effect") return window.effect?.(r.id) ?? Promise.reject()
            if (r.kind === "read") return window.seen ?? { at: now - 120 }
            if (r.kind === "reactions") return window.reactions ?? { any: false, list: ["👍", "❤️", "🔥", "😂", "😮", "😢", "👎", "🎉", "🤔", "🤯", "😱", "🤬", "🥰", "👏", "🤩", "🙏", "👌", "🕊", "🤡", "🥱", "🥴", "😍", "🐳", "💯", "🤣", "⚡️", "🍌", "🏆", "💔"].map((emoji) => ({ emoji, custom: null })) }
            const pack = (from, n, custom) => Array.from({ length: n }, (_, i) => ({ file: from + i, emoji: "🙂", custom: custom ? "53683241706712" + (from + i) : null }))
            if (r.kind === "stickers") return pack(100, window.many ?? 5, r.custom)
            if (r.kind === "symbols") return pack(600, 24, true)
            if (r.kind === "moods") return window.moods ?? Promise.reject("failed")
            if (r.kind === "packs") return r.custom ? [{ id: "91", title: "Мои эмодзи", size: 12, cover: 910, plain: true }, { id: "92", title: "Котики", size: 20, cover: null, status: true }, ...Array.from({ length: window.packs ?? 0 }, (_, i) => ({ id: String(1000 + i), title: "Набор " + i, size: 20, cover: null }))] : [{ id: "81", title: "Мои стикеры", size: 8, cover: 810 }, { id: "82", title: "Пёсели", size: 30, cover: 820 }]
            if (r.kind === "pack") return pack(Number(r.id) * 100, { 81: 8, 82: 30, 91: 12, 92: 20 }[r.id] ?? 20, r.id[0] === "9" || r.id.length > 2)
            if (r.kind === "set") return { id: "82", title: "Пёсели", stickers: pack(8200, 30), installed: !!window.installed, custom: false }
            if (r.kind === "cover") return (window.covers = (window.covers ?? []).concat(r.id)), Number(r.id) * 10
            if (r.kind === "art") return saved.art
            if (r.kind === "posts") return r.ids.map((id) => ({ id, date: now - 86400 * (50 - id), text: "Пост " + id }))
            if (r.kind === "forwards") return r.offset ? { items: [{ chat: -52, id: 9, story: false, title: "Ещё один", avatar: 0, date: now - 9000, views: 3 }], total: 3, next: "" } : { items: [{ chat: -50, id: 31, story: false, title: "Соседний канал", avatar: 501, date: now - 5000, views: 120 }, { chat: -51, id: 0, story: true, title: "Маша", avatar: 502, date: now - 7000, views: 0 }], total: 3, next: "more" }
            if (r.kind === "recent") return pack(300, 5)
            if (r.kind === "favorites") return []
            if (r.kind === "known") return r.ids.map((id, i) => ({ file: 400 + i, emoji: "🙂", custom: id }))
            if (r.kind === "fetch") return true
            if (r.kind === "keep") return (window.kept = r.keys), true
            if (r.kind === "line") return window.line
            if (r.kind === "counts") return [23, 4, 12, 31, 8, 2, 0]
            if (r.kind === "photos") return saved.shots.slice(0, 3).map((f, i) => ({ ...f, id: String(i), date: now - 864000 * i }))
            if (r.kind === "common") return [{ id: 3, title: "Поход", avatar: 502, status: { kind: "group", members: 12, online: 3, at: 0 } }]
            if (r.kind === "calls") {
              const who = (id, title, avatar) => ({ id, title, avatar, emoji: "", premium: false, username: "", status: { kind: "recently", at: 0 } })
              const made = (id, person, ago, out, reason, duration, video = false) => ({ who: person, id, date: Math.floor(Date.now() / 1000) - ago, out, call: { video, reason, duration } })
              const [ivan, maria] = [who(2, "Иван", 502), who(5, "Мария", 0)]
              if (window.noCalls) throw "failed"
              // Many of them: every part has fifty.
              if (window.callParts) {
                const at = Number(r.offset || 0)
                return { calls: Array.from({ length: 50 }, (_, i) => ({ ...made(5000 - at * 50 - i, i % 2 ? ivan : maria, 60 * (at * 50 + i), true, "", 5, i % 4 > 1), ...(at + i ? {} : { call: { video: false, reason: "", duration: 0, group: true } }) })), next: at + 1 < window.callParts ? String(at + 1) : "" }
              }
              return r.offset
                ? { calls: [made(1, maria, 9e5, true, "", 3700, true)], next: "" }
                : { calls: [made(9, ivan, 60, false, "missed", 0), made(8, ivan, 120, false, "missed", 0), made(7, maria, 9e4, true, "", 245), made(6, ivan, 2e5, false, "", 61)], next: "2" }
            }
            if (r.kind === "find") return window.strangers ?? []
            if (r.kind === "contacts") return [{ id: 2, title: "Иван", avatar: 502, emoji: "77", premium: true, username: "ivan", status: { kind: "online", at: 0 } }, { id: 5, title: "Мария", avatar: 0, emoji: "", premium: false, username: "", status: { kind: "recently", at: 0 } }]
            if (r.kind === "username") return r.name === "busy1" ? "occupied" : "ok"
            if (r.kind === "gifts") return [15, 25, 50, 100, 350, 200].map((stars, i) => ({ id: String(i), stars, sticker: { file: 700 + i, emoji: "🎁" }, premium: false, birthday: false, total: i > 3 ? 1000 : 0, left: 0, direct: i < 4, resale: i === 5 ? 12345 : 0, floor: i === 5 ? 90 : 0, title: i === 5 ? "Мишка" : "" }))
            if (r.kind === "market") {
              const from = Number(r.offset || 0)
              const paints = [["#7a5cc9", "#3a2a70"], ["#d8a13c", "#7a4a12"], ["#4fa07a", "#1d4a38"], ["#c65b6e", "#5a1f2e"]]
              return { total: 40, next: from ? "" : "20", items: r.query ? [] : Array.from({ length: 20 }, (_, i) => i + from).map((i) => ({ name: "Bear-" + i, title: "Мишка", number: 100 + i, stars: 90 + i, sticker: { file: 900 + i, emoji: "🎁" }, model: "Космос", backdrop: "Чёрный", symbol: "Звезда", paint: { center: paints[i % 4][0], edge: paints[i % 4][1], linear: false, ink: "#ffffff", symbol: "#1a1030", pattern: "77" } })) }
            }
            if (r.kind === "worth") return { currency: "USD", value: 1250, average: true, first: 1.76e9, stars: 500, last: 1.78e9, price: 990 }
            // Only the owner gets the numbers of the gifts, and the hidden ones among them.
            const kept = (n, hidden) => ({ own: r.id === 7 || window.owned ? { id: "g" + n, hidden, sell: n === 1 ? 43 : 0, until: n === 1 ? now + (window.period ?? 6 * 86400 + 60) : 0, drop: n === 1 } : null })
            if (r.kind === "received") return { items: [{ ...kept(1, true), pinned: false, sticker: { file: 700, emoji: "🎁" }, date: now, from: { id: 2, name: "Аня", avatar: 501 }, text: "С днём рождения", stars: 50, title: null, private: true, refunded: false, facts: { total: 40000, left: 3 }, paint: null }, { ...kept(2, false), pinned: true, sticker: { file: 701, emoji: "🎁" }, date: now, from: null, text: "", stars: 0, title: "Котик #42", private: false, refunded: false,
              facts: { owner: { id: 1, name: "Тест", avatar: 502 }, address: "", name: "Cat-42", issued: 7000, total: 10000, sale: 0, burned: false, first: { from: { id: 2, name: "Иван" }, to: { id: 1, name: "Тест" }, date: 1.765e9, text: "Держи" },
                traits: [{ label: "Модель", name: "Космос", rare: "1,5%" }, { label: "Фон", name: "Сирень", rare: "2%" }, { label: "Узор", name: "Звезда", rare: "редкий" }] }, paint: { center: "#7a5cc9", edge: "#3a2a70", linear: false, ink: "#ffffff", symbol: "#1a1030", pattern: "77" } }], next: "", total: 2 }
            if (r.kind === "ledger") {
              const anna = { id: 2, name: "Аня", avatar: 501 }
              const all = [
                { id: "a", stars: -100, date: now - 3600, refund: false, kind: "GiftPurchase", who: anna, sticker: { file: 700, emoji: "🎁" }, title: null, count: 0 },
                { id: "b", stars: 100, date: now - 3700, refund: false, kind: "PremiumBotDeposit", who: null, sticker: null, title: null, count: 0 },
                { id: "c", stars: -3, date: now - 90000, refund: false, kind: "ChannelPaidReactionSend", who: { id: -5, name: "Новости гор", avatar: 0 }, sticker: null, title: null, count: 0 },
                { id: "d", stars: 0.6, date: now - 95000, refund: false, kind: "AffiliateProgramCommission", who: anna, sticker: null, title: null, count: 0 },
                { id: "e", stars: -25, date: now - 99000, refund: true, kind: "BotInvoicePurchase", who: { id: 9, name: "Игровой бот", avatar: 502 }, sticker: null, title: "Монеты", count: 0 },
                ...Array.from({ length: 40 }, (_, i) => ({ id: "f" + i, stars: i % 4 ? -1 - i : 50, date: now - 200000 - i * 9000, refund: false, kind: i % 4 ? "PaidMessageSend" : "UserDeposit", who: anna, sticker: null, title: null, count: i % 4 ? 2 : 0 })),
              ].filter((t) => r.way === "all" || t.stars < 0 === (r.way === "out"))
              const from = Number(r.offset || 0)
              return { balance: 63.6, items: all.slice(from, from + 15), next: from + 15 < all.length ? String(from + 15) : "" }
            }
            // 39 photos of one chat, they come in small pages.
            const inAlbum = (i) => ({ id: 201 + i, date: now - 864000 + i * 9000, out: false, sender: "Лесная тропа", caption: i === 38 ? "первый снег в этом году" : null, file: { ...saved.shots[i % 2], ready: false, key: String(i).padStart(32, "0") + saved.shots[i % 2].key.slice(32) } })
            if (r.kind === "place") return 39 - (r.id - 201)
            if (r.kind === "shared" && r.filter === "album" && r.id !== 5) return { items: [], total: 0, next: 0 }
            if (r.kind === "shared" && r.filter === "album") {
              const all = Array.from({ length: 39 }, (_, i) => inAlbum(i)).reverse()
              const from = r.from ? all.findIndex((m) => m.id <= r.from) : 0
              const page = all.slice(Math.max(0, from - Math.min(6, r.newer ?? 0)), from + 6)
              return { items: page, total: 39, next: 0 }
            }
            if (r.kind === "shared") {
              const locked = dialogs.find(d => d.id === r.id)?.protected
              const row = (i, more) => ({ id: 100 - i, date: now - i * 700000, out: i % 2 === 0, sender: "Тест", file: null, thumb: null, text: "", links: [], ...more })
              const voice = (i) => row(i, { file: { ...saved.shots[0], key: String(i).padStart(32, "0") + "-voice.ogg", kind: "voice", duration: 7, waveform: "", name: "voice.ogg" } })
              if (r.filter === "voice" && window.voices) return { items: Array.from({ length: 15 }, (_, i) => voice(i + r.from)), total: 30, next: r.from ? 0 : 15 }
              if (r.from) return { items: [], total: 23, next: 0 }
              if (r.filter === "links") return { items: [row(1, { links: [{ url: "https://example.com/very/long/path", title: "Пример статьи" }] }), row(2, { links: [{ url: "https://rust-lang.org/", title: "" }] })], total: 2, next: 0 }
              if (r.filter === "files") return { items: [row(1, { file: { ...saved.shots[0], kind: "file", name: "Договор.pdf", locked } })], total: 1, next: 0 }
              if (r.filter === "voice") return { items: [row(1, { file: { ...saved.shots[0], key: "0".repeat(32) + "-voice.ogg", kind: "voice", duration: 7, waveform: "", name: "voice.ogg" } })], total: 1, next: 0 }
              return { items: Array.from({ length: 11 }, (_, i) => row(i, { file: { ...saved.shots[i % 3], locked, key: String(i).padStart(32, "0") + saved.shots[i % 3].key.slice(32) }, thumb: saved.shots[i % 3].key })), total: 23, next: 5 }
            }
            if (r.kind === "preview") return fixtures.good
            if (r.kind === "custom") return fixtures[window.art[r.id] ?? "good"]
          if (r.kind === "mood") { if (window.noMood) throw "unknown"; return fixtures.good }
            if (r.kind === "sessions")
              return [
                { id: "1", current: true, app: "Potsangram 0.3.0", device: "Desktop", system: "Windows 11", active: now, place: "Zurich" },
                { id: "22", current: false, app: "Telegram iOS 11", device: "iPhone", system: "iOS 19", active: now - 90000, place: "Zurich" },
              ]
            if (r.kind === "profile") {
              // The answer is on its way until window.late is called.
              if (window.slow) return new Promise((f) => (window.late = () => ((window.slow = false), f(window.__TAURI_INTERNALS__.invoke(cmd, o, options)))))
              const d = dialogs.find((x) => x.id === r.id)
              const kind = d?.kind ?? "user"
              return { kind, id: r.id, title: r.id === 7 ? "Лёша" : (d?.title ?? "Пётр"), username: "name" + Math.abs(r.id), phone: kind === "user" ? "79000000000" : "", contact: r.id !== window.stranger, premium: r.id === 1 || r.id === 7, verified: false, status: kind === "user" ? { kind: "online", at: 0, members: 0, online: 0 } : state.presence, avatar: d?.avatar ?? 0, big: d?.avatar ?? 0, me: r.id === 7, first: r.id === 7 ? "Лёша" : (d?.title ?? "Пётр"), last: "", emoji: d?.emoji ?? "", paint: window.paint ?? null, call: true, video: true, blocked: !!d?.blocked, gifts: 2, member: true, note: "",  about: "Люблю горы и кофе ☕️", birthdate: kind === "user" ? { day: 5, month: 6, year: 0 } : null, common: 2, personal: window.personal ?? null, ...window.card, business: window.business ?? null, members: window.crowd ?? (kind === "group" ? [{ id: 31, title: "Аня", avatar: 501, status: { kind: "online", at: 0 } }, { id: 32, title: "Пётр", avatar: 0, status: { kind: "recently", at: 0 } }] : []) }
            }
          }
          if (cmd === "messaging") {
            const c = o.command
            // Asked once at the start of every page, nobody presses anything for it.
            if (c.kind === "seen" || c.kind === "warm" || c.name === "loadActiveStories") return
            window.calls.push(JSON.parse(JSON.stringify(c)))
            if (window.refuse) throw window.refuse
            if (c.kind === "comments") {
              const serial = state.opening = (state.opening ?? 0) + 1
              const thread = window.discussions?.[c.id]
              if (thread?.lag) await new Promise((resolve) => setTimeout(resolve, thread.lag))
              if (serial !== state.opening) throw "cancelled"
              if (!thread) throw "discussion"
              state.discussion = thread
              if (thread.behind) window.behind = thread.behind
              state.active = thread.dialog.id
              state.anchor = 0
            }
            if (["leaveComments", "open", "back", "jump"].includes(c.kind)) {
              state.opening = (state.opening ?? 0) + 1
              state.discussion = undefined
              if (c.kind === "leaveComments") state.active = c.channel
            }
            if (c.kind === "locateComment") state.anchor = c.id
            // A press in the list opens the chat ahead, see talks.tsx. What was open waits.
            if (c.kind === "touch") {
              window.beforeTouch = { active: state.active, mark: state.mark, anchor: state.anchor, newer: state.newer }
              const d = dialogs.find((x) => x.id === c.chat)
              Object.assign(state, { active: c.chat, mark: d?.unread ? (d.seen ?? 0) : 0, anchor: 0, newer: false })
              if (state.mark && window.ahead?.length) state.newer = true
            }
            if (c.kind === "release" && window.beforeTouch) Object.assign(state, window.beforeTouch)
            if (c.kind !== "touch") window.beforeTouch = undefined
            const list = state.discussion?.messages ?? chats[c.chat]
            if (c.kind === "open" || c.kind === "jump") state.active = c.chat
            // What was read last when the chat is opened, see Thread::mark in messages.rs.
            if (c.kind === "open") {
              const d = dialogs.find((x) => x.id === c.chat)
              state.mark = d?.unread ? (d.seen ?? 0) : 0
              if (state.mark && window.ahead?.length) state.newer = true
            }
            if (c.kind === "jump") state.mark = 0
            if (c.kind === "jump" && !c.id && window.ahead?.length) chats[c.chat] = window.ahead.splice(0).at(-1)
            if (c.kind === "back") state.active = 0
            if (c.kind === "jump") Object.assign(state, { anchor: c.id, newer: c.id > 0 && !!window.ahead?.length })
            if (c.kind === "newer") {
              list.push(...window.ahead.shift())
              state.newer = window.ahead.length > 0
            }
            // The pages before those that are shown, the nearest one is the last.
            if (c.kind === "older" && window.behind?.length && !state.fetching) {
              state.fetching = true
              setTimeout(() => {
                state.fetching = false
                list.splice(state.discussion?.roots?.length ?? 0, 0, ...window.behind.pop())
                window.bump()
              }, window.lag ?? 100)
            }
            if (c.kind === "stowed") state.stowed = false
            if (c.kind === "chat") state.active = c.user
            if (c.kind === "fetch") {
              const m = list.find((x) => x.id === c.id)
              if (m && !window.offline) setTimeout(() => (Object.assign(m.attachment, { ready: true, progress: null }), window.bump()), 60)
            }
            if (c.kind === "cancel")
              for (const m of Object.values(chats).flat()) if (m.attachment?.key === c.key) m.attachment.progress = null
            if (c.kind === "quick") state.quick = { emoji: c.emoji, custom: c.custom }
            if (c.kind === "act") {
              const i = list.findIndex((x) => x.id === c.id)
              if (c.action.kind === "edit") Object.assign(list[i], { entities: formatted(c.action.entities), edited: true }, list[i].plain ? { text: c.action.text } : { caption: c.action.text })
              if (c.action.kind === "forget" || c.action.kind === "delete") list.splice(i, 1)
            }
            if (c.kind === "many" && c.action.kind === "delete") for (const id of c.ids) { const index = list?.findIndex((x) => x.id === id); if (index >= 0) list.splice(index, 1) }
            if (c.kind === "send" && !c.how?.at) list.push({ ...window.blank, id: 1000 + state.revision, date: now, out: true, text: c.text, entities: formatted(c.entities) })
            window.bump()
          }
        },
      }
      if (saved.qaWindow) {
        // Keep window activation real in the isolated Windows drag test.
        const fake = ipc.invoke
        ipc.invoke = (cmd, ...args) => cmd === "summon"
          ? window.__TAURI_INTERNALS__.invoke(cmd)
          : fake(cmd, ...args)
        window.__QA_INTERNALS__ = ipc
      } else window.__TAURI_INTERNALS__ = ipc
      window.blank = saved.blank
    },
    { messages, bound, fixtures: { ...fixtures, ...saved.clips }, avatars: { 501: data("ava1.png"), 502: data("ava2.png"), ...saved.faces }, saved: { ...saved, blank: base, art: data("ava2.png"), mini: mini.photo1, shots: [exports.file("photo", "photo1.jpg", { width: 1280, height: 860 }), exports.file("photo", "photo2.jpg", { width: 900, height: 1200 }), exports.file("photo", "ava1.png", { width: 200, height: 200 })] } },
  )
}
const base = { plain: true, caption: null, state: "sent", date: Math.floor(Date.now() / 1000) - 3600, sponsor: null, reply: 0, reactions: [], attachment: null, avatar: 0, sender: "Тест", emoji: "", premium: false, views: 0, shares: 0, call: null, gift: null, poll: null, out: true, edited: false, entities: [], from: 1, forward: "", album: "", service: false, deleted: 0 }
exports.message = (id, text, entities = [], more = {}) => ({ ...base, id, text, entities: entities.map((e) => ({ "@type": "textEntity", ...e })), ...more })
exports.entity = (offset, length, kind, more = {}) => ({ offset, length, type: { "@type": "textEntityType" + kind, ...more } })
exports.file = (kind, name, more = {}) => ({ key: "0".repeat(24) + String(Math.floor(Math.random() * 1e8)).padStart(8, "0") + "-" + name, kind, name, size: 400000, duration: 0, width: 0, height: 0, waveform: "", mini: "", ...(kind === "audio" && { song: { title: "Morning Road", artist: "Nobody", cover: true } }), lost: false, spoiler: false, progress: null, ready: true, failed: false, ...more })
