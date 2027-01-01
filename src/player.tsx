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
import { account, onLeave } from "./ipc"
import { Icon } from "./icons"
import { command } from "./inbox"
import { picture, quietly } from "./native"
import { change, settings, useSettings } from "./settings"
import { length, size } from "./when"
import { outline } from "./wave"

// Voices and the music each have a speed and a level of their own.
export type Kind = "voice" | "music"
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
  kind?: Kind
  // A round video: a voice with a picture, see RoundVideo.tsx.
  round?: boolean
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
  // Of a round video: its message is on the screen. Otherwise it floats, see Afloat.
  seen: boolean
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
  seen: true,
}
let track = idle
// Voices are often heard faster, music is not: each has a speed of its own.
const rates = { voice: 1, music: 1 }
// Files that have come since their messages were drawn.
const here = new Set<string>()
export const isHere = (s: Sound) => s.ready || here.has(s.key)
const listeners = new Set<() => void>()
let audio: HTMLMediaElement | undefined
// A voice keeps playing under the preview. Even if the sound ends, the
// player and the captured pointer stay alive until release or cancellation.
// A round video stops for that time and shows the frames it is led over.
let preview:
  | {
      line: HTMLDivElement
      pointer: number
      film?: { from: number; went: boolean }
    }
  | undefined
// Where the video is led while it is still on its way to the frame before.
let aimed: number | undefined
function aim(to: number) {
  if (!audio) return
  if (audio.seeking) aimed = to
  else {
    aimed = undefined
    audio.currentTime = to
  }
}
// The picture of a round video. A message takes it into its circle and gives it back when
// it goes away: a video that is nowhere on the page is stopped by the browser.
export const film = () =>
  audio instanceof HTMLVideoElement ? audio : undefined
