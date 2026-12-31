import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { still } from "./motion"
import { settings } from "./settings"

// The program opens with a bang, like the video montages of 2015: a flash, fire, sparks, a
// ring and a window that shakes. Once per start: from its place near the clock the window
// comes back without it. There is no sound, and nothing is left behind. The very first one, after
// the first entrance, waits until somebody is there to see it.
const LONG = 1200
// No picture of it is left out: a window that stood still goes on from where it was.
const STEP = 100
// Lives as long as the program: a page that is loaded again is no new start.
const DONE = "potsangram.bang"
const first = () => {
  try {
    return !sessionStorage.getItem(DONE)
  } catch {
    return false
  }
}

// A new installation owes it: the first entrance ends with it, and that is written down only
// after it has been seen whole.
const SEEN = "potsangram.blast"
const owed = () => {
  try {
    return !localStorage.getItem(SEEN)
  } catch {
    return false
  }
}
function keep(store: () => Storage, name: string) {
  try {
    store().setItem(name, "1")
  } catch {}
}
// The page is told that it is seen and has the focus also when its window is behind others, and
// whoever enters by the QR code looks at the phone. Only the mouse and the keys tell for sure.
const SIGNS = ["pointermove", "pointerdown", "keydown"]
const FRESH = 5000
let sign = -Infinity
if (owed())
  for (const kind of SIGNS)
    window.addEventListener(kind, () => (sign = performance.now()), {
      capture: true,
      passive: true,
    })
const watched = () =>
  !document.hidden && document.hasFocus() && performance.now() - sign < FRESH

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

// Quiet: Windows is asked for less movement. Then there is only a fire, half as bright, without
// the flash.
function explode(
  canvas: HTMLCanvasElement,
  quiet: boolean,
  begin: () => void,
  end: (seen: boolean) => void,
) {
  // Fire is soft anyway: a large window does not need all of its points.
  const small = Math.min(1, 1280 / canvas.offsetWidth)
  const w = (canvas.width = canvas.offsetWidth * small)
  const h = (canvas.height = canvas.offsetHeight * small)
  const g = canvas.getContext("2d")
  if (!g) {
    const none = setTimeout(end, 0, false)
    return () => clearTimeout(none)
  }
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
  const draw = (t: number) => {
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
          ? Math.max(0, 1 - age * 1.35) * (quiet ? 0.4 : 1)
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
    if (!quiet) {
      const heart = reach * 1.1 * out(Math.min(1, t * 6))
      g.globalAlpha = Math.max(0, 1 - t * 4.6)
      g.drawImage(white, -heart, -heart, heart * 2, heart * 2)
    }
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
    if (wave < 1 && !quiet) {
      g.globalAlpha = (1 - wave) * 0.8
      g.strokeStyle = "#ffe9c4"
      g.lineWidth = 22 * (1 - wave) ** 2 + 1
      g.beginPath()
      g.ellipse(0, 0, reach * 1.25 * out(wave), reach * out(wave), 0, 0, 7)
      g.stroke()
    }
    const glare = Math.max(0, 1 - t * 2.4)
    if (!quiet) {
      g.globalAlpha = glare
      g.drawImage(white, -w * 0.75, -14 * glare - 2, w * 1.5, 28 * glare + 4)
    }
    g.restore()
    // The very first flash covers everything.
    if (!quiet) {
      g.globalCompositeOperation = "source-over"
      g.globalAlpha = Math.max(0, 1 - t * 7)
      g.fillStyle = "#fff"
      g.fillRect(0, 0, w, h)
    }
    g.globalAlpha = 1
  }
  const born = performance.now()
  let frame = 0
  let drawn = 0
  let time = -1
  let last = 0
  let even = 0
  const step = (now: number) => {
    const gap = last ? now - last : Infinity
    last = now
    if (time < 0) {
      // The chats are drawn for the first time, and the window can stand still for a second.
      even = gap < 50 ? even + 1 : 0
      if (even < 2 && now - born < 1000) {
        frame = requestAnimationFrame(step)
        return
      }
      time = 0
      clearTimeout(late)
      late = setTimeout(give, LONG * 2)
      begin()
    } else time += Math.min(gap, STEP)
    draw(Math.min(1, time / LONG))
    drawn++
    if (time < LONG) frame = requestAnimationFrame(step)
    else end(true)
  }
  // A computer that is too slow for the frames is not made to wait for them, and a window that
  // is hidden gets none.
  const give = () => end(drawn > 6 && !document.hidden)
  let late = setTimeout(give, LONG * 3)
  frame = requestAnimationFrame(step)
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
  const tries = useRef(0)
  const [way, turn] = useState<"off" | "waits" | "on">(() => {
    if (!first() || !settings().animations) return "off"
    if (owed()) return watched() ? "on" : "waits"
    return still() ? "off" : "on"
  })
  useEffect(() => {
    if (way === "off") keep(() => sessionStorage, DONE)
    if (way !== "waits") return
    const look = () => watched() && settings().animations && turn("on")
    for (const kind of SIGNS) window.addEventListener(kind, look)
    return () => {
      for (const kind of SIGNS) window.removeEventListener(kind, look)
    }
  }, [way])
  useLayoutEffect(() => {
    if (way !== "on") return
    if (!owed()) keep(() => sessionStorage, DONE)
    const quiet = still()
    let calm: (() => void) | undefined
    const stop = explode(
      canvas.current!,
      quiet,
      () => {
        const main = document.querySelector<HTMLElement>(".messenger")
        if (main && !quiet) calm = shake(main)
      },
      (seen) => {
        if (seen) keep(() => localStorage, SEEN)
        // What could not be drawn twice will not be drawn the third time either.
        turn(!seen && owed() && ++tries.current < 2 ? "waits" : "off")
      },
    )
    return () => {
      stop()
      calm?.()
    }
  }, [way])
  // Outside of the shaken window: inside it the fire would be cut by its edges, and the
  // edges would jump together with it.
  return way === "on"
    ? createPortal(
        <canvas ref={canvas} className="blast" aria-hidden />,
        document.body,
      )
    : null
}
