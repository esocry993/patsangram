import { build, parse, type Content, type Part, type Setup } from "./sdp"

// The conversation of two programs about their channels, protocol 13.0.0 of tgcalls.
// Every side offers the streams it sends; the other answers with what it can receive.
export type Message = { "@type": string; [key: string]: unknown }
export type Remote = { muted: boolean; video: boolean; lowBattery: boolean }
export type State = "connecting" | "connected" | "reconnecting" | "failed"
type Options = {
  outgoing: boolean
  servers: RTCIceServer[]
  // Without permission for a direct connection everything goes through the relays.
  direct: boolean
  send: (message: Message) => void
  state: (state: State) => void
  remote: (remote: Remote) => void
  audio: (stream: MediaStream) => void
  video: (stream: MediaStream | null) => void
}
type Offer = { exchangeId: string; contents: Content[] }

export class Peer {
  readonly pc: RTCPeerConnection
  private work: Promise<unknown> = Promise.resolve()
  private channel?: RTCDataChannel
  private setup?: Setup
  private sentSetup = ""
  // Our offer that has not been answered.
  private asked = ""
  private changed = false
  // Streams of the other side by their section, and what it accepted of ours by ssrc.
  private theirs = new Map<string, { content: Content; live: boolean }>()
  private accepted = new Map<string, Content>()
  private waiting: Offer[] = []
  private candidates: string[] = []
  private version = 1
  private offered = false
  private camera?: RTCRtpTransceiver
  private media = { muted: false, video: false }
  private lost = 0
  private closed = false
  private timers: ReturnType<typeof setTimeout>[] = []
  connected = false

