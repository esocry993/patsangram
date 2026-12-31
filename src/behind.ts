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
// A gradient: the colours it is made of.
function ofPaint(css: string, light: boolean) {
  const all = [...css.matchAll(/#([\da-f]{6})\b/gi)].map(([, hex]) => {
    const n = parseInt(hex, 16)
    return grey(n >> 16, (n >> 8) & 255, n & 255)
  })
  // The plain colour of the theme.
  return all.length
    ? Math[light ? "min" : "max"](...all)
    : light
      ? 0.95
      : 0.1
}
const SIDE = 24
async function ofPicture(src: string, light: boolean) {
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
  return edge(all, light)
}
export async function behind(
  s: Pick<Settings, "theme" | "dim" | "wallpaper">,
  own?: Wall,
) {
  const light = s.theme === "light"
  // What cannot be read is taken for the worst.
  const worst = light ? 0 : 1
  if (own?.kind === "image" && !own.ready) return worst
  const css = !own
    ? wallpaper(s)
    : own.kind === "image"
      ? `url("${source(own.key)}")`
      : fill(own)
  const src = /url\("([^"]+)"\)/.exec(css)?.[1]
  const found = src
    ? await ofPicture(src, light).catch(() => worst)
    : ofPaint(css, light)
  const dim = own ? (light ? 0 : own.dim) : s.dim
  return found * (1 - dim / 100)
}
