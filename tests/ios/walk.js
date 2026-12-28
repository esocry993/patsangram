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
  // What the page needs from the WebKit of this system, otherwise something would fail in silence.
  const able = async () => {
    const need = {
      "a safe address": () => isSecureContext,
      microphone: () => navigator.mediaDevices.getUserMedia,
      "opus in webm": () => MediaRecorder.isTypeSupported("audio/webm;codecs=opus"),
      "h264 encoder": async () => (await VideoEncoder.isConfigSupported({ codec: "avc1.42E01F", width: 400, height: 400 })).supported,
      "change of a theme": () => document.startViewTransition,
      popover: () => HTMLElement.prototype.showPopover,
      glass: () => CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)"),
    }
    for (const [name, look] of Object.entries(need)) if (!(await Promise.resolve().then(look).catch(() => false))) problems.push("no " + name)
  }
  // A video as from the camera, a MOV: the system has to make an MP4 of it.
  const film = async () => {
    const canvas = document.createElement("canvas")
    canvas.width = 640
    canvas.height = 360
    const g = canvas.getContext("2d")
    let n = 0
    const draw = setInterval(() => {
      g.fillStyle = `hsl(${n * 9} 70% 50%)`
      g.fillRect(0, 0, 640, 360)
      g.fillStyle = "#fff"
      g.fillRect((n++ * 12) % 600, 150, 40, 40)
    }, 33)
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/mp4" })
    const parts = []
    recorder.ondataavailable = (e) => parts.push(e.data)
    const ready = new Promise((done) => (recorder.onstop = done))
    recorder.start()
    await wait(2000)
    recorder.stop()
    await ready
    clearInterval(draw)
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
    bytes.set(new TextEncoder().encode("qt  "), 8)
    let text = ""
    for (const b of bytes) text += String.fromCharCode(b)
    const token = await call("file_begin", { name: "IMG_1.MOV" })
    await call("file_part", { token, at: 0, data: btoa(text) })
    const made = await call("file_end", { token, chat: 5, plain: false })
    if (made.format !== "video" || made.name !== "IMG_1.mp4") problems.push(`the video is ${made.format} ${made.name}`)
    await call("messaging", { command: { kind: "discard", chat: 5 } })
  }
  async function walk() {
    await able()
    await until("list", () => document.querySelectorAll(".dialog-row").length >= 6)
    await until("face", () => document.querySelector(".dialog-row .avatar img")?.naturalWidth)
    await shown("list")
    one(".dialog-row", "Анна")().click()
    await until("photo", () => document.querySelector(".entry .picture img")?.naturalWidth)
    await until("deleted message", () => document.querySelector(".entry .deleted, .entry [data-deleted], .bubble.deleted"))
    await shown("chat")
    await Promise.race([film(), wait(30000).then(() => problems.push("the video takes too long"))]).catch((e) => problems.push("video: " + (e?.message ?? e)))
    document.querySelector(".entry .picture").click()
    await until("large photo", () => document.querySelector(".viewer [data-here] img")?.naturalWidth)
    await shown("photo")
    document.querySelector(".viewer-close").click()
    await until("chat again", () => !document.querySelector(".viewer"))
    // The texts are sealed with the key of this phone and written down.
    const kept = await call("archive", { request: { kind: "list", chat: null, before: null, view: "deleted" } })
    if (kept.rows.length !== 1) problems.push("kept " + kept.rows.length)
    document.querySelector(".chat-head .back").click()
    await until("list again", () => !document.querySelector(".conversation"))
    const tab = (name) => one(".dock [role=tab]", name)().click()
    tab("Звонки")
    await wait(800)
    tab("Настройки")
    await until("settings", one(".settings .row", "Кастомизация"))
    await shown("settings")
    one(".settings .row", "Кастомизация")().click()
    await until("look", () => document.querySelector(".swatches"))
    await shown("look")
    document.querySelector(".sheet .side-back").click()
    await until("settings again", () => !document.querySelector(".swatches"))
    tab("Чаты")
    await wait(600)
  }
  window.addEventListener("DOMContentLoaded", () =>
    walk()
      .catch((e) => problems.push(String(e.message)))
      .then(() => say(problems.length ? "failed: " + [...new Set(problems)].join("; ") : "done")),
  )
})()
