// The pictures of the installer for NSIS, which knows only BMP: node scripts/installer-bmp.mjs <folder>
import fs from "node:fs"
import path from "node:path"
import { inflateSync } from "node:zlib"

const from = path.join(import.meta.dirname, "installer")
const to = process.argv[2]
if (!to) throw new Error("Where to?")

// Eight bits a colour and no interlacing: so Edge writes them.
export function pixels(png) {
  let [at, wide, high, step] = [8, 0, 0, 0]
  const parts = []
  while (at < png.length) {
    const size = png.readUInt32BE(at)
    const name = png.toString("latin1", at + 4, at + 8)
    const data = png.subarray(at + 8, at + 8 + size)
    if (name === "IHDR") {
      wide = data.readUInt32BE(0)
      high = data.readUInt32BE(4)
      step = { 2: 3, 6: 4 }[data[9]]
      if (data[8] !== 8 || !step || data[12]) throw new Error("Another kind of PNG")
    }
    if (name === "IDAT") parts.push(data)
    at += size + 12
  }
  const raw = inflateSync(Buffer.concat(parts))
  const line = wide * step
  const out = Buffer.alloc(line * high)
  for (let y = 0; y < high; y++) {
    const kind = raw[y * (line + 1)]
    for (let x = 0; x < line; x++) {
      const a = x < step ? 0 : out[y * line + x - step]
      const b = y ? out[(y - 1) * line + x] : 0
      const c = y && x >= step ? out[(y - 1) * line + x - step] : 0
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind]
      out[y * line + x] = raw[y * (line + 1) + 1 + x] + guess
    }
  }
  return { wide, high, step, data: out }
}
export function bmp({ wide, high, step, data }) {
  const line = (wide * 3 + 3) & ~3
  const out = Buffer.alloc(54 + line * high)
  out.write("BM", "latin1")
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(wide, 18)
  out.writeInt32LE(high, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const p = ((high - 1 - y) * wide + x) * step
      const q = 54 + y * line + x * 3
      out[q] = data[p + 2]
      out[q + 1] = data[p + 1]
      out[q + 2] = data[p]
    }
  return out
}

for (const scale of fs.readdirSync(from).filter((f) => /^\d+$/.test(f))) {
  fs.mkdirSync(path.join(to, scale), { recursive: true })
  for (const name of fs.readdirSync(path.join(from, scale)))
    fs.writeFileSync(path.join(to, scale, name.replace(".png", ".bmp")), bmp(pixels(fs.readFileSync(path.join(from, scale, name)))))
}
