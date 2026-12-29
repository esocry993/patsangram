import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from "react"
import { convertFileSrc } from "@tauri-apps/api/core"
import { onLeave } from "./ipc"
import { Icon } from "./icons"
import { command } from "./inbox"
import { picture, quietly } from "./native"
import { change, settings, useSettings } from "./settings"
import { length, size } from "./when"
import { outline } from "./wave"

// One sound that can be played, wherever it is shown.
export type Sound = {
  // The same for one message everywhere: in its chat, in the shared files and in the bar.
  id: string
  // The file, as the native side knows it. A recording that was not sent has an address.
  key: string
  src?: string
  duration: number
  ready: boolean
  // Without it the sound is only listened to on the spot, nothing is told about it above.
  kind?: "voice" | "music"
  title: string
  // The artist, or when it was said.
  note: string
  // The message it belongs to.
  chat?: number
  message?: number
  cover?: boolean
  mini?: string
}
// One player for the whole window: a voice goes on while its message is scrolled away
// and while another chat is opened.
type Playing = {
  id: string
  sound?: Sound
  // The tracks around it, in the order in which they were seen.
  queue: Sound[]
  playing: boolean
  // Its file is still on the way.
  busy: boolean
  time: number
  duration: number
  rate: number
  failed: boolean
}
const idle: Playing = {
  id: "",
  sound: undefined,
  queue: [],
  playing: false,
  busy: false,
  time: 0,
  duration: 0,
  rate: 1,
  failed: false,
}
let track = idle
// Voices are often heard faster, music is not: each has a speed of its own.
const rates = { voice: 1, music: 1 }
// Files that have come since their messages were drawn.
const here = new Set<string>()
export const isHere = (s: Sound) => s.ready || here.has(s.key)
const listeners = new Set<() => void>()
let audio: HTMLAudioElement | undefined
// A voice keeps playing under the preview. Even if the sound ends, the
// player and the captured pointer stay alive until release or cancellation.
let preview: { line: HTMLDivElement; pointer: number } | undefined
let turn = 0
let fetching = false
function set(patch: Partial<Playing>) {
  track = { ...track, ...patch }
  listeners.forEach((f) => f())
}
function release() {
  preview = undefined
  if (!audio) return
  fetching = false
  audio.ontimeupdate = audio.ondurationchange = audio.onplaying = null
  audio.onpause = audio.onerror = audio.onended = null
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
  audio = undefined
}
function failed() {
  preview = undefined
  if (track.sound) here.delete(track.sound.key)
  set({ playing: false, failed: true })
}
function play(a: HTMLAudioElement) {
  void a.play().catch((e) => {
    if (a === audio && e?.name !== "AbortError") failed()
  })
}
function element() {
  // Events already queued for the old source must never reach the next track.
  release()
  audio = new Audio()
  audio.ontimeupdate = () => {
    if (!preview) set({ time: audio!.currentTime })
  }
  audio.ondurationchange = () => {
    if (Number.isFinite(audio!.duration)) set({ duration: audio!.duration })
  }
  audio.onplaying = () => set({ playing: true })
  audio.onpause = () => {
    if (!preview && audio!.paused) set({ playing: false })
  }
  audio.onerror = failed
  audio.onended = () => {
    if (preview || !audio!.ended) return
    if (!track.sound?.kind) set({ playing: false, time: 0 })
    // Music goes on with the next track, a voice was all there was to hear.
    else if (track.sound.kind !== "music" || !step(1)) stop()
  }
  return audio
}
// How many of the neighbours stay at hand in another chat.
const AROUND = 40
export function toggle(sound: Sound, queue: Sound[] = [sound]) {
  if (audio && track.id === sound.id && !track.failed) {
    if (preview) return
    if (track.busy) return stop()
    if (audio.paused) play(audio)
    else audio.pause()
    return
  }
  void start(sound, queue)
}
async function start(sound: Sound, queue: Sound[]) {
  const a = element()
  const mine = ++turn
  const kind = sound.kind ?? "voice"
  set({
    ...idle,
    id: sound.id,
    sound,
    queue,
    rate: rates[kind],
    duration: sound.duration,
    busy: !isHere(sound),
  })
  // Otherwise the files are forgotten together with the chat they were seen in.
  const at = queue.findIndex((s) => s.id === sound.id)
  const keys = queue
    .slice(Math.max(0, at - AROUND), at + AROUND + 1)
    .map((s) => s.key)
  const kept = sound.kind && quietly({ kind: "keep", keys }).catch(() => {})
  if (!isHere(sound))
    try {
      await kept
      if (mine !== turn) return
      fetching = true
      await quietly({ kind: "fetch", key: sound.key })
      if (mine !== turn) return
      fetching = false
      here.add(sound.key)
    } catch {
      if (mine === turn) {
        fetching = false
        set({ busy: false, failed: true })
      }
      return
    }
  if (mine !== turn) return
  a.src = sound.src ?? convertFileSrc(sound.key, "rgmedia")
  a.volume = kind === "music" ? settings().music : 1
  a.playbackRate = rates[kind]
  set({ busy: false })
  play(a)
}
// The track before or after this one. Tells whether there was one.
export function step(by: number) {
  const { queue, id } = track
  const next = queue[queue.findIndex((s) => s.id === id) + by]
  if (!next) return false
  void start(next, queue)
  return true
}
export function stop(id?: string) {
  if (!audio || (id && track.id !== id)) return
  turn++
  if (fetching && track.sound)
    void command({ kind: "cancel", key: track.sound.key }).catch(() => {})
  release()
  set(idle)
}
onLeave(() => {
  turn++
  release()
  set(idle)
  here.clear()
  covers.clear()
})
export function seek(share: number) {
  if (!audio || !track.duration || track.busy) return
  audio.currentTime = share * track.duration
  set({ time: audio.currentTime })
}
export function speed() {
  const rate = track.rate === 1 ? 1.5 : track.rate === 1.5 ? 2 : 1
  rates[track.sound?.kind ?? "voice"] = rate
  if (audio) audio.playbackRate = rate
  set({ rate })
}
export function loud(music: number) {
  change({ music })
  if (audio && track.sound?.kind === "music") audio.volume = music
}
const listen = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
// Only the sound that is playing follows the time, the others stay as they are.
export const useTrack = (id: string) =>
  useSyncExternalStore(listen, () => (track.id === id ? track : idle))
