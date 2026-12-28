import { useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { Seek, toggle, useTrack } from "./player"
import { bars } from "./wave"
import { length } from "./when"

const BAR = 2.5
const STEP = 5
// One bar for so many milliseconds.
const PACE = 70

// The voice while it is recorded: it runs evenly from the right to the left, every bar
// grows out of the line softly. Drawn by itself, React has no part in the frames.
export function LiveWave({ level }: { level: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const now = useRef(level)
  now.current = level
  useEffect(() => {
    const canvas = ref.current!
    const g = canvas.getContext("2d")!
    const k = Math.min(2, devicePixelRatio || 1)
    let [w, h] = [0, 0]
    const fit = () => {
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = w * k
      canvas.height = h * k
    }
    const watcher = new ResizeObserver(fit)
    watcher.observe(canvas)
    fit()
    const colour = getComputedStyle(canvas).color
    // What was said, the newest at the end, and how high each bar is drawn already.
    const heard: { to: number; is: number }[] = []
    let [last, turn, soft, peak, frame] = [performance.now(), 0, 0, 0, 0]
    const draw = (time: number) => {
      const passed = Math.min(100, Math.max(0, time - last))
      last = time
      // The ear hears a ratio, not a difference.
      const loud = Math.min(1, Math.sqrt(now.current() * 2.2))
      soft += (loud - soft) * Math.min(1, passed / 45)
      peak = Math.max(peak, soft)
      turn += passed
      while (turn >= PACE) {
        turn -= PACE
        heard.push({ to: peak, is: 0 })
        peak = soft
        if (heard.length > w / STEP + 2) heard.shift()
      }
      const shift = (turn / PACE) * STEP
      g.setTransform(k, 0, 0, k, 0, 0)
      g.clearRect(0, 0, w, h)
      g.fillStyle = colour
      heard.forEach((b, i) => {
        b.is += (b.to - b.is) * Math.min(1, passed / 70)
        const x = w - (heard.length - i) * STEP - shift + STEP
        const high = BAR + b.is * (h - BAR)
        g.globalAlpha = 0.45 + 0.55 * Math.min(1, b.is * 1.6)
        g.beginPath()
        g.roundRect(x, (h - high) / 2, BAR, high, BAR / 2)
        g.fill()
      })
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      watcher.disconnect()
    }
  }, [])
  return <canvas ref={ref} className="live-wave" aria-hidden />
}

// What was recorded, over the whole line: the button, the voice and its length.
export function Recorded({
  id,
  src,
  duration,
  waveform,
}: {
  id: string
  src: string
  duration: number
  waveform: string
}) {
  const now = useTrack(id)
  const mine = now.id === id
  const whole = (mine && now.duration) || duration
  const share = mine && whole ? Math.min(1, now.time / whole) : 0
  const box = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(60)
  useEffect(() => {
    const watcher = new ResizeObserver(([e]) =>
      setCount(Math.max(12, Math.floor((e.contentRect.width - 90) / STEP))),
    )
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [])
  const shape = bars(waveform, count)
  return (
    <div className="recorded" ref={box}>
      <button
        type="button"
        aria-label={mine && now.playing ? "Пауза" : "Слушать"}
        onClick={() =>
          toggle({
            id,
            key: "",
            src,
            duration,
            ready: true,
            title: "",
            note: "",
          })
        }
      >
        <Icon name={mine && now.playing ? "pause" : "play"} size={20} />
      </button>
      <Seek id={id} duration={duration} className="wave">
        {shape.map((h, i) => (
          <i
            key={i}
            className={i / shape.length < share ? "past" : undefined}
            style={{ height: 3 + h * 17 }}
          />
        ))}
      </Seek>
      <small>{length(mine && now.time ? now.time : whole)}</small>
    </div>
  )
}
