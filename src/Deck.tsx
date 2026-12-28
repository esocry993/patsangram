import { useEffect, useRef, useState, type ReactNode } from "react"
import { Icon } from "./icons"
import { picture } from "./native"
import type { Point } from "./Picker"
import {
  loud,
  Ring,
  seek,
  Seek,
  speed,
  toggle,
  useCover,
  usePlayer,
  type Sound,
} from "./player"
import { useSettings } from "./settings"
import { useNear } from "./Stickers"
import { length } from "./when"

// The colours of a cover for the ground of the window: a few points are enough, they are
// blurred anyway.
async function shade(src: string) {
  const image = await picture(src)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 24
  canvas.getContext("2d")!.drawImage(image, 0, 0, 24, 24)
  return canvas.toDataURL("image/jpeg", 0.8)
}
// The window around takes the look of the player while it is open, see the styles.
function useGround(src: string) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = ref.current?.closest("dialog")
    box?.setAttribute("data-deck", "")
    return () => {
      box?.removeAttribute("data-deck")
      box?.style.removeProperty("--art")
    }
  }, [])
  useEffect(() => {
    const box = ref.current?.closest("dialog")
    let live = true
    if (!src) box?.style.removeProperty("--art")
    else
      void shade(src)
        .then((s) => live && box?.style.setProperty("--art", `url("${s}")`))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [src])
  return ref
}

// The whole player: the cover, the name, the line of the time, the buttons, and what
// is heard next.
export function Deck({
  list,
  context,
  children,
}: {
  list: Sound[]
  // What can be done with a track, on the right button.
  context?: (index: number, at: Point) => void
  children?: ReactNode
}) {
  const now = usePlayer()
  const { music } = useSettings()
  const at = list.findIndex((s) => s.id === now.id)
  const mine = at >= 0
  // Something else may be heard now: then this one waits for its first press.
  const shown = list[Math.max(0, at)] as Sound | undefined
  const [art, lose] = useCover(shown, 232)
  const mini = shown?.mini ? "data:image/jpeg;base64," + shown.mini : ""
  const ground = useGround(art || mini)
  const whole = (mine && now.duration) || shown?.duration || 0
  const share = mine && whole ? Math.min(1, now.time / whole) : 0
  const playing = mine && now.playing
  // What the sound comes back to when it is turned on again.
  const before = useRef(1)
  if (music > 0) before.current = music
  const play = (s: Sound) => toggle(s, list)
  const go = (by: number) => {
    // As in every player: back is first of all the start of the same track.
    if (by < 0 && now.time > 4) seek(0)
    else if (list[at + by]) play(list[at + by])
  }
  return (
    <div className="deck" ref={ground}>
      {shown && (
        <section>
          <div className="deck-art" data-playing={playing || undefined}>
            {art || mini ? (
              <img key={art || mini} src={art || mini} alt="" onError={lose} />
            ) : (
              <Icon name="music" size={76} />
            )}
          </div>
          <h3 dir="auto">{shown.title}</h3>
          <p dir="auto">
            {mine && now.failed ? "Файл не открылся" : shown.note || "\u00a0"}
          </p>
          <Seek id={shown.id} duration={whole} className="deck-line">
            <i style={{ width: share * 100 + "%" }} />
          </Seek>
          <div className="deck-time">
            <small>{length(mine ? now.time : 0)}</small>
            <small>{length(whole)}</small>
          </div>
          <div className="deck-keys">
            <button
              className="flat deck-speed"
              title="Скорость"
              disabled={!mine}
              onClick={speed}
            >
              {mine ? now.rate : 1}×
            </button>
            <button
              className="flat"
              aria-label="Предыдущий трек"
              disabled={!mine || (at === 0 && now.time <= 4)}
              onClick={() => go(-1)}
            >
              <Icon name="previous" size={26} />
            </button>
            <button
              className="deck-play"
              aria-label={playing ? "Приостановить" : "Играть"}
              onClick={() => play(shown)}
            >
              {mine && now.busy ? (
                <Ring value={30} size={34} />
              ) : (
                <Icon name={playing ? "pause" : "play"} size={32} />
              )}
            </button>
            <button
              className="flat"
              aria-label="Следующий трек"
              disabled={!mine || at === list.length - 1}
              onClick={() => go(1)}
            >
              <Icon name="next" size={26} />
            </button>
            <div className="deck-loud">
              <button
                className="flat"
                aria-label={music ? "Выключить звук" : "Включить звук"}
                onClick={() => loud(music ? 0 : before.current)}
              >
                <Icon name={music ? "volume" : "mute"} size={22} />
              </button>
              <div className="deck-level">
                <input
                  type="range"
                  aria-label="Громкость"
                  aria-orientation="vertical"
                  min={0}
                  max={1}
                  step={0.02}
                  value={music}
                  style={{ "--at": music * 100 + "%" } as React.CSSProperties}
                  onChange={(e) => loud(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        </section>
      )}
      <div className="songs">
        {(context || list.length > 1) &&
          list.map((s, i) => (
            <Row
              key={s.id}
              sound={s}
              state={s.id !== now.id ? "" : now.playing ? "playing" : "waiting"}
              play={() => play(s)}
              context={context && ((at) => context(i, at))}
            />
          ))}
        {children}
      </div>
    </div>
  )
}
function Row({
  sound,
  state,
  play,
  context,
}: {
  sound: Sound
  state: "" | "playing" | "waiting"
  play: () => void
  context?: (at: Point) => void
}) {
  // A long list asks only for the covers that are seen.
  const [ref, near] = useNear<HTMLButtonElement>("200px", true)
  const [art, lose] = useCover(near ? sound : undefined, 42)
  const mini = sound.mini ? "data:image/jpeg;base64," + sound.mini : ""
  return (
    <button
      ref={ref}
      className="song deck-row"
      aria-current={!!state || undefined}
      onClick={play}
      onContextMenu={(e) => {
        if (!context) return
        e.preventDefault()
        context({ x: e.clientX, y: e.clientY })
      }}
    >
      <span className="deck-mini">
        {art || mini ? (
          <img src={art || mini} alt="" onError={lose} />
        ) : (
          !state && <Icon name="music" size={20} />
        )}
        {state && (
          <i>
            <Icon name={state === "playing" ? "pause" : "play"} size={18} />
          </i>
        )}
      </span>
      <span>
        <b dir="auto">{sound.title}</b>
        {sound.note && <small dir="auto">{sound.note}</small>}
      </span>
      {sound.duration > 0 && <time>{length(sound.duration)}</time>}
    </button>
  )
}
