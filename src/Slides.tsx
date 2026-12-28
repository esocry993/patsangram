import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import type { Shot } from "./gallery"
import { source } from "./Media"
import { still } from "./motion"
import { tap } from "./phone"
import { Ring } from "./player"
import { Glide, rubber, springs, type Part } from "./spring"

// The photos and videos on the phone. A picture grows out of its place in the chat and goes
// back there, the others stand beside it, two fingers enlarge it. Everything follows the
// finger and can be caught while it moves.
type Slide = Shot & { id: number }
type Zoom = { s: number; x: number; y: number }
// Where the slide is: moved, made smaller, cut from the sides, with round corners.
type Pose = Zoom & { t: number; l: number; q: number }
const GAP = 20
const SLOP = 8
const DEEP = 5
const home: Zoom = { s: 1, x: 0, y: 0 }
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const between = <T extends Record<string, number>>(a: T, b: T, p: number) =>
  Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k], p)])) as T
const moved = ({ s, x, y }: Zoom) =>
  s === 1 && !x && !y ? "none" : `translate(${x}px, ${y}px) scale(${s})`
const cut = ({ t, l, q }: Pose) =>
  t || l || q ? `inset(${t}px ${l}px round ${Math.max(0, q)}px)` : "none"

// The small picture it has come from, if it is on the screen.
function origin(key: string, profile: boolean) {
  const all = [
    ...document.querySelectorAll<HTMLElement>(
      `[data-shot="${CSS.escape(key)}"]${profile ? ', [data-shot="face"]' : ""}`,
    ),
  ]
  return all.findLast((e) => {
    const { top, bottom, width } = e.getBoundingClientRect()
    return (
      width > 0 &&
      bottom > 40 &&
      top < innerHeight - 40 &&
      !e.closest("[inert]")
    )
  })
}

