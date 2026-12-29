import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { still } from "./motion"

// The program opens with a bang, like the video montages of 2015: a flash, fire, sparks, a
// ring and a window that shakes. Once per start: from its place near the clock the window
// comes back without it. There is no sound, and nothing is left behind.
const LONG = 1200
// Lives as long as the program: a page that is loaded again is no new start.
const DONE = "potsangram.bang"
const first = () => {
  try {
    return !sessionStorage.getItem(DONE)
  } catch {
    return false
  }
}

const between = (a: number, b: number) => a + Math.random() * (b - a)
const out = (t: number) => 1 - (1 - t) ** 3
// One soft ball of every colour, drawn once and then only enlarged.
function ball(stops: [number, string][]) {
  const c = document.createElement("canvas")
  c.width = c.height = 128
  const g = c.getContext("2d")!
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  stops.forEach(([at, colour]) => fill.addColorStop(at, colour))
  g.fillStyle = fill
  g.fillRect(0, 0, 128, 128)
  return c
}

function explode(canvas: HTMLCanvasElement, end: () => void) {
  // Fire is soft anyway: a large window does not need all of its points.
  const small = Math.min(1, 1280 / canvas.offsetWidth)
  const w = (canvas.width = canvas.offsetWidth * small)
  const h = (canvas.height = canvas.offsetHeight * small)
  const g = canvas.getContext("2d")!
  const reach = Math.hypot(w, h) / 2
  const white = ball([
    [0, "#fff"],
    [0.4, "rgb(255 244 200 / 90%)"],
    [1, "rgb(255 214 110 / 0%)"],
  ])
  // A puff cools down: yellow, orange, dark red, and then only smoke is left.
  const hot = ball([
    [0, "rgb(255 236 170 / 80%)"],
    [0.4, "rgb(255 176 58 / 52%)"],
    [1, "rgb(255 120 20 / 0%)"],
  ])
  const fire = ball([
    [0, "rgb(255 138 34 / 62%)"],
    [0.5, "rgb(226 66 12 / 38%)"],
    [1, "rgb(150 24 4 / 0%)"],
  ])
  const ember = ball([
    [0, "rgb(170 40 10 / 46%)"],
    [0.6, "rgb(92 18 8 / 24%)"],
    [1, "rgb(60 10 6 / 0%)"],
  ])
  const smoke = ball([
    [0, "rgb(34 28 27 / 66%)"],
    [0.55, "rgb(28 24 23 / 36%)"],
    [1, "rgb(20 18 18 / 0%)"],
  ])
  const puffs = Array.from({ length: 150 }, () => {
    const k = Math.random()
    return {
      angle: between(0, Math.PI * 2),
      far: reach * 0.82 * k ** 0.8,
      size: reach * between(0.07, 0.2),
      late: k * 0.09,
      life: between(0.42, 0.8),
      turn: between(-0.7, 0.7),
    }
  })
  const sparks = Array.from({ length: 130 }, () => ({
    angle: between(0, Math.PI * 2),
    far: reach * between(0.5, 1.7),
    wide: between(1, 3.4),
    life: between(0.35, 0.95),
  }))
  const start = performance.now()
  let frame = 0
  const draw = (now: number) => {
    // The time of the first frame can lie before the start.
    const t = Math.min(1, Math.max(0, now - start) / LONG)
    g.globalCompositeOperation = "source-over"
    g.clearRect(0, 0, w, h)
    g.save()
    g.translate(w / 2, h / 2)
    // The smoke lies behind the fire.
    for (const burning of [false, true]) {
      g.globalCompositeOperation = burning ? "lighter" : "source-over"
      for (const p of puffs) {
        const age = (t - p.late) / p.life
        if (age <= 0 || age >= 1) continue
        const image = !burning
          ? smoke
          : age < 0.2
            ? hot
            : age < 0.42
              ? fire
              : ember
        const r = p.size * (0.5 + 1.1 * out(age))
        const far = p.far * out(Math.min(1, age * 1.5))
        const angle = p.angle + p.turn * age
        g.globalAlpha = burning
          ? Math.max(0, 1 - age * 1.35)
          : Math.min(1, age * 4) * (1 - age)
        g.drawImage(
          image,
          Math.cos(angle) * far - r,
          Math.sin(angle) * far * 0.82 - r - 60 * age * age,
          r * 2,
          r * 2,
        )
      }
    }
    g.globalCompositeOperation = "lighter"
    // The heart of it is white for the first moments.
    const heart = reach * 1.1 * out(Math.min(1, t * 6))
    g.globalAlpha = Math.max(0, 1 - t * 4.6)
    g.drawImage(white, -heart, -heart, heart * 2, heart * 2)
    g.lineCap = "round"
    for (const s of sparks) {
      const age = t / s.life
      if (age >= 1) continue
      const [a, b] = [s.far * out(age), s.far * out(Math.max(0, age - 0.09))]
      const [x, y] = [Math.cos(s.angle), Math.sin(s.angle)]
      const fall = 130 * age * age
      g.globalAlpha = 1 - age
      g.strokeStyle = age < 0.4 ? "#fff3cf" : "#ffa53a"
      g.lineWidth = s.wide * (1 - age * 0.6)
      g.beginPath()
      g.moveTo(x * b, y * b + fall)
      g.lineTo(x * a, y * a + fall)
      g.stroke()
    }
    // The wave that runs away, and the long glare of a lens.
    const wave = Math.min(1, t * 2.1)
    if (wave < 1) {
      g.globalAlpha = (1 - wave) * 0.8
      g.strokeStyle = "#ffe9c4"
      g.lineWidth = 22 * (1 - wave) ** 2 + 1
      g.beginPath()
      g.ellipse(0, 0, reach * 1.25 * out(wave), reach * out(wave), 0, 0, 7)
      g.stroke()
    }
    const glare = Math.max(0, 1 - t * 2.4)
    g.globalAlpha = glare
    g.drawImage(white, -w * 0.75, -14 * glare - 2, w * 1.5, 28 * glare + 4)
    g.restore()
    // The very first flash covers everything.
    g.globalCompositeOperation = "source-over"
    g.globalAlpha = Math.max(0, 1 - t * 7)
    g.fillStyle = "#fff"
    g.fillRect(0, 0, w, h)
    g.globalAlpha = 1
    if (t < 1) frame = requestAnimationFrame(draw)
    else end()
  }
  draw(start)
  frame = requestAnimationFrame(draw)
  // A computer that is too slow for the frames is not made to wait for them.
  const late = setTimeout(end, LONG + 300)
  return () => {
    clearTimeout(late)
    cancelAnimationFrame(frame)
  }
}
// How much larger a picture of the window has to be, so that moved and turned like this it
// still covers all of it.
function cover(x: number, y: number, turn: number) {
  const [w, h] = [innerWidth / 2, innerHeight / 2]
  const [sin, cos] = [Math.sin(Math.abs(turn)), Math.cos(turn)]
  const [far, deep] = [w + Math.abs(x), h + Math.abs(y)]
  return Math.max((far * cos + deep * sin) / w, (far * sin + deep * cos) / h)
}
// Weaker with every push.
function shake(window_: HTMLElement) {
  const steps = 17
  const frames = Array.from({ length: steps + 1 }, (_, i) => {
    const k = (1 - i / steps) ** 1.7
    const side = i % 2 ? 1 : -1
    const [x, y] = [side * between(8, 22) * k, between(-18, 18) * k]
    const turn = (side * between(0.3, 1.3) * k * Math.PI) / 180
    // A little more than needed: between two pushes the way is not quite straight.
    const size = Math.max(1 + 0.16 * k, 1 + (cover(x, y, turn) - 1) * 1.1)
    return {
      transform: `translate(${x}px, ${y}px) rotate(${turn}rad) scale(${size})`,
    }
  })
  // What moves takes its wallpaper along, which otherwise hangs on the window itself. Then the
  // wallpaper would begin under the bar of the window and leave it black, see .walls.
  window_.dataset.shaken = ""
  const moving = window_.animate([...frames, { transform: "none" }], {
    duration: 850,
    easing: "linear",
  })
  const rest = () => void delete window_.dataset.shaken
  moving.onfinish = rest
  return () => {
    moving.cancel()
    rest()
  }
}

export function Blast() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [on, turn] = useState(() => first() && !still())
  useEffect(() => {
    sessionStorage.setItem(DONE, "1")
    if (!on) return
    const main = document.querySelector<HTMLElement>(".messenger")
    const calm = main?.animate ? shake(main) : undefined
    const stop = explode(canvas.current!, () => turn(false))
    return () => {
      stop()
      calm?.()
    }
  }, [on])
  // Outside of the shaken window: inside it the fire would be cut by its edges, and the
  // edges would jump together with it.
  return on
    ? createPortal(
        <canvas ref={canvas} className="blast" aria-hidden />,
        document.body,
      )
    : null
}
