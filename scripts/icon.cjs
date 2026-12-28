// Draws the icon of the program: a lad squats in front of the carpet from his granny's wall.
//   src-tauri/icons/mark.svg   the face, for the pages and the program
//   src-tauri/icons/mini.svg   the same where it is smaller than a finger
//   src/assets/lad.svg         the whole of him, for the greeting and README
//   src-tauri/icons/icon.ico   Windows, docs/images/icon.png   README
//   ios/Assets.xcassets/...    iPhone: a whole square, the corners are cut by the phone
// Needs playwright-core and Edge: NODE_PATH=<folder with it> node scripts/icon.cjs [preview.png]
const fs = require("node:fs")
const path = require("node:path")
const root = path.join(__dirname, "..")

// Flat paint and ink, as on a sticker. No gradients, no shine, no shadows.
const c = {
  ink: "#17100f",
  red: "#b01a2e",
  wine: "#5c0d1d",
  cream: "#f6e3bd",
  gold: "#f3b12f",
  navy: "#16234f",
  blue: "#2a6df4",
  deep: "#1a49bd",
  skin: "#f5b98d",
  shade: "#d98a5a",
  stubble: "#bf9280",
  cap: "#55504a",
  check: "#6f675d",
  peak: "#2a2725",
  white: "#fffaf0",
  shoe: "#4a3126",
}
const shape = (d, fill, ink = 0) =>
  `<path d="${d}" fill="${fill}"${ink ? ` stroke="${c.ink}" stroke-width="${ink}" stroke-linejoin="round"` : ""}/>`
const line = (d, width, color = c.ink) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
// An arm or a leg: a thick line with an edge of ink.
const limb = (d, width, color) => line(d, width + 26) + line(d, width, color)
const mirror = (inside) =>
  inside + `<g transform="matrix(-1 0 0 1 512 0)">${inside}</g>`

