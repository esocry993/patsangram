import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from "react"
import { onLeave } from "./ipc"
import { still } from "./motion"
import { lift, portrait } from "./reel"
import { StickerArt } from "./StickerArt"
import { load, type Sticker } from "./Stickers"

// A sticker that is held grows out of its place to the middle of the window,
// and when it is let go it returns there. Nothing is sent by that.
type Held = { sticker: Sticker; tile: HTMLElement }
let held: Held | undefined
const listeners = new Set<() => void>()
function hold(next?: Held) {
  held = next
  listeners.forEach((f) => f())
}
onLeave(() => hold())
const watch = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

const HOLD = 230
// What a tile needs for it. A usual press stays a press.
export function useHold(sticker: Sticker, press: () => void) {
  const timer = useRef(0)
  const from = useRef<{ x: number; y: number }>(undefined)
  const used = useRef(false)
  const end = () => {
    clearTimeout(timer.current)
    from.current = undefined
    if (used.current) hold()
  }
  // A tile that has gone away does not leave its sticker in the air.
  useEffect(() => end, [])
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      used.current = false
      if (e.button) return
      const tile = e.currentTarget
      const { pointerId } = e
      from.current = { x: e.clientX, y: e.clientY }
      timer.current = window.setTimeout(() => {
        used.current = true
        tile.setPointerCapture(pointerId)
        hold({ sticker, tile })
      }, HOLD)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (used.current && held) {
        // The pointer leads from one sticker to another without letting go.
        const over = document.elementFromPoint(e.clientX, e.clientY)
        const tile = over?.closest<HTMLElement>("[data-sticker]")
        if (!tile || tile === held.tile) return
        const [file, emoji] = tile.dataset.sticker!.split(" ")
        hold({ sticker: { file: Number(file), emoji: emoji ?? "" }, tile })
        return
      }
      const at = from.current
      if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 8) end()
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClick: () => {
      if (!used.current) press()
      used.current = false
    },
    "data-sticker": sticker.file + " " + sticker.emoji,
  }
}

// The tile is empty while its sticker is in the air.
function raise(tile: HTMLElement, on: boolean) {
  tile.toggleAttribute("data-lifted", on)
  lift(tile, on)
}
const LONG = 260
const curve = "cubic-bezier(0.2, 1.15, 0.35, 1)"
// Lies above everything, also above open windows.
export function ZoomLayer() {
  const now = useSyncExternalStore(watch, () => held)
  // The last one is still seen on its way back.
  const [shown, setShown] = useState<Held>()
  const [src, setSrc] = useState("")
  const layer = useRef<HTMLDivElement>(null)
  const art = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLCanvasElement>(null)
  const place = (tile: HTMLElement) => {
    const small = tile.getBoundingClientRect()
    const side = art.current!.offsetWidth
    const x = small.left + small.width / 2 - innerWidth / 2
    const y = small.top + small.height / 2 - innerHeight / 2
    return `translate(${x}px, ${y}px) scale(${small.width / side})`
  }
  useLayoutEffect(() => {
    if (now) return setShown(now)
    if (!shown || !layer.current) return
    const { tile } = shown
    const rest = () => {
      raise(tile, false)
      setShown((s) => (s === shown ? undefined : s))
    }
    if (still() || !tile.isConnected) return rest()
    layer.current.dataset.leaving = ""
    const way = art.current!.animate(
      [{ transform: "none" }, { transform: place(tile) }],
      { duration: 240, easing: "cubic-bezier(0.32, 0, 0.24, 1)" },
    )
    way.onfinish = way.oncancel = rest
    return () => way.cancel()
  }, [now])
  const first = useRef(true)
  useLayoutEffect(() => {
    if (!shown) {
      first.current = true
      return
    }
    const { sticker, tile } = shown
    // Its picture is there at once, the moving one follows.
    const picture = tile.querySelector<
      HTMLImageElement | HTMLVideoElement | HTMLCanvasElement
    >("img, video, canvas")
    const g = ghost.current!.getContext("2d")!
    g.clearRect(0, 0, 320, 320)
    const drawn = portrait(tile)
    if (drawn) {
      const [x, y, w, h] = drawn.area
      const k = 320 / Math.max(tile.clientWidth, 1) / (devicePixelRatio || 1)
      try {
        g.drawImage(
          drawn.canvas,
          x,
          y,
          w,
          h,
          (320 - w * k) / 2,
          (320 - h * k) / 2,
          w * k,
          h * k,
        )
      } catch {}
    } else if (picture) {
      const { width, height } = picture.getBoundingClientRect()
      const box = tile.getBoundingClientRect()
      const k = 320 / Math.max(box.width, 1)
      try {
        g.drawImage(
          picture,
          (320 - width * k) / 2,
          (320 - height * k) / 2,
          width * k,
          height * k,
        )
      } catch {}
    }
    ghost.current!.hidden = false
    setSrc("")
    let live = true
    load(sticker.file)
      .then((s) => live && setSrc(s))
      .catch(() => {})
    raise(tile, true)
    layer.current!.showPopover?.()
    if (!still())
      art.current!.animate(
        first.current
          ? [{ transform: place(tile) }, { transform: "none" }]
          : [{ transform: "scale(0.86)" }, { transform: "none" }],
        { duration: first.current ? LONG : 200, easing: curve },
      )
    first.current = false
    return () => {
      live = false
      raise(tile, false)
    }
  }, [shown])
  if (!shown) return null
  return (
    <div className="zoom" popover="manual" ref={layer} aria-hidden>
      <i />
      <div className="zoom-art" ref={art}>
        <canvas ref={ghost} width={320} height={320} />
        {src && (
          <StickerArt
            key={shown.sticker.file}
            src={src}
            alt=""
            ready={() => ghost.current && (ghost.current.hidden = true)}
          />
        )}
      </div>
    </div>
  )
}