export function Slides({
  items,
  index,
  quarter,
  profile,
  loaded,
  fresh,
  leave,
  step,
  done,
  bare,
  film,
}: {
  items: Slide[]
  index: number
  // Turned by quarters against the clock.
  quarter: number
  // Photos of a person: they come out of the face.
  profile: boolean
  loaded: Record<string, boolean>
  // It has just been opened, and not come back from the drawing.
  fresh: RefObject<boolean>
  // The way out, for the buttons.
  leave: RefObject<(() => void) | undefined>
  step: (by: number) => void
  done: () => void
  bare: () => void
  film: (slide: Slide) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const dark = useRef<HTMLElement>(null)
  const sign = useRef<HTMLDivElement>(null)
  const shot = items[index]
  // Every photo keeps its place on the line, whatever is found before it.
  const was = useRef({ id: shot.id, place: 0 })
  if (was.current.id !== shot.id) {
    const before = items.findIndex((s) => s.id === was.current.id)
    const by = before < 0 || index > before ? 1 : -1
    was.current = { id: shot.id, place: was.current.place + by }
  }
  const { place } = was.current
  const [screen, setScreen] = useState([innerWidth, innerHeight])
  useEffect(() => {
    const fit = () => setScreen([innerWidth, innerHeight])
    window.addEventListener("resize", fit)
    return () => window.removeEventListener("resize", fit)
  }, [])
  // A photo of a profile does not say how large it is.
  const [sizes, setSizes] = useState<Record<string, [number, number]>>({})
  const [wide, high] = screen
  const measure = (s: Slide, turned: boolean) => {
    const [w, h] =
      s.file.width && s.file.height
        ? [s.file.width, s.file.height]
        : (sizes[s.file.key] ?? [1, 1])
    const k = turned
      ? Math.min(wide / h, high / w)
      : Math.min(wide / w, high / h)
    return [w * k, h * k]
  }
  const [w, h] = measure(shot, quarter % 2 > 0)
  // How large the picture is seen while nothing is enlarged.
  const seen = quarter % 2 ? [h, w] : [w, h]

  const now = useRef({ items, index, place, seen, profile, step, done, bare })
  now.current = { items, index, place, seen, profile, step, done, bare }
  const glide = useRef<Glide>(undefined)
  const thrown = useRef(0)
  useLayoutEffect(() => {
    glide.current = new Glide(
      [
        {
          node: track.current!,
          key: "transform",
          at: (v) => `translateX(${-v * (innerWidth + GAP)}px)`,
        },
      ],
      now.current.place,
      0.0008,
    )
    glide.current.put(now.current.place)
  }, [])
  useLayoutEffect(() => {
    const line = glide.current!
    if (line.goal === place && line.state[0] === place) return
    if (still()) return line.put(place)
    line.go(place, springs.page, { speed: thrown.current || undefined })
    thrown.current = 0
  }, [place])
  useLayoutEffect(() => glide.current!.put(now.current.place), [wide])

  useLayoutEffect(() => {
    const area = box.current!
    const line = glide.current!
    const frame = area.closest<HTMLElement>(".viewer")!
    const slide = () => area.querySelector<HTMLElement>("[data-here]")!
    const lens = () => slide().firstElementChild as HTMLElement
    let zoom = home
    let turn: Glide | undefined
    let pose: Pose = { ...home, t: 0, l: 0, q: 0 }
    let flight: Glide | undefined
    let shade = 1
    let gone = false
    let hidden: HTMLElement | undefined

    const hide = (el?: HTMLElement) => {
      if (hidden && hidden !== el) hidden.style.visibility = ""
      hidden = el
      if (el) el.style.visibility = "hidden"
    }
    const flying = (on: boolean) => frame.toggleAttribute("data-flying", on)
    const whole = (): Pose => {
      const [w, h] = now.current.seen
      return {
        ...home,
        t: Math.max(0, (innerHeight - h) / 2),
        l: Math.max(0, (innerWidth - w) / 2),
        q: 0,
      }
    }
    const small = (el: HTMLElement): Pose => {
      const [w, h] = now.current.seen
      const r = el.getBoundingClientRect()
      const s = Math.max(r.width / w, r.height / h)
      const round = getComputedStyle(el).borderTopLeftRadius
      const q = round.endsWith("%")
        ? (Math.min(r.width, r.height) * parseFloat(round)) / 100
        : parseFloat(round) || 0
      return {
        s,
        x: r.left + r.width / 2 - innerWidth / 2,
        y: r.top + r.height / 2 - innerHeight / 2,
        t: (innerHeight - r.height / s) / 2,
        l: (innerWidth - r.width / s) / 2,
        q: q / s,
      }
    }
    function lay(p: Pose, light: number) {
      pose = p
      shade = light
      const el = slide()
      el.style.transform = moved(p)
      el.style.clipPath = cut(p)
      dark.current!.style.opacity = String(light)
    }
    // From one place to another, the finger may stop it half way.
    function fly(
      from: Pose,
      to: Pose,
      light: number,
      { spring = springs.page, speed = 0, fade = false, end = () => {} } = {},
    ) {
      const el = slide()
      const start = shade
      const parts: Part[] = [
        { node: el, key: "transform", at: (p) => moved(between(from, to, p)) },
        { node: el, key: "clipPath", at: (p) => cut(between(from, to, p)) },
        {
          node: dark.current!,
          key: "opacity",
          at: (p) =>
            String(Math.min(1, Math.max(0, mix(start, light, Math.min(1, p))))),
        },
      ]
      if (fade)
        parts.push({
          node: el,
          key: "opacity",
          at: (p) => String(Math.max(0, 1 - p * 1.3)),
        })
      const own = new Glide(parts, 0)
      flight = own
      catching = () => {
        const [p] = own.state
        own.stop()
        flight = undefined
        lay(between(from, to, p), mix(start, light, Math.min(1, p)))
      }
      own.go(1, spring, {
        speed,
        done() {
          flight = undefined
          lay(to, light)
          end()
        },
      })
    }
    let catching = () => {}
    const settle = (speed = 0) =>
      fly({ ...pose }, { ...home, t: 0, l: 0, q: 0 }, 1, {
        spring: springs.back,
        speed,
        end: () => flying(false),
      })

    function away(speed = 0) {
      if (gone) return
      gone = true
      rushed(false)
      if (flight) catching()
      flying(true)
      if (still()) return now.current.done()
      const { items, index, profile } = now.current
      const from = origin(items[index].file.key, profile)
      hide(from)
      magnify(home)
      const full = whole()
      const start = { ...pose, t: full.t, l: full.l }
      const dragged = pose.y || pose.x || pose.s !== 1
      const to = from
        ? small(from)
        : dragged
          ? { ...start, y: Math.sign(pose.y || 1) * innerHeight }
          : { ...start, s: 0.88 }
      fly(start, to, 0, {
        spring: from ? { response: 0.4, ratio: 0.86 } : springs.back,
        speed: Math.min(9, speed),
        fade: !from,
        end() {
          hide()
          now.current.done()
        },
      })
    }
    leave.current = () => away()

    // The enlarging.
    function put(z: Zoom) {
      zoom = z
      lens().style.transform = moved(z)
      frame.toggleAttribute("data-zoomed", z.s > 1.01)
    }
    function edges(s: number) {
      const [w, h] = now.current.seen
      return [
        Math.max(0, (w * s - innerWidth) / 2),
        Math.max(0, (h * s - innerHeight) / 2),
      ]
    }
    const inside = (z: Zoom): Zoom => {
      const s = Math.min(DEEP, Math.max(1, z.s))
      const [x, y] = edges(s)
      return {
        s,
        x: Math.min(x, Math.max(-x, z.x)),
        y: Math.min(y, Math.max(-y, z.y)),
      }
    }
    const loose = (at: number, edge: number, size: number) =>
      Math.abs(at) <= edge
        ? at
        : Math.sign(at) * edge + rubber(at - Math.sign(at) * edge, size)
    function halt() {
      if (!turn) return
      const [p] = turn.state
      turn.stop()
      turn = undefined
      put(between(path[0], path[1], p))
    }
    let path = [home, home]
    function magnify(to: Zoom, spring = springs.back) {
      halt()
      if (to.s === zoom.s && to.x === zoom.x && to.y === zoom.y) return
      if (still()) return put(to)
      const from = zoom
      path = [from, to]
      turn = new Glide(
        [
          {
            node: lens(),
            key: "transform",
            at: (p) => moved(between(from, to, p)),
          },
        ],
        0,
      )
      frame.toggleAttribute("data-zoomed", to.s > 1.01)
      turn.go(1, spring, {
        done() {
          turn = undefined
          put(to)
        },
      })
    }

    // A video that is held goes faster, sideways the finger chooses how fast.
    let usual = 1
    let rate = 0
    function rushed(on: boolean) {
      const video = slide()?.querySelector("video")
      if (on && video && !video.paused) {
        usual = video.playbackRate
        rate = 2
        tap()
        frame.dataset.rush = "first"
      } else if (rate && video) {
        video.playbackRate = usual
        rate = 0
        delete frame.dataset.rush
      }
      if (rate) hurry(2)
      return rate > 0
    }
    function hurry(to: number) {
      const next = Math.round(Math.min(3, Math.max(0.5, to)) * 10) / 10
      const video = slide().querySelector("video")
      if (!video) return
      if (next !== rate) tap()
      rate = next
      video.playbackRate = next
      const text = String(next).replace(".", ",") + "×"
      sign.current!.firstElementChild!.textContent = text
    }

    type Mode = "" | "wait" | "side" | "drag" | "pan" | "pinch" | "rush"
    let mode: Mode = ""
    let start = { x: 0, y: 0, gap: 0, zoom: home, line: 0, pose, time: 0 }
    let trail: { x: number; y: number; time: number }[] = []
    let timer = 0
    let tapped = { time: 0, x: 0, y: 0, timer: 0 }
    const middle = (t: TouchList) => {
      const b = t[1] ?? t[0]
      return {
        x: (t[0].clientX + b.clientX) / 2 - innerWidth / 2,
        y: (t[0].clientY + b.clientY) / 2 - innerHeight / 2,
      }
    }
    const apart = (t: TouchList) =>
      t[1]
        ? Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
        : 0
    function hold(e: TouchEvent, next: Mode) {
      mode = next
      start = {
        ...middle(e.touches),
        gap: apart(e.touches),
        zoom,
        line: line.state[0],
        pose,
        time: e.timeStamp,
      }
      trail = [{ x: start.x, y: start.y, time: e.timeStamp }]
    }
    const down = (e: TouchEvent) => {
      if (gone) return
      clearTimeout(timer)
      if (mode === "rush") return
      halt()
      if (flight) {
        catching()
        return hold(e, e.touches.length > 1 ? "pinch" : "drag")
      }
      if (e.touches.length > 1) {
        if (mode === "side" || mode === "drag") return
        line.go(now.current.place, springs.back)
        return hold(e, "pinch")
      }
      const running = Math.abs(line.state[0] - now.current.place) > 0.004
      if (running) {
        line.stop()
        return hold(e, "side")
      }
      hold(e, "wait")
      timer = window.setTimeout(() => {
        if (mode === "wait" && zoom.s === 1 && rushed(true)) mode = "rush"
      }, 320)
    }
    const move = (e: TouchEvent) => {
      if (gone || !mode) return
      if (e.cancelable) e.preventDefault()
      const at = middle(e.touches)
      let [dx, dy] = [at.x - start.x, at.y - start.y]
      if (mode === "wait") {
        if (Math.hypot(dx, dy) < SLOP) return
        clearTimeout(timer)
        const side = Math.abs(dx) > Math.abs(dy)
        hold(e, zoom.s > 1 ? "pan" : side ? "side" : "drag")
        if ((mode as Mode) === "drag") {
          flying(true)
          const { items, index, profile } = now.current
          hide(origin(items[index].file.key, profile))
        }
        dx = dy = 0
      }
      trail.push({ ...at, time: e.timeStamp })
      while (trail.length > 2 && e.timeStamp - trail[0].time > 90) trail.shift()
      if (mode === "rush") return hurry(2 + dx / 70)
      if (mode === "side") {
        const { items, index, place } = now.current
        let to = start.line - dx / (innerWidth + GAP)
        const over = to - place
        if ((over < 0 && index <= 0) || (over > 0 && index >= items.length - 1))
          to = place + rubber(over, 0.42)
        return line.put(to)
      }
      if (mode === "drag") {
        const y = start.pose.y + dy
        const far = Math.abs(y)
        return lay(
          {
            ...pose,
            x: start.pose.x + dx,
            y,
            s: Math.min(start.pose.s, 1 - Math.min(0.32, far / 1500)),
          },
          1 - Math.min(0.85, far / 460),
        )
      }
      const { zoom: z } = start
      if (mode === "pan") {
        const [x, y] = edges(z.s)
        return put({
          s: z.s,
          x: loose(z.x + dx, x, 180),
          y: loose(z.y + dy, y, 180),
        })
      }
      const k = apart(e.touches) / (start.gap || 1)
      let s = z.s * k
      // Smaller than the screen: it is taken in the fingers and may be let go.
      if (s < 1 && z.s === 1) {
        flying(true)
        if (zoom.s !== 1) put(home)
        return lay(
          {
            ...pose,
            s,
            x: at.x - start.x * s,
            y: at.y - start.y * s,
          },
          Math.max(0.15, 1 - (1 - s) * 1.6),
        )
      }
      if (pose.s !== 1) lay({ ...home, t: 0, l: 0, q: 0 }, 1)
      if (s < 1) s = 1 - (1 - s) * 0.4
      if (s > DEEP) s = DEEP + (s - DEEP) * 0.25
      const grown = s / z.s
      put({
        s,
        x: at.x - (start.x - z.x) * grown,
        y: at.y - (start.y - z.y) * grown,
      })
    }
    const up = (e: TouchEvent) => {
      clearTimeout(timer)
      if (gone || !mode) return
      if (mode === "rush") {
        if (e.touches.length) return
        mode = ""
        // The press that has hurried it is not a tap.
        if (e.cancelable) e.preventDefault()
        return void rushed(false)
      }
      const was = mode
      const [first, last] = [trail[0], trail[trail.length - 1]]
      const spent = last.time - first.time
      const rested = e.timeStamp - last.time > 80
      const pace = (a: number, b: number) =>
        spent > 0 && !rested ? (b - a) / spent : 0
      const speed = { x: pace(first.x, last.x), y: pace(first.y, last.y) }
      if (e.touches.length) {
        if (was === "pinch" && pose.s === 1 && zoom.s > 1) hold(e, "pan")
        return
      }
      mode = ""
      if (was === "wait") return touch(e)
      if (was === "side") {
        const { items, index, place, step } = now.current
        const by = line.state[0] - place
        const fast = (-speed.x * 1000) / innerWidth
        const to =
          Math.abs(speed.x) > 0.35
            ? Math.sign(fast)
            : Math.abs(by) > 0.5
              ? Math.sign(by)
              : 0
        thrown.current = fast
        if (to && items[index + to] && Math.sign(by || to) === to) {
          hide()
          put(home)
          return step(to)
        }
        thrown.current = 0
        return line.go(place, springs.back, { speed: fast })
      }
      if (was === "drag" || pose.s !== 1) {
        const far = Math.abs(pose.y) > 120 || Math.abs(speed.y) > 0.55
        if (was === "drag" ? far : pose.s < 0.82)
          return away(Math.abs(speed.y) * 2.4)
        return settle(Math.abs(speed.y))
      }
      // It rolls on a little and stops at its edges.
      magnify(
        inside({
          s: zoom.s,
          x: zoom.x + (was === "pan" ? speed.x * 260 : 0),
          y: zoom.y + (was === "pan" ? speed.y * 260 : 0),
        }),
        was === "pan" ? { response: 0.6, ratio: 1 } : springs.back,
      )
    }
    function touch(e: TouchEvent) {
      const { x, y } = start
      const again =
        e.timeStamp - tapped.time < 280 &&
        Math.hypot(x - tapped.x, y - tapped.y) < 40
      clearTimeout(tapped.timer)
      tapped = { time: again ? 0 : e.timeStamp, x, y, timer: 0 }
      if (!again) {
        tapped.timer = window.setTimeout(() => !gone && now.current.bare(), 285)
        return
      }
      if (zoom.s > 1) return magnify(home)
      const [w, h] = now.current.seen
      // So that it fills the screen, when that is more than a little.
      const fill = Math.max(innerWidth / w, innerHeight / h)
      const s = fill > 1.4 && fill < DEEP ? fill : 2.5
      magnify(inside({ s, x: x * (1 - s), y: y * (1 - s) }))
    }
    // A finger that hurries a video opens no menu.
    const menu = (e: Event) => {
      if (mode !== "rush") return
      e.preventDefault()
      e.stopPropagation()
    }
    area.addEventListener("touchstart", down, { passive: true })
    area.addEventListener("touchmove", move, { passive: false })
    area.addEventListener("touchend", up)
    area.addEventListener("touchcancel", up)
    area.addEventListener("contextmenu", menu)

    if (fresh.current) {
      const { items, index, profile } = now.current
      const from = origin(items[index].file.key, profile)
      if (still()) lay(pose, 1)
      else {
        flying(true)
        hide(from)
        const full = whole()
        shade = 0
        const start = from ? small(from) : { ...full, s: 0.9 }
        fly(start, full, 1, {
          spring: { response: 0.42, ratio: 0.88 },
          end() {
            lay({ ...home, t: 0, l: 0, q: 0 }, 1)
            flying(false)
          },
        })
        if (!from) slide().animate({ opacity: [0, 1] }, 180)
      }
      fresh.current = false
    }
    return () => {
      clearTimeout(timer)
      clearTimeout(tapped.timer)
      flight?.stop()
      hide()
      flying(false)
      leave.current = undefined
      delete frame.dataset.rush
      frame.removeAttribute("data-zoomed")
      area.removeEventListener("touchstart", down)
      area.removeEventListener("touchmove", move)
      area.removeEventListener("touchend", up)
      area.removeEventListener("touchcancel", up)
      area.removeEventListener("contextmenu", menu)
    }
  }, [])
  return (
    <div className="slides" ref={box}>
      <i className="slides-dark" ref={dark} />
      <div className="slides-track" ref={track}>
        {[-1, 0, 1].map((d) => {
          const s = items[index + d]
          if (!s) return null
          const { file } = s
          const turns = d ? 0 : quarter
          const [w, h] = measure(s, turns % 2 > 0)
          const ready = file.ready || !!loaded[file.key]
          return (
            <div
              key={s.id}
              className="slide"
              data-here={d ? undefined : ""}
              style={{ left: (place + d) * (wide + GAP) }}
            >
              <div className="slide-lens">
                <div
                  className="slide-media"
                  style={{
                    width: w,
                    height: h,
                    rotate: turns ? -90 * turns + "deg" : undefined,
                    backgroundImage: file.mini
                      ? `url("data:image/jpeg;base64,${file.mini}")`
                      : undefined,
                  }}
                >
                  {!ready ? null : file.kind === "photo" ? (
                    <img
                      src={source(file.key)}
                      alt="Фотография"
                      draggable={false}
                      onLoad={({ currentTarget: i }) => {
                        if (file.width && file.height) return
                        const size: [number, number] = [
                          i.naturalWidth,
                          i.naturalHeight,
                        ]
                        setSizes((old) => ({ ...old, [file.key]: size }))
                      }}
                    />
                  ) : d ? (
                    <video src={source(file.key)} preload="metadata" muted />
                  ) : (
                    film(s)
                  )}
                </div>
              </div>
              {!ready && !d && (
                <span className="slide-wait">
                  <Ring value={file.progress ?? 0} size={52} />
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className="rush" ref={sign} role="status">
        <b />
        <small>Ведите в сторону, чтобы менять скорость</small>
      </div>
    </div>
  )
}
