import { account, invokeFor } from "../ipc"
import { inspect } from "../native"
import { build, parse, type Content, type Part, type Setup } from "./sdp"
import type { State } from "./peer"

// A call of several people. All of them send their sound to one server of Telegram and get
// the sound of the others from it. Every piece of it is encrypted by the program itself, see
// rooms.rs: the server only passes it on.
export type Guest = {
  id: number
  title: string
  avatar: number
  source: number
  muted: boolean
  me: boolean
}
type Candidate = Record<
  | "foundation"
  | "component"
  | "protocol"
  | "priority"
  | "ip"
  | "port"
  | "type"
  | "generation"
  | "rel-addr"
  | "rel-port",
  string | undefined
>
type Answer = {
  transport?: Setup & { candidates?: Candidate[] }
}
type Piece = { data: ArrayBuffer }
type Pipes = {
  createEncodedStreams: () => {
    readable: ReadableStream<Piece>
    writable: WritableStream<Piece>
  }
}
type Listener = {
  state: (state: State) => void
  // How loud somebody is just now, from 0 to 1.
  loud: (id: number, loud: number) => void
}

const SPEECH = 0x80
// The last two bytes of every piece: that a level follows, and the level itself, from 0 for
// the loudest to 127 for silence.
export function wrap(data: ArrayBuffer, level: number) {
  const out = new Uint8Array(data.byteLength + 2)
  out.set(new Uint8Array(data))
  out[data.byteLength] = 1
  out[data.byteLength + 1] = level | (level < 60 ? SPEECH : 0)
  return out
}
export function unwrap(data: ArrayBuffer): [ArrayBuffer, number] {
  const bytes = new Uint8Array(data)
  if (bytes.length < 2) return [data, 0]
  if (!(bytes[bytes.length - 2] & 1)) return [data.slice(0, -1), 0]
  const level = bytes[bytes.length - 1]
  return [data.slice(0, -2), level & SPEECH ? 1 - (level & 127) / 127 : 0]
}
// From nobody: the own sound is encrypted.
const crypt = (
  slot: number,
  attempt: number,
  from: number,
  data: Uint8Array | ArrayBuffer,
) =>
  invokeFor<ArrayBuffer>(slot, "room_piece", data, {
    from: String(from),
    attempt: String(attempt),
  })
// Every entry has a number: what comes late to one of them does not touch the next.
let last = Date.now()

const candidate = (c: Candidate) =>
  [
    "candidate:" + c.foundation,
    c.component,
    c.protocol,
    c.priority,
    c.ip,
    c.port,
    "typ",
    c.type,
    ...(c["rel-addr"]
      ? ["raddr", c["rel-addr"], "rport", c["rel-port"] ?? "0"]
      : []),
    "generation",
    c.generation ?? "0",
  ].join(" ")

export class Crowd {
  readonly attempt = ++last
  private pc: RTCPeerConnection
  private slot = account()
  private work: Promise<unknown> = Promise.resolve()
  private setup?: Setup
  private voice?: Content
  private version = 1
  // The sound of the others by its section.
  private theirs = new Map<
    string,
    { source: string; id: number; live: boolean }
  >()
  private sounds = new Map<string, HTMLAudioElement>()
  private ears?: { context: AudioContext; node: AnalyserNode }
  private closed = false
  // Those who were told about last, maybe before the connection was ready for them.
  private list: Guest[] = []
  private ready = false

  constructor(
    private link: string,
    private listener: Listener,
  ) {
    this.pc = new RTCPeerConnection({
      bundlePolicy: "max-bundle",
      // Every piece passes through the page on its way.
      encodedInsertableStreams: true,
    } as RTCConfiguration)
    this.pc.ontrack = (e) => this.hear(e)
    this.pc.onconnectionstatechange = () => {
      if (this.closed) return
      const state = this.pc.connectionState
      if (state === "connected") listener.state("connected")
      if (state === "disconnected") listener.state("reconnecting")
      if (state === "failed") listener.state("failed")
    }
  }

