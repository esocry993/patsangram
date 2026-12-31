import { mp4, type Frame } from "./mp4"
import { base64 } from "./native"
import { copy } from "./round"

// A moving photo of a profile: a square of a video without sound, up to ten seconds and two
// megabytes, as Telegram wants it.
export const LONG = 10
const SIDE = 640
const SPACE = 13_000_000
export async function filmed(
  view: HTMLVideoElement,
  draw: (target: HTMLCanvasElement, side: number) => void,
  said: (part: number) => void,
  // The window was closed meanwhile.
  left: AbortSignal,
) {
  const long = Math.min(LONG, view.duration || LONG)
  const config = {
    codec: "avc1.42E01F",
    width: SIDE,
    height: SIDE,
    bitrate: Math.round(Math.min(2_400_000, SPACE / long)),
    framerate: 30,
    avc: { format: "avc" as const },
  }
  if (!(await VideoEncoder.isConfigSupported(config)).supported)
    throw Error("codec")
  const frames: Frame[] = []
  let head = new Uint8Array()
  let wrong: unknown
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      const about = meta?.decoderConfig?.description
      if (about) head = copy(about)
      frames.push({ data, time: chunk.timestamp, key: chunk.type === "key" })
    },
    error: (e) => (wrong = e),
  })
  encoder.configure(config)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIDE
  const looped = view.loop
  // Neither a closed window nor a broken video may leave it waiting forever.
  const broken = new Promise<never>((_, fail) => {
    left.addEventListener("abort", () => fail(Error("closed")), { once: true })
    view.addEventListener("error", () => fail(Error("video")), { once: true })
  })
  broken.catch(() => {})
  try {
    view.loop = false
    view.pause()
    view.currentTime = 0
    await Promise.race([
      broken,
      new Promise((ok) => view.addEventListener("seeked", ok, { once: true })),
    ])
    // It is played once and written down picture by picture.
    const played = new Promise<void>((done, fail) => {
      let last = -1
      let count = 0
      const stop = () => {
        view.removeEventListener("ended", stop)
        view.pause()
        done()
      }
      const next = (_: number, { mediaTime: at }: { mediaTime: number }) => {
        if (left.aborted) return
        if (wrong) return fail(wrong)
        if (at >= long) return stop()
        // Not more than thirty in a second.
        if (at - last > 0.03 && encoder.encodeQueueSize < 12) {
          last = at
          draw(canvas, SIDE)
          const frame = new VideoFrame(canvas, {
            timestamp: Math.round(at * 1e6),
          })
          encoder.encode(frame, { keyFrame: count++ % 60 === 0 })
          frame.close()
          said(at / long)
        }
        view.requestVideoFrameCallback(next)
      }
      view.addEventListener("ended", stop)
      view.requestVideoFrameCallback(next)
      view.play().catch(fail)
    })
    await Promise.race([broken, played])
    await encoder.flush()
    if (left.aborted) throw Error("closed")
  } finally {
    view.loop = looped
    if (encoder.state !== "closed") encoder.close()
  }
  if (wrong || frames.length < 2) throw wrong ?? Error("empty")
  const scale = 90000
  const start = frames[0].time
  const file = mp4({
    config: head,
    frames: frames.map((f) => ({
      ...f,
      time: Math.round(((f.time - start) * scale) / 1e6),
    })),
    scale,
    last: scale / 30,
    width: SIDE,
    height: SIDE,
  })
  return base64(new Blob([file]))
}
