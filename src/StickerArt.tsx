import { useState, useEffect, useRef } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { AnimationItem } from "lottie-web"
import { quietly } from "./native"

function bytes(raw: string) {
  return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
}
export async function unzip(raw: string) {
  const stream = new Blob([bytes(raw)])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
  const reader = stream.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 4 * 1024 * 1024) {
      await reader.cancel()
      throw Error("Size")
    }
    parts.push(value)
  }
  return new Blob(parts)
}
async function unpack(raw: string) {
  const data = JSON.parse(await (await unzip(raw)).text(), (key, value) => {
    if (["__proto__", "prototype", "constructor"].includes(key))
      throw Error("Invalid property")
    return value
  })
  // Telegram animations are self-contained vector compositions.
  if (
    !Array.isArray(data.layers) ||
    data.segments ||
    data.fonts ||
    data.assets?.some((a: { p?: string; u?: string }) => a.p || a.u) ||
    !(
      data.w > 0 &&
      data.w <= 1024 &&
      data.h > 0 &&
      data.h <= 1024 &&
      data.fr > 0 &&
      data.fr <= 120 &&
      data.op - data.ip <= 600
    )
  )
    throw Error("Invalid animation")
  return data
}

function blank(canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  if (!width || !height) return false
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height)
  for (let i = 3; i < data.length; i += 16) if (data[i] > 24) return false
  return true
}
export function StickerArt({
  src: raw,
  alt,
  still,
  onError,
}: {
  src: string
  alt: string
  // Only the first frame, for long lists.
  still?: boolean
  onError?: () => void
}) {
  // Some emoji are only a shape and are painted with the accent colour.
  const tint = raw.startsWith("tint:")
  const src = tint ? raw.slice(5) : raw
  const box = useRef<HTMLSpanElement>(null)
  const [broken, setBroken] = useState(false)
  const [video, setVideo] = useState("")
  const fail = useRef(onError)
  fail.current = onError
  useEffect(() => {
    let active = true
    let animation: AnimationItem | undefined
    let url = ""
    setBroken(false)
    function error() {
      if (active) {
        setBroken(true)
        fail.current?.()
      }
    }
    async function load() {
      if (src.startsWith("webm:")) {
        url = URL.createObjectURL(
          new Blob([bytes(src.slice(5))], { type: "video/webm" }),
        )
        setVideo(url)
      } else if (src.startsWith("tgs:")) {
        const [player, data] = await Promise.all([
          import("lottie-web/build/player/lottie_light_canvas"),
          unpack(src.slice(4)),
        ])
        if (!active || !box.current) return
        animation = player.default.loadAnimation({
          container: box.current,
          renderer: "canvas",
          animationData: data,
          loop: true,
          autoplay:
            !still && !matchMedia("(prefers-reduced-motion: reduce)").matches,
        })
        // Some begin with an empty picture, their middle tells more.
        if (still)
          animation.addEventListener("DOMLoaded", () => {
            const canvas = box.current?.querySelector("canvas")
            if (canvas && blank(canvas))
              animation?.goToAndStop((data.op - data.ip) / 2, true)
          })
        animation.addEventListener("data_failed", error)
        animation.addEventListener("error", error)
      }
    }
    load().catch(error)
    return () => {
      active = false
      animation?.destroy()
      if (url) URL.revokeObjectURL(url)
    }
  }, [src])
  if (broken) return <>{alt}</>
  const picture = src.startsWith("tgs:") ? (
    <span className="motion" ref={box} role="img" aria-label={alt} />
  ) : src.startsWith("webm:") ? (
    video ? (
      <video
        src={video}
        muted
        autoPlay={!still}
        loop
        playsInline
        aria-label={alt}
        onError={() => setBroken(true)}
      />
    ) : null
  ) : (
    <img src={src} alt={alt} onError={() => setBroken(true)} />
  )
  return tint ? <span className="tint">{picture}</span> : picture
}

export function Animation({ file, fail }: { file: string; fail: () => void }) {
  const [src, setSrc] = useState("")
  useEffect(() => {
    let live = true
    invoke<string>("animation", { key: file })
      .then((s) => {
        if (live) setSrc(s)
      })
      .catch(() => {
        if (live) fail()
      })
    return () => {
      live = false
    }
  }, [file])
  return (
    <div className="sticker-art">
      {src && (
        <StickerArt src={src} alt="Анимированный стикер" onError={fail} />
      )}
    </div>
  )
}

const resources = new Map<string, Promise<string>>()
export function customSource(id: string) {
  let src = resources.get(id)
  if (!src) {
    if (resources.size >= 400) resources.delete(resources.keys().next().value!)
    src = quietly<string>({ kind: "custom", id })
    src.catch(() => resources.delete(id))
    resources.set(id, src)
  }
  return src
}
// A still picture of a sticker, to be drawn many times.
export async function firstFrame(raw: string, side: number) {
  const src = raw.replace(/^tint:/, "")
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = side
  const context = canvas.getContext("2d")!
  if (src.startsWith("tgs:")) {
    const [player, data] = await Promise.all([
      import("lottie-web/build/player/lottie_light_canvas"),
      unpack(src.slice(4)),
    ])
    const animation = player.default.loadAnimation({
      renderer: "canvas",
      animationData: data,
      loop: false,
      autoplay: false,
      rendererSettings: { context, clearCanvas: true },
    } as unknown as Parameters<typeof player.default.loadAnimation>[0])
    animation.goToAndStop(0, true)
    const still = document.createElement("canvas")
    still.width = still.height = side
    still.getContext("2d")!.drawImage(canvas, 0, 0)
    animation.destroy()
    return still
  }
  if (src.startsWith("webm:")) throw Error("video")
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = side / Math.max(image.naturalWidth, image.naturalHeight)
  const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale]
  context.drawImage(image, (side - w) / 2, (side - h) / 2, w, h)
  return canvas
}
export function CustomEmoji({
  id,
  alt,
  still,
}: {
  id: string
  alt: string
  still?: boolean
}) {
  const [src, setSrc] = useState("")
  useEffect(() => {
    let live = true
    customSource(id)
      .then((s) => {
        if (live) setSrc(s)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  return (
    <span className="custom-emoji">
      {src ? <StickerArt src={src} alt={alt} still={still} /> : alt}
    </span>
  )
}
