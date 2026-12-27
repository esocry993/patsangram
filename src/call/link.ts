import { invoke } from "@tauri-apps/api/core"
import { command } from "../inbox"
import { inspect } from "../native"
import { Cipher } from "./cipher"
import { Peer, type Message, type Remote, type State } from "./peer"
import { Sctp } from "./sctp"

type Server = {
  ip_address: string
  ipv6_address: string
  port: number
  type: {
    "@type": string
    username?: string
    password?: string
    supports_turn?: boolean
    supports_stun?: boolean
  }
}
type Line = { key: string; p2p: boolean; servers: Server[]; custom: string }
type Listener = {
  state: (state: State) => void
  remote: (remote: Remote) => void
  audio: (stream: MediaStream) => void
  video: (stream: MediaStream | null) => void
}

const decode = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data))

export function iceServers(servers: Server[]) {
  const list: RTCIceServer[] = []
  for (const s of servers) {
    if (s.type["@type"] !== "callServerTypeWebrtc") continue
    const hosts = [
      s.ip_address,
      s.ipv6_address && `[${s.ipv6_address}]`,
    ].filter(Boolean)
    for (const host of hosts) {
      const at = `${host}:${s.port}`
      if (s.type.supports_stun) list.push({ urls: "stun:" + at })
      if (s.type.supports_turn && s.type.username && s.type.password)
        list.push({
          urls: "turn:" + at,
          username: s.type.username,
          credential: s.type.password,
        })
    }
  }
  return list
}

// Packets may come before the call is ready, so they are collected from the start.
const inbox = new Map<number, string[]>()
const readers = new Map<number, (data: string) => void>()
let listening = false
export function listen() {
  if (listening) return
  listening = true
  void (async () => {
    for (;;) {
      const packets = await invoke<[number, string][]>("signals")
      for (const [call, data] of packets) {
        const reader = readers.get(call)
        if (reader) reader(data)
        else inbox.set(call, [...(inbox.get(call) ?? []), data].slice(-300))
      }
    }
  })().catch(() => {
    listening = false
  })
}

// One call: from the encrypted packets of Telegram to sound and picture.
export class Link {
  private peer?: Peer
  private sctp?: Sctp
  private sending: Promise<unknown> = Promise.resolve()
  private opening: Promise<unknown> = Promise.resolve()
  private sealing: Promise<unknown> = Promise.resolve()
  constructor(
    private call: number,
    private outgoing: boolean,
    private listener: Listener,
  ) {}
  async start(
    microphone: MediaStreamTrack | null,
    camera: MediaStreamTrack | null,
  ) {
    const line = await inspect<Line>({ kind: "line", call: this.call })
    const cipher = new Cipher(decode(line.key), this.outgoing)
    const sctp = new Sctp({
      caller: this.outgoing,
      send: (packet) => {
        const data = encode(packet)
        this.sending = this.sending
          .then(() =>
            command({
              kind: "call",
              action: { kind: "signal", call: this.call, data },
            }),
          )
          .catch(() => {})
      },
      receive: (packet) => {
        this.opening = this.opening
          .then(async () => {
            const message = await cipher.open(packet)
            if (message) this.peer?.receive(message)
          })
          .catch(() => {})
      },
    })
    this.sctp = sctp
    this.peer = new Peer({
      ...this.listener,
      outgoing: this.outgoing,
      servers: iceServers(line.servers),
      direct: line.p2p,
      send: (message: Message) => {
        // Sealing takes a moment, the order of the messages has to survive it.
        this.sealing = this.sealing
          .then(async () => sctp.send(await cipher.seal(message)))
          .catch(() => {})
      },
    })
    readers.set(this.call, (data) => sctp.receive(decode(data)))
    const early = inbox.get(this.call) ?? []
    inbox.delete(this.call)
    early.forEach((data) => sctp.receive(decode(data)))
    this.peer.start(microphone, camera)
  }
  mute(muted: boolean) {
    this.peer?.mute(muted)
  }
  async show(camera: MediaStreamTrack | null) {
    await this.peer?.show(camera)
  }
  close() {
    readers.delete(this.call)
    inbox.delete(this.call)
    this.sctp?.close()
    this.peer?.close()
  }
}
