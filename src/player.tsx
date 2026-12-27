import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from "react"
import { Icon } from "./icons"
import { quietly } from "./native"
import { length, size } from "./when"
import { bars } from "./wave"

// One player for the whole window: a voice goes on while its message is scrolled away.
type Playing = {
  id: string
  playing: boolean
  time: number
  duration: number
  rate: number
  failed: boolean
}
const idle: Playing = {
  id: "",
  playing: false,
  time: 0,
  duration: 0,
  rate: 1,
  failed: false,
}
let track = idle
const listeners = new Set<() => void>()
let audio: HTMLAudioElement | undefined
let ended: (() => void) | undefined
function set(patch: Partial<Playing>) {
  track = { ...track, ...patch }
  listeners.forEach((f) => f())
}
function element() {
  if (audio) return audio
  audio = new Audio()
  audio.ontimeupdate = () => set({ time: audio!.currentTime })
  audio.ondurationchange = () => {
    if (Number.isFinite(audio!.duration)) set({ duration: audio!.duration })
  }
  audio.onplaying = () => set({ playing: true })
  audio.onpause = () => set({ playing: false })
  audio.onerror = () => {
    if (track.id) set({ playing: false, failed: true })
  }
  audio.onended = () => {
    set({ playing: false, time: 0 })
    ended?.()
  }
  return audio
}
export function toggle(id: string, src: string, next?: () => void) {
  const a = element()
  if (track.id !== id) {
    a.src = src
    a.playbackRate = track.rate
    ended = next
    set({ ...idle, id, rate: track.rate })
  }
  if (a.paused) a.play().catch(() => {})
  else a.pause()
}
export function stop(id?: string) {
  if (!audio || (id && track.id !== id)) return
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
  set({ ...idle, rate: track.rate })
}
function seek(share: number) {
  if (!audio || !track.duration) return
  audio.currentTime = share * track.duration
  set({ time: audio.currentTime })
}
function speed() {
  const rate = track.rate === 1 ? 1.5 : track.rate === 1.5 ? 2 : 1
  element().playbackRate = rate
  set({ rate })
}
// Only the sound that is playing follows the time, the others stay as they are.
export const useTrack = (id: string) =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => (track.id === id ? track : idle),
  )

// Moves through the sound that is playing now.
function Seek({
  id,
  duration,
  className,
  children,
}: {
  id: string
  duration: number
  className: string
  children: ReactNode
}) {
  const now = useTrack(id)
  const mine = now.id === id
  const line = useRef<HTMLDivElement>(null)
  const whole = (mine && now.duration) || duration
  function scrub(e: PointerEvent) {
    if (!mine) return
    const box = line.current!.getBoundingClientRect()
    seek(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)))
  }
  return (
    <div
      className={className}
      ref={line}
      role="slider"
      aria-label="Перемотка"
      aria-valuenow={mine && whole ? Math.round((now.time / whole) * 100) : 0}
      tabIndex={mine ? 0 : -1}
      onPointerDown={(e) => {
        if (e.button || !mine) return
        e.currentTarget.setPointerCapture(e.pointerId)
        scrub(e)
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) scrub(e)
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0
        if (step && whole)
          seek(Math.min(1, Math.max(0, (now.time + step) / whole)))
      }}
    >
      {children}
    </div>
  )
}

