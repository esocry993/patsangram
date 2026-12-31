import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Crowd } from "./call/crowd"
import type { State } from "./call/peer"
import { ring } from "./call/tones"
import { Icon } from "./icons"
import { command, explain, type Room } from "./inbox"
import { useFlow } from "./flow"
import { useFarewell } from "./motion"
import { useMovable, useYield } from "./movable"
import { inspect } from "./native"
import { Sheet } from "./Picker"
import { stop } from "./player"
import { plural } from "./when"

// A call that is about to begin: its link and whom it was made for.
export type Invited = { link: string; to?: { id: number; title: string } }

// Goes out of the call of several people, if the user is in one.
let quit: (() => Promise<unknown>) | undefined
export const leaveRoom = async () => void (await quit?.())

// Makes a call by a link and gives the link back.
export async function newRoom() {
  const made = await inspect<{ link?: string; refused?: string }>({
    kind: "room",
    attempt: 0,
    link: "",
    payload: "",
    source: 0,
    muted: false,
  })
  if (!made.link) throw made.refused ?? "invalid"
  return made.link
}

// In place of a call to somebody who does not take them.
export function Unreachable({
  title,
  begin,
  close,
}: {
  title: string
  // A call by a link was made.
  begin: (link: string) => void
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <Sheet title={title} busy={busy} close={close} kind="light">
      <p>
        Этот контакт не принимает входящие вызовы. Попросите его изменить
        настройки конфиденциальности или пригласите его в групповой звонок.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button onClick={close}>Закрыть</button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setError("")
            newRoom()
              .then(begin)
              .catch((e) => {
                setError(
                  typeof e === "string"
                    ? explain(e)
                    : "Не удалось создать звонок. Проверьте соединение.",
                )
                setBusy(false)
              })
          }}
        >
          Создать групповой звонок
        </button>
      </div>
    </Sheet>
  )
}

