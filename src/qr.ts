// A small QR code: bytes, the medium level of repair, up to 106 letters (versions 1 to 6).
const total = [0, 26, 44, 70, 100, 134, 172]
const repair = [0, 10, 16, 26, 18, 24, 16]
const parts = [0, 1, 1, 1, 2, 2, 4]
const exp = new Uint8Array(512)
const log = new Uint8Array(256)
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = exp[i + 255] = x
  log[x] = i
  x = (x << 1) ^ (x & 128 ? 0x11d : 0)
}
const mul = (a: number, b: number) => (a && b ? exp[log[a] + log[b]] : 0)
// The rest of the division by the generator polynomial.
function rest(data: number[], n: number) {
  let g = [1]
  for (let i = 0; i < n; i++)
    g = [...g, 0].map((v, k) => v ^ mul(g[k - 1] ?? 0, exp[i]))
  const all = [...data, ...Array(n).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const k = all[i]
    if (k) g.forEach((v, j) => (all[i + j] ^= mul(v, k)))
  }
  return all.slice(data.length)
}
const masks: ((x: number, y: number) => number)[] = [
  (x, y) => (x + y) % 2,
  (_, y) => y % 2,
  (x) => x % 3,
  (x, y) => (x + y) % 3,
  (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
]
// How hard it is to read: long runs, squares, false corners, too much of one colour.
function penalty(m: boolean[][]) {
  const n = m.length
  let sum = 0
  const lines = [...m, ...m.map((_, x) => m.map((row) => row[x]))]
  for (const line of lines) {
    let run = 1
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++
      else {
        if (run >= 5) sum += run - 2
        run = 1
      }
    }
    const text = line.map(Number).join("")
    for (const p of ["10111010000", "00001011101"])
      for (let i = text.indexOf(p); i >= 0; i = text.indexOf(p, i + 1))
        sum += 40
  }
  let dark = 0
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++
      if (
        x &&
        y &&
        m[y][x] === m[y - 1][x] &&
        m[y][x] === m[y][x - 1] &&
        m[y][x] === m[y - 1][x - 1]
      )
        sum += 3
    }
  return sum + Math.floor(Math.abs((dark / n / n) * 20 - 10)) * 10
}
export function qr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)]
  const version = [1, 2, 3, 4, 5, 6].find(
    (v) => bytes.length + 2 <= total[v] - repair[v] * parts[v],
  )
  if (!version) throw Error("long")
  const room = total[version] - repair[version] * parts[version]
  // "Bytes", their number, the bytes themselves and what fills the rest.
  const bits = [4, bytes.length >> 4, bytes.length & 15]
  for (const b of bytes) bits.push(b >> 4, b & 15)
  bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 2)
    data.push((bits[i] << 4) | (bits[i + 1] ?? 0))
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec)
  const size = room / parts[version]
  const blocks = Array.from({ length: parts[version] }, (_, i) =>
    data.slice(i * size, (i + 1) * size),
  )
  const codes = blocks.map((b) => rest(b, repair[version]))
  const stream: number[] = []
  for (let i = 0; i < size; i++) blocks.forEach((b) => stream.push(b[i]))
  for (let i = 0; i < repair[version]; i++)
    codes.forEach((c) => stream.push(c[i]))

  const n = 17 + version * 4
  const base: (boolean | undefined)[][] = Array.from({ length: n }, () =>
    Array(n).fill(undefined),
  )
  const square = (cx: number, cy: number, r: number, light: number[]) => {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++)
        if (
          base[cy + y]?.[cx + x] === undefined &&
          base[cy + y] &&
          cx + x >= 0 &&
          cx + x < n
        )
          base[cy + y][cx + x] = !light.includes(
            Math.max(Math.abs(x), Math.abs(y)),
          )
  }
  for (const [x, y] of [
    [3, 3],
    [n - 4, 3],
    [3, n - 4],
  ])
    square(x, y, 4, [2, 4])
  if (version > 1) square(n - 7, n - 7, 2, [1])
  for (let i = 8; i < n - 8; i++) {
    base[6][i] ??= i % 2 === 0
    base[i][6] ??= i % 2 === 0
  }
  // The places of the number of the mask, on two sides.
  const format = (mask: number) => {
    let r = mask
    for (let i = 0; i < 10; i++) r = (r << 1) ^ (r >> 9 ? 0x537 : 0)
    return ((mask << 10) | r) ^ 0x5412
  }
  const mark = (m: (boolean | undefined)[][], value: number) => {
    const bit = (i: number) => !!((value >> i) & 1)
    for (let i = 0; i < 15; i++) {
      const down = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i
      m[down][8] = bit(i)
      const across = i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i
      m[8][across] = bit(i)
    }
    m[n - 8][8] = true
  }
  mark(base, 0)
  let best: boolean[][] = []
  let least = Infinity
  masks.forEach((mask, k) => {
    const m = base.map((row) => [...row])
    let i = 0
    for (let right = n - 1; right > 0; right -= 2) {
      if (right === 6) right = 5
      const up = ((n - 1 - (right > 5 ? right : right + 1)) / 2) % 2 === 0
      for (let step = 0; step < n; step++) {
        const y = up ? n - 1 - step : step
        for (const x of [right, right - 1]) {
          if (base[y][x] !== undefined) continue
          const on =
            i < stream.length * 8 && (stream[i >> 3] >> (7 - (i & 7))) & 1
          m[y][x] = !!on !== (mask(x, y) === 0)
          i++
        }
      }
    }
    mark(m, format(k))
    const done = m as boolean[][]
    const bad = penalty(done)
    if (bad < least) [best, least] = [done, bad]
  })
  return best
}
