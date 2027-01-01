import { Fragment, useEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
import { command, explain, type Call } from "./inbox"
import { Avatar } from "./Avatar"
import { Link, listen } from "./call/link"
import type { Remote, State } from "./call/peer"
import { ring } from "./call/tones"
import { Icon } from "./icons"
import { useFlow } from "./flow"
import { useFarewell } from "./motion"
import { useMovable, useYield } from "./movable"
import { stop } from "./player"
import { leaveRoom } from "./RoomView"
import { length } from "./when"

function Picture({
  stream,
  mirror,
  small,
}: {
  stream: MediaStream
  mirror?: boolean
  small?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return (
    <video
      ref={ref}
      className={(small ? "small" : "") + (mirror ? " flipped" : "")}
      autoPlay
      playsInline
      muted
    />
  )
}

const failures: Record<string, string> = {
  missed: "Не отвечает",
  declined: "Звонок отклонён",
  lost: "Связь прервалась",
  privacy: "Человек не принимает звонки",
}
// The window of a private call, over the chats.
export function CallView({
  call,
  grouped,
  report,
}: {
  call: Call
  // The user is in a call of several people just now.
  grouped: boolean
  report: (text: string) => void
}) {
  const link = useRef<Link>(undefined)
  const microphone = useRef<MediaStreamTrack>(undefined)
  const [camera, setCamera] = useState<MediaStream>()
  const [state, setState] = useState<State>("connecting")
  const [remote, setRemote] = useState<Remote>()
  const [voice, setVoice] = useState<MediaStream>()
  const [video, setVideo] = useState<MediaStream | null>(null)
  const [muted, setMuted] = useState(false)
  const [since, setSince] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [note, setNote] = useState("")
  const [small, setSmall] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const drag = useMovable(panel)
  useYield(panel, !small, () => setSmall(true))
  useFarewell(panel)
  useFlow(panel)
  const sound = useRef<HTMLAudioElement>(null)
  const eyes = useRef<MediaStream>(undefined)
  const opening = useRef<Promise<MediaStreamTrack | undefined>>(undefined)
  const silent = useRef(false)
  // What was chosen by hand, also while the call is still being put together.
  const wanted = useRef<boolean>(undefined)
  const over = call.state === "ended"
  const talking = call.state === "ready"

  // The preview and the call wait for the same camera. It may arrive after the call.
  function look() {
    if (opening.current) return opening.current
    const request = navigator.mediaDevices
      .getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .then((stream) => {
        if (opening.current !== request) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        eyes.current = stream
        const track = stream.getVideoTracks()[0]
        track.onended = () => void dark()
        setCamera(stream)
        return track
      })
      .finally(() => {
        if (opening.current === request) opening.current = undefined
      })
    opening.current = request
    return request
  }
  function stopCamera() {
    opening.current = undefined
    eyes.current?.getTracks().forEach((t) => t.stop())
    eyes.current = undefined
  }
  async function dark() {
    stopCamera()
    setCamera(undefined)
    await link.current?.show(null)
  }
  function release() {
    link.current?.close()
    link.current = undefined
    microphone.current?.stop()
    stopCamera()
  }
  function end(lost = false) {
    command({
      kind: "call",
      action: {
        kind: "end",
        call: call.id,
        duration: Math.round(seconds),
        video: call.video,
        lost,
      },
    }).catch((e) => report(explain(e)))
  }
  useEffect(() => {
    listen()
    stop()
    return release
  }, [])
  // The sound of waiting.
  useEffect(() => {
    if (call.state === "incoming") {
      void invoke("summon").catch(() => {})
      return ring("incoming")
    }
    if (call.state === "ringing") return ring("outgoing")
  }, [call.state])
  // The camera is shown at once, the other side gets it when the call begins.
  useEffect(() => {
    if (call.video && call.out && !over)
      void look().catch(() => setNote("Камера недоступна"))
  }, [])
  useEffect(() => {
    if (!talking || link.current) return
    const next = new Link(call.id, call.out, {
      state: (s) => {
        setState(s)
        if (s === "connected") setSince((old) => old || Date.now())
        if (s === "failed") end(true)
      },
      remote: setRemote,
      audio: setVoice,
      video: setVideo,
    })
    link.current = next
    void (async () => {
      const mic = await navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        .catch(() => undefined)
      if (link.current !== next) {
        mic?.getTracks().forEach((t) => t.stop())
        return
      }
      microphone.current = mic?.getAudioTracks()[0]
      // The microphone may have been muted while the other side was ringing.
      if (microphone.current) microphone.current.enabled = !silent.current
      if (!mic) setNote("Микрофон недоступен, вас не слышно")
      const ask = !call.out && call.video && wanted.current !== false
      if (!eyes.current && (ask || opening.current))
        await look().catch(() => {
          setNote("Камера недоступна")
          return undefined
        })
      if (link.current !== next) return
      await next.start(
        microphone.current ?? null,
        eyes.current?.getVideoTracks()[0] ?? null,
      )
    })().catch(() => {
      if (link.current === next) end(true)
    })
  }, [talking])
  useEffect(() => {
    if (sound.current && voice) {
      sound.current.srcObject = voice
      void sound.current.play().catch(() => {})
    }
  }, [voice])
  useEffect(() => {
    if (!since || over) return
    const timer = setInterval(
      () => setSeconds((Date.now() - since) / 1000),
      500,
    )
    return () => clearInterval(timer)
  }, [since, over])
  useEffect(() => {
    if (!over) return
    release()
    setCamera(undefined)
    ring("ended")
    const timer = setTimeout(
      () =>
        void command({ kind: "call", action: { kind: "clear" } }).catch(
          () => {},
        ),
      2200,
    )
    return () => clearTimeout(timer)
  }, [over])
  const status = over
    ? seconds
      ? "Звонок завершён · " + length(seconds)
      : (failures[call.reason] ?? "Звонок завершён")
    : call.state === "incoming"
      ? call.video
        ? "Видеозвонок"
        : "Входящий звонок"
      : call.state === "calling"
        ? "Звоним…"
        : call.state === "ringing"
          ? "Гудки…"
          : state === "connected"
            ? length(seconds)
            : state === "reconnecting"
              ? "Восстанавливаем связь…"
              : "Соединение…"
  const picture = talking && video && remote?.video !== false
  return (
    <section
      ref={panel}
      className={"call" + (small ? " folded" : "") + (picture ? " seen" : "")}
      role="dialog"
      aria-label={"Звонок: " + call.title}
      {...drag}
    >
      <audio ref={sound} autoPlay />
      {picture && <Picture key="remote" stream={video} />}
      {camera && <Picture stream={camera} mirror small={!!picture} />}
      <header>
        {talking && call.emojis.length > 0 && (
          <span
            className="call-emojis"
            title="Если у собеседника такие же картинки, разговор защищён"
          >
            {call.emojis.join(" ")}
          </span>
        )}
        <button
          className="flat"
          aria-label={small ? "Развернуть" : "Свернуть"}
          onClick={() => setSmall(!small)}
        >
          <Icon name={small ? "expand" : "down"} />
        </button>
      </header>
      {!picture && (
        <Avatar
          large
          chat={{ id: call.user, title: call.title, avatar: call.avatar }}
        />
      )}
      <div className="call-text">
        <h2 dir="auto">{call.title}</h2>
        <div role="status">
          {/* Every state comes as a line of its own, the seconds only run. */}
          <p key={talking && state === "connected" ? "time" : status}>
            {status}
          </p>
        </div>
        {remote?.muted && talking && (
          <small>Микрофон собеседника выключен</small>
        )}
        {grouped && call.state === "incoming" && (
          <small>Ответите, и групповой звонок закончится для вас</small>
        )}
        {note && <small role="alert">{note}</small>}
      </div>
      {!over && (
        <div className="call-buttons">
          {call.state === "incoming" ? (
            <Fragment key="incoming">
              <button className="decline" onClick={() => end()}>
                <Icon name="hang" size={28} />
                Отклонить
              </button>
              <button
                className="accept"
                onClick={() =>
                  void leaveRoom()
                    .then(() =>
                      command({
                        kind: "call",
                        action: { kind: "accept", call: call.id },
                      }),
                    )
                    .catch((e) => report(explain(e)))
                }
              >
                <Icon name={call.video ? "video" : "phone"} size={28} />
                Ответить
              </button>
            </Fragment>
          ) : (
            <Fragment key="talk">
              <button
                aria-pressed={!camera}
                disabled={!talking}
                onClick={() => {
                  wanted.current = !camera
                  void (
                    camera
                      ? dark()
                      : look().then(
                          (track) => track && link.current?.show(track),
                        )
                  ).catch(() => setNote("Камера недоступна"))
                }}
              >
                <Icon name={camera ? "video" : "camoff"} size={26} />
                Камера
              </button>
              <button
                aria-pressed={muted}
                onClick={() => {
                  silent.current = !muted
                  if (microphone.current) microphone.current.enabled = muted
                  link.current?.mute(!muted)
                  setMuted(!muted)
                }}
              >
                <Icon name={muted ? "micoff" : "mic"} size={26} />
                {muted ? "Включить" : "Микрофон"}
              </button>
              <button className="decline" onClick={() => end()}>
                <Icon name="hang" size={28} />
                Завершить
              </button>
            </Fragment>
          )}
        </div>
      )}
    </section>
  )
}
