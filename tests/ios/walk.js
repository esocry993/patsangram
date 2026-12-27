// Runs inside the program in the simulator, on the invented scene. It goes through the main
// places, checks them, and says when a picture may be taken: the word goes out as a search,
// the player of the scene writes it down, see simulator.sh.
;(() => {
  const wait = (ms) => new Promise((f) => setTimeout(f, ms))
  const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args)
  const problems = []
  window.addEventListener("error", (e) => problems.push(String(e.message)))
  window.addEventListener("unhandledrejection", (e) => problems.push(String(e.reason)))
  document.addEventListener("securitypolicyviolation", (e) => problems.push("csp " + e.violatedDirective))
  const say = (text) => call("find_messages", { query: { text: "walk " + text, chat: null, offset: "" } }).catch(() => {})
  const until = async (what, look) => {
    for (let i = 0; i < 200; i++) {
      const found = look()
      if (found) return found
      await wait(100)
    }
    throw Error("no " + what)
  }
  const one = (selector, text) => () => [...document.querySelectorAll(selector)].filter((e) => !text || e.innerText.includes(text)).at(-1)
  const shown = async (name) => {
    await wait(900)
    if (document.documentElement.scrollWidth > innerWidth) problems.push(name + " is wider than the screen")
    await say(name)
    // Time for the picture.
    await wait(5000)
  }
  async function walk() {
    await until("list", () => document.querySelectorAll(".dialog-row").length >= 6)
    await until("face", () => document.querySelector(".dialog-row .avatar img")?.naturalWidth)
    await shown("list")
    one(".dialog-row", "Анна")().click()
    await until("photo", () => document.querySelector(".entry .picture img")?.naturalWidth)
    await until("deleted message", () => document.querySelector(".entry .deleted, .entry [data-deleted], .bubble.deleted"))
    await shown("chat")
    document.querySelector(".entry .picture").click()
    await until("large photo", () => document.querySelector(".viewer .stage img")?.naturalWidth)
    await shown("photo")
    document.querySelector(".viewer-close").click()
    await until("chat again", () => !document.querySelector(".viewer"))
    // The texts are sealed with the key of this phone and written down.
    const kept = await call("archive", { request: { kind: "list", chat: null, before: null, view: "deleted" } })
    if (kept.rows.length !== 1) problems.push("kept " + kept.rows.length)
    document.querySelector(".chat-head .back").click()
    await wait(600)
    document.querySelector('aside [aria-label="Меню"]').click()
    ;(await until("menu", one(".drawer .row", "Настройки"))).click()
    await until("settings", one(".settings .row", "Оформление"))
    await shown("settings")
  }
  window.addEventListener("DOMContentLoaded", () =>
    walk()
      .catch((e) => problems.push(String(e.message)))
      .then(() => say(problems.length ? "failed: " + [...new Set(problems)].join("; ") : "done")),
  )
})()
