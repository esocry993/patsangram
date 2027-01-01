import { useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { picture } from "./native"
import { sideways } from "./Stickers"

type Tool = "pen" | "marker" | "line" | "rubber" | "crop"
const tools: [Tool, string][] = [
  ["pen", "Кисть"],
  ["marker", "Маркер"],
  ["line", "Стрелка"],
  ["rubber", "Ластик"],
  ["crop", "Обрезать"],
]
const colors = [
  "#ffffff",
  "#111111",
  "#ff3b30",
  "#ff9500",
  "#ffcc00",
  "#34c759",
  "#30a5f5",
  "#8b5cf6",
  "#ff5fa2",
]
// The picture as it is, and the same without anything drawn, for the rubber.
type State = { art: HTMLCanvasElement; bare: HTMLCanvasElement }
type Frame = { x: number; y: number; w: number; h: number }
const whole: Frame = { x: 0, y: 0, w: 1, h: 1 }
const STEPS = 14
const sheet = (w: number, h: number) =>
  Object.assign(document.createElement("canvas"), { width: w, height: h })
function copy(from: HTMLCanvasElement) {
  const to = sheet(from.width, from.height)
  to.getContext("2d")!.drawImage(from, 0, 0)
  return to
}

// Drawing on a photo, turning and cropping it. The original stays as it is.
export function PhotoEditor({
  src,
  ready,
  save,
  close,
}: {
  src: string
  // Where the picture goes when it is finished, if it can go there.
  ready?: {
    label: string
    title?: string
    run: (picture: Blob) => Promise<void>
  }
  save?: (picture: Blob) => Promise<void>
  close: () => void
}) {
  const view = useRef<HTMLCanvasElement>(null)
  const state = useRef<State>(undefined)
  const past = useRef<State[]>([])
  const future = useRef<State[]>([])
  const [tool, setTool] = useState<Tool>("pen")
  const [color, setColor] = useState("#ff3b30")
  const [width, setWidth] = useState(12)
  const [frame, setFrame] = useState(whole)
  const [, redraw] = useState(0)
  const [busy, setBusy] = useState(true)
  const saving = busy && !!state.current
  const [error, setError] = useState("")
  const show = () => {
    const box = view.current
    const { art } = state.current ?? {}
    if (!box || !art) return
    if (box.width !== art.width || box.height !== art.height)
      Object.assign(box, { width: art.width, height: art.height })
    box.getContext("2d")!.drawImage(art, 0, 0)
  }
  useEffect(() => {
    let live = true
    picture(src)
      .then((image) => {
        if (!live) return
        const large = Math.max(image.naturalWidth, image.naturalHeight)
        const scale = Math.min(1, 2560 / large)
        const art = sheet(
          Math.round(image.naturalWidth * scale),
          Math.round(image.naturalHeight * scale),
        )
        art.getContext("2d")!.drawImage(image, 0, 0, art.width, art.height)
        state.current = { art, bare: copy(art) }
        setBusy(false)
        show()
      })
      .catch(() => live && setError("Не удалось открыть фото."))
    return () => {
      live = false
    }
  }, [])
  function put(next: State) {
    past.current = [...past.current.slice(1 - STEPS), state.current!]
    future.current = []
    state.current = next
    show()
    redraw((n) => n + 1)
  }
  function travel(from: typeof past, to: typeof past) {
    const step = from.current.at(-1)
    if (!step) return
    from.current = from.current.slice(0, -1)
    to.current = [...to.current, state.current!]
    state.current = step
    setFrame(whole)
    show()
    redraw((n) => n + 1)
  }
  // Both pictures are changed in the same way.
  const each = (change: (from: HTMLCanvasElement) => HTMLCanvasElement) => {
    const { art, bare } = state.current!
    put({ art: change(art), bare: change(bare) })
    setFrame(whole)
  }
  const turn = () =>
    each((from) => {
      const to = sheet(from.height, from.width)
      const g = to.getContext("2d")!
      g.translate(0, to.height)
      g.rotate(-Math.PI / 2)
      g.drawImage(from, 0, 0)
      return to
    })
  const flip = () =>
    each((from) => {
      const to = sheet(from.width, from.height)
      const g = to.getContext("2d")!
      g.translate(to.width, 0)
      g.scale(-1, 1)
      g.drawImage(from, 0, 0)
      return to
    })
  const cropped = frame.w < 0.999 || frame.h < 0.999
  const crop = () =>
    each((from) => {
      const w = Math.max(1, Math.round(from.width * frame.w))
      const h = Math.max(1, Math.round(from.height * frame.h))
      const to = sheet(w, h)
      const x = Math.round(from.width * frame.x)
      const y = Math.round(from.height * frame.y)
      to.getContext("2d")!.drawImage(from, x, y, w, h, 0, 0, w, h)
      return to
    })
  // One line: it is drawn on a sheet of its own and laid over the picture at the end.
  const line = useRef<{ x: number; y: number }[]>(undefined)
  function stroke(points: { x: number; y: number }[]) {
    const { art, bare } = state.current!
    const over = sheet(art.width, art.height)
    const g = over.getContext("2d")!
    const rate = art.width / view.current!.getBoundingClientRect().width
    const thick = width * rate * (tool === "marker" ? 1.8 : 1)
    g.lineCap = g.lineJoin = "round"
    g.strokeStyle = g.fillStyle = tool === "rubber" ? "#000" : color
    g.lineWidth = tool === "rubber" ? thick * 1.6 : thick
    const [first] = points
    const last = points.at(-1)!
    g.beginPath()
    if (tool === "line") {
      const angle = Math.atan2(last.y - first.y, last.x - first.x)
      const head = thick * 3.2
      g.moveTo(first.x, first.y)
      g.lineTo(last.x, last.y)
      for (const side of [0.5, -0.5]) {
        g.moveTo(last.x, last.y)
        g.lineTo(
          last.x - head * Math.cos(angle + side),
          last.y - head * Math.sin(angle + side),
        )
      }
    } else {
      // Through the middles of the segments, so that there are no corners.
      g.moveTo(first.x, first.y)
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]]
        g.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
      }
      g.lineTo(last.x + 0.01, last.y)
    }
    g.stroke()
    if (tool === "rubber") {
      g.globalCompositeOperation = "source-in"
      g.drawImage(bare, 0, 0)
    }
    return over
  }
  const lay = (to: HTMLCanvasElement, over: HTMLCanvasElement) => {
    const g = to.getContext("2d")!
    g.globalAlpha = tool === "marker" ? 0.45 : 1
    g.drawImage(over, 0, 0)
    g.globalAlpha = 1
  }
  const spot = (e: React.PointerEvent) => {
    const box = view.current!.getBoundingClientRect()
    const rate = view.current!.width / box.width
    return {
      x: (e.clientX - box.left) * rate,
      y: (e.clientY - box.top) * rate,
    }
  }
  const waiting = useRef(0)
  function draw(e: React.PointerEvent) {
    if (!line.current) return
    line.current.push(spot(e))
    // Not more often than the screen shows it.
    waiting.current ||= requestAnimationFrame(() => {
      waiting.current = 0
      if (!line.current) return
      show()
      lay(view.current!, stroke(line.current))
    })
  }
  function finish() {
    const points = line.current
    line.current = undefined
    if (!points) return
    const art = copy(state.current!.art)
    lay(art, stroke(points))
    put({ art, bare: state.current!.bare })
  }
  async function done(what: (picture: Blob) => Promise<void>) {
    if (busy) return
    if (cropped) crop()
    setBusy(true)
    setError("")
    try {
      // A JPEG has no clear places, they would turn black.
      const { art } = state.current!
      const whole = sheet(art.width, art.height)
      const g = whole.getContext("2d")!
      g.fillStyle = "#fff"
      g.fillRect(0, 0, whole.width, whole.height)
      g.drawImage(art, 0, 0)
      const blob = await new Promise<Blob | null>((made) =>
        whole.toBlob(made, "image/jpeg", 0.92),
      )
      if (!blob) throw Error("empty")
      await what(blob)
    } catch {
      setError("Не получилось. Попробуйте ещё раз.")
    }
    setBusy(false)
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation()
        // Otherwise the window under the editor would be closed by the same press.
        e.preventDefault()
        if (saving) return
        if (cropped) setFrame(whole)
        else close()
      }
      if (e.ctrlKey && e.code === "KeyZ")
        e.shiftKey ? travel(future, past) : travel(past, future)
      if (e.ctrlKey && e.code === "KeyY") travel(future, past)
    }
    window.addEventListener("keydown", keys, true)
    return () => window.removeEventListener("keydown", keys, true)
  })
  return (
    <div className="photo-editor">
      <div className="easel">
        <div className="canvas">
          <canvas
            ref={view}
            data-tool={tool}
            aria-label="Фото для рисования"
            onPointerDown={(e) => {
              if (busy || e.button || tool === "crop") return
              e.currentTarget.setPointerCapture(e.pointerId)
              line.current = [spot(e)]
              draw(e)
            }}
            onPointerMove={draw}
            onPointerUp={finish}
            onPointerCancel={finish}
          />
          {tool === "crop" && !busy && (
            <Cropping frame={frame} change={setFrame} />
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {tool === "crop" ? (
        <div className="paints">
          <span>Потяните за края рамки</span>
          <button className="text" disabled={!cropped || busy} onClick={crop}>
            Обрезать
          </button>
        </div>
      ) : (
        <div className="paints" onWheel={sideways}>
          {colors.map((c) => (
            <button
              key={c}
              className="paint"
              style={{ backgroundColor: c }}
              aria-label={"Цвет " + c}
              aria-pressed={color === c}
              disabled={tool === "rubber"}
              onClick={() => setColor(c)}
            />
          ))}
          <label className="paint any" title="Свой цвет">
            <input
              type="color"
              value={color}
              aria-label="Свой цвет"
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
          <input
            type="range"
            aria-label="Толщина"
            min={3}
            max={42}
            value={width}
            onChange={(e) => setWidth(Number(e.target.value))}
          />
        </div>
      )}
      <div className="easel-bar">
        <button className="text" disabled={saving} onClick={close}>
          Отмена
        </button>
        <div onWheel={sideways}>
          {tools.map(([name, label]) => (
            <button
              key={name}
              className="flat"
              title={label}
              aria-label={label}
              aria-pressed={tool === name}
              onClick={() => {
                setTool(name)
                setFrame(whole)
              }}
            >
              <Icon name={name === "pen" ? "brush" : name} />
            </button>
          ))}
          <i />
          <button
            className="flat"
            title="Повернуть"
            aria-label="Повернуть"
            disabled={busy}
            onClick={turn}
          >
            <Icon name="turn" />
          </button>
          <button
            className="flat"
            title="Отразить"
            aria-label="Отразить"
            disabled={busy}
            onClick={flip}
          >
            <Icon name="flip" />
          </button>
          <i />
          <button
            className="flat"
            title="Отменить (Ctrl+Z)"
            aria-label="Отменить"
            disabled={!past.current.length}
            onClick={() => travel(past, future)}
          >
            <Icon name="undo" />
          </button>
          <button
            className="flat"
            title="Вернуть (Ctrl+Y)"
            aria-label="Вернуть"
            disabled={!future.current.length}
            onClick={() => travel(future, past)}
          >
            <Icon name="redo" />
          </button>
        </div>
        <span>
          {save && (
            <button
              className="text"
              disabled={busy}
              onClick={() => void done(save)}
            >
              Сохранить
            </button>
          )}
          {ready && (
            <button
              className="primary"
              title={ready.title}
              disabled={busy}
              onClick={() => void done(ready.run)}
            >
              {ready.label}
            </button>
          )}
        </span>
      </div>
    </div>
  )
}

const corners = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]
function Cropping({
  frame: f,
  change,
}: {
  frame: Frame
  change: (f: Frame) => void
}) {
  const from = useRef<{ x: number; y: number; frame: Frame; part: string }>(
    undefined,
  )
  const box = useRef<HTMLDivElement>(null)
  const down = (part: string) => (e: React.PointerEvent) => {
    e.stopPropagation()
    box.current!.setPointerCapture(e.pointerId)
    from.current = { x: e.clientX, y: e.clientY, frame: f, part }
  }
  function move(e: React.PointerEvent) {
    if (!from.current) return
    const { frame: old, part, x, y } = from.current
    const size = box.current!.getBoundingClientRect()
    const dx = (e.clientX - x) / size.width
    const dy = (e.clientY - y) / size.height
    const MIN = 0.06
    const keep = (v: number, a: number, b: number) =>
      Math.min(b, Math.max(a, v))
    if (part === "all")
      return change({
        ...old,
        x: keep(old.x + dx, 0, 1 - old.w),
        y: keep(old.y + dy, 0, 1 - old.h),
      })
    let [l, t, r, b] = [old.x, old.y, old.x + old.w, old.y + old.h]
    if (part.includes("w")) l = keep(l + dx, 0, r - MIN)
    if (part.includes("e")) r = keep(r + dx, l + MIN, 1)
    if (part.includes("n")) t = keep(t + dy, 0, b - MIN)
    if (part.includes("s")) b = keep(b + dy, t + MIN, 1)
    change({ x: l, y: t, w: r - l, h: b - t })
  }
  const percent = (n: number) => n * 100 + "%"
  return (
    <div
      className="cropping"
      ref={box}
      onPointerMove={move}
      onPointerUp={() => (from.current = undefined)}
      onPointerCancel={() => (from.current = undefined)}
    >
      <div
        className="crop-frame"
        style={{
          left: percent(f.x),
          top: percent(f.y),
          width: percent(f.w),
          height: percent(f.h),
        }}
        onPointerDown={down("all")}
      >
        {corners.map((c) => (
          <b key={c} data-at={c} onPointerDown={down(c)} />
        ))}
      </div>
    </div>
  )
}