  async enter(microphone: MediaStreamTrack | null, muted: boolean) {
    const { pc } = this
    const { sender } = pc.addTransceiver(microphone ?? "audio", {
      direction: "sendonly",
    })
    if (microphone) this.listen(microphone)
    this.speak(sender as unknown as Pipes)
    await pc.setLocalDescription()
    const { sections, setup } = parse(pc.localDescription!.sdp)
    this.voice = opus(sections[0].content!)
    const payload = JSON.stringify({
      ufrag: setup.ufrag,
      pwd: setup.pwd,
      fingerprints: [
        { hash: setup.hash, setup: "active", fingerprint: setup.fingerprint },
      ],
      ssrc: Number(this.voice.ssrc) | 0,
      "ssrc-groups": [],
    })
    const answer = await inspect<{
      payload?: string
      refused?: string
      why?: string
    }>({
      kind: "room",
      attempt: this.attempt,
      link: this.link,
      payload,
      source: Number(this.voice.ssrc) | 0,
      muted,
    })
    if (this.closed) return
    if (!answer.payload) {
      console.warn(answer.why)
      throw answer.refused ?? "invalid"
    }
    const { transport } = JSON.parse(answer.payload) as Answer
    if (!transport?.ufrag || !transport.fingerprints?.[0]) throw "invalid"
    this.setup = transport
    await pc.setRemoteDescription({ type: "answer", sdp: this.sdp([]) })
    for (const c of transport.candidates ?? [])
      await pc
        .addIceCandidate({ candidate: candidate(c), sdpMLineIndex: 0 })
        .catch(() => {})
    this.ready = true
    this.people(this.list)
  }
  // Those who are in the call now. A person who comes back has another source.
  people(list: Guest[]) {
    this.list = list
    if (!this.ready) return
    this.queue(async () => {
      const before = new Map(
        [...this.theirs].map(([mid, t]) => [mid, { ...t }]),
      )
      const now = new Map(
        list
          .filter((p) => !p.me && p.source)
          .map((p) => [String(p.source >>> 0), p.id]),
      )
      let changed = false
      for (const t of this.theirs.values())
        if (t.live !== now.has(t.source)) {
          t.live = !t.live
          changed = true
        }
      const fresh: string[] = []
      for (const [source, id] of now) {
        const mid = "s" + source
        if (this.theirs.has(mid)) continue
        this.theirs.set(mid, { source, id, live: true })
        fresh.push(mid)
      }
      if (!changed && !fresh.length) return
      try {
        await this.pc.setRemoteDescription({
          type: "offer",
          sdp: this.sdp(fresh),
        })
        await this.pc.setLocalDescription()
      } catch (e) {
        // They are still not heard, and the next news about them tries again.
        this.theirs = before
        if (this.pc.signalingState === "have-remote-offer")
          await this.pc.setRemoteDescription({ type: "rollback" })
        throw e
      }
    })
  }
  close() {
    this.closed = true
    this.pc.close()
    void this.ears?.context.close()
    for (const sound of this.sounds.values()) sound.srcObject = null
    this.sounds.clear()
  }

  // Steps never overlap, so each of them sees a settled connection.
  private queue(step: () => Promise<unknown>) {
    this.work = this.work
      .then(() => (this.closed ? undefined : step()))
      .catch((e) => console.warn("Room step", String(e)))
  }
  private sdp(fresh: string[]) {
    const known = parse(this.pc.localDescription!.sdp).sections
    const theirs = (mid: string): Part => {
      const t = this.theirs.get(mid)!
      return {
        mid,
        kind: "audio",
        content: { ...this.voice!, ssrc: t.source },
        direction: t.live ? "sendonly" : "inactive",
      }
    }
    const parts = known.map((s): Part =>
      this.theirs.has(s.mid)
        ? theirs(s.mid)
        : {
            mid: s.mid,
            kind: "audio",
            content: this.voice,
            direction: "recvonly",
          },
    )
    // The server has an address of its own and never looks for a way itself.
    return build(
      [...parts, ...fresh.map(theirs)],
      this.setup!,
      "passive",
      this.version++,
    ).replace("a=extmap-allow-mixed", "a=ice-lite\r\na=extmap-allow-mixed")
  }
  private listen(track: MediaStreamTrack) {
    const context = new AudioContext()
    const node = context.createAnalyser()
    node.fftSize = 512
    context.createMediaStreamSource(new MediaStream([track])).connect(node)
    this.ears = { context, node }
  }
  private level() {
    if (!this.ears) return 127
    const wave = new Float32Array(this.ears.node.fftSize)
    this.ears.node.getFloatTimeDomainData(wave)
    const power = wave.reduce((sum, x) => sum + x * x, 0) / wave.length
    return Math.round(
      Math.min(127, Math.max(0, -10 * Math.log10(power + 1e-13))),
    )
  }
  private speak(sender: Pipes) {
    const { readable, writable } = sender.createEncodedStreams()
    this.pass(readable, writable, async (piece) => {
      const level = this.level()
      this.listener.loud(0, level < 60 ? 1 - level / 127 : 0)
      return crypt(this.slot, this.attempt, 0, wrap(piece.data, level))
    })
  }
  private hear({ transceiver, track }: RTCTrackEvent) {
    const mid = transceiver.mid!
    const { readable, writable } = (
      transceiver.receiver as unknown as Pipes
    ).createEncodedStreams()
    this.pass(readable, writable, async (piece) => {
      const { id } = this.theirs.get(mid)!
      const [data, loud] = unwrap(
        await crypt(this.slot, this.attempt, id, piece.data),
      )
      this.listener.loud(id, loud)
      return data
    })
    const sound = new Audio()
    sound.srcObject = new MediaStream([track])
    void sound.play().catch(() => {})
    this.sounds.set(mid, sound)
  }
  private pass(
    readable: ReadableStream<Piece>,
    writable: WritableStream<Piece>,
    turn: (piece: Piece) => Promise<ArrayBuffer>,
  ) {
    const change = new TransformStream<Piece, Piece>({
      transform: async (piece, out) => {
        // What could not be encrypted never leaves the computer.
        const data = await turn(piece).catch(() => undefined)
        if (!data?.byteLength || this.closed) return
        piece.data = data
        out.enqueue(piece)
      },
    })
    readable
      .pipeThrough(change)
      .pipeTo(writable)
      .catch(() => {})
  }
}
// The server knows only this way to pack sound, under the number that Chromium gives it.
const opus = (c: Content): Content => ({
  ...c,
  ssrcGroups: undefined,
  payloadTypes: c.payloadTypes!.filter((p) => p.name.toLowerCase() === "opus"),
})
