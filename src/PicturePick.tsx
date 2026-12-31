import { useEffect, useRef, useState } from "react"
import { filmed } from "./film"
import { base64 } from "./native"

// Opens the file dialog of the system and returns a picture as an address.
export function choosePicture(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "image/*"
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(file)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}
// A photo of a profile can also be a video. That one is an address of the file itself.
export function chooseFace(): Promise<{ src: string; film: boolean } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "image/*,video/mp4,video/webm,video/quicktime"
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      if (file.type.startsWith("video/"))
        return resolve({ src: URL.createObjectURL(file), film: true })
      // Pictures of such addresses are not allowed in the program, only films are.
      const reader = new FileReader()
      reader.onload = () => resolve({ src: String(reader.result), film: false })
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(file)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}
async function jpeg(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/jpeg", 0.9),
  )
  if (!blob) throw Error("JPEG")
  return base64(blob)
}
// Telegram accepts backgrounds only as JPEG.
export async function shrink(src: string, side = 2560) {
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = Math.min(
    1,
    side / Math.max(image.naturalWidth, image.naturalHeight),
  )
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return jpeg(canvas)
}

// A story is always 1080 by 1920. The rest around the picture is its own blurred copy.
export async function storyPicture(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement("canvas")
  const [w, h] = [1080, 1920]
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext("2d")!
  const put = (scale: number) => {
    const [a, b] = [image.naturalWidth * scale, image.naturalHeight * scale]
    context.drawImage(image, (w - a) / 2, (h - b) / 2, a, b)
  }
  const [x, y] = [w / image.naturalWidth, h / image.naturalHeight]
  context.filter = "blur(40px) brightness(0.6)"
  put(Math.max(x, y) * 1.1)
  context.filter = "none"
  put(Math.min(x, y))
  return {
    src: canvas.toDataURL("image/jpeg", 0.8),
    image: await jpeg(canvas),
  }
}

const VIEW = 280
const SIZE = 640
// Choosing the square for a profile photo: drag and zoom.
export function Crop({
  src,
  film,
  busy,
  save,
  cancel,
}: {
  src: string
  // It is a video, and what is saved is a video too.
  film?: boolean
  busy: boolean
  save: (image: string) => void
  cancel: () => void
}) {
  const [image, setImage] = useState<HTMLImageElement | HTMLVideoElement>()
  // How much of the video is ready.
  const [part, setPart] = useState<number>()
  const left = useRef<AbortController>(undefined)
  useEffect(() => {
    left.current = new AbortController()
    return () => left.current!.abort()
  }, [])
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [at, setAt] = useState({ x: 0, y: 0 })
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (film) {
      const next = document.createElement("video")
      next.muted = next.loop = next.playsInline = true
      next.src = src
      next.onloadeddata = () => {
        setImage(next)
        void next.play().catch(() => {})
      }
      next.onerror = () => setFailed(true)
      return () => {
        next.onerror = null
        next.removeAttribute("src")
        next.load()
      }
    }
    const next = new Image()
    next.src = src
    next
      .decode()
      .then(() => setImage(next))
      .catch(() => setFailed(true))
  }, [src])
  const [wide, tall] = !image
    ? [0, 0]
    : image instanceof HTMLVideoElement
      ? [image.videoWidth, image.videoHeight]
      : [image.naturalWidth, image.naturalHeight]
  const fit = image ? Math.max(VIEW / wide, VIEW / tall) * zoom : 1
  const width = wide * fit
  const height = tall * fit
  // The picture always covers the whole square.
  const hold = (v: number, side: number) =>
    Math.max(-(side - VIEW) / 2, Math.min((side - VIEW) / 2, v))
  const x = hold(at.x, width)
  const y = hold(at.y, height)
  function draw(target: HTMLCanvasElement, side: number) {
    const k = side / VIEW
    target
      .getContext("2d")!
      .drawImage(
        image!,
        (VIEW / 2 + x - width / 2) * k,
        (VIEW / 2 + y - height / 2) * k,
        width * k,
        height * k,
      )
  }
  const show = useRef(() => {})
  show.current = () => {
    if (image && canvas.current) draw(canvas.current, VIEW)
  }
  useEffect(() => show.current())
  // A video goes on in the square that is chosen.
  useEffect(() => {
    if (!film || !image) return
    let next = requestAnimationFrame(function again() {
      show.current()
      next = requestAnimationFrame(again)
    })
    return () => cancelAnimationFrame(next)
  }, [film, image])
  const making = part !== undefined
  return (
    <div className="crop">
      {failed ? (
        <p role="alert">
          {film
            ? "Это видео открыть не удалось."
            : "Эту картинку открыть не удалось."}
        </p>
      ) : (
        <canvas
          ref={canvas}
          width={VIEW}
          height={VIEW}
          aria-label="Выбор области"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.buttons === 1 && !making)
              setAt({ x: x + e.movementX, y: y + e.movementY })
          }}
          onWheel={(e) =>
            !making &&
            setZoom((z) =>
              Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
            )
          }
        />
      )}
      <input
        type="range"
        aria-label="Масштаб"
        min={1}
        max={4}
        step={0.01}
        value={zoom}
        disabled={making}
        onChange={(e) => setZoom(Number(e.target.value))}
      />
      {film && !failed && (
        <small className="crop-note">
          {making
            ? `Готовим видео: ${Math.round(part * 100)}%`
            : "Возьмём первые 10 секунд, без звука"}
        </small>
      )}
      <div className="buttons">
        <button type="button" disabled={busy || making} onClick={cancel}>
          Отмена
        </button>
        <button
          type="button"
          className="primary"
          disabled={!image || busy || making}
          onClick={() => {
            if (image instanceof HTMLVideoElement) {
              setPart(0)
              const { signal } = left.current!
              return void filmed(image, draw, setPart, signal)
                .then(save)
                .catch(() => setFailed(true))
                .finally(() => setPart(undefined))
            }
            const target = document.createElement("canvas")
            target.width = target.height = SIZE
            draw(target, SIZE)
            void jpeg(target).then(save)
          }}
        >
          Поставить
        </button>
      </div>
    </div>
  )
}