// The window of a call by a link: first the link itself, then those who are in the call.
export function RoomView({
  invited: { link, to },
  room: told,
  aside,
  share,
  report,
  close,
}: {
  invited: Invited
  room: Room | null
  // There is a private call over it.
  aside: boolean
  // The link is put into the message to this person.
  share: (user: number, link: string) => void
  report: (text: string) => void
  close: () => void
}) {
  const crowd = useRef<Crowd>(undefined)
  const microphone = useRef<MediaStreamTrack>(undefined)
  const faces = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State>()
  const [muted, setMuted] = useState(false)
  const [note, setNote] = useState("")
  const [small, setSmall] = useState(false)
  const [asking, setAsking] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const drag = useMovable(panel, "button, input, .room-people")
  useYield(panel, !small, () => setSmall(true))
  useFarewell(panel)
  useFlow(panel)
  const silent = useRef(muted)
  silent.current = muted
  const inside = !!state
  const [attempt, setAttempt] = useState(0)
  // What is told about an entry that was given up is not about this one.
  const room = told?.attempt === attempt ? told : null

  // The server is left too, even when it has not answered yet: see rooms.rs.
  function release(whole = false, over = false) {
    const last = crowd.current
    last?.close()
    crowd.current = undefined
    microphone.current?.stop()
    microphone.current = undefined
    if (!last) return Promise.resolve()
    const { attempt } = last
    return command({
      kind: "room",
      action: over
        ? { kind: "clear", attempt }
        : { kind: "leave", attempt, whole },
    }).catch(() => {})
  }
  function leave(whole = false) {
    const left = release(whole)
    ring("ended")
    close()
    return left
  }
  // The ring around somebody who speaks follows his voice without a new picture of the page.
  function loud(id: number, how: number) {
    const face = faces.current?.querySelector<HTMLElement>(
      id ? `[data-guest="${id}"]` : "[data-me]",
    )
    face?.style.setProperty("--loud", how.toFixed(2))
  }
  async function enter(again = false) {
    stop()
    setNote("")
    setState("connecting")
    crowd.current?.close()
    const next = new Crowd(link, {
      loud,
      state: (s) => {
        if (crowd.current !== next) return
        if (s === "failed") void enter()
        else setState(s)
      },
    })
    crowd.current = next
    setAttempt(next.attempt)
    try {
      if (!microphone.current) {
        const heard = await navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          })
          .catch(() => undefined)
        if (crowd.current !== next) {
          heard?.getTracks().forEach((t) => t.stop())
          return
        }
        microphone.current = heard?.getAudioTracks()[0]
        if (!heard) setNote("Микрофон недоступен, вас не слышно")
      }
      if (microphone.current) microphone.current.enabled = !silent.current
      await next.enter(microphone.current ?? null, silent.current)
    } catch (e) {
      if (crowd.current !== next) return
      void release()
      // A call that has just been made refuses now and then, and lets in the next moment.
      if (e === "rejected" && !again) return void enter(true)
      setState(undefined)
      setNote(
        typeof e === "string"
          ? explain(e)
          : "Не удалось войти. Проверьте соединение и попробуйте снова.",
      )
    }
  }
  useEffect(() => () => void release(), [])
  useEffect(() => {
    if (!inside) return
    quit = () => leave()
    return () => {
      quit = undefined
    }
  })
  // The other call needs the place, and this one goes on.
  useEffect(() => {
    if (aside && inside) setSmall(true)
  }, [aside])
  // An invitation is closed like any window, and the field below has the cursor again.
  useEffect(() => {
    if (inside || small) return
    const place = panel.current
    const before = document.activeElement as HTMLElement | null
    place?.focus()
    const keys = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return
      e.preventDefault()
      close()
    }
    window.addEventListener("keydown", keys, true)
    return () => {
      window.removeEventListener("keydown", keys, true)
      // Unless the cursor has a new place already.
      const now = document.activeElement
      if (now && now !== document.body && !place?.contains(now)) return
      if (before?.isConnected && !place?.contains(before)) before.focus()
    }
  }, [inside || small])
  // Folded before anybody has entered, it lies beside the chat: whatever is open there hears
  // the key first.
  useEffect(() => {
    if (inside || !small) return
    const keys = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]")
      )
        return
      e.preventDefault()
      close()
    }
    document.addEventListener("keydown", keys)
    return () => document.removeEventListener("keydown", keys)
  }, [inside, small])
  // Telegram learns about the microphone from here only, also when it was turned off early.
  const me = room?.state === "joined" && room.people.find((p) => p.me)
  const known = me ? me.muted : undefined
  useEffect(() => {
    if (known !== undefined && known !== muted)
      command({
        kind: "room",
        action: { kind: "mute", attempt, on: muted },
      }).catch(() => {})
  }, [known, muted])
  useEffect(() => {
    if (!inside || !room) return
    if (room.state === "ended") {
      void release(false, true)
      setState(undefined)
      report("Групповой звонок завершён.")
      close()
    } else if (room.state === "again") void enter()
    else if (room.state === "joined") crowd.current?.people(room.people)
  }, [room])
  const people = room?.people ?? []
  const status =
    state === "connected"
      ? plural(
          // The user himself is counted twice there. Only a long list is not whole.
          Math.max(1, people.length, people.length < 100 ? 0 : room!.count),
          "участник",
          "участника",
          "участников",
        )
      : state === "reconnecting"
        ? "Восстанавливаем связь…"
        : state
          ? "Соединение…"
          : "Войти может любой, у кого есть ссылка"
  const copy = () =>
    void navigator.clipboard
      .writeText(link)
      .then(() => report("Ссылка на звонок скопирована."))
      .catch(() => setNote("Не удалось скопировать ссылку"))
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={"call room" + (small ? " folded" : "")}
      role="dialog"
      aria-label="Групповой звонок"
      {...drag}
    >
      <header>
        {inside && !!room?.emojis.length && (
          <span
            className="call-emojis"
            title="Если у всех одинаковые картинки, разговор защищён"
          >
            {room.emojis.join(" ")}
          </span>
        )}
        <button
          className="flat"
          aria-label={small ? "Развернуть" : inside ? "Свернуть" : "Закрыть"}
          onClick={() => (inside || small ? setSmall(!small) : close())}
        >
          <Icon name={small ? "expand" : inside ? "down" : "close"} />
        </button>
      </header>
      <div className="call-text">
        <h2>Групповой звонок</h2>
        <div role="status">
          <p key={state === "connected" ? "many" : status}>{status}</p>
        </div>
        {note && <small role="alert">{note}</small>}
      </div>
      {inside ? (
        <div key="people" className="room-people" ref={faces}>
          {people.map((p) => (
            <div
              key={p.id}
              className="room-guest"
              data-guest={p.id}
              data-me={p.me || undefined}
            >
              <Avatar chat={p} />
              <span className="guest-name" dir="auto">
                {p.me ? "Вы" : p.title}
              </span>
              {(p.me ? muted : p.muted) && <Icon name="micoff" size={18} />}
            </div>
          ))}
        </div>
      ) : (
        <div key="link" className="room-link">
          <input readOnly value={link} aria-label="Ссылка на звонок" />
          {to && (
            <button
              className="row"
              onClick={() => {
                // The message is sent by the user, and the way in stays at hand.
                setSmall(true)
                share(to.id, link)
              }}
            >
              <Icon name="forward" size={22} />
              <span dir="auto">Отправить: {to.title}</span>
            </button>
          )}
          <button className="row" onClick={copy}>
            <Icon name="copy" size={22} />
            <span>Скопировать ссылку</span>
          </button>
        </div>
      )}
      <div className="call-buttons">
        {inside ? (
          <>
            <button className="room-share" onClick={copy}>
              <Icon name="link" size={26} />
              Ссылка
            </button>
            <button
              aria-pressed={muted}
              onClick={() => {
                if (microphone.current) microphone.current.enabled = muted
                setMuted(!muted)
              }}
            >
              <Icon name={muted ? "micoff" : "mic"} size={26} />
              {muted ? "Включить" : "Микрофон"}
            </button>
            <button
              className="decline"
              onClick={() => (room?.owned ? setAsking(true) : void leave())}
            >
              <Icon name="hang" size={28} />
              {"Выйти¦звонок"}
            </button>
          </>
        ) : (
          <button className="accept" onClick={() => void enter()}>
            <Icon name="phone" size={28} />
            Войти
          </button>
        )}
      </div>
      {asking && (
        <Sheet
          title="Выйти из звонка?"
          busy={false}
          close={() => setAsking(false)}
          kind="light"
        >
          <p>Звонок может продолжиться без вас или закончиться для всех.</p>
          <div className="buttons">
            <button onClick={() => leave(true)} className="danger">
              Завершить для всех
            </button>
            <button className="primary" onClick={() => leave()}>
              {"Выйти¦звонок"}
            </button>
          </div>
        </Sheet>
      )}
    </section>
  )
}
