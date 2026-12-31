import { useEffect, useRef, useState } from "react"
import { Deck } from "./Deck"
import { Icon } from "./icons"
import { useFarewell } from "./motion"
import { Sheet } from "./Picker"
import {
  Loud,
  Ring,
  Seek,
  smooth,
  speed,
  step,
  stop,
  toggle,
  useCover,
  usePlayer,
} from "./player"
import { Afloat } from "./RoundVideo"
import { clean } from "./settings"
import { length } from "./when"

// What is heard now, under the head of a chat. It stays when another chat is opened,
// and goes away with the sound.
type Jump = (chat: number, id: number) => void
// A recording that is listened to before it is sent stands in the message line.
export function PlayerBar({ jump }: { jump: Jump }) {
  return usePlayer().sound?.kind ? <Bar jump={jump} /> : null
}
function Bar({ jump }: { jump: Jump }) {
  const now = usePlayer()
  const bar = useRef<HTMLDivElement>(null)
  // What stands under it makes room for it, but not when another chat is opened.
  const [fresh, setFresh] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setFresh(false), 400)
    return () => clearTimeout(t)
  }, [])
  useFarewell(bar)
  const [open, setOpen] = useState(false)
  const { sound: s, queue } = now
  const music = s?.kind === "music"
  useEffect(() => {
    if (!music) setOpen(false)
  }, [music])
  const [art, lose] = useCover(music ? s : undefined)
  if (!s?.kind) return null
  const at = queue.findIndex((q) => q.id === s.id)
  const whole = now.duration || s.duration
  const lead = () => {
    if (music) setOpen(true)
    else if (s.chat && s.message) jump(s.chat, s.message)
  }
  return (
    <div
      className="player-bar"
      role="region"
      aria-label="Плеер"
      data-fresh={fresh || undefined}
      ref={bar}
    >
      <button
        className="player-play"
        data-cover={!!art || undefined}
        aria-label={
          now.busy
            ? "Отменить загрузку"
            : now.playing
              ? "Приостановить"
              : "Продолжить"
        }
        onClick={() => toggle(s, queue)}
      >
        {art && <img src={art} alt="" onError={lose} />}
        <span>
          {now.busy ? (
            <Ring value={30} size={24} />
          ) : (
            <Icon name={now.playing ? "pause" : "play"} size={19} />
          )}
        </span>
      </button>
      <button
        className="player-name"
        title={music ? "Открыть плеер" : "Показать в чате"}
        onClick={lead}
      >
        <b dir="auto">{clean(s.title)}</b>
        <small dir="auto">
          {now.failed ? "Файл не открылся" : clean(s.note)}
        </small>
      </button>
      <small className="player-time">
        {length(now.time)}
        <span> / {length(whole)}</span>
      </small>
      {music && queue.length > 1 && (
        <>
          <button
            className="flat"
            aria-label="Предыдущий трек"
            disabled={at <= 0}
            onClick={() => step(-1)}
          >
            <Icon name="previous" size={20} />
          </button>
          <button
            className="flat"
            aria-label="Следующий трек"
            disabled={at === queue.length - 1}
            onClick={() => step(1)}
          >
            <Icon name="next" size={20} />
          </button>
        </>
      )}
      <Loud key={s.kind} kind={s.kind} size={19} below />
      <button
        className="flat player-speed"
        title="Скорость"
        aria-label={`Скорость ${now.rate}×`}
        data-fast={now.rate > 1 || undefined}
        onClick={speed}
      >
        {now.rate}×
      </button>
      <button
        className="flat"
        title="Закрыть"
        aria-label="Закрыть плеер"
        onClick={() => stop()}
      >
        <Icon name="close" size={19} />
      </button>
      <Seek id={s.id} duration={whole} className="player-line">
        <span>
          <i
            // Another track begins from the start at once, not on its way back.
            key={s.id}
            data-live={smooth(now)}
            style={{
              translate: `${whole ? Math.min(1, now.time / whole) * 100 : 0}%`,
            }}
          />
        </span>
      </Seek>
      <Afloat />
      {open && music && (
        <Sheet
          title="Музыка"
          busy={false}
          close={() => setOpen(false)}
          kind="light player-sheet"
        >
          <Deck list={queue} />
        </Sheet>
      )}
    </div>
  )
}
