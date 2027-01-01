// Writes src-tauri/src/emoji.map: where the picture of every glyph of src/assets/emoji.ttf lies
// on the sheets of emoji-data, see src-tauri/src/emoji.rs. Needed only after a new font:
//   node scripts/emoji_map.mjs emoji.json (the one of the same version of emoji-data)
// It also tells the fonts how large their pictures are. fontTools counts only outlines, and the
// browser then cut off whatever reached beyond them at the edge of a part it paints at once.
import { existsSync, readFileSync, writeFileSync } from "node:fs"

for (const file of ["src/assets/emoji.ttf", "local/emoji.ttf"].filter(existsSync)) {
  const font = readFileSync(file)
  for (let at = 12; at < 12 + font.readUInt16BE(4) * 16; at += 16)
    if (font.toString("latin1", at, at + 4) === "head") {
      const head = font.readUInt32BE(at + 8)
      // 64 dots a side, 48 of them above the line, 51 dots are 1024 units: see emoji_font.py.
      const box = [0, -16, 64, 48].map((dots) => (dots * font.readUInt16BE(head + 18)) / 51)
      box.forEach((n, i) => {
        const own = font.readInt16BE(head + 36 + i * 2)
        const wide = i < 2 ? Math.min(own, Math.floor(n)) : Math.max(own, Math.ceil(n))
        font.writeInt16BE(wide, head + 36 + i * 2)
      })
    }
  writeFileSync(file, font)
}

const font = readFileSync("src/assets/emoji.ttf")
const table = (tag) => {
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16
    if (font.toString("latin1", at, at + 4) === tag)
      return font.subarray(font.readUInt32BE(at + 8)).subarray(0, font.readUInt32BE(at + 12))
  }
  throw Error("no table " + tag)
}
// The names of the glyphs: e1f468_200d_1f4bb is a picture, see emoji_font.py.
const post = table("post")
const count = post.readUInt16BE(32)
const names = []
for (let at = 34 + count * 2; at < post.length; at += post[at] + 1)
  names.push(post.toString("latin1", at + 1, at + 1 + post[at]))
const glyphs = Array.from({ length: count }, (_, i) => names[post.readUInt16BE(34 + i * 2) - 258] ?? "")

const places = new Map()
const list = JSON.parse(readFileSync(process.argv[2], "utf8"))
const key = (unified) =>
  "e" + unified.toLowerCase().split("-").map((c) => parseInt(c, 16).toString(16)).filter((c) => c !== "fe0f").join("_")
for (const e of list)
  for (const one of [e, ...Object.values(e.skin_variations ?? {})])
    if (one.has_img_apple) places.set(key(one.unified), (one.sheet_y << 8) | one.sheet_x)
const map = Buffer.alloc(count * 2)
const without = []
glyphs.forEach((name, i) => {
  const place = places.get(name)
  if (place === undefined && name[0] === "e") without.push(name)
  map.writeUInt16LE(place ?? 0xffff, i * 2)
})
writeFileSync("src-tauri/src/emoji.map", map)
console.log(`${count} glyphs, ${glyphs.filter((n) => places.has(n)).length} of ${places.size} pictures, without: ${without.join(" ") || "none"}`)