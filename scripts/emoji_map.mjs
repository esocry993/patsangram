// Needed only after a new font of the emoji, see emoji_font.py:
//   node scripts/emoji_map.mjs emoji.json (the one of the same version of emoji-data)
// Writes src-tauri/src/emoji.map: where the picture of every glyph lies on the sheets of
// emoji-data, see src-tauri/src/emoji.rs. Puts the signs the set of Apple does not have into the
// font: they are drawn for it, in scripts/signs. And tells the font how large its pictures are:
// fontTools counts only outlines, and the browser then cut off whatever reached beyond them at
// the edge of a part it paints at once.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { glyphs, redraw, tables } from "./font.mjs"

const signs = readdirSync("scripts/signs").map((f) => ["e" + f.slice(0, -4), readFileSync("scripts/signs/" + f)])
for (const file of ["src/assets/emoji.ttf", "local/emoji.ttf"].filter(existsSync)) {
  const font = redraw(readFileSync(file), new Map(signs))
  const head = tables(font).find((t) => t.tag === "head").body
  // 64 dots a side, 48 of them above the line, 51 dots are 1024 units: see emoji_font.py.
  const box = [0, -16, 64, 48].map((dots) => (dots * head.readUInt16BE(18)) / 51)
  box.forEach((n, i) => {
    const own = head.readInt16BE(36 + i * 2)
    head.writeInt16BE(i < 2 ? Math.min(own, Math.floor(n)) : Math.max(own, Math.ceil(n)), 36 + i * 2)
  })
  writeFileSync(file, font)
}

const places = new Map()
const key = (unified) =>
  "e" + unified.toLowerCase().split("-").map((c) => parseInt(c, 16).toString(16)).filter((c) => c !== "fe0f").join("_")
for (const e of JSON.parse(readFileSync(process.argv[2], "utf8")))
  for (const one of [e, ...Object.values(e.skin_variations ?? {})])
    if (one.has_img_apple) places.set(key(one.unified), (one.sheet_y << 8) | one.sheet_x)
const names = glyphs(readFileSync("src/assets/emoji.ttf"))
const map = Buffer.alloc(names.length * 2)
names.forEach((name, i) => map.writeUInt16LE(places.get(name) ?? 0xffff, i * 2))
writeFileSync("src-tauri/src/emoji.map", map)
const without = names.filter((name) => name[0] === "e" && !places.has(name))
console.log(`${names.length} glyphs, ${names.filter((n) => places.has(n)).length} of ${places.size} pictures, own: ${without.join(" ") || "none"}`)