export const usePlayer = () => useSyncExternalStore(listen, () => track)
function finishPreview(share?: number) {
  preview = undefined
  if (!audio) return
  if (share === undefined) {
    if (audio.ended) return stop()
    set({ time: audio.currentTime })
  } else if (share === 1) stop()
  else {
    seek(share)
    if (audio.paused) play(audio)
  }
}
// Moves through the sound that is playing now.
export function Seek({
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
  const voice = now.sound?.kind === "voice"
  const dragged = useRef(false)
  useEffect(() => {
    if (!voice) return
    const node = line.current
    const cancel = () => {
      if (preview?.line === node) finishPreview()
    }
    window.addEventListener("blur", cancel)
    return () => {
      window.removeEventListener("blur", cancel)
      cancel()
    }
  }, [id, voice])
  function share(e: PointerEvent) {
    const box = line.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
  }
  function held(e: PointerEvent) {
    return preview?.line === e.currentTarget && preview.pointer === e.pointerId
  }
  function scrub(e: PointerEvent) {
    if (held(e)) set({ time: share(e) * whole })
    else if (mine && !preview && !dragged.current) seek(share(e))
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
        if (e.button || !e.isPrimary || preview) return
        dragged.current = false
        if (!mine || !whole || now.busy || now.failed) return
        if (voice && !now.playing && className === "wave") return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        if (voice && now.playing) {
          preview = { line: e.currentTarget, pointer: e.pointerId }
          dragged.current = true
        }
        scrub(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e)
      }}
      onPointerUp={(e) => {
        if (held(e)) finishPreview(share(e))
      }}
      onPointerCancel={(e) => {
        if (held(e)) finishPreview()
      }}
      onLostPointerCapture={(e) => {
        if (held(e)) finishPreview()
      }}
      onClick={(e) => {
        if (dragged.current) e.stopPropagation()
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0
        if (mine && step && whole && !preview) {
          e.preventDefault()
          seek(Math.min(1, Math.max(0, (now.time + step) / whole)))
        }
      }}
    >
      {children}
    </div>
  )
}

