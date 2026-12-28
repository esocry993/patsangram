// Movement as on the iPhone: springs that a finger can catch at any moment. The path is
// counted beforehand and given to the system as key frames, so it runs apart from the page
// and keeps the full rate of the screen while the page is busy.

// response: roughly how many seconds the way takes. ratio: 1 stops softly, less swings over.
export type Spring = { response: number; ratio: number }
export const springs = {
  // Pages from the side.
  page: { response: 0.44, ratio: 1 },
  // Windows from below.
  sheet: { response: 0.48, ratio: 0.94 },
  // Something small returns to its place.
  back: { response: 0.36, ratio: 0.9 },
  // A menu grows under the finger.
  menu: { response: 0.38, ratio: 0.78 },
  // Signs and marks.
  pop: { response: 0.34, ratio: 0.62 },
} satisfies Record<string, Spring>

type State = [value: number, speed: number]
// Where it is after some seconds. The speed is in units a second.
export function path(
  { response, ratio }: Spring,
  from: number,
  to: number,
  speed = 0,
) {
  const w = (2 * Math.PI) / response
  const gap = from - to
  if (ratio >= 1) {
    const b = speed + w * gap
    return (t: number): State => {
      const e = Math.exp(-w * t)
      return [to + (gap + b * t) * e, (b - w * (gap + b * t)) * e]
    }
  }
  const d = w * Math.sqrt(1 - ratio * ratio)
  const a = ratio * w
  const b = (speed + a * gap) / d
  return (t: number): State => {
    const e = Math.exp(-a * t)
    const c = Math.cos(d * t)
    const s = Math.sin(d * t)
    return [
      to + e * (gap * c + b * s),
      e * ((b * d - a * gap) * c - (gap * d + a * b) * s),
    ]
  }
}
const STEP = 1 / 60
// All the places of the way, until nothing is left to see of it.
export function frames(way: (t: number) => State, to: number, small: number) {
  const all: number[] = []
  for (let t = 0; t < 2; t += STEP) {
    const [value, speed] = way(t)
    all.push(value)
    if (t && Math.abs(value - to) < small && Math.abs(speed) < small * 20) break
  }
  all[all.length - 1] = to
  return all
}

export type Part = {
  node: HTMLElement
  key: "transform" | "translate" | "scale" | "opacity" | "width" | "height" | "clipPath"
  // "none" where nothing is moved, the element is then drawn as if it never had been.
  at: (value: number) => string
}
// One number that moves several things at once: with the finger or by a spring.
export class Glide {
  private value: number
  private run?: {
    all: Animation[]
    way: (t: number) => State
    to: number
  }
  constructor(
    public parts: Part[],
    start: number,
    // The smallest difference that can be seen.
    private small = 0.0015,
  ) {
    this.value = start
  }
  get state(): State {
    if (!this.run) return [this.value, 0]
    const time = Number(this.run.all[0]?.currentTime ?? 0) / 1000
    return this.run.way(time)
  }
  // Where it is going, or where it stands.
  get goal() {
    return this.run?.to ?? this.value
  }
  put(value: number) {
    this.halt()
    this.value = value
    for (const { node, key, at } of this.parts) node.style[key] = at(value)
  }
  // The finger takes it where it is just now.
  stop() {
    const [value, speed] = this.state
    this.put(value)
    return speed
  }
  private halt() {
    const { run } = this
    this.run = undefined
    run?.all.forEach((a) => {
      a.onfinish = null
      a.cancel()
    })
  }
  go(
    to: number,
    spring: Spring,
    { speed, done }: { speed?: number; done?: () => void } = {},
  ) {
    const [value, own] = this.state
    const way = path(spring, value, to, speed ?? own)
    const steps = frames(way, to, this.small)
    this.halt()
    this.value = to
    const time = {
      duration: (steps.length - 1) * STEP * 1000,
      fill: "both",
    } as const
    const all = this.parts.map(({ node, key, at }) =>
      node.animate({ [key]: steps.map(at) }, time),
    )
    const run = { all, way, to }
    this.run = run
    const end = () => {
      if (this.run !== run) return
      this.put(to)
      done?.()
    }
    if (!all.length) return end()
    all[0].onfinish = end
  }
}

// Beyond the edge it follows the finger more and more unwillingly, as scrolling does.
export const rubber = (by: number, size: number) =>
  (1 - 1 / ((Math.abs(by) * 0.55) / size + 1)) * size * Math.sign(by)
