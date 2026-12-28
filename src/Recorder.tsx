import { useEffect, useRef, useState, type ReactNode } from "react"
import { encode, repack, waveform } from "./opus"
import { Icon } from "./icons"
import { base64 } from "./native"
import { phone, tap } from "./phone"
import type { Point } from "./Picker"
import { LiveWave, Recorded } from "./LiveWave"
import { stop } from "./player"
import { RoundRecorder, SIDE } from "./round"
import { length } from "./when"

export type Recording =
  | { kind: "voice"; audio: string; duration: number; waveform: string }
  | { kind: "round"; video: string; duration: number; length: number }

type Ready = { url: string; data: Recording }
// The source of a recording: a microphone or a camera with a microphone.
type Take = {
  level: () => number
  seconds: () => number
  // Undefined when the recording is too short.
  finish: () => Promise<Ready | undefined>
  drop: () => void
}

async function voice(): Promise<Take> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1 },
  })
  const release = () => stream.getTracks().forEach((t) => t.stop())
  try {
    const mic = new MediaRecorder(stream, {
      mimeType: "audio/webm;codecs=opus",
    })
    const parts: Blob[] = []
    mic.ondataavailable = (e) => parts.push(e.data)
    const context = new AudioContext()
    const meter = context.createAnalyser()
    meter.fftSize = 512
    context.createMediaStreamSource(stream).connect(meter)
    const wave = new Float32Array(meter.fftSize)
    const done = new Promise((resolve) => (mic.onstop = resolve))
    mic.start()
    const started = performance.now()
    const end = () => {
      if (mic.state === "recording") mic.stop()
      release()
      void context.close().catch(() => {})
    }
    return {
      level() {
        meter.getFloatTimeDomainData(wave)
        return wave.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
      },
      seconds: () => (performance.now() - started) / 1000,
      async finish() {
        end()
        await done
        const raw = await new Blob(parts).arrayBuffer()
        // Decoding takes the buffer away.
        const copy = raw.slice(0)
        const decoded = await new OfflineAudioContext(
          1,
          1,
          48000,
        ).decodeAudioData(raw)
        const samples = decoded.getChannelData(0).subarray(0, 48000 * 300)
        if (samples.length < 24000) return
        const blob = window.AudioEncoder ? await encode(samples) : repack(copy)
        return {
          url: URL.createObjectURL(blob),
          data: {
            kind: "voice",
            duration: Math.max(1, Math.round(samples.length / 48000)),
            audio: await base64(blob),
            waveform: waveform(samples),
          },
        }
      },
      drop: end,
    }
  } catch (e) {
    release()
    throw e
  }
}
async function round(canvas: HTMLCanvasElement): Promise<Take> {
  const take = await RoundRecorder.open(canvas)
  return {
    level: () => 0,
    seconds: () => take.seconds,
    async finish() {
      if (take.seconds < 0.7) {
        take.close()
        return
      }
      const { blob, duration } = await take.finish()
      return {
        url: URL.createObjectURL(blob),
        data: {
          kind: "round",
          duration,
          length: SIDE,
          video: await base64(blob),
        },
      }
    },
    drop: () => take.close(),
  }
}

