const assert = require("node:assert/strict")

const room = (p) => p.getByRole("dialog", { name: "Групповой звонок" })
// The number of the entry is different every time, only that it is the last one matters.
const acted = (p) => p.evaluate(() => window.calls.filter((c) => c.action?.kind && c.kind === "room").map(({ action: { attempt, ...rest } }) => ({ ...rest, own: attempt === asked.at(-1).attempt })))
const link = "https://t.me/call/abc"

// The server of Telegram, played by a second connection in the same page. The pieces are
// "encrypted" by turning their bits, so it is seen that nothing passes by the cipher.
const serve = (p) =>
  p.evaluate((link) => {
    const Real = window.RTCPeerConnection
    window.clients = []
    window.RTCPeerConnection = class extends Real {
      constructor(c) {
        super(c)
        clients.push(this)
      }
    }
    const turn = (data) => new Uint8Array(data).map((b) => b ^ 0x5a).buffer
    window.asked = []
    window.pieces = []
    window.pieced = (data, from) => {
      if (pieces.length < 4000) pieces.push(from)
      return turn(data)
    }
    window.heard = { count: 0, levels: 0 }
    const through = ({ readable, writable }, change) =>
      readable.pipeThrough(new TransformStream({ transform(x, out) { x.data = change(x.data); out.enqueue(x) } })).pipeTo(writable).catch(() => {})
    const line = (sdp, name) => new RegExp("^a=" + name + ":(.*)$", "m").exec(sdp)?.[1].trim()
    window.told = {
      room: async (r) => {
        asked.push(structuredClone(r))
        if (window.barrier) return { refused: window.barrier }
        if (!r.payload) return { link }
        await window.late
        const pc = (window.server = new Real({ encodedInsertableStreams: true }))
        pc.ontrack = (e) => {
          through(e.receiver.createEncodedStreams(), (data) => {
            const bytes = new Uint8Array(turn(data))
            heard.count++
            if (bytes.at(-2) === 1) heard.levels++
            return bytes.slice(0, -2).buffer
          })
          const sound = new Audio()
          sound.srcObject = new MediaStream([e.track])
          sound.muted = true
          void sound.play()
        }
        await pc.setRemoteDescription({ type: "offer", sdp: clients.at(-1).localDescription.sdp.replace(/a=setup:actpass/g, "a=setup:active") })
        await pc.setLocalDescription()
        while (pc.iceGatheringState !== "complete") await new Promise((f) => setTimeout(f, 20))
        const { sdp } = pc.localDescription
        const [hash, fingerprint] = line(sdp, "fingerprint").split(" ")
        const candidates = [...sdp.matchAll(/^a=candidate:(\S+) (\d) (\S+) (\d+) (\S+) (\d+) typ (\S+)/gm)].map((m) => ({
          foundation: m[1], component: m[2], protocol: m[3], priority: m[4], ip: m[5], port: m[6], type: m[7], generation: "0",
        }))
        state.room = { id: 5, attempt: r.attempt, link, state: "joined", owned: true, count: 1, emojis: ["🐟", "🎈", "🌲", "🚗"], people: [{ id: 7, title: "Лёша", avatar: 0, source: r.source, muted: false, me: true }] }
        await window.before?.()
        bump()
        await window.later
        return { id: 5, payload: JSON.stringify({ transport: { ufrag: line(sdp, "ice-ufrag"), pwd: line(sdp, "ice-pwd"), fingerprints: [{ hash, setup: "passive", fingerprint }], candidates } }) }
      },
    }
    // Somebody else comes in and speaks. The two sides call his section differently.
    const names = []
    window.arrive = async (id, title) => {
      const context = new AudioContext()
      const tone = context.createOscillator()
      const out = context.createMediaStreamDestination()
      tone.connect(out)
      tone.start()
      const { sender, mid } = server.addTransceiver(out.stream.getAudioTracks()[0], { direction: "sendonly" })
      through(sender.createEncodedStreams(), (data) => {
        const bytes = new Uint8Array(data.byteLength + 2)
        bytes.set(new Uint8Array(data))
        bytes.set([1, 0x80 | 12], data.byteLength)
        return turn(bytes.buffer)
      })
      await server.setLocalDescription()
      const own = server.localDescription.sdp.split(/^m=/m).at(-1)
      const source = /^a=ssrc:(\d+)/m.exec(own)[1]
      state.room.people = [{ id, title, avatar: 0, source: Number(source) | 0, muted: false, me: false }, ...state.room.people]
      state.room.count++
      bump()
      const client = clients.at(-1)
      const until = Date.now() + 8000
      while (!client.localDescription.sdp.includes("a=mid:s" + source)) {
        if (Date.now() > until) throw new Error("the new voice was not accepted")
        await new Promise((f) => setTimeout(f, 20))
      }
      const named = /^a=mid:(\S+)/m.exec(own)[1]
      names.push(["s" + source, named])
      const sdp = names.reduce((text, [theirs, ours]) => text.replaceAll(theirs, ours), client.localDescription.sdp)
      await server.setRemoteDescription({ type: "answer", sdp })
    }
  }, link)
