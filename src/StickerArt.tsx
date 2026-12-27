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
  once,
  played,
  ready,
  onError,
}: {
  src: string
  alt: string
  // Moves one time, when it is first seen, and then stands.
  once?: boolean
  played?: () => void
  // Only the first frame, for long lists.
  still?: boolean
  // The first picture is on the screen.
  ready?: () => void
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
    let watcher: IntersectionObserver | undefined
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
          loop: !once,
          autoplay:
            !still && !matchMedia("(prefers-reduced-motion: reduce)").matches,
        })
        if (ready) animation.addEventListener("DOMLoaded", ready)
        if (once)
          animation.addEventListener("complete", () => {
            watcher?.disconnect()
            played?.()
          })
        // As many frames as there are in the file, not as many as the screen can show.
        animation.setSubframe(false)
        // Rows wait above and below the visible part, nobody sees them move there.
        if (animation.autoplay) {
          watcher = new IntersectionObserver((all) =>
            all.at(-1)!.isIntersecting ? animation?.play() : animation?.pause(),
          )
          watcher.observe(box.current)
        }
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
      watcher?.disconnect()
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
        loop={!once}
        playsInline
        aria-label={alt}
        onLoadedData={ready}
        onEnded={played}
        onError={() => setBroken(true)}
      />
    ) : null
  ) : (
    <img src={src} alt={alt} onLoad={ready} onError={() => setBroken(true)} />
  )
  return tint ? <span className="tint">{picture}</span> : picture
}

export function Animation({
  file,
  once,
  fail,
}: {
  file: string
  once?: boolean
  fail: () => void
}) {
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
        <StickerArt
          src={src}
          alt="Анимированный стикер"
          once={once}
          onError={fail}
        />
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
  const context = canvas.getContext("2d", { willReadFrequently: true })!
  const place = (what: CanvasImageSource, width: number, height: number) => {
    const scale = side / Math.max(width, height)
    const [w, h] = [width * scale, height * scale]
    context.drawImage(what, (side - w) / 2, (side - h) / 2, w, h)
    return canvas
  }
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
    // Some begin with an empty picture, their middle tells more.
    if (blank(canvas)) animation.goToAndStop((data.op - data.ip) / 2, true)
    const still = document.createElement("canvas")
    still.width = still.height = side
    still.getContext("2d")!.drawImage(canvas, 0, 0)
    animation.destroy()
    return still
  }
  if (src.startsWith("webm:")) {
    const url = URL.createObjectURL(
      new Blob([bytes(src.slice(5))], { type: "video/webm" }),
    )
    const video = document.createElement("video")
    try {
      await new Promise((ready, fail) => {
        video.onloadeddata = ready
        video.onerror = fail
        video.muted = true
        video.preload = "auto"
        video.src = url
      })
      return place(video, video.videoWidth, video.videoHeight)
    } finally {
      video.removeAttribute("src")
      video.load()
      URL.revokeObjectURL(url)
    }
  }
  const image = new Image()
  image.src = src
  await image.decode()
  return place(image, image.naturalWidth, image.naturalHeight)
}
// Lists show the same emoji again and again: an animation is opened once,
// after that only its picture is used.
const stills = new Map<string, string>()
const drawing = new Map<string, Promise<void>>()
function sketch(id: string) {
  let work = drawing.get(id)
  if (!work) {
    work = customSource(id)
      .then(async (raw) => {
        const side = Math.round(44 * Math.max(1, devicePixelRatio || 1))
        const image = (await firstFrame(raw, side)).toDataURL()
        if (stills.size >= 600) stills.delete(stills.keys().next().value!)
        stills.set(id, (raw.startsWith("tint:") ? "tint:" : "") + image)
      })
      .finally(() => drawing.delete(id))
    drawing.set(id, work)
  }
  return work
}
function StillEmoji({ id, alt }: { id: string; alt: string }) {
  const [, drawn] = useState("")
  // What could not be drawn is shown the usual way.
  const [other, setOther] = useState("")
  useEffect(() => {
    if (stills.has(id)) return
    let live = true
    sketch(id)
      .then(() => live && drawn(id))
      .catch(() => customSource(id).then((s) => live && setOther(s)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  const src = stills.get(id) ?? other
  return (
    <span className="custom-emoji">
      {src ? <StickerArt src={src} alt={alt} still /> : alt}
    </span>
  )
}
export function CustomEmoji(props: {
  id: string
  alt: string
  still?: boolean
}) {
  return props.still ? <StillEmoji {...props} /> : <LiveEmoji {...props} />
}
function LiveEmoji({ id, alt }: { id: string; alt: string }) {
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
      {src ? <StickerArt src={src} alt={alt} /> : alt}
    </span>
  )
}