// The shape of a voice. What was heard runs over it evenly, though the time is told only
// a few times in a second.
export function Wave({
  sound: { id, duration },
  raw,
  count,
  high,
}: {
  sound: Pick<Sound, "id" | "duration">
  raw: string
  count: number
  high: number
}) {
  const now = useTrack(id)
  const whole = now.duration || duration
  const share = now.id === id && whole ? Math.min(1, now.time / whole) : 0
  const { width, mask } = useMemo(
    () => outline(raw, count, high),
    [raw, count, high],
  )
  return (
    <Seek id={id} duration={duration} className="wave">
      <i
        data-live={(now.playing && !preview) || undefined}
        style={{
          width,
          height: high,
          maskImage: mask,
          backgroundSize: `${share * 100}% 100%`,
        }}
      />
    </Seek>
  )
}

type Playable = {
  sound: Sound
  // Percent of the download, or undefined when nothing is being loaded.
  busy?: number
  // Called instead of playing when the file is not here yet.
  start?: () => void
  // Stops the download.
  stop?: () => void
  played?: () => void
}
export function Voice({
  sound,
  waveform,
  busy: loading,
  start,
  stop: cancel,
  played,
  heard = true,
  failed = false,
}: Playable & { waveform?: string; heard?: boolean; failed?: boolean }) {
  const { id, duration } = sound
  const now = useTrack(id)
  const mine = now.id === id
  const busy = loading ?? (mine && now.busy ? 30 : undefined)
  const whole = (mine && now.duration) || duration
  const count = Math.round(Math.min(52, Math.max(38, 35 + duration * 0.5)))
  const pending = useRef<number | undefined>(undefined)
  // Continue after the chat's download unless another track took over.
  const listen = () => {
    if (start && !mine) {
      pending.current = turn
      start()
      return
    }
    if (!mine) played?.()
    toggle(sound)
  }
  useEffect(() => {
    if (pending.current === undefined) return
    if (failed || mine || pending.current !== turn) pending.current = undefined
    else if (sound.ready) {
      pending.current = undefined
      listen()
    }
  }, [sound.ready, failed, mine])
  return (
    <div
      className="voice"
      data-heard={heard || undefined}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        if ((e.target as Element).closest("button") || now.playing) return
        if (loading !== undefined) pending.current = turn
        else if (!now.busy) listen()
      }}
    >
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
          pending.current = undefined
          if (mine && now.busy) return stop()
          if (busy !== undefined) return cancel?.()
          listen()
        }}
      >
        {busy !== undefined ? (
          <Ring value={busy} />
        ) : (
          <Icon
            key={now.playing ? "pause" : "play"}
            name={
              start && !mine ? "down" : mine && now.playing ? "pause" : "play"
            }
            size={22}
          />
        )}
      </button>
      <div className="voice-body">
        <Wave sound={sound} raw={waveform ?? ""} count={count} high={24} />
        <small>
          {mine && now.failed
            ? "Ошибка файла"
            : length(mine && (now.time || now.playing) ? now.time : whole)}
          <i
            className="unheard"
            title={heard ? undefined : "Ещё не прослушано"}
          />
        </small>
      </div>
    </div>
  )
}

