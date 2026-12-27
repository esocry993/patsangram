import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { command, explain, type Dialog, type Wall } from "./inbox"
import { source } from "./Media"
import { Sheet } from "./Picker"
import { choosePicture, shrink } from "./PicturePick"
import { unzip } from "./StickerArt"

export function fill({ colors, angle }: Pick<Wall, "colors" | "angle">) {
  if (colors.length < 2) return colors[0] ?? "var(--chat)"
  if (colors.length === 2)
    return `linear-gradient(${180 + angle}deg, ${colors.join(", ")})`
  // Telegram blends the colours from the four corners.
  const corners = ["85% 10%", "90% 85%", "15% 90%", "10% 15%"]
  return [
    ...colors.map(
      (c, i) => `radial-gradient(75% 65% at ${corners[i]}, ${c}, transparent)`,
    ),
    colors[0],
  ].join(", ")
}

// The background set for this chat in Telegram.
export function ChatWall({ wall }: { wall: Wall }) {
  const [pattern, setPattern] = useState("")
  useEffect(() => {
    if (wall.kind !== "pattern" || !wall.ready) return
    let live = true
    invoke<string>("animation", { key: wall.key })
      .then(async (raw) => {
        // A pattern is a packed SVG or a PNG, only its shape is used.
        const src = raw.startsWith("tgs:")
          ? "data:image/svg+xml," +
            encodeURIComponent(await (await unzip(raw.slice(4))).text())
          : raw
        if (live) setPattern(src)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [wall.key, wall.ready])
  const photo = wall.kind === "image"
  const dark = document.documentElement.dataset.theme !== "light"
  const inverted = wall.inverted || wall.intensity < 0
  const strength = Math.abs(wall.intensity) / 100
  return (
    <>
      <div
        className="wall own-wall"
        aria-hidden
        style={{
          background: photo
            ? wall.ready
              ? `center / cover url("${source(wall.key)}")`
              : undefined
            : inverted
              ? "#000"
              : fill(wall),
          filter: photo && wall.blur ? "blur(12px)" : undefined,
          inset: photo && wall.blur ? -24 : 0,
        }}
      />
      {pattern && (
        <div
          className="wall"
          aria-hidden
          style={{
            background: inverted ? fill(wall) : "#000",
            opacity: inverted ? strength : strength * 0.4,
            maskImage: `url("${pattern}")`,
            maskSize: "420px auto",
          }}
        />
      )}
      {dark && wall.dim > 0 && (
        <div
          className="wall"
          aria-hidden
          style={{ backgroundColor: `rgb(0 0 0 / ${wall.dim}%)` }}
        />
      )}
    </>
  )
}

export function WallSheet({
  chat,
  current,
  report,
  close,
}: {
  chat: Pick<Dialog, "id" | "title">
  // Whether the chat has a background now, if it is known.
  current?: boolean
  report: (text: string) => void
  close: () => void
}) {
  const [src, setSrc] = useState("")
  const [blur, setBlur] = useState(false)
  const [dim, setDim] = useState(20)
  const [both, setBoth] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function save(image: string | null) {
    setBusy(true)
    setError("")
    try {
      await command({ kind: "wall", chat: chat.id, image, blur, dim, both })
      report(image ? "Обои установлены." : "Обои убраны.")
      close()
    } catch (e) {
      setError(explain(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title={"Обои: " + chat.title} busy={busy} close={close}>
      <button
        type="button"
        className="wall-preview"
        aria-label="Выбрать картинку"
        onClick={() =>
          void choosePicture().then((next) => next && setSrc(next))
        }
      >
        {src ? (
          <>
            <img src={src} alt="" style={{ filter: blur ? "blur(5px)" : "" }} />
            <i style={{ background: `rgb(0 0 0 / ${dim}%)` }} />
          </>
        ) : (
          "Выбрать картинку"
        )}
      </button>
      <label className="check">
        <input
          type="checkbox"
          checked={blur}
          onChange={(e) => setBlur(e.target.checked)}
        />
        Размыть
      </label>
      <label className="option slider">
        <span>Затемнение</span>
        <input
          type="range"
          min={0}
          max={80}
          value={dim}
          onChange={(e) => setDim(Number(e.target.value))}
        />
        <output>{dim}%</output>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={both}
          onChange={(e) => setBoth(e.target.checked)}
        />
        Для нас обоих (нужен Premium)
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        {current && (
          <button className="danger" onClick={() => void save(null)}>
            Убрать обои
          </button>
        )}
        <button
          className="primary"
          disabled={!src}
          onClick={() =>
            void shrink(src)
              .then(save)
              .catch(() => setError("Эту картинку открыть не удалось."))
          }
        >
          Установить
        </button>
      </div>
    </Sheet>
  )
}
