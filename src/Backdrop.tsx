import { useEffect, useRef, useState, type CSSProperties } from "react"
import { onLeave } from "./ipc"
import { customSource, firstFrame } from "./StickerArt"
import { useNear } from "./Stickers"

// The background of a gift: two colours and one symbol repeated around the middle.
export type Paint = {
  center: string
  edge: string
  linear: boolean
  ink: string
  symbol: string
  // The custom emoji that is the symbol.
  pattern: string
}
const SIDE = 96
const symbols = new Map<string, Promise<HTMLCanvasElement>>()
onLeave(() => symbols.clear())
function symbol(id: string) {
  let found = symbols.get(id)
  if (!found) {
    if (symbols.size >= 300) symbols.delete(symbols.keys().next().value!)
    found = customSource(id).then((src) => firstFrame(src, SIDE))
    found.catch(() => symbols.delete(id))
    symbols.set(id, found)
  }
  return found
}
// The colours of names, in the order of the classes tone0 to tone6.
export const tones = [
  "#6fb1f0",
  "#f0957a",
  "#b39cf2",
  "#86cf86",
  "#f0b569",
  "#ef8fb3",
  "#67cbd0",
]
// The symbol of a channel in the corner of its replies and links: where, how large and how
// visible. One small picture is drawn once for all of them.
const spots = [
  [108, 4, 20, 0.36],
  [84, 0, 15, 0.26],
  [112, 32, 15, 0.26],
  [88, 26, 17, 0.28],
  [66, 14, 14, 0.2],
  [68, 40, 12, 0.16],
  [46, 2, 12, 0.13],
  [48, 30, 12, 0.12],
  [28, 16, 11, 0.08],
]
const signs = new Map<string, string>()
export function useSign(id: string | undefined, tone: number) {
  const [, drawn] = useState("")
  const key = id ? id + "/" + tone : ""
  useEffect(() => {
    if (!key || signs.has(key)) return
    let live = true
    symbol(id!)
      .then((shape) => {
        const canvas = document.createElement("canvas")
        canvas.width = 264
        canvas.height = 116
        const g = canvas.getContext("2d")!
        g.scale(2, 2)
        for (const [x, y, side, alpha] of spots) {
          g.globalAlpha = alpha
          g.drawImage(shape, x, y, side, side)
        }
        g.globalAlpha = 1
        g.globalCompositeOperation = "source-in"
        g.fillStyle = tones[tone]
        g.fillRect(0, 0, 132, 58)
        if (signs.size >= 60) signs.delete(signs.keys().next().value!)
        signs.set(key, canvas.toDataURL())
        if (live) drawn(key)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [key])
  return signs.get(key)
}
// Rings around the picture: how far, how many, how large, how visible, the first angle.
const rings = [
  [1.28, 8, 0.36, 0.46, 22.5],
  [1.86, 10, 0.32, 0.34, 0],
  [2.5, 14, 0.28, 0.23, 12],
  [3.2, 18, 0.25, 0.14, 0],
  [4, 22, 0.22, 0.09, 8],
]
// More rings, until the farthest corner has its symbols too.
function filled(unit: number, y: number, x: number, w: number, h: number) {
  const corner = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) / unit
  const all = rings.map(([far, count, size, alpha, first]) => [
    far,
    count,
    Math.max(size, 0.27),
    Math.max(alpha, 0.17),
    first,
  ])
  for (let far = 4.85, i = 0; far < corner + 0.5; far += 0.85, i++)
    all.push([far, Math.round(far * 5.4), 0.27, 0.17, i % 2 ? 0 : 5])
  return all
}
function draw(
  canvas: HTMLCanvasElement,
  shape: HTMLCanvasElement,
  color: string,
  unit: number,
  middle: number,
  left?: number,
  whole?: boolean,
) {
  const { offsetWidth: w, offsetHeight: h } = canvas
  if (!w || !h) return
  const scale = Math.min(devicePixelRatio || 1, 2)
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  // The symbol is only a shape, the gift gives it a colour.
  const stamp = document.createElement("canvas")
  stamp.width = stamp.height = SIDE
  const ink = stamp.getContext("2d")!
  ink.drawImage(shape, 0, 0)
  ink.globalCompositeOperation = "source-in"
  ink.fillStyle = color
  ink.fillRect(0, 0, SIDE, SIDE)
  const g = canvas.getContext("2d")!
  g.scale(scale, scale)
  g.imageSmoothingQuality = "high"
  const all = whole ? filled(unit, middle, left ?? w / 2, w, h) : rings
  for (const [far, count, size, alpha, first] of all) {
    const side = unit * size
    g.globalAlpha = alpha
    for (let i = 0; i < count; i++) {
      const angle = ((first + (360 / count) * i) * Math.PI) / 180
      // Slightly wider than high, like the cards themselves.
      const x = (left ?? w / 2) + Math.cos(angle) * unit * far * 1.08
      const y = middle + Math.sin(angle) * unit * far * 0.96
      g.drawImage(stamp, x - side / 2, y - side / 2, side, side)
    }
  }
}

// Over a whole panel the light middle of a black gift would look grey, there it stays
// black. The other colours are as bright as Telegram gives them.
function full({ center, edge }: Paint) {
  const parts = [1, 3, 5].map((i) => parseInt(center.slice(i, i + 2), 16))
  const dull = Math.max(...parts) - Math.min(...parts) < 24
  return dull ? `color-mix(in srgb, ${center} 22%, ${edge})` : center
}
export const wash = (
  p: Paint,
  middle?: number,
  left?: number,
  deep?: boolean,
): CSSProperties => ({
  background: p.linear
    ? `linear-gradient(${p.center}, ${p.edge})`
    : `radial-gradient(circle at ${left ? left + "px" : "50%"} ${middle ? middle + "px" : "40%"}, ${deep ? full(p) : p.center}, ${p.edge} ${deep ? 90 : 75}%)`,
})

// Lies behind the content of a positioned box.
export function Backdrop({
  paint,
  unit,
  middle,
  left,
  whole,
  deep = whole,
}: {
  paint: Paint
  // Half of the picture in the middle and its distance from the top, in pixels.
  unit: number
  middle: number
  // The distance from the left, when the picture is not in the middle.
  left?: number
  // The symbols go on to the very edges.
  whole?: boolean
  // Black stays black, without a light middle.
  deep?: boolean
}) {
  const [ref, near] = useNear<HTMLSpanElement>("200px", true)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!near || !paint.pattern) return
    let live = true
    let watcher: ResizeObserver | undefined
    symbol(paint.pattern)
      .then((shape) => {
        if (!live) return
        watcher = new ResizeObserver(() => {
          if (canvas.current)
            draw(canvas.current, shape, paint.symbol, unit, middle, left, whole)
        })
        watcher.observe(ref.current!)
      })
      .catch(() => {})
    return () => {
      live = false
      watcher?.disconnect()
    }
  }, [near, paint.pattern, paint.symbol, unit, middle, left, whole])
  return (
    <span
      className="backdrop"
      aria-hidden
      ref={ref}
      style={wash(paint, middle, left, deep)}
    >
      {paint.pattern && <canvas ref={canvas} />}
    </span>
  )
}
