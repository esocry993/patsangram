import {
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { Icon } from "./icons"
import { Clip } from "./Media"
import { useFarewell } from "./motion"
import {
  film,
  park,
  Ring,
  see,
  Seek,
  smooth,
  stop,
  toggle,
  useListen,
  usePlayer,
  useTrack,
  type Sound,
} from "./player"
import { useSettings } from "./settings"
import { length } from "./when"

// The video that is heard now, in this circle. There is one for the whole window, so
// it goes on while its message is scrolled away or another chat is opened.
export function Film({ of }: { of?: HTMLVideoElement }) {
  const box = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!of) return
    const home = box.current!
    home.append(of)
    return () => {
      if (of.parentNode !== home) return
      // The video itself is heard further, so the chat that is left goes with its last frame.
      if (home.closest("[data-parting]") && of.videoWidth) {
        const last = document.createElement("canvas")
        last.width = of.videoWidth
        last.height = of.videoHeight
        last.getContext("2d")?.drawImage(of, 0, 0)
        home.append(last)
      }
      park(of)
    }
  }, [of])
  return <span className="round-film" ref={box} />
}

// The time runs around the circle from its top, and can be led by hand.
export function Around({ id, duration }: { id: string; duration: number }) {
  const now = useTrack(id)
  const on = now.id === id && !now.busy && !now.failed
  const whole = now.duration || duration
  // It fades out as it was, not on its way back to the start.
  const last = useRef(0)
  if (on) last.current = whole ? Math.min(1, now.time / whole) : 0
  const share = last.current
  // How far the hand has gone, with full turns: past the top the time stays at its end
  // and does not jump to the other one.
  const turned = useRef(0)
  function measure(e: PointerEvent, box: DOMRect) {
    const x = e.clientX - box.left - box.width / 2
    const y = e.clientY - box.top - box.height / 2
    const at = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1
    // The hand takes the time where it stands, also from the other side of the top.
    const from =
      e.type !== "pointerdown"
        ? turned.current
        : share < 0.1 && at > 0.95
          ? 0
          : share > 0.9 && at < 0.05
            ? 1
            : at
    let to = from + (at - from - Math.round(at - from))
    if (to >= 2) to--
    else if (to <= -1) to++
    return (turned.current = to)
  }
  return (
    <Seek
      id={id}
      duration={duration}
      className="round-around"
      measure={measure}
    >
      <svg
        viewBox="0 0 220 220"
        data-on={on || undefined}
        data-live={smooth(now)}
      >
        <circle className="round-rest" cx="110" cy="110" r="105" />
        <circle
          className="round-past"
          cx="110"
          cy="110"
          r="105"
          pathLength="1"
          style={{ strokeDashoffset: 1 - share }}
        />
        <g style={{ rotate: share + "turn" }}>
          <circle className="round-knob" cx="110" cy="5" r="5" />
        </g>
        <circle className="round-reach" cx="110" cy="110" r="98" />
      </svg>
    </Seek>
  )
}

// Its message is not on the screen: the picture hangs under the bar of the player.
export function Afloat() {
  const { id, sound, seen, busy, failed } = usePlayer()
  return sound?.round && !seen && !busy && !failed ? <Drift key={id} /> : null
}
function Drift() {
  const { id, sound, queue, playing, duration } = usePlayer()
  const box = useRef<HTMLDivElement>(null)
  const last = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = last.current!
    // The video goes back to its message at once, this one fades with its last frame.
    return () => {
      const video = film()
      if (video?.videoWidth)
        canvas
          .getContext("2d")!
          .drawImage(video, 0, 0, canvas.width, canvas.height)
    }
  }, [])
  useFarewell(box)
  return (
    <div className="round-video afloat" ref={box}>
      <button
        aria-label={playing ? "Пауза" : "Продолжить"}
        onClick={() => sound && toggle(sound, queue)}
      >
        <canvas ref={last} width={264} height={264} />
        <Film of={film()} />
        <span className="badge" data-on={!playing || undefined}>
          <Icon name="play" size={24} />
        </span>
      </button>
      <Around id={id} duration={duration} />
    </div>
  )
}