type Sound = {
  id: string
  src: string
  duration: number
  // Percent of the download, or undefined when nothing is being loaded.
  busy?: number
  // Called instead of playing when the file is not here yet.
  start?: () => void
  // Stops the download.
  stop?: () => void
  played?: () => void
}
export function Voice({
  id,
  src,
  duration,
  waveform,
  busy,
  start,
  stop,
  played,
}: Sound & { waveform?: string }) {
  const now = useTrack(id)
  const mine = now.id === id
  const whole = (mine && now.duration) || duration
  const share = mine && whole ? Math.min(1, now.time / whole) : 0
  const count = Math.round(Math.min(56, Math.max(26, 22 + duration * 1.2)))
  const shape = bars(waveform ?? "", count)
  return (
    <div className="voice">
      <button
        className="round-button"
        aria-label={
          busy !== undefined
            ? "Отменить загрузку"
            : mine && now.playing
              ? "Пауза"
              : "Слушать"
        }
        onClick={() => {
          if (busy !== undefined) return stop?.()
          if (start) return start()
          if (!mine) played?.()
          toggle(id, src)
        }}
      >
        {busy !== undefined ? (
          <Ring value={busy} />
        ) : (
          <Icon
            name={start ? "down" : mine && now.playing ? "pause" : "play"}
            size={24}
          />
        )}
      </button>
      <div className="voice-body">
        <Seek id={id} duration={duration} className="wave">
          {shape.map((h, i) => (
            <i
              key={i}
              className={i / shape.length < share ? "past" : undefined}
              style={{ height: 3 + h * 17 }}
            />
          ))}
        </Seek>
        <small>
          {mine && now.failed
            ? "Ошибка файла"
            : length(mine && now.time ? now.time : whole)}
        </small>
      </div>
      {mine && !now.failed && (
        <button className="speed" title="Скорость" onClick={speed}>
          {now.rate}×
        </button>
      )}
    </div>
  )
}

const covers = new Map<string, Promise<string>>()
function cover(key: string) {
  let found = covers.get(key)
  if (!found) {
    if (covers.size >= 300) covers.delete(covers.keys().next().value!)
    found = quietly<string>({ kind: "art", key })
    found.catch(() => covers.delete(key))
    covers.set(key, found)
  }
  return found
}
// A track with its cover, which is also the button.
export function Track({
  id,
  src,
  duration,
  name,
  song,
  mini,
  bytes,
  busy,
  start,
  stop,
}: Sound & {
  name: string
  song?: { title: string; artist: string; cover: boolean }
  // The blurred cover that comes with the message.
  mini?: string
  bytes: number
}) {
  const now = useTrack(id)
  const mine = now.id === id
  const whole = (mine && now.duration) || duration
  const share = mine && whole ? Math.min(1, now.time / whole) : 0
  const [art, setArt] = useState("")
  useEffect(() => {
    if (!song?.cover) return
    let live = true
    cover(id)
      .then((s) => live && setArt(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  const blur = mini && !art ? `url("data:image/jpeg;base64,${mini}")` : ""
  return (
    <div className="song">
      <button
        className="song-art"
        data-cover={!!(art || blur) || undefined}
        style={blur ? { backgroundImage: blur } : undefined}
        aria-label={
          busy !== undefined
            ? "Отменить загрузку"
            : mine && now.playing
              ? "Пауза"
              : "Слушать"
        }
        onClick={() =>
          busy !== undefined ? stop?.() : start ? start() : toggle(id, src)
        }
      >
        {art && <img src={art} alt="" onError={() => setArt("")} />}
        <span>
          {busy !== undefined ? (
            <Ring value={busy} size={24} />
          ) : (
            <Icon
              name={start ? "down" : mine && now.playing ? "pause" : "play"}
              size={21}
            />
          )}
        </span>
      </button>
      <div className="song-body">
        <b dir="auto" title={song?.title || name}>
          {song?.title || name.replace(/\.\w+$/, "")}
        </b>
        <small dir="auto">{song?.artist || "Неизвестный исполнитель"}</small>
        {mine && !now.failed ? (
          <div className="song-line">
            <small>{length(now.time)}</small>
            <Seek id={id} duration={duration} className="seek">
              <i style={{ width: share * 100 + "%" }} />
            </Seek>
            <small>{length(whole)}</small>
          </div>
        ) : (
          <small className="song-line">
            {mine
              ? "Ошибка файла"
              : [
                  whole && length(whole),
                  bytes &&
                    (busy === undefined
                      ? size(bytes)
                      : `${busy}% из ${size(bytes)}`),
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </small>
        )}
      </div>
    </div>
  )
}

// How much has come. The cross inside stops it.
export function Ring({ value, size = 30 }: { value: number; size?: number }) {
  const around = 2 * Math.PI * 10
  return (
    <span className="loading" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 24 24">
        <circle
          cx="12"
          cy="12"
          r="10"
          strokeDasharray={`${around * Math.max(0.06, value / 100)} ${around}`}
        />
      </svg>
      <Icon name="close" size={Math.round(size * 0.56)} />
    </span>
  )
}
