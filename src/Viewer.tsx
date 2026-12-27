import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { gallery, type Shot } from "./gallery"
import { command, useInbox, type Message } from "./inbox"
import { source } from "./Media"
import { Menu } from "./Menu"
import { still } from "./motion"
import { copyImage, inspect } from "./native"
import { EASE, phone, pull } from "./phone"
import type { Point } from "./Picker"
import { Icon } from "./icons"
import { Ring } from "./player"
import { day, length, time } from "./when"

const kinds = ["photo", "video", "gif"]
// Profile photos and shared media are not messages of the open chat.
const asMessage = ({ file, title, date }: Shot, i: number) =>
  ({
    id: -1 - i,
    out: false,
    sender: title,
    date,
    caption: null,
    attachment: file,
  }) as Message
// A separate window. It follows the open chat of the main one for the arrows.
export function Viewer({
  first,
  done,
}: {
  first: string
  // On the phone it lies over the chat instead.
  done?: () => void
}) {
  const { data } = useInbox()
  const [key, setKey] = useState(first)
  const [last, setLast] = useState<Message>()
  const [error, setError] = useState("")
  const [shots, setShots] = useState(gallery)
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [menu, setMenu] = useState<Point>()
  const [note, setNote] = useState("")
  const outside = shots.some((s) => s.file.key === key)
  const items = outside
    ? shots.map(asMessage)
    : (data?.messages.filter(
        (m) =>
          m.attachment &&
          !m.attachment.lost &&
          kinds.includes(m.attachment.kind),
      ) ?? [])
  const index = items.findIndex((m) => m.attachment!.key === key)
  // The chat may be changed meanwhile, the picture stays.
  const message = items[index] ?? last
  const file = message?.attachment
  const ready = !!file && (outside ? !!loaded[key] : file.ready)
  useEffect(() => {
    if (!outside || loaded[key]) return
    let live = true
    inspect({ kind: "fetch", key })
      .then(() => live && setLoaded((old) => ({ ...old, [key]: true })))
      .catch(() => live && setError("Не удалось загрузить файл."))
    return () => {
      live = false
    }
  }, [key, outside])
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(""), 2500)
    return () => clearTimeout(timer)
  }, [note])
  useEffect(() => {
    if (items[index]) setLast(items[index])
  }, [data, key])
  useEffect(() => {
    if (
      file &&
      !outside &&
      data &&
      index >= 0 &&
      !file.ready &&
      file.progress === null &&
      !file.failed
    )
      command({
        kind: "fetch",
        chat: data.active,
        id: message!.id,
        key: file.key,
      }).catch(() => setError("Не удалось загрузить файл."))
  }, [file?.key, file?.ready])
  function step(by: number) {
    const next = items[index + by]
    if (index < 0 || !next) return
    setError("")
    setKey(next.attachment!.key)
  }
  const [full, setFull] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const close = () => {
    if (leaving) return
    setLeaving(true)
    // What was not waited for is not loaded any further.
    if (file && !ready) command({ kind: "cancel", key }).catch(() => {})
    // The window fades away and only then is closed.
    setTimeout(
      () =>
        done
          ? done()
          : void invoke("close_viewer").catch(() => setLeaving(false)),
      still() ? 0 : 110,
    )
  }
  const expand = () =>
    void invoke<boolean>("expand_viewer")
      .then(setFull)
      .catch(() => {})
  // A press beside the picture closes the window, a pull moves it.
  const grip = useRef<{ x: number; y: number }>(undefined)
  useEffect(() => {
    const show = (e: Event) => {
      setLeaving(false)
      setShots(gallery())
      setKey((e as CustomEvent<string>).detail)
    }
    window.addEventListener("view", show)
    return () => window.removeEventListener("view", show)
  }, [])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return
      if (e.key === "Escape") full ? expand() : close()
      if (e.ctrlKey && e.code === "KeyC") copy()
      if (e.key === "ArrowLeft") step(-1)
      if (e.key === "ArrowRight") step(1)
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  })
  const frame = useRef<HTMLElement>(null)
  useFingers(frame, step, close)
  const src = source(key)
  const save = () =>
    void invoke("save_attachment", { key }).catch(() =>
      setError("Не удалось сохранить файл."),
    )
  function copy() {
    if (file?.kind !== "photo" || !ready) return
    copyImage(src)
      .then(() => setNote("Изображение скопировано"))
      .catch(() => setNote("Не удалось скопировать"))
  }
  return (
    <main
      ref={frame}
      className={"viewer" + (leaving ? " leaving-view" : "")}
      data-full={full || undefined}
      onPointerDown={(e) => {
        const on = (e.target as Element).closest("button, input, footer")
        grip.current =
          e.button || on ? undefined : { x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        const from = grip.current
        if (!from || e.buttons !== 1 || full || phone) return
        // A photo that is enlarged is moved itself.
        if ((e.target as Element).closest("[data-zoomed]")) return
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return
        grip.current = undefined
        void invoke("drag_viewer").catch(() => {})
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (ready) setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {!file || !ready ? (
        <div className="viewer-wait" onClick={close}>
          {file ? <Ring value={file.progress ?? 0} size={48} /> : "Загрузка…"}
        </div>
      ) : file.kind === "photo" ? (
        phone ? (
          <Pinched key={key} src={src} />
        ) : (
          <Photo key={key} src={src} close={close} />
        )
      ) : (
        <Film key={key} src={src} loop={file.kind === "gif"} close={close} />
      )}
      {index > 0 && (
        <button
          className="side left"
          aria-label="Предыдущее"
          onClick={() => step(-1)}
        >
          <Icon name="left" size={34} />
        </button>
      )}
      {index >= 0 && index < items.length - 1 && (
        <button
          className="side right"
          aria-label="Следующее"
          onClick={() => step(1)}
        >
          <Icon name="right" size={34} />
        </button>
      )}
      <header>
        {message && (
          <span>
            <b dir="auto">{message.out ? "Вы" : message.sender}</b>
            <small>
              {message.date > 0 &&
                day(message.date) + " в " + time(message.date)}
              {index >= 0 && items.length > 1
                ? ` · ${index + 1} из ${items.length}`
                : ""}
            </small>
          </span>
        )}
        <button
          className="flat"
          title="Сохранить как…"
          aria-label="Сохранить как"
          disabled={!ready}
          onClick={save}
        >
          <Icon name="save" />
        </button>
        <button className="flat" aria-label="Закрыть" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <button
        className="flat expand"
        title={full ? "Обычный размер" : "На весь экран"}
        aria-label={full ? "Обычный размер" : "На весь экран"}
        onClick={expand}
      >
        <Icon name={full ? "shrink" : "expand"} />
      </button>
      {menu && (
        <Menu
          title="Просмотр"
          at={menu}
          close={() => setMenu(undefined)}
          items={[
            file?.kind === "photo" && {
              icon: "copy",
              label: "Копировать изображение",
              hint: "Ctrl+C",
              run: copy,
            },
            {
              icon: "save",
              label: phone ? "Поделиться или сохранить" : "Сохранить как…",
              run: save,
            },
            { icon: "close", label: "Закрыть", run: close },
          ]}
        />
      )}
      {note && <div className="notice">{note}</div>}
      {(error || message?.caption) && (
        <footer dir="auto" role={error ? "alert" : undefined}>
          {error || message?.caption}
        </footer>
      )}
    </main>
  )
}

// To the sides are the other photos, up and down is the way out.
function useFingers(
  frame: React.RefObject<HTMLElement | null>,
  step: (by: number) => void,
  close: () => void,
) {
  const now = useRef({ step, close })
  now.current = { step, close }
  useEffect(() => {
    const box = frame.current
    if (!box || !phone) return
    const stage = () => box.querySelector<HTMLElement>(".stage")
    const free = (_: Touch, target: Element) =>
      !!stage() &&
      !box.querySelector("[data-zoomed]") &&
      !target.closest("input")
    const back = { duration: 220, easing: EASE }
    const settle = (from: string) =>
      stage()?.animate({ transform: [from, "none"] }, back)
    const put = (value: string) => {
      const el = stage()
      if (el) el.style.transform = value
    }
    const ends = [
      pull(box, {
        axis: "x",
        way: 0,
        start: free,
        move: (x) => put(`translateX(${x}px)`),
        end(x, speed) {
          put("")
          const by = x < 0 ? 1 : -1
          if (Math.abs(x) > 90 || Math.abs(speed) > 0.45) now.current.step(by)
          else settle(`translateX(${x}px)`)
        },
      }),
      pull(box, {
        axis: "y",
        way: 0,
        start: free,
        move(y) {
          put(`translateY(${y}px)`)
          box.style.backgroundColor = `rgb(0 0 0 / ${1 - Math.min(0.75, Math.abs(y) / 420)})`
        },
        end(y, speed) {
          if (Math.abs(y) > 110 || Math.abs(speed) > 0.6)
            return now.current.close()
          put("")
          box.style.backgroundColor = ""
          settle(`translateY(${y}px)`)
        },
      }),
    ]
    return () => ends.forEach((end) => end())
  }, [])
}

// Two fingers enlarge a photo, a double tap too.
function Pinched({ src }: { src: string }) {
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const box = stage.current!
    const v = { scale: 1, x: 0, y: 0 }
    let from = { ...v, gap: 0, at: { x: 0, y: 0 } }
    let before = 0
    let moved = false
    const draw = (smooth = false) => {
      const img = image.current!
      const wide = Math.max(
        0,
        (img.offsetWidth * v.scale - box.offsetWidth) / 2,
      )
      const high = Math.max(
        0,
        (img.offsetHeight * v.scale - box.offsetHeight) / 2,
      )
      v.x = Math.min(wide, Math.max(-wide, v.x))
      v.y = Math.min(high, Math.max(-high, v.y))
      img.style.transition = smooth ? `transform 0.24s ${EASE}` : ""
      img.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.scale})`
      box.toggleAttribute("data-zoomed", v.scale > 1.01)
    }
    const middle = (t: TouchList) => {
      const r = box.getBoundingClientRect()
      const b = t[1] ?? t[0]
      return {
        x: (t[0].clientX + b.clientX) / 2 - r.left - r.width / 2,
        y: (t[0].clientY + b.clientY) / 2 - r.top - r.height / 2,
      }
    }
    const gap = (t: TouchList) =>
      t[1]
        ? Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
        : 0
    const down = (e: TouchEvent) => {
      from = { ...v, gap: gap(e.touches), at: middle(e.touches) }
      moved = e.touches.length > 1
    }
    const move = (e: TouchEvent) => {
      const at = middle(e.touches)
      if (Math.hypot(at.x - from.at.x, at.y - from.at.y) > 6) moved = true
      if (from.gap && e.touches[1])
        v.scale = Math.min(
          6,
          Math.max(1, (from.scale * gap(e.touches)) / from.gap),
        )
      else if (v.scale === 1) return
      e.preventDefault()
      const grown = v.scale / from.scale
      v.x = at.x - (from.at.x - from.x) * grown
      v.y = at.y - (from.at.y - from.y) * grown
      draw()
    }
    const up = (e: TouchEvent) => {
      if (e.touches.length) return down(e)
      if (moved) return
      const again = e.timeStamp - before < 300
      before = again ? 0 : e.timeStamp
      if (!again) return
      const { x, y } = from.at
      Object.assign(
        v,
        v.scale > 1
          ? { scale: 1, x: 0, y: 0 }
          : { scale: 2.5, x: -x * 1.5, y: -y * 1.5 },
      )
      draw(true)
    }
    box.addEventListener("touchstart", down, { passive: true })
    box.addEventListener("touchmove", move, { passive: false })
    box.addEventListener("touchend", up)
    return () => {
      box.removeEventListener("touchstart", down)
      box.removeEventListener("touchmove", move)
      box.removeEventListener("touchend", up)
    }
  }, [])
  return (
    <div className="stage" ref={stage}>
      <img ref={image} src={src} alt="Фотография" draggable={false} />
    </div>
  )
}

function Photo({ src, close }: { src: string; close: () => void }) {
  const [{ scale, x, y }, move] = useState({ scale: 1, x: 0, y: 0 })
  const grabbed = useRef(false)
  return (
    <div
      className="stage"
      data-zoomed={scale > 1 || undefined}
      onWheel={(e) =>
        move((v) => {
          const next = Math.min(
            8,
            Math.max(1, v.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2)),
          )
          return next === 1 ? { scale: 1, x: 0, y: 0 } : { ...v, scale: next }
        })
      }
      onPointerDown={() => (grabbed.current = false)}
      onPointerMove={(e) => {
        if (e.buttons !== 1 || scale === 1) return
        grabbed.current = true
        move((v) => ({ ...v, x: v.x + e.movementX, y: v.y + e.movementY }))
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !grabbed.current) close()
      }}
    >
      <img
        src={src}
        alt="Фотография"
        draggable={false}
        style={{ transform: `translate(${x}px, ${y}px) scale(${scale})` }}
      />
    </div>
  )
}

function Film({
  src,
  loop,
  close,
}: {
  src: string
  loop: boolean
  close: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, set] = useState({
    time: 0,
    duration: 0,
    playing: false,
    muted: loop,
  })
  const [failed, setFailed] = useState(false)
  const toggle = () => {
    const v = video.current!
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.code !== "Space") return
      e.preventDefault()
      toggle()
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [])
  const sync = () => {
    const v = video.current
    if (v)
      set({
        time: v.currentTime,
        duration: v.duration || 0,
        playing: !v.paused,
        muted: v.muted,
      })
  }
  if (failed)
    return (
      <div className="viewer-wait">
        Этот формат {phone ? "iPhone" : "Windows"} не воспроизводит. Сохраните
        файл и откройте в плеере.
      </div>
    )
  return (
    <div
      className="stage film"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <video
        ref={video}
        src={src}
        autoPlay
        loop={loop}
        muted={loop}
        playsInline
        onClick={toggle}
        onTimeUpdate={sync}
        onDurationChange={sync}
        onPlay={sync}
        onPause={sync}
        onVolumeChange={sync}
        onError={() => setFailed(true)}
      />
      <div className="controls">
        <button
          className="flat"
          aria-label={state.playing ? "Пауза" : "Смотреть"}
          onClick={toggle}
        >
          <Icon name={state.playing ? "pause" : "play"} />
        </button>
        <span>{length(state.time)}</span>
        <input
          type="range"
          aria-label="Перемотка"
          min={0}
          max={state.duration || 1}
          step="any"
          value={state.time}
          onChange={(e) => {
            video.current!.currentTime = Number(e.target.value)
            sync()
          }}
        />
        <span>{length(state.duration)}</span>
        <button
          className="flat"
          aria-label={state.muted ? "Включить звук" : "Выключить звук"}
          onClick={() => (video.current!.muted = !state.muted)}
        >
          <Icon name={state.muted ? "mute" : "volume"} />
        </button>
      </div>
    </div>
  )
}