// The circle that is watched grows, see .round-video[data-big]. The list keeps the whole of
// it in sight meanwhile, and nothing under the eyes jumps when it is small again.
function useRoom(ref: RefObject<HTMLElement | null>, big: boolean) {
  const was = useRef(big)
  useLayoutEffect(() => {
    if (was.current === big) return
    was.current = big
    const box = ref.current!
    const list = box.closest<HTMLElement>("[data-virtuoso-scroller]")
    if (!list) return
    const edge = getComputedStyle(box)
    const margin = (name: string) =>
      parseFloat(edge.getPropertyValue(name)) || 0
    const { top, bottom } = box.getBoundingClientRect()
    const all = list.getBoundingClientRect()
    // How far it stands past an edge: under the head it is less than nothing.
    // The bar of the player comes meanwhile and moves the list for one measure.
    const past = () => {
      const now = box.getBoundingClientRect()
      const slip = list.getBoundingClientRect().top - all.top
      const over = now.bottom - slip - (all.bottom - margin("--low") - 10)
      const under = now.top - slip - (all.top + margin("--high") + 10)
      return under < 0 ? under : over > 0 ? Math.min(over, under) : 0
    }
    if (bottom <= all.top || top >= all.bottom) {
      // Nobody sees it, and the list itself holds what is on the screen.
      box.style.transition = "none"
      const frame = requestAnimationFrame(() => (box.style.transition = ""))
      return () => {
        cancelAnimationFrame(frame)
        box.style.transition = ""
      }
    }
    // It is half away already: what is under it is being read and does not move.
    if (!big && top >= all.top + margin("--high")) return
    // What was hidden before comes out together with the growth, and what grows past an edge
    // is made up for at once. The growth itself tells the time.
    let first = past()
    let high = margin("--high")
    let frame = 0
    const step = () => {
      const way = box
        .getAnimations()
        .find((a) => (a as CSSTransition).transitionProperty === "width")
      const part = way?.effect?.getComputedTiming().progress ?? 1
      if (!big) {
        const slip = list.getBoundingClientRect().top - all.top
        list.scrollTop += box.getBoundingClientRect().bottom - slip - bottom
        if (part < 1) frame = requestAnimationFrame(step)
        return
      }
      const by = past()
      if (high !== margin("--high")) {
        high = margin("--high")
        first = by / Math.max(0.1, 1 - part)
      }
      const left = first * (1 - part)
      if (by < 0 ? by < left : by > left) list.scrollTop += by - left
      if (part < 1) frame = requestAnimationFrame(step)
    }
    step()
    const leave = () => cancelAnimationFrame(frame)
    list.addEventListener("wheel", leave, { passive: true })
    list.addEventListener("pointerdown", leave)
    return () => {
      leave()
      list.removeEventListener("wheel", leave)
      list.removeEventListener("pointerdown", leave)
    }
  }, [big])
}

// A round video in its message. It moves by itself without a sound. A press plays it from
// the start with the sound, the next ones pause it and let it go on.
export function Round({
  sound,
  src,
  poster,
  heard,
  failed,
  busy: loading,
  start,
  stop: cancel,
  played,
  overlay,
  more,
}: {
  sound: Sound
  src: string
  poster?: string
  heard: boolean
  failed: boolean
  busy?: number
  start?: () => void
  stop: () => void
  played: () => void
  overlay?: ReactNode
  // What stands beside it.
  more?: ReactNode
}) {
  const { id, duration } = sound
  const now = useTrack(id)
  const mine = now.id === id
  const busy = loading ?? (mine && now.busy ? 30 : undefined)
  const { listen, forget } = useListen({ sound, start, played, failed })
  const box = useRef<HTMLDivElement>(null)
  const { roundLarge } = useSettings()
  const big = roundLarge && mine && !now.failed
  useRoom(box, big)
  useEffect(() => {
    if (!mine) return
    const eye = new IntersectionObserver(
      ([e]) => see(id, e.intersectionRatio > 0.3),
      { threshold: [0, 0.3, 0.35] },
    )
    eye.observe(box.current!)
    return () => {
      eye.disconnect()
      see(id, false)
    }
  }, [mine])
  const clip = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = clip.current
    if (!video) return
    if (mine) video.pause()
    else void video.play().catch(() => {})
  }, [mine, start])
  // Under the sound it waits at its first frame, and goes on from there without a jump.
  const begun = mine && now.time > 0
  useEffect(() => {
    if (begun && clip.current?.currentTime) clip.current.currentTime = 0
  }, [begun])
  const face =
    busy !== undefined ? (
      <Ring value={busy} size={40} />
    ) : start && !mine ? (
      <Icon name="down" size={28} />
    ) : mine && !now.playing ? (
      <Icon name="play" size={28} />
    ) : null
  // The sign leaves together with its plate.
  const sign = useRef<ReactNode>(null)
  if (face) sign.current = face
  return (
    <div
      className="round-video"
      ref={box}
      style={{ backgroundImage: poster }}
      data-heard={heard || undefined}
      data-big={big || undefined}
    >
      <button
        aria-label={
          busy !== undefined
            ? "Отменить загрузку"
            : mine && now.playing
              ? "Пауза"
              : mine
                ? "Продолжить"
                : "Смотреть со звуком"
        }
        onClick={() => {
          if (mine && now.busy) return stop()
          forget()
          if (busy !== undefined) return cancel()
          listen()
        }}
      >
        {!start && <Clip box={clip} src={src} autoPlay loop muted />}
        <Film of={mine && now.seen ? film() : undefined} />
        <span className="badge" data-on={!!face || undefined}>
          {sign.current}
        </span>
        <span className="length">
          {!mine && <Icon name="mute" size={13} />}
          {mine && now.failed
            ? "Ошибка файла"
            : length(mine ? now.time : duration)}
          <i
            className="unheard"
            title={heard ? undefined : "Ещё не просмотрено"}
          />
        </span>
        {overlay}
      </button>
      <Around id={id} duration={duration} />
      {more}
    </div>
  )
}