// The cover as a small picture. Large ones from the files are made smaller at once.
const covers = new Map<string, Promise<string>>()
function cover(file: string, here: boolean, wide: number) {
  const key = file + here + wide
  let found = covers.get(key)
  if (!found) {
    if (covers.size >= 300) covers.delete(covers.keys().next().value!)
    found = quietly<string>({ kind: "art", key: file })
      .then(async (src) => {
        const image = await picture(src)
        const { naturalWidth: w, naturalHeight: h } = image
        const cut = Math.min(w, h)
        const sharp = wide * Math.max(1, devicePixelRatio || 1)
        // A little more than it takes, but never more than there is.
        const side = Math.round(Math.min(sharp * 1.5, Math.max(cut, sharp)))
        const canvas = document.createElement("canvas")
        canvas.width = canvas.height = side
        const g = canvas.getContext("2d")!
        g.imageSmoothingQuality = "high"
        g.drawImage(
          image,
          (w - cut) / 2,
          (h - cut) / 2,
          cut,
          cut,
          0,
          0,
          side,
          side,
        )
        return canvas.toDataURL("image/jpeg", 0.88)
      })
      .catch(() => {
        // Many tracks have none. Asked again only after a while.
        setTimeout(() => covers.delete(key), 60_000)
        return ""
      })
    covers.set(key, found)
  }
  return found
}
// The cover of a track as soon as it is known, and what to do when it cannot be shown.
export function useCover(sound: Sound | undefined, wide = 46) {
  const [art, setArt] = useState({ of: "", src: "" })
  const { key = "", cover: has } = sound ?? {}
  const here = !!sound && isHere(sound)
  useEffect(() => {
    if (!has || (art.of === key && art.src)) return
    let live = true
    void cover(key, here, wide).then(
      (src) => live && src && setArt({ of: key, src }),
    )
    return () => {
      live = false
    }
  }, [key, here, has])
  const src = art.of === key ? art.src : ""
  return [src, () => setArt({ of: "", src: "" })] as const
}
// A track: a round button on its cover, the name and one line below.
export function Track({
  sound,
  queue,
  bytes,
  busy: loading,
  start,
  stop: cancel,
}: Playable & {
  // What is heard after it.
  queue?: () => Sound[]
  bytes: number
}) {
  const { id, duration, mini, title, note } = sound
  const now = useTrack(id)
  const mine = now.id === id
  const busy = loading ?? (mine && now.busy ? 30 : undefined)
  const whole = (mine && now.duration) || duration
  const share = mine && whole ? Math.min(1, now.time / whole) : 0
  const [art, lose] = useCover(sound)
  const blur = mini && !art ? `url("data:image/jpeg;base64,${mini}")` : ""
  return (
    <div className="song">
      <button
        className="round-button song-art"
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
          mine && now.busy
            ? stop()
            : busy !== undefined
              ? cancel?.()
              : start && !mine
                ? start()
                : toggle(sound, queue?.())
        }
      >
        {art && <img src={art} alt="" onError={lose} />}
        <span>
          {busy !== undefined ? (
            <Ring value={busy} size={30} />
          ) : (
            <Icon
              name={
                start && !mine ? "down" : mine && now.playing ? "pause" : "play"
              }
              size={24}
            />
          )}
        </span>
      </button>
      <div className="song-body">
        <b dir="auto" title={title}>
          {title}
        </b>
        {mine && !now.failed ? (
          <div className="song-line">
            <Seek id={id} duration={duration} className="seek">
              <i style={{ width: share * 100 + "%" }} />
            </Seek>
            <small>{length(now.time || whole)}</small>
          </div>
        ) : (
          <small className="song-line" dir="auto" title={note}>
            {mine
              ? "Ошибка файла"
              : busy !== undefined
                ? `${busy}% из ${size(bytes)}`
                : [whole && length(whole), note].filter(Boolean).join(" · ") ||
                  size(bytes)}
          </small>
        )}
      </div>
    </div>
  )
}

// How much has come. The cross inside stops it.
// The level of the music stands over its button, or under it when there is no room above.
export function Loud({ size, below }: { size: number; below?: boolean }) {
  const { music } = useSettings()
  // What the sound comes back to when it is turned on again.
  const before = useRef(1)
  if (music > 0) before.current = music
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // React listens to the wheel passively, and the list under it would scroll.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const to = settings().music + (e.deltaY < 0 ? 0.05 : -0.05)
      loud(Math.round(Math.min(1, Math.max(0, to)) * 100) / 100)
    }
    const box = ref.current!
    box.addEventListener("wheel", wheel, { passive: false })
    return () => box.removeEventListener("wheel", wheel)
  }, [])
  return (
    <div className="deck-loud" data-below={below || undefined} ref={ref}>
      <button
        className="flat"
        aria-label={music ? "Выключить звук" : "Включить звук"}
        onClick={() => loud(music ? 0 : before.current)}
      >
        <Icon name={music ? "volume" : "mute"} size={size} />
      </button>
      <div className="deck-level">
        <input
          type="range"
          aria-label="Громкость"
          aria-orientation="vertical"
          aria-valuetext={Math.round(music * 100) + "%"}
          min={0}
          max={1}
          step={0.01}
          value={music}
          style={{ "--at": music * 100 + "%" } as React.CSSProperties}
          onChange={(e) => loud(Number(e.target.value))}
        />
      </div>
    </div>
  )
}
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
