import { useEffect, useRef, useState, type ReactNode } from "react"
import { encode, waveform } from "./opus"
import { Icon } from "./icons"
import { base64 } from "./native"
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
        const decoded = await new OfflineAudioContext(
          1,
          1,
          48000,
        ).decodeAudioData(raw)
        const samples = decoded.getChannelData(0).subarray(0, 48000 * 300)
        if (samples.length < 24000) return
        const blob = await encode(samples)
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
  // It is ready almost at once. Other words would only blink, so the last look stays meanwhile.
  const [busy, setBusy] = useState(false)
  const rest = () => {
    setActive(false)
    setHands(false)
  }
  const canvas = useRef<HTMLCanvasElement>(null)
  const take = useRef<Take>(undefined)
  const live = useRef(true)
  // The button may be released before the microphone is on.
  const early = useRef(false)
  // And the one that sends, while the recording is still being made ready.
  const asked = useRef(false)
  const limit = mode === "round" ? 60 : 300
  // One recording is sent once, however often the button is pressed until the answer.
  const sending = useRef(false)
  const [going, setGoing] = useState(false)
  async function deliver(ready: Ready) {
    if (sending.current) return
    sending.current = true
    setGoing(true)
    setError("")
    setStatus("Отправляем…")
    try {
      await send(ready.data)
      if (!preview) URL.revokeObjectURL(ready.url)
    } catch {
      rest()
      // What was said is not lost: it can be heard and sent once more.
      setPreview(ready)
      setError("Не удалось отправить. Проверьте соединение и права в чате.")
    } finally {
      sending.current = false
      setGoing(false)
    }
  }
  async function finish(now: boolean) {
    const current = take.current
    if (now) asked.current = true
    if (!current) {
      early.current = true
      return
    }
    take.current = undefined
    setBusy(true)
    setStatus("Готовим запись…")
    const slow = setTimeout(rest, 350)
    try {
      const ready = await current.finish()
      if (!live.current) return ready && URL.revokeObjectURL(ready.url)
      if (!ready && held) return cancel()
      if (ready && asked.current) return await deliver(ready)
      rest()
      if (ready) setPreview(ready)
      else setError("Слишком короткая запись.")
    } catch {
      if (!live.current) return
      rest()
      setError("Не удалось обработать запись.")
    } finally {
      clearTimeout(slow)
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
          if (take.current !== t) return clearInterval(timer)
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
    if (!hands || !held || busy) return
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
  }, [hands, busy])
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
      disabled={going || !(active || preview)}
      onClick={() => void (preview ? deliver(preview) : finish(!confirm))}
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
  const hint = (
    <p className="hold-hint" style={{ opacity: 1 - away / AWAY }}>
      ← отмена · ↑ без рук
    </p>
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
        {drop}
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
              <p key={status}>{status}</p>
            )}
          </div>
        </div>
        {go}
      </div>
    )
  const around = 2 * Math.PI * 48.5
  return (
    <div className="line-pill">
      {context}
      <div className="recorder">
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
        {drop}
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
          <p key={status}>{status}</p>
        )}
        {go}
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
  return (
    <button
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
        if (e.button) return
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