// Continuous corners, as on macOS and iOS.
const tile = (() => {
  const at = (x) => (256 + 256 * Math.sign(x) * Math.abs(x) ** 0.4).toFixed(1)
  const all = Array.from({ length: 144 }, (_, i) => (i / 72) * Math.PI)
  return (
    "M" +
    all.map((t) => at(Math.cos(t)) + " " + at(Math.sin(t))).join("L") +
    "Z"
  )
})()
// Whatever is woven goes in steps.
const woven = (x, y, step, color, steps = 8) => {
  const one = []
  for (let i = 0; i < steps; i++) one.push([steps - i, i], [steps - i, i + 1])
  const all = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].flatMap(([a, b], i) => {
    const part = one.map(([u, v]) => [u * a * step, v * b * step])
    return i % 2 ? part.reverse() : part
  })
  return shape(
    "M" +
      all
        .map(([u, v]) => +(x + u).toFixed(1) + " " + +(y + v).toFixed(1))
        .join("L") +
      "Z",
    color,
  )
}
const edge = Array.from(
  { length: 13 },
  (_, i) => `M${i * 40 - 4} 0l20 24 20-24Z`,
).join("")
// The pattern behind the head is his halo.
const carpet = (halo) => `<rect width="512" height="512" fill="${c.wine}"/>
${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a} 256 256)" d="${edge}" fill="${c.cream}"/>`).join("")}
<clipPath id="inner"><path d="M32 32H480V480H32Z"/></clipPath>
<g clip-path="url(#inner)">${shape("M32 32H480V480H32Z", c.red)}
${woven(256, halo, 27, c.cream)}${woven(256, halo, 23.6, c.navy)}${woven(256, halo, 19.6, c.gold)}${woven(256, halo, 17, c.red)}</g>
<path d="M32 32H480V480H32Z" fill="none" stroke="${c.gold}" stroke-width="8"/>
${[72, 440].flatMap((x) => [72, 440].map((y) => woven(x, y, 9, c.gold, 3) + woven(x, y, 6, c.navy, 2))).join("")}`

const skull =
  "M150 214C138 264 132 316 138 366c6 52 62 88 120 88s114-36 120-88c6-50 0-102-12-152Z"
const crown =
  "M112 214C84 168 98 116 160 96c72-22 190-18 242 22 32 26 30 66 12 94-88-16-216-16-302 2Z"
const peak =
  "M120 212c86-22 192-24 284-2 16 6 22 28 6 36-60 28-226 34-290 8-18-8-16-36 0-42Z"
const grin = "M186 398c50 10 100 2 146-30 8 36-14 60-60 62-38 2-70-10-86-32Z"
const ear = `${shape("M140 268c-26-24-62-14-62 22 0 40 30 74 68 64Z", c.skin, 14)}${line("M122 296c-16-8-24 6-18 22 4 12 14 18 24 16", 9)}`
const head = `${ear}<g transform="matrix(-1 0 0 1 516 -6)">${ear}</g>
<clipPath id="skin"><path d="${skull}"/></clipPath><g clip-path="url(#skin)">${shape("M120 190H400V470H120Z", c.skin)}
${shape("M120 344c34 14 58 16 80 6 34-14 92-16 122-2 24 10 46 6 80-10v140H120Z", c.stubble)}${shape("M120 190h280v78c-80-16-196-14-280 14Z", c.shade)}</g>
${shape(skull, "none", 14)}
${shape("M162 290c24-3 48-3 70 1 0 23-15 37-36 37s-34-16-34-38Z", c.white, 11)}${shape("M184 288c12-1 24 0 36 2 0 15-8 26-18 26s-18-12-18-28Z", c.ink)}${line("M170 342c12 8 28 9 42 4", 7)}
${shape("M298 290c22-6 46-8 68-5 0 19-14 33-33 33s-33-10-35-28Z", c.white, 11)}${shape("M314 286c12-2 22-3 34-2 0 14-7 24-17 24s-16-9-17-22Z", c.ink)}${line("M318 332c14 5 28 3 38-5", 7)}
${shape("M268 316c4 14 26 26 26 44 0 20-26 28-46 18-14-7-14-22-4-30", c.skin, 12)}
<g transform="rotate(-13 266 322)">${shape("M228 309h76v26h-76Z", c.cream, 9)}${line("M256 318v8M266 318v8M276 318v8", 5)}</g>
${shape(grin, c.white, 12)}<path d="M276 394l32-12v38l-32 10Z" fill="${c.gold}" stroke="${c.ink}" stroke-width="7" stroke-linejoin="round"/>${line("M246 404v22M218 404v14", 6)}${line("M328 370c10-1 18-8 20-18", 10)}`
// Only in the greeting: he blinks, and the tooth shines.
const alive = `<g class="lad-lids">${shape("M162 290c24-3 48-3 70 1 0 23-15 37-36 37s-34-16-34-38Z", c.shade, 11)}${shape("M298 290c22-6 46-8 68-5 0 19-14 33-33 33s-33-10-35-28Z", c.shade, 11)}</g>
<path class="lad-glint" d="M312 338c4 28 10 34 38 38-28 4-34 10-38 38-4-28-10-34-38-38 28-4 34-10 38-38Z" fill="#fff"/>`
const cap = `<g transform="rotate(-8 256 190)"><clipPath id="crown"><path d="${crown}"/></clipPath>${shape(crown, c.cap)}
<g clip-path="url(#crown)">${line("M80 132H440M80 176H440M136 70V240M196 70V240M330 70V240M390 70V240", 11, c.check)}${line("M80 154H440M166 70V240M360 70V240", 4, c.peak)}</g>
${shape(crown, "none", 14)}${line("M268 88c-54 22-88 62-94 114M268 88c48 18 78 54 86 108", 9, c.peak)}${shape("M246 82c4-14 40-14 44 0-8 8-36 8-44 0Z", c.cap, 10)}
${shape(peak, c.peak, 14)}${line("M154 226c68-14 146-14 210-2", 7, "#6b645d")}</g>`

// The whole of him: heels on the floor, as it is done. The parts with a class move a little.
const side = `${limb("M204 356 104 322 134 446", 60, c.blue)}${line("M106 344l20 100M130 340l18 104", 8, c.white)}
${shape("M102 446h66v24h-66Z", c.white, 11)}${shape("M176 488c4-28-12-36-42-36-36 0-66 18-108 8-10 18 8 28 34 28Z", c.shoe, 12)}${line("M58 474c30 2 52-6 78-8", 7, "#a07c66")}`
const arm = `${limb("M186 292C138 294 104 304 98 316L172 380", 40, c.deep)}${line("M176 282c-26 2-50 8-66 16", 8, c.white)}`
const paw = `${shape("M160 362c20-12 44 0 46 22 2 22-6 44-20 46-8 0-10-10-14-10-6 0-10 2-16-6-10-14-10-42 4-52Z", c.skin, 12)}${line("M178 404l-2 14", 7)}`
const plane = `<g class="lad-plane">${shape("M250 336 198 452 240 434 254 470 270 432 314 444Z", c.white, 12)}${shape("M250 336 240 434 254 470 270 432Z", c.cream, 8)}</g>`
const body = `${mirror(side)}${shape("M172 268c-18 44-20 110 0 160 40 26 128 26 168 0 20-50 18-116 0-160Z", c.blue, 14)}${line("M256 306v134", 9)}
${mirror(arm)}${shape("M196 256c0 34 24 56 60 56s60-22 60-56Z", c.shade, 12)}
<path d="M198 278c14 48 102 48 116 0" fill="none" stroke="${c.ink}" stroke-width="19"/><path d="M198 278c14 48 102 48 116 0" fill="none" stroke="${c.gold}" stroke-width="10" stroke-dasharray="10 4"/>`
const wrap = (inside) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><clipPath id="tile"><path d="${tile}"/></clipPath><g clip-path="url(#tile)">${inside}</g></svg>`
// The carpet hangs on the wall, its fringe on both sides.
const fringe = Array.from(
  { length: 17 },
  (_, i) => `M-34 ${50 + i * 21}h-26M546 ${50 + i * 21}h26`,
).join("")
const hung = `${line(fringe, 17)}${line(fringe, 8, c.cream)}
${shape("M-34 38H546V398H-34Z", c.wine, 12)}<path d="${Array.from({ length: 14 }, (_, i) => `M${i * 40 - 24} 44l20 20 20-20ZM${i * 40 - 24} 392l20-20 20 20Z`).join("")}" fill="${c.cream}"/>
<clipPath id="inner"><path d="M-8 70H520V366H-8Z"/></clipPath><g clip-path="url(#inner)">${shape("M-8 70H520V366H-8Z", c.red)}
${[-8, 520].map((x) => woven(x, 218, 17, c.cream, 7) + woven(x, 218, 14, c.navy, 7) + woven(x, 218, 10, c.gold, 7)).join("")}${woven(256, 190, 27, c.cream)}${woven(256, 190, 23.6, c.navy)}${woven(256, 190, 19.6, c.gold)}${woven(256, 190, 17, c.red)}</g>
<path d="M-8 70H520V366H-8Z" fill="none" stroke="${c.gold}" stroke-width="7"/>${[34, 478].flatMap((x) => [106, 330].map((y) => woven(x, y, 8, c.gold, 3) + woven(x, y, 5.4, c.navy, 2))).join("")}`
const seeds = [
  [214, 494, 20],
  [236, 484, -30],
  [300, 492, 8],
  [204, 478, 70],
]
  .map(
    ([x, y, a]) =>
      `<g transform="translate(${x} ${y}) rotate(${a})">${shape("M-9 0C-4-7 5-6 10 0 5 6-4 7-9 0Z", c.white, 5)}${line("M-4 0h9", 3)}</g>`,
  )
  .join("")
