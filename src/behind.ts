import { fill } from "./ChatWall"
import type { Wall } from "./inbox"
import { source } from "./Media"
import { picture } from "./native"
import type { Settings } from "./settings"
import { wallpaper } from "./walls"

// How bright the wallpaper is, from 0 to 1. Glass dims what lies behind it only as far as
// its words need, and over a dark wallpaper that is not at all, see --behind in glass.css.
// Words of a dark theme are troubled by the brightest places, those of the light one by the
// darkest.
const grey = (r: number, g: number, b: number) =>
  (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255
const edge = (all: number[], light: boolean) => {
  all.sort((a, b) => a - b)
  return all[Math.floor((all.length - 1) * (light ? 0.05 : 0.97))]
}
// How bright it is for the glass, and every bit of what lies under the title of the window.
type Found = { all: number; under: number[] }
// The words of the title and a little around them, in the pixels of the window.
function words() {
  const box = document.querySelector(".frame b")?.getBoundingClientRect()
  return box?.width
    ? { x: box.x - 6, y: box.y, w: box.width + 12, h: box.height }
    : { x: innerWidth / 2 - 75, y: 7, w: 150, h: 16 }
}
// The parts of a list in CSS: a comma inside of brackets does not part them.
const parts = (css: string) => css.split(/,(?![^(]*\))/).map((s) => s.trim())
type Colour = [number, number, number]
const hex = (s: string): Colour | undefined => {
  const n = /#([\da-f]{6})\b/i.exec(s)?.[1]
  return n
    ? ([0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)) as Colour)
    : undefined
}
const between = (a: Colour, b: Colour, k: number) =>
  a.map((v, i) => v + (b[i] - v) * k) as Colour