const listen = (p) =>
  p.evaluate(async () => {
    const all = []
    ;(await clients.at(-1).getStats()).forEach((s) => s.type === "inbound-rtp" && all.push([s.packetsReceived, s.totalAudioEnergy, s.concealedSamples]))
    return all
  })

const invite = async (p) => {
  await p.evaluate((link) => ((window.told.follow = { kind: "room", link }), chats[1].push({ ...blank, id: 95, text: link, entities: [{ "@type": "textEntity", offset: 0, length: link.length, type: { "@type": "textEntityTypeUrl" } }] }), bump()), link)
  await p.locator('.bubble[data-mid="95"] a').click()
}

module.exports = {
  async "a room: somebody who takes no calls is invited by a link"(p) {
    await serve(p)
    // Telegram refuses the call only after it was tried.
    await p.evaluate(() => ((window.state.call = { id: 5, user: 1, title: "Анна", avatar: 0, out: true, video: false, state: "ended", reason: "privacy", emojis: [] }), bump()))
    const window_ = p.getByRole("dialog", { name: "Анна", exact: true })
    await window_.getByText("не принимает входящие вызовы").waitFor()
    await p.waitForFunction(() => window.calls.some((c) => c.action?.kind === "clear" && c.kind === "call"))
    await p.evaluate(() => ((window.state.call = null), bump()))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room-refused.png" })
    // Without a connection the window stays and says so, the second try works.
    await p.evaluate(() => (window.barrier = "flood"))
    await window_.getByRole("button", { name: "Создать групповой звонок" }).click()
    await window_.getByRole("alert").waitFor()
    await p.evaluate(() => (window.barrier = ""))
    await window_.getByRole("button", { name: "Создать групповой звонок" }).click()
    await room(p).waitFor()
    await window_.waitFor({ state: "detached" })
    assert.equal(await room(p).getByLabel("Ссылка на звонок").inputValue(), link)
    // Nobody has entered anything yet, and the microphone is not taken.
    assert.equal(await p.evaluate(() => clients.length), 0)
    await p.waitForTimeout(300)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room-link.png" })
    await room(p).getByRole("button", { name: "Отправить: Анна" }).click()
    // The link waits in the field, it is the user who sends it.
    await p.waitForFunction((link) => document.querySelector('textarea[aria-label="Сообщение"]')?.value === link, link)
    assert.equal(await p.evaluate(() => window.calls.some((c) => c.kind === "send")), false)
    // It does not cover the field, and the way in stays at hand.
    assert.ok(await room(p).getByRole("button", { name: "Войти" }).isVisible())
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room-shared.png" })
    // The cursor is in the field, and Esc puts the folded invitation away, not the chat.
    await p.waitForFunction(() => document.activeElement?.matches(".composer textarea"))
    await room(p).getByRole("button", { name: "Развернуть" }).click()
    await room(p).getByRole("button", { name: "Отправить: Анна" }).click()
    await p.waitForFunction(() => document.activeElement?.matches(".composer textarea"))
    await p.keyboard.press("Escape")
    await room(p).waitFor({ state: "detached" })
    assert.equal(await p.locator(".composer textarea").count(), 1)
    assert.deepEqual(await acted(p), [])
  },
  async "a room: sound goes both ways through the cipher"(p) {
    await serve(p)
    await p.evaluate((link) => ((window.told.follow = { kind: "room", link }), chats[1].push({ ...blank, id: 95, text: link, entities: [{ "@type": "textEntity", offset: 0, length: link.length, type: { "@type": "textEntityTypeUrl" } }] }), bump()), link)
    await p.locator('.bubble[data-mid="95"] a').click()
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("1 участник").waitFor()
    const asked = await p.evaluate(() => window.asked.at(-1))
    const sent = JSON.parse(asked.payload)
    assert.equal(asked.link, link)
    assert.equal(sent.ssrc, asked.source)
    assert.ok(sent.ufrag && sent.pwd && sent.fingerprints[0].fingerprint)
    await p.waitForFunction(() => heard.count > 30)
    // Every piece had its level, and none went by the cipher.
    assert.ok(await p.evaluate(() => heard.levels === heard.count && pieces.every((from) => from === "0")))
    await p.evaluate(() => arrive(32, "Пётр"))
    await room(p).getByText("2 участника").waitFor()
    await p.waitForFunction(() => pieces.filter((from) => from === "32").length > 30)
    const [[packets, energy]] = await listen(p)
    assert.ok(packets > 30 && energy > 0.01, packets + " " + energy)
    assert.ok(await room(p).locator('[data-guest="32"]').evaluate((e) => Number(e.style.getPropertyValue("--loud")) > 0.8))
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room.png" })
    // One more, while the first two go on.
    await p.evaluate(() => arrive(33, "Лиза"))
    await room(p).getByText("3 участника").waitFor()
    await p.waitForFunction(() => pieces.filter((from) => from === "33").length > 30)
    // Somebody leaves: the others are still heard.
    await p.evaluate(() => ((state.room.people = state.room.people.filter((x) => x.id !== 32)), state.room.count--, bump()))
    await room(p).getByText("2 участника").waitFor()
    const before = await p.evaluate(() => pieces.filter((from) => from === "33").length)
    await p.waitForFunction((n) => pieces.filter((from) => from === "33").length > n + 20, before)

    await room(p).getByRole("button", { name: "Микрофон" }).click()
    assert.deepEqual((await acted(p)).at(-1), { kind: "mute", on: true, own: true })
    assert.ok(await room(p).locator("[data-me] svg").isVisible())
    await p.evaluate(() => ((state.room.people.at(-1).muted = true), bump()))
    await room(p).getByRole("button", { name: "Включить" }).click()
    await p.waitForFunction(() => calls.at(-1).action?.on === false)
    await p.evaluate(() => ((state.room.people.at(-1).muted = false), bump()))
    assert.deepEqual((await acted(p)).at(-1), { kind: "mute", on: false, own: true })
    await room(p).getByRole("button", { name: "Свернуть" }).click()
    await p.waitForTimeout(300)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room-small.png" })
    await room(p).getByRole("button", { name: "Развернуть" }).click()
    // The one who made it is asked whether it goes on without him.
    await room(p).getByRole("button", { name: "Выйти" }).click()
    const question = p.getByRole("dialog", { name: "Выйти из звонка?" })
    await question.getByRole("button", { name: "Завершить для всех" }).click()
    await room(p).waitFor({ state: "detached" })
    assert.deepEqual((await acted(p)).at(-1), { kind: "leave", whole: true, own: true })
    assert.equal(await p.evaluate(() => clients.at(-1).connectionState), "closed")
  },
  async "a room: it ends by itself, a refusal is told"(p) {
    await serve(p)
    await p.evaluate((link) => ((window.told.follow = { kind: "room", link }), chats[1].push({ ...blank, id: 95, text: link, entities: [{ "@type": "textEntity", offset: 0, length: link.length, type: { "@type": "textEntityTypeUrl" } }] }), bump()), link)
    await p.locator('.bubble[data-mid="95"] a').click()
    await p.evaluate(() => (window.barrier = "invalid"))
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByRole("alert").waitFor()
    // The microphone is given back, the call can be entered again. A refusal without a reason
    // is tried once more in silence, the second one is told.
    await p.evaluate(() => (window.barrier = "rejected"))
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("Telegram не подтвердил действие").waitFor()
    assert.equal(await p.evaluate(() => asked.filter((r) => r.payload).length), 3)
    await p.evaluate(() => { let n = 0; Object.defineProperty(window, "barrier", { get: () => (n++ < 2 ? "rejected" : "") }) })
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("1 участник").waitFor()
    // Telegram asks to enter anew after a long break.
    const were = await p.evaluate(() => clients.length)
    await p.evaluate(() => ((state.room.state = "again"), bump()))
    await p.waitForFunction((n) => clients.length === n + 1 && clients.at(-1).connectionState === "connected", were)
    assert.equal(await p.evaluate((n) => clients[n - 1].connectionState, were), "closed")
    await p.evaluate(() => ((state.room.state = "ended"), bump()))
    await room(p).waitFor({ state: "detached" })
    await p.getByText("Групповой звонок завершён.").waitFor()
    assert.deepEqual((await acted(p)).at(-1), { kind: "clear", own: true })
  },
  async "a room: the panel stays in sight wherever it is moved"(p) {
    await serve(p)
    await invite(p)
    // Escape closes the invitation and not the chat under it.
    await p.keyboard.press("Escape")
    await room(p).waitFor({ state: "detached" })
    await p.locator(".chat-head").waitFor()
    await p.locator('.bubble[data-mid="95"] a').click()
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("1 участник").waitFor()
    const inside = async () => {
      const [r, w] = [await room(p).boundingBox(), p.viewportSize()]
      const out = [r.x, r.y, w.width - r.x - r.width, w.height - r.y - r.height].map(Math.round)
      return Math.min(...out) >= 0 ? true : out.join()
    }
    const drag = async (x, y) => {
      const r = await room(p).locator(".call-text").boundingBox()
      await p.mouse.move(r.x + 8, r.y + 8)
      await p.mouse.down()
      await p.mouse.move(r.x + 8 + x, r.y + 8 + y, { steps: 5 })
      await p.mouse.up()
    }
    await drag(0, -100)
    await room(p).getByRole("button", { name: "Свернуть" }).click()
    await p.waitForTimeout(100)
    assert.equal(await inside(), true)
    await drag(600, 900)
    assert.equal(await inside(), true)
    await room(p).getByRole("button", { name: "Развернуть" }).click()
    await p.waitForTimeout(100)
    assert.equal(await inside(), true)
    await p.setViewportSize({ width: 620, height: 560 })
    await p.waitForTimeout(100)
    assert.equal(await inside(), true)
  },
  async "a room: what comes late does not keep the user in it"(p) {
    await serve(p)
    await invite(p)
    await p.evaluate(() => void (window.late = new Promise((f) => (window.answer = f))))
    await room(p).getByRole("button", { name: "Войти" }).click()
    await p.waitForFunction(() => window.asked.length === 1)
    await room(p).getByRole("button", { name: "Выйти" }).click()
    await room(p).waitFor({ state: "detached" })
    assert.deepEqual(await acted(p), [{ kind: "leave", whole: false, own: true }])
    // The answer to that entry comes when the next one has begun: it shows nothing.
    await p.locator('.bubble[data-mid="95"] a').click()
    await p.evaluate(() => answer())
    await p.waitForFunction(() => state.room)
    await p.waitForTimeout(150)
    await room(p).getByText("Войти может любой").waitFor()
    // An answer that is of no use: the server is told that nobody has come.
    await p.evaluate(() => {
      const real = told.room
      told.room = async (r) => (asked.push(r), { id: 6, payload: "{}" })
      window.fix = () => (told.room = real)
    })
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByRole("alert").waitFor()
    assert.deepEqual((await acted(p)).at(-1), { kind: "leave", whole: false, own: true })
    // Somebody is told about before the answer has come: he is heard all the same.
    await p.evaluate(() => {
      fix()
      window.later = new Promise((f) => (window.answer = f))
      window.before = () => { state.room.people.unshift({ id: 32, title: "Пётр", avatar: 0, source: 77, muted: false, me: false }); state.room.count = 5 }
    })
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("Пётр").waitFor()
    await p.evaluate(() => answer())
    await p.waitForFunction(() => clients.at(-1).localDescription.sdp.includes("a=mid:s77"))
    // The number of Telegram has the user twice, the list has not.
    await room(p).getByText("2 участника").waitFor()
  },
  async "a room: a private call takes its place"(p) {
    await serve(p)
    await invite(p)
    await room(p).getByRole("button", { name: "Войти" }).click()
    await room(p).getByText("1 участник").waitFor()
    await p.evaluate(() => ((state.call = { id: 5, user: 1, title: "Анна", avatar: 0, out: false, video: false, state: "incoming", reason: "", emojis: [] }), bump()))
    const call = p.getByRole("dialog", { name: "Звонок: Анна" })
    await call.getByText("групповой звонок закончится").waitFor()
    await room(p).getByRole("button", { name: "Развернуть" }).waitFor()
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/room-call.png" })
    await call.getByRole("button", { name: "Ответить" }).click()
    await room(p).waitFor({ state: "detached" })
    await p.waitForFunction(() => calls.at(-1).action?.kind === "accept")
    // First out of one, and only then into the other.
    assert.deepEqual(await p.evaluate(() => calls.slice(-2).map((c) => c.kind + " " + c.action.kind)), ["room leave", "call accept"])
    assert.equal(await p.evaluate(() => clients.at(-1).connectionState), "closed")
  },
}