const AWAY = 90
// On the phone the button that is held leaves the page at once. Its touches still come to it,
// and only to it, so they are listened to there and handed on.
const grip: {
  move?: (left: number, up: number) => void
  end?: () => void
  cancel?: () => void
  ended?: boolean
} = {}
const LOCK = 84
// Takes the place of the text field while something is being recorded.
export function Recorder({
  mode,
  held,
  send,
  cancel,
  confirm,
  context,
}: {
  mode: "voice" | "round"
  // Where the button was pressed, while it is still being held.
  held?: Point
  send: (data: Recording) => Promise<void>
  cancel: () => void
  // Listen before sending, as chosen in the settings.
  confirm: boolean
  // What is answered, inside of the same field.
  context: ReactNode
}) {
  const [seconds, setSeconds] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  const [status, setStatus] = useState(
    mode === "round" ? "Включаем камеру…" : "Включаем микрофон…",
  )
  const [error, setError] = useState("")
  const [preview, setPreview] = useState<Ready>()
  const [hands, setHands] = useState(!!held)
  const [away, setAway] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const take = useRef<Take>(undefined)
  const live = useRef(true)
  // The button may be released before the microphone is on.
  const early = useRef(false)
  const limit = mode === "round" ? 60 : 300
  async function deliver(data: Recording) {
    setStatus("Отправляем…")
    setActive(false)
    try {
      await send(data)
    } catch {
      setError("Не удалось отправить. Проверьте соединение и права в чате.")
    }
  }
  async function finish(now: boolean) {
    const current = take.current
    if (!current) {
      early.current = true
      return
    }
    take.current = undefined
    setActive(false)
    setHands(false)
    setStatus("Готовим запись…")
    try {
      const ready = await current.finish()
      if (!live.current) return ready && URL.revokeObjectURL(ready.url)
      if (!ready) return held ? cancel() : setError("Слишком короткая запись.")
      setPreview(ready)
      if (now) await deliver(ready.data)
    } catch {
      if (live.current) setError("Не удалось обработать запись.")
    }
  }
  const latest = useRef(finish)
  latest.current = finish
  useEffect(() => {
    live.current = true
    let timer = 0
    const start = mode === "round" ? round(canvas.current!) : voice()
    start
      .then((t) => {
        if (!live.current) return t.drop()
        take.current = t
        setActive(true)
        if (early.current) return void latest.current(!confirm)
        timer = window.setInterval(() => {
          // The button breathes with the voice.
          box.current?.style.setProperty(
            "--loud",
            String(Math.min(1, Math.sqrt(t.level() * 2.2)).toFixed(2)),
          )
          setSeconds(t.seconds())
          if (t.seconds() >= limit) {
            clearInterval(timer)
            void latest.current(false)
          }
        }, 90)
      })
      .catch(
        () =>
          live.current &&
          setError(
            mode === "round"
              ? "Камера недоступна. Проверьте разрешения и устройство."
              : "Микрофон недоступен. Проверьте разрешения и устройство.",
          ),
      )
    return () => {
      live.current = false
      clearInterval(timer)
      take.current?.drop()
      take.current = undefined
      stop("preview")
    }
  }, [])
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url)
    },
    [preview],
  )
  // While the button is held: left to cancel, up to go on without hands.
  useEffect(() => {
    if (!hands || !held || !phone) return
    if (grip.ended) return void latest.current(!confirm)
    grip.move = (left, up) => {
      const side = left > up
      box.current?.style.setProperty("--left", String(side ? left : 0))
      box.current?.style.setProperty("--up", String(side ? 0 : up))
      if (left > AWAY + 20) {
        tap()
        cancel()
      } else if (!side && up > LOCK) {
        tap()
        setHands(false)
      }
    }
    grip.end = () => void latest.current(!confirm)
    grip.cancel = cancel
    return () => void (grip.move = grip.end = grip.cancel = undefined)
  }, [hands])
  useEffect(() => {
    if (!hands || !held || phone) return
    const move = (e: PointerEvent) => {
      const left = held.x - e.clientX
      if (left > AWAY) cancel()
      else if (held.y - e.clientY > 60) setHands(false)
      else setAway(Math.max(0, left))
    }
    const up = () => void latest.current(!confirm)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", cancel)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", cancel)
    }
  }, [hands])
  const drop = (
    <button
      className="flat round danger"
      aria-label="Удалить запись"
      title="Удалить запись"
      onClick={cancel}
    >
      <Icon name="trash" />
    </button>
  )
  const go = (
    <button
      className="flat round send"
      aria-label="Отправить запись"
      title="Отправить"
      disabled={!!error || !(active || preview)}
      onClick={() =>
        preview ? void deliver(preview.data) : void finish(!confirm)
      }
    >
      <Icon name="send" size={26} />
    </button>
  )
  const halt = (
    <button
      className="flat"
      aria-label="Остановить и посмотреть"
      title="Остановить и проверить"
      onClick={() => void finish(false)}
    >
      <Icon name="stop" />
    </button>
  )
  const hint = phone ? (
    <p className="hold-hint">
      <Icon name="left" size={16} />
      Влево — отмена
    </p>
  ) : (
    <p className="hold-hint" style={{ opacity: 1 - away / AWAY }}>
      ← отмена · ↑ без рук
    </p>
  )
  // It grows under the finger, breathes with the voice and goes where the finger goes.
  const mic = phone && hands && (
    <span className="mic" aria-hidden>
      <span className="mic-lock">
        <Icon name="lock" size={20} />
        <Icon name="chevron" size={18} />
      </span>
      <span className="mic-move">
        <i />
        <i />
        <b>
          <Icon name={mode === "round" ? "round" : "mic"} size={34} />
        </b>
      </span>
    </span>
  )
  // The same places as in the message line: what drops it on the left, the field, and the
  // button that sends on the right.
  if (mode === "voice")
    return (
      <div
        className="recorder"
        ref={box}
        data-live={active || undefined}
        data-hands={hands || undefined}
      >
        {!mic && drop}
        <div className="line-pill">
          {context}
          <div className="line-field">
            {error ? (
              <p role="alert">{error}</p>
            ) : preview?.data.kind === "voice" ? (
              <Recorded
                id="preview"
                src={preview.url}
                duration={preview.data.duration}
                waveform={preview.data.waveform}
              />
            ) : active ? (
              <>
                <span className="rec-time">{length(seconds)}</span>
                {hands && hint}
                <LiveWave level={() => take.current?.level() ?? 0} />
                {!hands && halt}
              </>
            ) : (
              <p>{status}</p>
            )}
          </div>
        </div>
        {mic || go}
      </div>
    )
  const around = 2 * Math.PI * 48.5
  return (
    <div className="line-pill">
      {context}
      <div className="recorder" ref={box} data-hands={hands || undefined}>
        <div className="round-stage">
          <div className="round-frame">
            {preview ? (
              <video src={preview.url} autoPlay loop playsInline />
            ) : (
              <canvas ref={canvas} width={SIDE} height={SIDE} />
            )}
            <svg viewBox="0 0 100 100" aria-hidden>
              <circle
                cx="50"
                cy="50"
                r="48.5"
                strokeDasharray={`${(around * seconds) / limit} ${around}`}
              />
            </svg>
          </div>
        </div>
        {!mic && drop}
        {error ? (
          <p role="alert">{error}</p>
        ) : preview ? (
          <p>Кружок, {length(preview.data.duration)}</p>
        ) : active ? (
          <>
            <span className="rec-time">{length(seconds)}</span>
            {hands ? (
              hint
            ) : (
              <>
                <p />
                {halt}
              </>
            )}
          </>
        ) : (
          <p>{status}</p>
        )}
        {mic || go}
      </div>
    </div>
  )
}

