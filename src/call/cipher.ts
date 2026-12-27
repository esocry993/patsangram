// Encryption of the packets that two clients exchange while they set up a call.
// The same construction as in MTProto 2: AES-CTR with a key derived from the message.
type Bytes = Uint8Array<ArrayBuffer>
export const join = (...parts: Uint8Array[]): Bytes => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}
const sha256 = async (...parts: Uint8Array[]) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", join(...parts)))
const pack = (stream: CompressionStream | DecompressionStream, data: Bytes) =>
  new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer()

export class Cipher {
  private sent = 0
  private seen = new Set<number>()
  private newest = 0
  private key: Bytes
  private outgoing: boolean
  constructor(key: Bytes, outgoing: boolean) {
    if (key.length !== 256) throw Error("Key")
    this.key = key
    this.outgoing = outgoing
  }
  private async run(id: Uint8Array, data: Bytes, x: number) {
    const k = this.key
    const a = await sha256(id, k.subarray(x, x + 36))
    const b = await sha256(k.subarray(40 + x, 76 + x), id)
    const key = join(a.subarray(0, 8), b.subarray(8, 24), a.subarray(24, 32))
    const counter = join(
      b.subarray(0, 4),
      a.subarray(8, 16),
      b.subarray(24, 28),
    )
    const aes = await crypto.subtle.importKey("raw", key, "AES-CTR", false, [
      "encrypt",
    ])
    const algorithm = { name: "AES-CTR", counter, length: 128 }
    return new Uint8Array(await crypto.subtle.encrypt(algorithm, aes, data))
  }
  private digest = async (data: Bytes, x: number) =>
    (await sha256(this.key.subarray(88 + x, 120 + x), data)).subarray(8, 24)

  async seal(message: object) {
    const number = ++this.sent
    const body = await pack(
      new CompressionStream("gzip"),
      new TextEncoder().encode(JSON.stringify(message)),
    )
    const data = new Uint8Array(4 + body.byteLength)
    new DataView(data.buffer).setUint32(0, number)
    data.set(new Uint8Array(body), 4)
    const x = 128 + (this.outgoing ? 0 : 8)
    const id = await this.digest(data, x)
    return join(id, await this.run(id, data, x))
  }
  // Undefined for a foreign, damaged or repeated packet.
  async open(packet: Bytes): Promise<Record<string, unknown> | undefined> {
    if (packet.length < 21) return
    const x = 128 + (this.outgoing ? 8 : 0)
    const id = packet.slice(0, 16)
    const data = await this.run(id, packet.slice(16), x)
    const own = await this.digest(data, x)
    if (own.some((v, i) => v !== id[i])) return
    const number = new DataView(data.buffer).getUint32(0)
    if (this.seen.has(number) || number < this.newest - 1000) return
    this.seen.add(number)
    this.newest = Math.max(this.newest, number)
    let body: ArrayBuffer | Bytes = data.slice(4)
    if (data[4] === 31 && data[5] === 139)
      body = await pack(new DecompressionStream("gzip"), data.slice(4))
    try {
      const value = JSON.parse(new TextDecoder().decode(body))
      return value && typeof value === "object" ? value : undefined
    } catch {
      return
    }
  }
}
