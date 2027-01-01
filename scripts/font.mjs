// What the scripts need to know about the fonts of emoji_font.py.
export const tables = (font) =>
  Array.from({ length: font.readUInt16BE(4) }, (_, i) => {
    const line = 12 + i * 16
    const [at, size] = [font.readUInt32BE(line + 8), font.readUInt32BE(line + 12)]
    return { tag: font.toString("latin1", line, line + 4), line, at, size, body: font.subarray(at, at + size) }
  })
const table = (font, tag) => tables(font).find((t) => t.tag === tag).body
// The names of the glyphs: e1f468_200d_1f4bb is a picture.
export function glyphs(font) {
  const post = table(font, "post")
  const count = post.readUInt16BE(32)
  const names = []
  for (let at = 34 + count * 2; at < post.length; at += post[at] + 1)
    names.push(post.toString("latin1", at + 1, at + 1 + post[at]))
  return Array.from({ length: count }, (_, i) => names[post.readUInt16BE(34 + i * 2) - 258] ?? "")
}
// Where the picture of every glyph lies in CBDT: five bytes of measures, the length, the PNG.
function places(font) {
  const places = table(font, "CBLC")
  const run = places.readUInt32BE(8)
  const first = places.readUInt16BE(run)
  const list = run + places.readUInt32BE(run + 4)
  const base = places.readUInt32BE(list + 4)
  const count = places.readUInt16BE(run + 2) - first + 1
  const at = (i) => base + places.readUInt32BE(list + 8 + i * 4)
  return { first, base, list, all: Array.from({ length: count }, (_, i) => [at(i), at(i + 1)]) }
}
export function pictures(font) {
  const { first, all } = places(font)
  const [data, names] = [table(font, "CBDT"), glyphs(font)]
  return new Map(all.map(([from, to], i) => [names[first + i], data.subarray(from + 9, to)]))
}
// The same font with other pictures under these names.
export function redraw(font, other) {
  const { first, base, list, all } = places(font)
  const [data, names] = [table(font, "CBDT"), glyphs(font)]
  const index = Buffer.from(table(font, "CBLC"))
  const parts = [data.subarray(0, base)]
  let end = 0
  all.forEach(([from, to], i) => {
    const png = other.get(names[first + i])
    const head = Buffer.from(data.subarray(from, from + 9))
    if (png) head.writeUInt32BE(png.length, 5)
    const one = png ? Buffer.concat([head, png]) : data.subarray(from, to)
    parts.push(one)
    index.writeUInt32BE((end += one.length), list + 12 + i * 4)
  })
  const changed = { CBLC: index, CBDT: Buffer.concat(parts) }
  const out = [Buffer.from(font.subarray(0, 12 + font.readUInt16BE(4) * 16))]
  let at = out[0].length
  for (const { tag, line, body } of tables(font)) {
    const own = changed[tag] ?? body
    const whole = Buffer.concat([own, Buffer.alloc(-own.length & 3)])
    out[0].writeUInt32BE(at, line + 8)
    out[0].writeUInt32BE(own.length, line + 12)
    out.push(whole)
    at += whole.length
  }
  return Buffer.concat(out)
}
