// A small SCTP association (RFC 9260) over the signaling of a call. The other clients
// expect it there: it restores the order and repeats what was lost. One ordered stream,
// no congestion control beyond a fixed window: these are a few kilobytes per call.
type Bytes = Uint8Array<ArrayBuffer>
const PORT = 5000
const BINARY = 53
const PIECE = 1100
const WINDOW = 24
const Kind = {
  Data: 0,
  Init: 1,
  InitAck: 2,
  Sack: 3,
  Heartbeat: 4,
  HeartbeatAck: 5,
  Abort: 6,
  CookieEcho: 10,
  CookieAck: 11,
  Forward: 192,
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0x82f63b78 : n >>> 1
  return n >>> 0
})
export function crc32c(data: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of data) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}
// Numbers of pieces wrap around 32 bits.
const after = (a: number, b: number) => ((a - b) | 0) > 0
const next = (n: number, by = 1) => (n + by) >>> 0
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1

type Piece = {
  tsn: number
  flags: number
  order: number
  data: Bytes
  sent: number
}
type Options = {
  // The caller opens the association, the other side answers.
  caller: boolean
  send: (packet: Bytes) => void
  receive: (message: Bytes) => void
}
export class Sctp {
  private tag = random()
  private peer = 0
  private open_ = false
  private cookie = crypto.getRandomValues(new Uint8Array(32))
  // What is being repeated until the association is up.
  private greeting?: () => void
  private greeted = 0
  private tsn = random()
  private order = 0
  private queue: Piece[] = []
  private flight: Piece[] = []
  private wait = 1000
  private received = 0
  private early = new Map<number, { flags: number; data: Bytes }>()
  private parts: Bytes[] = []
  private timer: ReturnType<typeof setInterval>
  private options: Options
  constructor(options: Options) {
    this.options = options
    this.timer = setInterval(() => this.tick(), 250)
    if (options.caller) this.greet(() => this.init(Kind.Init, 0))
  }
  get up() {
    return this.open_
  }
  close() {
    clearInterval(this.timer)
  }
  send(message: Bytes) {
    const order = this.order++ & 0xffff
    for (let at = 0; at === 0 || at < message.length; at += PIECE) {
      const flags = (at === 0 ? 2 : 0) | (at + PIECE >= message.length ? 1 : 0)
      const data = message.slice(at, at + PIECE)
      this.queue.push({ tsn: this.tsn, flags, order, data, sent: 0 })
      this.tsn = next(this.tsn)
    }
    this.flush()
  }
  receive(packet: Bytes) {
    if (packet.length < 16) return
    const view = new DataView(packet.buffer, packet.byteOffset, packet.length)
    const tag = view.getUint32(4)
    const sum = view.getUint32(8, true)
    const clean = packet.slice()
    clean.fill(0, 8, 12)
    if (crc32c(clean) !== sum) return
    let fresh = false
    for (let at = 12; at + 4 <= packet.length;) {
      const kind = view.getUint8(at)
      const flags = view.getUint8(at + 1)
      const length = view.getUint16(at + 2)
      if (length < 4 || at + length > packet.length) break
      const body = packet.slice(at + 4, at + length)
      at += (length + 3) & ~3
      if (kind === Kind.Init ? tag !== 0 : tag !== this.tag) continue
      fresh = this.chunk(kind, flags, body) || fresh
    }
    if (fresh) this.acknowledge()
  }
  private chunk(kind: number, flags: number, body: Bytes): boolean {
    const view = new DataView(body.buffer)
    switch (kind) {
      case Kind.Init: {
        if (body.length < 16) break
        const peer = view.getUint32(0)
        if (this.open_ && peer === this.peer) break
        // The other program has started again: everything unsent goes to the new association.
        if (this.open_) this.restart()
        this.meet(peer, view.getUint32(12))
        this.init(Kind.InitAck, this.peer)
        break
      }
      case Kind.InitAck: {
        if (body.length < 16 || this.open_ || !this.options.caller) break
        this.meet(view.getUint32(0), view.getUint32(12))
        let cookie: Bytes | undefined
        for (let at = 16; at + 4 <= body.length;) {
          const length = view.getUint16(at + 2)
          if (length < 4) break
          if (view.getUint16(at) === 7) cookie = body.slice(at + 4, at + length)
          at += (length + 3) & ~3
        }
        if (cookie) this.greet(() => this.emit([[Kind.CookieEcho, 0, cookie]]))
        break
      }
      case Kind.CookieEcho:
        if (!this.peer || !this.cookie.every((v, i) => v === body[i])) break
        this.emit([[Kind.CookieAck, 0, new Uint8Array()]])
        this.ready()
        break
      case Kind.CookieAck:
        if (this.peer) this.ready()
        break
      case Kind.Data: {
        if (!this.peer || body.length < 12) break
        const tsn = view.getUint32(0)
        if (after(tsn, this.received) && this.early.size < 512)
          this.early.set(tsn, { flags, data: body.slice(12) })
        this.deliver()
        return true
      }
      case Kind.Sack:
        this.confirmed(view, body.length)
        break
      case Kind.Forward:
        if (body.length >= 4 && after(view.getUint32(0), this.received)) {
          this.received = view.getUint32(0)
          this.parts = []
          this.deliver()
        }
        return true
      case Kind.Heartbeat:
        if (this.peer) this.emit([[Kind.HeartbeatAck, 0, body]])
        break
      case Kind.Abort:
        this.restart()
        break
    }
    return false
  }
  private meet(tag: number, tsn: number) {
    this.peer = tag
    this.received = next(tsn, -1)
    this.early.clear()
    this.parts = []
  }
  private restart() {
    this.open_ = false
    this.peer = 0
    this.tag = random()
    this.queue = this.flight.concat(this.queue)
    this.flight = []
    // The numbers have to be consecutive from the one named in the greeting.
    this.queue.forEach((p, i) => {
      p.tsn = next(this.tsn, i)
      p.sent = 0
    })
    this.tsn = next(this.tsn, this.queue.length)
    if (this.options.caller) this.greet(() => this.init(Kind.Init, 0))
  }
  private ready() {
    if (!this.open_) {
      this.open_ = true
      this.greeting = undefined
    }
    this.flush()
  }
  private greet(greeting: () => void) {
    this.greeting = greeting
    this.greeted = Date.now()
    greeting()
  }
  private init(kind: number, tag: number) {
    const answer = kind === Kind.InitAck
    const body = new Uint8Array(16 + (answer ? 4 + this.cookie.length : 0))
    const view = new DataView(body.buffer)
    const first = this.flight[0] ?? this.queue[0]
    view.setUint32(0, this.tag)
    view.setUint32(4, 1 << 20)
    view.setUint16(8, 1024)
    view.setUint16(10, 1024)
    view.setUint32(12, first ? first.tsn : this.tsn)
    if (answer) {
      view.setUint16(16, 7)
      view.setUint16(18, 4 + this.cookie.length)
      body.set(this.cookie, 20)
    }
    this.emit([[kind, 0, body]], tag)
  }
  private deliver() {
    for (;;) {
      const tsn = next(this.received)
      const piece = this.early.get(tsn)
      if (!piece) return
      this.early.delete(tsn)
      this.received = tsn
      if (piece.flags & 2) this.parts = []
      this.parts.push(piece.data)
      if (piece.flags & 1) {
        const whole = new Uint8Array(
          this.parts.reduce((n, p) => n + p.length, 0),
        )
        let at = 0
        for (const p of this.parts) {
          whole.set(p, at)
          at += p.length
        }
        this.parts = []
        this.options.receive(whole)
      }
    }
  }
  private acknowledge() {
    // Pieces that came ahead are listed, so that only the missing one is repeated.
    const gaps: [number, number][] = []
    const ahead = [...this.early.keys()]
      .map((t) => (t - this.received) >>> 0)
      .sort((a, b) => a - b)
    for (const n of ahead) {
      const last = gaps.at(-1)
      if (last && last[1] + 1 === n) last[1] = n
      else gaps.push([n, n])
    }
    const body = new Uint8Array(12 + gaps.length * 4)
    const view = new DataView(body.buffer)
    view.setUint32(0, this.received)
    view.setUint32(4, 1 << 20)
    view.setUint16(8, gaps.length)
    gaps.forEach(([a, b], i) => {
      view.setUint16(12 + i * 4, a)
      view.setUint16(14 + i * 4, b)
    })
    this.emit([[Kind.Sack, 0, body]])
  }
  private confirmed(view: DataView, length: number) {
    if (length < 12) return
    const base = view.getUint32(0)
    const count = Math.min(view.getUint16(8), (length - 12) >> 2)
    const gaps = Array.from({ length: count }, (_, i) => [
      view.getUint16(12 + i * 4),
      view.getUint16(14 + i * 4),
    ])
    const before = this.flight.length
    this.flight = this.flight.filter((p) => {
      const n = (p.tsn - base) | 0
      return n > 0 && !gaps.some(([a, b]) => n >= a && n <= b)
    })
    if (this.flight.length < before) this.wait = 1000
    this.flush()
  }
  private flush() {
    if (!this.open_) return
    const fresh = this.queue.splice(0, Math.max(0, WINDOW - this.flight.length))
    this.flight.push(...fresh)
    fresh.forEach((p) => this.transmit(p))
  }
  private transmit(p: Piece) {
    p.sent = Date.now()
    const body = new Uint8Array(12 + p.data.length)
    const view = new DataView(body.buffer)
    view.setUint32(0, p.tsn)
    view.setUint16(6, p.order)
    view.setUint32(8, BINARY)
    body.set(p.data, 12)
    this.emit([[Kind.Data, p.flags, body]])
  }
  private tick() {
    const now = Date.now()
    if (this.greeting && now - this.greeted >= 1000) this.greet(this.greeting)
    if (!this.open_ || !this.flight.length) return
    if (now - Math.min(...this.flight.map((p) => p.sent)) < this.wait) return
    this.wait = Math.min(3000, this.wait * 1.5)
    this.flight.slice(0, 8).forEach((p) => this.transmit(p))
  }
  private emit(chunks: [number, number, Uint8Array][], tag = this.peer) {
    const size = chunks.reduce((n, [, , b]) => n + ((b.length + 7) & ~3), 12)
    const packet = new Uint8Array(size)
    const view = new DataView(packet.buffer)
    view.setUint16(0, PORT)
    view.setUint16(2, PORT)
    view.setUint32(4, tag)
    let at = 12
    for (const [kind, flags, body] of chunks) {
      view.setUint8(at, kind)
      view.setUint8(at + 1, flags)
      view.setUint16(at + 2, body.length + 4)
      packet.set(body, at + 4)
      at += (body.length + 7) & ~3
    }
    view.setUint32(8, crc32c(packet), true)
    this.options.send(packet)
  }
}