let wings: HTMLElement | undefined
export function park(video: HTMLVideoElement) {
  if (video !== audio) return video.remove()
  if (!wings) {
    wings = document.createElement("div")
    wings.hidden = true
    document.body.append(wings)
  }
  wings.append(video)
}
let turn = 0
// Two messages may be downloading at once. Only the last one asked for may start.
let choice = 0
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
  audio.onpause = audio.onerror = audio.onended = audio.onseeked = null
  aimed = undefined
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
  audio.remove()
  audio = undefined
}
function failed() {
  preview = undefined
  if (track.sound) here.delete(track.sound.key)
  set({ playing: false, failed: true })
}
function play(a: HTMLMediaElement) {
  void a.play().catch((e) => {
    if (a === audio && e?.name !== "AbortError") failed()
  })
}
function element(round?: boolean) {
  // Events already queued for the old source must never reach the next track.
  release()
  if (round) {
    const video = document.createElement("video")
    video.playsInline = true
    // Until its first frame the circle shows what was there before.
    video.onloadeddata = () => (video.dataset.seen = "")
    audio = video
    park(video)
  } else audio = new Audio()
  audio.onseeked = () => {
    if (aimed !== undefined) aim(aimed)
  }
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
export function see(id: string, seen: boolean) {
  if (track.id === id && track.seen !== seen) set({ seen })
}
// While the time goes by itself it is drawn evenly, under the hand it stands where it is led.
export const smooth = (now: Playing) => (now.playing && !preview) || undefined
// How many of the neighbours stay at hand in another chat.
const AROUND = 40
export function toggle(sound: Sound, queue: Sound[] = [sound]) {
  if (audio && track.id === sound.id && !track.failed) {
    choice++
    if (preview) return
    if (track.busy) return stop()
    if (audio.paused) play(audio)
    else audio.pause()
    return
  }
  void start(sound, queue)
}
async function start(sound: Sound, queue: Sound[]) {
  const a = element(sound.round)
  choice++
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
  a.volume = settings()[kind]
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
  if (id && track.id !== id) return
  choice++
  if (!audio) return
  turn++
  if (fetching && track.sound)
    void command({ kind: "cancel", key: track.sound.key }).catch(() => {})
  release()
  set(idle)
}
onLeave(() => {
  choice++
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
// The bar and the large player may be opened and closed while the sound is off.
const before = new Map<string, number>()
const volumeKey = (kind: Kind) => account() + "/" + kind
export function loud(kind: Kind, level: number) {
  const previous = settings()[kind]
  if (!level && previous) before.set(volumeKey(kind), previous)
  change({ [kind]: level })
  if (audio && (track.sound?.kind ?? "voice") === kind) audio.volume = level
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
  const led = preview?.film
  preview = undefined
  if (!audio) return
  if (led) {
    aimed = undefined
    if (share === 1 && led.went) return stop()
    if (share === undefined) {
      audio.currentTime = led.from
      set({ time: led.from })
    } else seek(share)
    if (led.went) play(audio)
  } else if (share === undefined) {
    if (audio.ended) return stop()
    set({ time: audio.currentTime })
  } else if (share === 1) stop()
  else {
    seek(share)
    if (audio.paused) play(audio)
  }
}
const along = (e: PointerEvent, box: DOMRect) =>
  (e.clientX - box.left) / box.width
// Moves through the sound that is playing now.
export function Seek({
  id,
  duration,
  className,
  measure = along,
  children,
}: {
  id: string
  duration: number
  className: string
  // What share of the sound is under the pointer.
  measure?: (e: PointerEvent, box: DOMRect) => number
  children: ReactNode
}) {
  const now = useTrack(id)
  const mine = now.id === id
  const line = useRef<HTMLDivElement>(null)
  const whole = (mine && now.duration) || duration
  const voice = now.sound?.kind === "voice"
  const round = now.sound?.round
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
    return Math.min(1, Math.max(0, measure(e, box)))
  }
  function held(e: PointerEvent) {
    return preview?.line === e.currentTarget && preview.pointer === e.pointerId
  }
  function scrub(e: PointerEvent) {
    if (held(e)) {
      const time = share(e) * whole
      set({ time })
      if (round) aim(time)
    } else if (mine && !preview && !dragged.current) seek(share(e))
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
        if (round) {
          const went = !audio!.paused
          preview = {
            line: e.currentTarget,
            pointer: e.pointerId,
            film: { from: audio!.currentTime, went },
          }
          dragged.current = true
          audio!.pause()
        } else if (voice && now.playing) {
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
        data-live={smooth(now)}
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

// Plays what stands in a message. When its file is not here yet, continues after the chat's
// download unless another track took over.
export function useListen({
  sound,
  start,
  played,
  failed,
}: Pick<Playable, "sound" | "start" | "played"> & { failed: boolean }) {
  const mine = useTrack(sound.id).id === sound.id
  const pending = useRef<number | undefined>(undefined)
  const wait = () => void (pending.current = ++choice)
  const forget = () => void (pending.current = undefined)
  const listen = () => {
    if (start && !mine) {
      wait()
      start()
      return
    }
    if (!mine) played?.()
    toggle(sound)
  }
  useEffect(() => {
    if (pending.current === undefined) return
    if (failed || mine || pending.current !== choice) forget()
    else if (sound.ready) {
      forget()
      listen()
    }
  }, [sound.ready, failed, mine])
  return { listen, wait, forget }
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
  more,
}: Playable & {
  waveform?: string
  heard?: boolean
  failed?: boolean
  // What stands at its end.
  more?: ReactNode
}) {
  const { id, duration } = sound
  const now = useTrack(id)
  const mine = now.id === id
  const busy = loading ?? (mine && now.busy ? 30 : undefined)
  const whole = (mine && now.duration) || duration
  const count = Math.round(Math.min(52, Math.max(38, 35 + duration * 0.5)))
  const { listen, wait, forget } = useListen({ sound, start, played, failed })
  return (
    <div
      className="voice"
      data-heard={heard || undefined}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        if ((e.target as Element).closest("button") || now.playing) return
        if (loading !== undefined) wait()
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
          forget()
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
      {more}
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

// The level stands over its button, or under it when there is no room above.
export function Loud({
  kind = "music",
  size,
  below,
}: {
  kind?: Kind
  size: number
  below?: boolean
}) {
  const level = useSettings()[kind]
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // React listens to the wheel passively, and the list under it would scroll.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const to = settings()[kind] + (e.deltaY < 0 ? 0.05 : -0.05)
      loud(kind, Math.round(Math.min(1, Math.max(0, to)) * 100) / 100)
    }
    const box = ref.current!
    box.addEventListener("wheel", wheel, { passive: false })
    return () => box.removeEventListener("wheel", wheel)
  }, [kind])
  return (
    <div className="deck-loud" data-below={below || undefined} ref={ref}>
      <button
        className="flat"
        aria-label={level ? "Выключить звук" : "Включить звук"}
        onClick={() =>
          loud(kind, level ? 0 : (before.get(volumeKey(kind)) ?? 1))
        }
      >
        <Icon name={level ? "volume" : "mute"} size={size} />
      </button>
      <div className="deck-level">
        <input
          type="range"
          aria-label="Громкость"
          aria-orientation="vertical"
          aria-valuetext={Math.round(level * 100) + "%"}
          min={0}
          max={1}
          step={0.01}
          value={level}
          style={{ "--at": level * 100 + "%" } as React.CSSProperties}
          onChange={(e) => loud(kind, Number(e.target.value))}
        />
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
