import assert from "node:assert/strict"
import { test } from "node:test"
import { Cipher } from "../src/call/cipher.ts"
import { crc32c, Sctp } from "../src/call/sctp.ts"
import { build, parse } from "../src/call/sdp.ts"
import { mp4 } from "../src/mp4.ts"

const key = Uint8Array.from({ length: 256 }, (_, i) => (i * 73 + 11) & 255)

test("signaling is read only by the other side and only once", async () => {
  const [caller, callee] = [new Cipher(key, true), new Cipher(key, false)]
  const message = { "@type": "Candidates", candidates: [{ sdpString: "Привет" }] }
  const packet = await caller.seal(message)
  assert.deepEqual(await callee.open(packet), message)
  assert.equal(await callee.open(packet), undefined)
  // The sender's own packets and damaged ones are not accepted.
  assert.equal(await caller.open(await caller.seal(message)), undefined)
  const broken = await caller.seal(message)
  broken[30] ^= 1
  assert.equal(await callee.open(broken), undefined)
})

test("messages survive losses and keep their order", async () => {
  assert.equal(crc32c(new TextEncoder().encode("123456789")), 0xe3069283)
  let n = 0
  const got = { a: [], b: [] }
  const sides = {}
  // Every fourth packet is lost, the rest are mixed up.
  const net = (to) => (packet) => {
    if (++n % 4 === 0) return
    setTimeout(() => sides[to].receive(packet), (n * 7) % 23)
  }
  sides.a = new Sctp({ caller: true, send: net("b"), receive: (m) => got.a.push(m) })
  sides.b = new Sctp({ caller: false, send: net("a"), receive: (m) => got.b.push(m) })
  const sent = Array.from({ length: 12 }, (_, i) => new Uint8Array(i * 700 + 1).fill(i))
  for (const m of sent) {
    sides.a.send(m)
    sides.b.send(m)
  }
  const end = Date.now() + 20000
  while ((got.a.length < 12 || got.b.length < 12) && Date.now() < end) await new Promise((f) => setTimeout(f, 50))
  sides.a.close()
  sides.b.close()
  assert.deepEqual(got.b, sent)
  assert.deepEqual(got.a, sent)
})

test("channels go from JSON to SDP and back", () => {
  const content = {
    type: "video",
    ssrc: "111",
    ssrcGroups: [{ semantics: "FID", ssrcs: ["111", "222"] }],
    payloadTypes: [
      { id: 96, name: "VP8", clockrate: 90000, channels: 0, parameters: {}, feedbackTypes: [{ type: "nack", subtype: "pli" }] },
      { id: 97, name: "rtx", clockrate: 90000, channels: 0, parameters: { apt: "96" }, feedbackTypes: [] },
    ],
    rtpExtensions: [{ id: 2, uri: "http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time" }],
  }
  const setup = { ufrag: "u", pwd: "p\r\na=evil", fingerprints: [{ hash: "sha-256", setup: "active", fingerprint: "AA:BB" }] }
  const sdp = build(
    [
      { mid: "r111", kind: "video", content, direction: "sendonly" },
      { mid: "data", kind: "application", direction: "sendrecv" },
    ],
    setup,
    "active",
    1,
  )
  // Nothing from the network may add a line of its own.
  assert.equal(sdp.split("\r\n").includes("a=evil"), false)
  const back = parse(sdp)
  assert.deepEqual(back.sections.map((s) => [s.mid, s.direction, s.rejected]), [["r111", "sendonly", false], ["data", "sendrecv", false]])
  assert.deepEqual(back.sections[0].content, content)
  assert.equal(back.setup.fingerprint, "AA:BB")
})

test("a recorded video is a complete MP4", () => {
  const frame = (time, key = false) => ({ data: new Uint8Array([1, 2, 3]), time, key })
  const file = mp4(
    { config: new Uint8Array([1, 66, 0, 30]), frames: [frame(0, true), frame(3000), frame(6000)], scale: 90000, last: 3000, width: 384, height: 384 },
    { config: new Uint8Array([17, 144]), frames: [frame(0, true), frame(1024, true)], scale: 48000, last: 1024, codec: "aac", rate: 48000, channels: 1 },
  )
  const view = new DataView(file.buffer)
  const boxes = []
  for (let at = 0; at < file.length; at += view.getUint32(at)) boxes.push(String.fromCharCode(...file.slice(at + 4, at + 8)))
  assert.deepEqual(boxes, ["ftyp", "moov", "mdat"])
  // Both tracks point into the media: three pictures, then the sound.
  const text = Buffer.from(file).toString("latin1")
  const start = text.indexOf("mdat") + 4
  const offsets = [...text.matchAll(/stco/g)].map((m) => view.getUint32(m.index + 12))
  assert.deepEqual(offsets, [start, start + 9])
})
