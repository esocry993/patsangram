import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { invoke, onLeave } from "./ipc"
import { quietly } from "./native"
import { calm, poster, project } from "./reel"
import { useGiftHover } from "./giftHover"
import { bytes } from "./tgs"

export function StickerArt({
  src: raw,
  alt,
  still,
  once,
  full,
  front,
  played,
  ready,
  onError,
}: {
  src: string
  alt: string
  // Moves one time, when it is first seen, and then stands.
  once?: boolean
  played?: () => void
  // Every picture of a second also when it is small.
  full?: boolean
  // Drawn before all others.
  front?: boolean
  // Only the first frame, for long lists.
  still?: boolean
  // The first picture is on the screen.
  ready?: () => void
  onError?: () => void
}) {
  // Some emoji are only a shape and are painted with the accent colour.
  const tint = raw.startsWith("tint:")
  const src = tint ? raw.slice(5) : raw
  const clip = src.startsWith("webm:")
  const moving = clip || src.startsWith("tgs:")
  const box = useRef<HTMLSpanElement>(null)
  const [broken, setBroken] = useState("")
  // A large video plays by itself, small ones are drawn like all other stickers.
  const [film, setFilm] = useState("")
  const calls = useRef({ onError, ready, played })
  calls.current = { onError, ready, played }
  useLayoutEffect(() => {
    const place = box.current
    if (!place || !moving || film === src) return
    if (clip && place.offsetWidth > 160) return setFilm(src)
    return project(place, src, {
      still: still || calm(),
      once,
      full,
      front,
      ready: () => calls.current.ready?.(),
      played: () => calls.current.played?.(),
      fail: () => {
        if (clip) return setFilm(src)
        setBroken(src)
        calls.current.onError?.()
      },
    })
  }, [src, film === src])
  if (broken === src) return <>{alt}</>
  const picture =
    clip && film === src ? (
      <Film
        src={src}
        alt={alt}
        still={still}
        once={once}
        ready={ready}
        played={played}
        fail={() => setBroken(src)}
      />
    ) : moving ? (
      <span className="motion" ref={box} role="img" aria-label={alt} />
    ) : (
      <img src={src} alt={alt} onLoad={ready} onError={() => setBroken(src)} />
    )
  return tint ? <span className="tint">{picture}</span> : picture
}
function Film({
  src,
  alt,
  still,
  once,
  ready,
  played,
  fail,
}: {
  src: string
  alt: string
  still?: boolean
  once?: boolean
  ready?: () => void
  played?: () => void
  fail: () => void
}) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    const url = URL.createObjectURL(
      new Blob([bytes(src.slice(5))], { type: "video/webm" }),
    )
    setUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [src])
  return url ? (
    <video
      src={url}
      muted
      autoPlay={!still}
      loop={!once}
      playsInline
      aria-label={alt}
      onLoadedData={ready}
      onEnded={played}
      onError={fail}
    />
  ) : null
}
// Keep the poster visible until the very first moving frame is ready.
export function GiftMotion({
  src,
  alt = "",
  fail,
}: {
  src: string
  alt?: string
  fail?: () => void
}) {
  const box = useRef<HTMLSpanElement>(null)
  const { live, played } = useGiftHover(box, /^(tint:)?(tgs|webm):/.test(src))
  return (
    <span ref={box} className="gift-motion">
      <StickerArt src={src} alt={alt} still onError={fail} />
      {live && (
        <span className="gift-run">
          <StickerArt
            src={src}
            alt=""
            once
            full
            front
            played={played}
            onError={played}
          />
        </span>
      )}
    </span>
  )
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
      {src &&
        (once ? (
          <GiftMotion src={src} alt="Анимированный подарок" fail={fail} />
        ) : (
          <StickerArt src={src} alt="Анимированный стикер" onError={fail} />
        ))}
    </div>
  )
}

const resources = new Map<string, Promise<string>>()
// The picture that Telegram itself has for an ordinary reaction, under a name of the same kind.
export const MOOD = "mood:"
// A custom emoji is the same for everybody, but an answer that was on its way never comes.
onLeave(() => {
  resources.clear()
  drawing.clear()
})
export function customSource(id: string) {
  let src = resources.get(id)
  if (!src) {
    if (resources.size >= 400) resources.delete(resources.keys().next().value!)
    src = quietly<string>(
      id.startsWith(MOOD)
        ? { kind: "mood", emoji: id.slice(MOOD.length) }
        : { kind: "custom", id },
    )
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
  const place = (what: CanvasImageSource, width: number, height: number) => {
    const scale = side / Math.max(width, height)
    const [w, h] = [width * scale, height * scale]
    context.drawImage(what, (side - w) / 2, (side - h) / 2, w, h)
    return canvas
  }
  if (src.startsWith("tgs:")) {
    const picture = await poster(src, side)
    context.drawImage(picture, 0, 0)
    picture.close()
    return canvas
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
// Drawn ahead, one after another: what was seen once is there at once from then on.
export async function ahead(ids: string[]) {
  for (const id of ids) if (!stills.has(id)) await sketch(id).catch(() => {})
}
function StillEmoji({
  id,
  alt,
  played,
}: {
  id: string
  alt: string
  played?: () => void
}) {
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
      {played && src && <Lively id={id} played={played} />}
    </span>
  )
}
// The picture under it stays until the first moving one is there.
function Lively({ id, played }: { id: string; played: () => void }) {
  const [src, setSrc] = useState("")
  useEffect(() => {
    let live = true
    customSource(id)
      .then((s) => live && setSrc(s))
      .catch(() => live && played())
    return () => {
      live = false
    }
  }, [id])
  // A picture that cannot move has nothing to play.
  const moves = /^(tint:)?(tgs|webm):/.test(src)
  useEffect(() => {
    if (src && !moves) played()
  }, [src])
  return (
    <span className="gift-run">
      {moves && (
        <StickerArt src={src} alt="" once played={played} onError={played} />
      )}
    </span>
  )
}
export function CustomEmoji(props: {
  id: string
  alt: string
  still?: boolean
  gift?: boolean
  // The still one moves one time and tells that it is over.
  played?: () => void
}) {
  return props.still ? <StillEmoji {...props} /> : <LiveEmoji {...props} />
}
function LiveEmoji({
  id,
  alt,
  gift,
}: {
  id: string
  alt: string
  gift?: boolean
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
      {src ? (
        gift ? (
          <GiftMotion src={src} alt={alt} />
        ) : (
          <StickerArt src={src} alt={alt} />
        )
      ) : (
        alt
      )}
    </span>
  )
}