const full =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-70 -10 652 520"><g class="lad-carpet">${hung}</g>${seeds}
<g class="lad">${body}${mirror(paw)}${plane}<g class="lad-head"><g transform="translate(80 -34) scale(.68)">${head}${alive}${cap}</g></g></g></svg>`.replace(
    /(id="|url\(#)(\w+)/g,
    "$1lad-$2",
  )
const chest = `${shape("M8 530c6-62 66-86 140-98h216c74 12 134 36 140 98Z", c.blue, 14)}${mirror(line("M92 530c0-30 6-54 22-76M58 530c0-34 12-60 32-80", 10, c.white))}
${shape("M158 432c-20 16-26 50-22 96h240c6-46 0-82-20-98-14 40-46 58-98 58s-86-18-100-56Z", c.deep, 14)}`
const face = wrap(
  `${carpet(236)}${chest}<g transform="translate(-10 -14) scale(1.04)">${head}${cap}</g>`,
)
// A line thinner than a pixel is only dirt: fewer things, and all of them thicker.
const small =
  wrap(`<rect width="512" height="512" fill="${c.red}"/>${woven(256, 250, 34, c.gold, 7)}${woven(256, 250, 27, c.navy, 7)}
${shape("M-10 530c6-70 66-100 150-110h232c84 10 144 40 150 110Z", c.blue, 24)}
<g transform="translate(-44 -46) scale(1.17)">${shape("M140 262c-30-26-70-14-70 26 0 44 34 76 76 66Z", c.skin, 22)}${shape("M376 256c30-26 70-14 70 26 0 44-34 76-76 66Z", c.skin, 22)}
${shape(skull, c.skin, 22)}${shape("M160 280h84v26c0 20-84 20-84 0ZM290 276h80v26c0 20-80 20-80 0Z", c.white)}${shape("M194 280h50v26c-6 10-50 10-50 0ZM290 276h50v26c-6 10-50 10-50 0Z", c.ink)}
${shape("M172 380c60 16 116 6 172-32 10 50-20 88-74 90-46 2-84-18-98-58Z", c.white, 20)}${shape("M270 392l44-18v46l-44 14Z", c.gold)}
<g transform="rotate(-8 256 190)">${shape(crown, c.cap, 22)}${shape(peak, c.peak, 22)}</g></g>`)
const sizes = [32, 16, 20, 24, 40, 48, 64, 128, 256]
const suits = (size) => (size > 48 ? face : small)

module.exports = { full, face, small, tile, c }
if (require.main === module)
  (async () => {
    const { chromium } = require("playwright-core")
    const browser = await chromium.launch({ channel: "msedge" })
    const page = await browser.newPage()
    const uri = (svg) =>
      "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")
    async function draw(svg, size, clear = true) {
      await page.setViewportSize({ width: size, height: size })
      await page.setContent(
        `<style>body{margin:0;background:transparent}img{display:block}</style><img src="${uri(svg)}" width="${size}" height="${size}">`,
      )
      await page.evaluate(() => document.images[0].decode())
      return page.screenshot({ omitBackground: clear })
    }
    const pictures = []
    for (const size of sizes) pictures.push(await draw(suits(size), size))
    if (process.argv[2]) {
      const real = sizes
        .map((n, i) => [n, pictures[i]])
        .sort(([a], [b]) => a - b)
      const png = (b) => "data:image/png;base64," + b.toString("base64")
      const row = real
        .map(([n, b]) => `<img src="${png(b)}" width="${n}">`)
        .join(" ")
      const zoom = real
        .slice(0, 4)
        .map(
          ([, b]) =>
            `<img style="image-rendering:pixelated" src="${png(b)}" height="150">`,
        )
        .join(" ")
      await page.setViewportSize({ width: 1500, height: 1120 })
      await page.setContent(
        `<body style="margin:0;background:#2b2b2e"><img src="${uri(full)}" width="700" style="margin:10px"><img src="${uri(face)}" width="700" style="margin:10px"><div style="display:flex">${["#1c1c1c", "#f3f3f3"].map((b) => `<div style="background:${b};padding:12px;width:726px;height:380px">${row.replace(/<img[^>]*width="(256|128)">/g, "")}<br><br>${zoom}</div>`).join("")}</div>`,
      )
      await page.screenshot({ path: process.argv[2] })
    } else {
      // An icon file is a list of pictures. The first one is what Tauri takes for itself.
      const list = Buffer.alloc(6 + 16 * sizes.length)
      list.writeUInt16LE(1, 2)
      list.writeUInt16LE(sizes.length, 4)
      let offset = list.length
      sizes.forEach((size, i) => {
        const at = 6 + 16 * i
        list[at] = list[at + 1] = size % 256
        list.writeUInt16LE(1, at + 4)
        list.writeUInt16LE(32, at + 6)
        list.writeUInt32LE(pictures[i].length, at + 8)
        list.writeUInt32LE(offset, at + 12)
        offset += pictures[i].length
      })
      fs.writeFileSync(path.join(root, "src-tauri/icons/mark.svg"), face + "\n")
      fs.writeFileSync(path.join(root, "src/assets/lad.svg"), full + "\n")
      fs.writeFileSync(
        path.join(root, "src-tauri/icons/mini.svg"),
        small + "\n",
      )
      fs.writeFileSync(
        path.join(root, "src-tauri/icons/icon.ico"),
        Buffer.concat([list, ...pictures]),
      )
      fs.writeFileSync(path.join(root, "docs/images/icon.png"), pictures.at(-1))
      // The phone cuts the corners itself and takes no picture with holes in it.
      const square = await draw(
        face.replace(' clip-path="url(#tile)"', ""),
        1024,
        false,
      )
      fs.writeFileSync(
        path.join(root, "ios/Assets.xcassets/AppIcon.appiconset/icon.png"),
        square,
      )
      fs.writeFileSync(
        path.join(root, "src-tauri/icons/icon.png"),
        await draw(face, 512),
      )
    }
    await browser.close()
  })()