  constructor(private options: Options) {
    const pc = new RTCPeerConnection({
      iceServers: options.servers,
      iceTransportPolicy: options.direct ? "all" : "relay",
      bundlePolicy: "max-bundle",
    })
    this.pc = pc
    pc.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate)
        options.send({
          "@type": "Candidates",
          candidates: [{ sdpString: candidate.candidate }],
        })
    }
    pc.oniceconnectionstatechange = () => this.watch()
    pc.onconnectionstatechange = () => this.watch()
    pc.ontrack = ({ track }) => {
      const stream = new MediaStream([track])
      if (track.kind === "audio") options.audio(stream)
      else options.video(stream)
    }
    pc.ondatachannel = ({ channel }) => this.attach(channel)
    if (options.outgoing) this.attach(pc.createDataChannel("data"))
  }

  start(microphone: MediaStreamTrack | null, camera: MediaStreamTrack | null) {
    const { pc } = this
    pc.addTransceiver(microphone ?? "audio", { direction: "sendonly" })
    if (camera) {
      this.camera = pc.addTransceiver(camera, { direction: "sendonly" })
      this.media.video = true
    }
    // The callee makes its first offer only after it has answered the caller's.
    if (this.options.outgoing) this.negotiate()
    this.timers.push(
      setTimeout(() => {
        if (!this.connected) this.fail()
      }, 40_000),
    )
  }
  mute(muted: boolean) {
    this.media.muted = muted
    this.tell()
  }
  async show(camera: MediaStreamTrack | null) {
    this.media.video = !!camera
    if (this.camera) {
      await this.camera.sender.replaceTrack(camera)
      const direction = camera ? "sendonly" : "inactive"
      if (this.camera.direction !== direction) {
        this.camera.direction = direction
        this.negotiate()
      }
    } else if (camera) {
      this.camera = this.pc.addTransceiver(camera, { direction: "sendonly" })
      this.negotiate()
    }
    this.tell()
  }
  close() {
    this.closed = true
    this.timers.forEach(clearTimeout)
    this.channel?.close()
    this.pc.close()
  }

  receive(message: Record<string, unknown>) {
    switch (message["@type"]) {
      case "InitialSetup": {
        const next = message as unknown as Setup
        if (!next.ufrag || !next.pwd || !next.fingerprints?.[0]) return
        const again = this.setup && this.setup.ufrag !== next.ufrag
        this.setup = next
        this.queue(async () => {
          await this.answerAll()
          // A new password without an offer: the other side restarts the connection.
          if (again && this.setup === next && !this.waiting.length)
            await this.refresh(next)
        })
        break
      }
      case "NegotiateChannels": {
        const contents = Array.isArray(message.contents)
          ? (message.contents as Content[])
          : []
        this.waiting.push({
          exchangeId: String(message.exchangeId),
          contents: contents
            .filter((c) => (c.type === "audio" || c.type === "video") && c.ssrc)
            .map((c) => ({ ...c, ssrc: String(c.ssrc) })),
        })
        this.queue(() => this.answerAll())
        break
      }
      case "Candidates":
        for (const c of (message.candidates as { sdpString?: string }[]) ?? [])
          if (c.sdpString && this.candidates.length < 200)
            this.candidates.push(c.sdpString)
        this.queue(() => this.addCandidates())
        break
      case "MediaState":
        this.options.remote({
          muted: message.muted === true,
          video:
            message.videoState === "active" ||
            message.screencastState === "active",
          lowBattery: message.lowBattery === true,
        })
    }
  }

  // Steps never overlap, so each of them sees a settled connection.
  private queue(step: () => Promise<unknown>) {
    this.work = this.work
      .then(() => (this.closed ? undefined : step()))
      .catch((e) => console.warn("Call step", String(e)))
  }
  private negotiate() {
    this.changed = true
    this.queue(() => this.offer())
  }
  private async offer() {
    const { pc } = this
    if (!this.changed || this.asked || pc.signalingState !== "stable") return
    if (!this.options.outgoing && !this.offered) return
    this.changed = false
    await pc.setLocalDescription()
    this.greet()
    this.asked = String(crypto.getRandomValues(new Uint32Array(1))[0] || 1)
    const contents = parse(pc.localDescription!.sdp)
      .sections.filter(
        (s) =>
          s.direction === "sendonly" &&
          !s.rejected &&
          s.content?.ssrc &&
          !this.theirs.has(s.mid),
      )
      .map((s) => tidy(s.content!))
    this.options.send({
      "@type": "NegotiateChannels",
      exchangeId: this.asked,
      contents,
    })
  }
  // The address of our transport goes first and again whenever it changes.
  private greet() {
    const { setup } = parse(this.pc.localDescription!.sdp)
    const mark = [setup.ufrag, setup.pwd, setup.fingerprint].join()
    if (mark === this.sentSetup) return
    this.sentSetup = mark
    this.options.send({
      "@type": "InitialSetup",
      ufrag: setup.ufrag,
      pwd: setup.pwd,
      renomination: false,
      fingerprints: [
        {
          hash: setup.hash,
          setup: this.options.outgoing ? "actpass" : "passive",
          fingerprint: setup.fingerprint,
        },
      ],
    })
  }
  // The caller is always the client of the encrypted transport.
  private get role() {
    return this.options.outgoing ? "passive" : "active"
  }

  private async answerAll() {
    while (this.setup && this.waiting.length && !this.closed) {
      const next = this.waiting.shift()!
      if (next.exchangeId === this.asked) await this.applyAnswer(next)
      else await this.applyOffer(next)
    }
    await this.offer()
  }
  private async applyAnswer({ contents }: Offer) {
    const { pc } = this
    this.asked = ""
    if (pc.signalingState !== "have-local-offer") return
    for (const c of contents) this.accepted.set(c.ssrc, tidy(c))
    const agreed = new Set(contents.map((c) => c.ssrc))
    const parts = parse(pc.localDescription!.sdp).sections.map((s): Part => {
      const part = this.mirror(s)
      // What the other side has not named, it will not receive.
      if (part.direction === "recvonly" && !agreed.has(s.content!.ssrc))
        part.direction = "inactive"
      return part
    })
    await pc.setRemoteDescription({
      type: "answer",
      sdp: build(parts, this.setup!, this.role, this.version++),
    })
    await this.addCandidates()
  }
  private async applyOffer(offer: Offer) {
    const { pc } = this
    if (this.asked) {
      // Both have offered at once: the caller's offer wins, the callee repeats its own later.
      if (this.options.outgoing) return
      this.asked = ""
      this.changed = true
      await pc.setLocalDescription({ type: "rollback" })
    }
    for (const t of this.theirs.values()) t.live = false
    for (const c of offer.contents)
      this.theirs.set("r" + c.ssrc, { content: tidy(c), live: true })
    await this.accept()
    const answer = parse(pc.localDescription!.sdp).sections.flatMap((s) => {
      const their = this.theirs.get(s.mid)
      if (!their?.live || s.rejected || !s.content?.payloadTypes?.length)
        return []
      return [
        {
          ...tidy(s.content),
          ssrc: their.content.ssrc,
          ssrcGroups: their.content.ssrcGroups ?? [],
        },
      ]
    })
    this.greet()
    this.options.send({
      "@type": "NegotiateChannels",
      exchangeId: offer.exchangeId,
      contents: answer,
    })
    if (
      ![...this.theirs.values()].some(
        (t) => t.live && t.content.type === "video",
      )
    )
      this.options.video(null)
    if (!this.offered) {
      this.offered = true
      if (!this.options.outgoing) this.changed = true
    }
  }
  // Describes the other side to the browser and lets it answer.
  private async accept() {
    const { pc } = this
    const known = pc.localDescription
      ? parse(pc.localDescription.sdp).sections
      : []
    const parts = known.map((s) => this.mirror(s))
    for (const [mid, { content, live }] of this.theirs)
      if (!known.some((s) => s.mid === mid))
        parts.push({
          mid,
          kind: content.type,
          content,
          direction: live ? "sendonly" : "inactive",
        })
    if (!parts.some((p) => p.kind === "application"))
      parts.push({ mid: "data", kind: "application", direction: "sendrecv" })
    await pc.setRemoteDescription({
      type: "offer",
      sdp: build(parts, this.setup!, this.role, this.version++),
    })
    await pc.setLocalDescription()
    await this.addCandidates()
  }
  private async refresh(setup: Setup) {
    if (this.pc.signalingState !== "stable" || !this.pc.remoteDescription)
      return
    if (this.pc.remoteDescription.sdp.includes("a=ice-ufrag:" + setup.ufrag))
      return
    await this.accept()
    this.greet()
  }
  private mirror(s: ReturnType<typeof parse>["sections"][number]): Part {
    if (s.rejected)
      return {
        mid: s.mid,
        kind: s.kind,
        direction: "inactive",
        rejected: true,
        format: s.lines[0],
      }
    if (s.kind === "application")
      return { mid: s.mid, kind: s.kind, direction: "sendrecv" }
    const their = this.theirs.get(s.mid)
    if (their)
      return {
        mid: s.mid,
        kind: s.kind,
        content: their.content,
        direction: their.live ? "sendonly" : "inactive",
      }
    const ours = tidy(s.content!)
    return {
      mid: s.mid,
      kind: s.kind,
      content: this.accepted.get(ours.ssrc) ?? ours,
      direction: s.direction === "sendonly" ? "recvonly" : "inactive",
    }
  }
  private async addCandidates() {
    if (!this.pc.remoteDescription) return
    for (const candidate of this.candidates.splice(0))
      await this.pc
        .addIceCandidate({ candidate, sdpMLineIndex: 0 })
        .catch(() => {})
  }

  private attach(channel: RTCDataChannel) {
    this.channel = channel
    channel.onopen = () => this.tell()
    channel.onmessage = async ({ data }) => {
      try {
        const text =
          typeof data === "string" ? data : await new Response(data).text()
        this.receive(JSON.parse(text))
      } catch {}
    }
    if (channel.readyState === "open") this.tell()
  }
  private tell() {
    if (this.channel?.readyState !== "open") return
    this.channel.send(
      JSON.stringify({
        "@type": "MediaState",
        muted: this.media.muted,
        lowBattery: false,
        videoState: this.media.video ? "active" : "inactive",
        videoRotation: 0,
        screencastState: "inactive",
      }),
    )
  }
  private watch() {
    const { iceConnectionState: ice, connectionState: all } = this.pc
    if (this.closed) return
    if (all === "connected") {
      this.connected = true
      this.lost = 0
      this.options.state("connected")
    } else if (ice === "disconnected" || ice === "failed" || all === "failed") {
      if (!this.connected && ice !== "failed" && all !== "failed") return
      this.options.state(this.connected ? "reconnecting" : "connecting")
      if (this.lost) return
      this.lost = Date.now()
      this.timers.push(
        setTimeout(() => {
          if (!this.lost) return
          // The caller looks for another way, the callee follows it.
          if (this.options.outgoing) {
            this.pc.restartIce()
            this.negotiate()
          }
        }, 1500),
        setTimeout(() => this.lost && this.fail(), 30_000),
      )
    }
  }
  private fail() {
    if (!this.closed) this.options.state("failed")
  }
}

function tidy(c: Content): Content {
  return {
    ...c,
    ssrcGroups: c.ssrcGroups?.length ? c.ssrcGroups : undefined,
    rtpExtensions: (c.rtpExtensions ?? []).filter(
      (e) => !/sdes:(mid|rtp-stream-id|repaired-rtp-stream-id)$/.test(e.uri),
    ),
  }
}
