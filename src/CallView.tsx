import { useEffect, useRef, useState, type PointerEvent } from "react"
import { invoke } from "@tauri-apps/api/core"
import { command, explain, type Call } from "./inbox"
import { Avatar } from "./Avatar"
import { Link, listen } from "./call/link"
import type { Remote, State } from "./call/peer"
import { ring } from "./call/tones"
import { Icon } from "./icons"
import { stop } from "./player"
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
  report,
}: {
  call: Call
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
  const [at, setAt] = useState({ x: 0, y: 0 })
  const sound = useRef<HTMLAudioElement>(null)
  const eyes = useRef(camera)
  eyes.current = camera
  const over = call.state === "ended"
  const talking = call.state === "ready"

  async function look() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    stream.getVideoTracks()[0].onended = () => void dark()
    setCamera(stream)
    return stream.getVideoTracks()[0]
  }
  async function dark() {
    eyes.current?.getTracks().forEach((t) => t.stop())
    setCamera(undefined)
    await link.current?.show(null)
  }
  function release() {
    link.current?.close()
    link.current = undefined
    microphone.current?.stop()
    eyes.current?.getTracks().forEach((t) => t.stop())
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
    if (call.video && call.out)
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
      microphone.current = mic?.getAudioTracks()[0]
      if (!mic) setNote("Микрофон недоступен, вас не слышно")
      let eye = eyes.current?.getVideoTracks()[0]
      if (call.video && !eye)
        eye = await look().catch(() => {
          setNote("Камера недоступна")
          return undefined
        })
      if (link.current !== next) return
      await next.start(microphone.current ?? null, eye ?? null)
    })().catch(() => end(true))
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
  const drag = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as Element).closest("button")) return
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.buttons === 1)
        setAt((v) => ({ x: v.x + e.movementX, y: v.y + e.movementY }))
    },
  }
  return (
    <section
      className={"call" + (small ? " folded" : "") + (picture ? " seen" : "")}
      role="dialog"
      aria-label={"Звонок: " + call.title}
      style={{ translate: `${at.x}px ${at.y}px` }}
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
        <p role="status">{status}</p>
        {remote?.muted && talking && (
          <small>Микрофон собеседника выключен</small>
        )}
        {note && <small role="alert">{note}</small>}
      </div>
      {!over && (
        <div className="call-buttons">
          {call.state === "incoming" ? (
            <>
              <button className="decline" onClick={() => end()}>
                <Icon name="hang" size={28} />
                Отклонить
              </button>
              <button
                className="accept"
                onClick={() =>
                  void command({
                    kind: "call",
                    action: { kind: "accept", call: call.id },
                  }).catch((e) => report(explain(e)))
                }
              >
                <Icon name={call.video ? "video" : "phone"} size={28} />
                Ответить
              </button>
            </>
          ) : (
            <>
              <button
                aria-pressed={!camera}
                disabled={!talking}
                onClick={() =>
                  void (
                    camera
                      ? dark()
                      : look().then((track) => link.current?.show(track))
                  ).catch(() => setNote("Камера недоступна"))
                }
              >
                <Icon name={camera ? "video" : "camoff"} size={26} />
                Камера
              </button>
              <button
                aria-pressed={muted}
                onClick={() => {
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
            </>
          )}
        </div>
      )}
    </section>
  )
}