// A press records, a click switches between a voice message and a round video.
export function RecordButton({
  round,
  disabled,
  change,
  start,
}: {
  round: boolean
  disabled: boolean
  change: () => void
  start: (held?: Point) => void
}) {
  const timer = useRef(0)
  const pressed = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  const own = useRef<HTMLButtonElement>(null)
  const now = useRef({ change, start })
  now.current = { change, start }
  useEffect(() => {
    const node = own.current
    if (!phone || !node) return
    let from: Point | undefined
    let held = false
    node.addEventListener(
      "touchstart",
      (e) => {
        if (node.disabled || e.touches.length > 1) return
        const at = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        from = at
        held = false
        grip.ended = false
        timer.current = window.setTimeout(() => {
          held = true
          tap()
          now.current.start(at)
        }, 220)
      },
      { passive: true },
    )
    node.addEventListener(
      "touchmove",
      (e) => {
        if (!from) return
        if (e.cancelable) e.preventDefault()
        const { clientX, clientY } = e.touches[0]
        if (held)
          grip.move?.(
            Math.max(0, from.x - clientX),
            Math.max(0, from.y - clientY),
          )
      },
      { passive: false },
    )
    const over = (e: TouchEvent) => {
      if (!from) return
      clearTimeout(timer.current)
      from = undefined
      if (e.cancelable) e.preventDefault()
      if (!held) return e.type === "touchend" ? now.current.change() : undefined
      grip.ended = true
      if (e.type === "touchend") grip.end?.()
      else grip.cancel?.()
    }
    node.addEventListener("touchend", over)
    node.addEventListener("touchcancel", over)
  }, [])
  return (
    <button
      ref={own}
      data-own={phone || undefined}
      type="button"
      className="flat round"
      disabled={disabled}
      aria-label={round ? "Записать кружок" : "Записать голосовое"}
      title={
        "Удерживайте, чтобы записать " +
        (round ? "кружок" : "голосовое") +
        ".\nЩелчок переключает на " +
        (round ? "голосовое." : "кружок.")
      }
      onPointerDown={(e) => {
        if (e.button || phone) return
        const at = { x: e.clientX, y: e.clientY }
        pressed.current = true
        timer.current = window.setTimeout(() => {
          pressed.current = false
          start(at)
        }, 220)
      }}
      onPointerUp={() => {
        clearTimeout(timer.current)
        if (pressed.current) change()
        pressed.current = false
      }}
      onPointerLeave={() => {
        if (pressed.current) clearTimeout(timer.current)
        pressed.current = false
      }}
      onKeyDown={(e) => {
        // Without a mouse the recording starts at once.
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        start()
      }}
    >
      <Icon name={round ? "round" : "mic"} size={25} />
    </button>
  )
}