// The colour of one place of a wallpaper made of gradients, the way the browser paints them:
// the first of them is the upper one, the plain colour lies under all.
export function paintAt(
  css: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  let found: Colour = [14, 22, 33]
  for (const layer of parts(css).reverse()) {
    const inside = /^(linear|radial)-gradient\((.*)\)$/.exec(layer)
    if (!inside) {
      found = hex(layer) ?? found
      continue
    }
    const [how, ...stops] = parts(inside[2])
    const at = stops.map((stop, i) => ({
      colour: hex(stop),
      at:
        Number(/([\d.]+)%$/.exec(stop)?.[1] ?? (100 * i) / (stops.length - 1)) /
        100,
    }))
    let t: number
    if (inside[1] === "linear") {
      const turn = (parseFloat(how) * Math.PI) / 180
      const [dx, dy] = [Math.sin(turn), -Math.cos(turn)]
      const long = Math.abs(w * dx) + Math.abs(h * dy)
      t = ((x - w / 2) * dx + (y - h / 2) * dy) / long + 0.5
    } else {
      const [rx, ry, cx, cy] = [...how.matchAll(/([\d.]+)%/g)].map(
        (m) => Number(m[1]) / 100,
      )
      t = Math.hypot((x - cx * w) / (rx * w), (y - cy * h) / (ry * h))
    }
    t = Math.min(Math.max(t, at[0].at), at[at.length - 1].at)
    const next = Math.max(
      1,
      at.findIndex((stop) => stop.at >= t),
    )
    const [a, b] = [at[next - 1], at[next]]
    const k = b.at > a.at ? (t - a.at) / (b.at - a.at) : 1
    // To "transparent" the colour stays and only gets thinner.
    if (a.colour && b.colour) found = between(a.colour, b.colour, k)
    else if (a.colour) found = between(found, a.colour, 1 - k)
  }
  return found
}
// White words or black ones: those that are read better in the worst place under them. The
// more contrast there is, the calmer they may be.
export function title(under: number[]) {
  const light = under
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .sort((a, b) => a - b)
  const [low, high] = [0.1, 0.9].map(
    (k) => light[Math.floor((light.length - 1) * k)] + 0.05,
  )
  const [white, black] = [1.05 / high, low / 0.05]
  const best = Math.max(white, black)
  return {
    top: white >= black ? "dark" : "pale",
    strength: Math.round(Math.min(100, Math.max(74, 118 - best * 4))),
  }
}
// A gradient: the colours it is made of.
function ofPaint(css: string, light: boolean): Found {
  const { x, y, w, h } = words()
  const under = [0, 0.25, 0.5, 0.75, 1].map((k) =>
    grey(...paintAt(css, x + w * k, y + h / 2, innerWidth, innerHeight)),
  )
  const all = [...css.matchAll(/#([\da-f]{6})\b/gi)].map(([, hex]) => {
    const n = parseInt(hex, 16)
    return grey(n >> 16, (n >> 8) & 255, n & 255)
  })
  // The plain colour of the theme.
  if (!all.length)
    return light ? { all: 0.95, under: [0.95] } : { all: 0.1, under: [0.1] }
  return { all: Math[light ? "min" : "max"](...all), under }
}
const SIDE = 24
async function ofPicture(
  src: string,
  light: boolean,
  blur: number,
): Promise<Found> {
  const image = await picture(src)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIDE
  const g = canvas.getContext("2d", { willReadFrequently: true })!
  g.imageSmoothingQuality = "high"
  g.drawImage(image, 0, 0, SIDE, SIDE)
  const { data } = g.getImageData(0, 0, SIDE, SIDE)
  const all: number[] = []
  for (let i = 0; i < data.length; i += 4)
    all.push(grey(data[i], data[i + 1], data[i + 2]))
  // The photo covers the window, and a blurred one is a little larger than it, see Wallpaper.tsx.
  const [wide, high] = [innerWidth + blur * 4, innerHeight + blur * 4]
  const { naturalWidth: iw, naturalHeight: ih } = image
  const k = Math.max(wide / iw, high / ih)
  const { x, y, w, h } = words()
  const [left, top] = [
    (iw * k - wide) / 2 + blur * 2,
    (ih * k - high) / 2 + blur * 2,
  ]
  g.clearRect(0, 0, SIDE, SIDE)
  g.drawImage(image, (x + left) / k, (y + top) / k, w / k, h / k, 0, 0, SIDE, 4)
  const strip = g.getImageData(0, 0, SIDE, 4).data
  const under: number[] = []
  for (let i = 0; i < strip.length; i += 4)
    under.push(grey(strip[i], strip[i + 1], strip[i + 2]))
  return { all: edge(all, light), under }
}
// Every chat asks anew, and nearly always about the same wallpaper.
const measured = new Map<string, Promise<Found>>()
function looked(src: string, light: boolean, blur: number) {
  const { x, w } = words()
  const key = [src, light, blur, innerWidth, innerHeight, x, w].join("|")
  let found = measured.get(key)
  if (!found) {
    if (measured.size >= 12) measured.delete(measured.keys().next().value!)
    found = ofPicture(src, light, blur)
    found.catch(() => measured.delete(key))
    measured.set(key, found)
  }
  return found
}
// Is there a picture of some size under this menu.
export function overPicture(menu: HTMLElement) {
  const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = menu
  return [...document.querySelectorAll("img, video, canvas")].some((e) => {
    if (e.closest(".walls") || menu.contains(e)) return false
    const r = e.getBoundingClientRect()
    if (r.width < 90 || r.height < 60) return false
    const wide = Math.min(x + w, r.right) - Math.max(x, r.left)
    const high = Math.min(y + h, r.bottom) - Math.max(y, r.top)
    return wide > 0 && high > 0 && wide * high > w * h * 0.06
  })
}
export async function behind(
  s: Pick<Settings, "theme" | "dim" | "wallpaper" | "blur">,
  own?: Wall,
): Promise<Found> {
  const light = s.theme === "light"
  // What cannot be read is taken for the worst, and the title stays as the theme has it.
  const worst = light ? { all: 0, under: [1] } : { all: 1, under: [0] }
  if (own?.kind === "image" && !own.ready) return worst
  const css = !own
    ? wallpaper(s)
    : own.kind === "image"
      ? `url("${source(own.key)}")`
      : fill(own)
  const src = /url\("([^"]+)"\)/.exec(css)?.[1]
  const found = src
    ? await looked(src, light, own ? (own.blur ? 12 : 0) : s.blur).catch(
        () => worst,
      )
    : ofPaint(css, light)
  const dim = own ? (light ? 0 : own.dim) : s.dim
  // The shade of a light theme is half as strong, see .shade.
  const rest = 1 - (light ? dim / 2 : dim) / 100
  // Only the lines of such a pattern are coloured, the rest is black.
  const black = own?.kind === "pattern" && (own.inverted || own.intensity < 0)
  return {
    all: found.all * (1 - dim / 100),
    under: black ? [0] : found.under.map((v) => v * rest),
  }
}
