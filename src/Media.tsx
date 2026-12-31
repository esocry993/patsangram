import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react"
import { convertFileSrc } from "@tauri-apps/api/core"
import { invoke, onLeave } from "./ipc"
import { parted } from "./parting.ts"
import { useGiftHover } from "./giftHover"
import { Animation } from "./StickerArt"
import { command, type Message } from "./inbox"
import type { Quoted } from "./quoted"
import { showGallery } from "./gallery"
import { Icon } from "./icons"
import { inspect } from "./native"
import { Ring, Track, Voice, type Sound } from "./player"
import { Round } from "./RoundVideo"
import { burst } from "./Fx"
import { Hear, Heard, useSpeech } from "./Speech"
import { length, moment, size } from "./when"

export interface Attachment {
  key: string
  kind:
    | "photo"
    | "video"
    | "file"
    | "voice"
    | "audio"
    | "sticker"
    | "clip"
    | "tgs"
    | "gif"
    | "round"
  name: string
  size: number
  duration: number
  width: number
  height: number
  waveform: string
  // False while nobody has listened to a voice message.
  heard?: boolean
  speech?: import("./Speech").Speech
  // A sticker of the subscription throws something around itself: the number of that file.
  burst?: number
  mini: string
  // Only for music.
  song?: { title: string; artist: string; cover: boolean }
  // Only for stickers: the number of their set, "0" without one.
  pack?: string
  lost: boolean
  spoiler: boolean
  // It may be seen, but not saved.
  locked?: boolean
  progress: number | null
  ready: boolean
  failed: boolean
}
export const source = (key: string) => convertFileSrc(key, "rgmedia")
export const isSticker = (a: Attachment) =>
  ["sticker", "clip", "tgs"].includes(a.kind)
export const view = (chat: number, m: Message, file: Attachment) =>
  showGallery(
    [
      {
        file,
        id: m.id,
        title: m.out ? "Вы" : m.sender,
        date: m.date,
        caption: m.caption,
      },
    ],
    0,
    chat,
  )

const spoken = (a: Attachment) =>
  a.kind === "round" ? "Видеосообщение" : "Голосовое сообщение"
// A voice or a track for the player. The message tells who speaks and when.
export function soundOf(
  a: Attachment,
  chat = 0,
  m?: { id: number; out: boolean; sender: string; date: number },
): Sound {
  const music = a.kind === "audio"
  return {
    // The key of a file is another one every time its chat is opened.
    id: chat && m ? chat + "/" + m.id : a.key,
    key: a.key,
    duration: a.duration,
    ready: a.ready,
    kind: music ? "music" : "voice",
    round: a.kind === "round" || undefined,
    title: music
      ? a.song?.title || a.name.replace(/\.\w+$/, "")
      : m
        ? m.out
          ? "Вы"
          : m.sender
        : spoken(a),
    note: music ? (a.song?.artist ?? "") : m?.date ? moment(m.date) : "",
    chat: chat || undefined,
    message: m?.id,
    cover: a.song?.cover,
    mini: a.mini,
  }
}
// What is loaded of the open chat, for the player: who speaks, and which tracks are near.
let around = { chat: 0, messages: [] as Message[] }
const tracks = (chat: number) =>
  around.chat === chat
    ? around.messages
        .filter((m) => m.attachment?.kind === "audio" && !m.attachment.lost)
        .map((m) => soundOf(m.attachment!, chat, m))
    : []

// Files that are saved or opened as soon as they arrive.
const waiting = new Map<string, "save" | "view">()
export async function saveAs(key: string) {
  await invoke<boolean>("save_attachment", { key })
}
const fetching = (chat: number, id: number, file: Attachment) =>
  command({ kind: "fetch", chat, id, key: file.key })
export async function act(
  chat: number,
  id: number,
  file: Attachment,
  what: "save" | "view",
) {
  if (file.ready)
    return what === "save"
      ? saveAs(file.key)
      : showGallery([{ file, id, title: "", date: 0 }], 0, chat)
  waiting.set(file.key, what)
  if (file.progress === null) await fetching(chat, id, file)
}
// Called with every new state of the chat, also for messages that are off the screen.
export function arrived(
  chat: number,
  messages: Message[],
  problem: (text: string) => void,
) {
  around = { chat, messages }
  if (!waiting.size) return
  for (const m of messages) {
    const a = m.attachment
    if (!a || !waiting.has(a.key) || !(a.ready || a.failed)) continue
    const what = waiting.get(a.key)
    waiting.delete(a.key)
    if (a.failed) problem("Telegram не отдал файл. Попробуйте ещё раз.")
    else
      (what === "save" ? saveAs(a.key) : view(chat, m, a)).catch(() =>
        problem(
          what === "save"
            ? "Не удалось сохранить файл. Выберите другое место."
            : "Не удалось открыть окно просмотра.",
        ),
      )
  }
}

// The last photos stay open: a row that comes back while scrolling gets the same
// picture, and the browser does not unpack another copy of it every time.
const recent = new Map<string, HTMLImageElement>()
onLeave(() => {
  around = { chat: 0, messages: [] }
  waiting.clear()
  recent.clear()
})
export function Photo({ src, broken }: { src: string; broken?: () => void }) {
  useEffect(() => {
    let image = recent.get(src)
    recent.delete(src)
    if (!image) {
      image = new Image()
      image.src = src
    }
    recent.set(src, image)
    if (recent.size > 40) recent.delete(recent.keys().next().value!)
  }, [src])
  return <img src={src} alt="" onError={broken} />
}
// A video that has left the page gives back its decoder and frames at once,
// not when the browser gets round to it. One that fades with its chat does it after that.
export function Clip({
  box,
  ...rest
}: ComponentProps<"video"> & { box?: RefObject<HTMLVideoElement | null> }) {
  const own = useRef<HTMLVideoElement>(null)
  const ref = box ?? own
  useLayoutEffect(() => {
    const video = ref.current
    return () => {
      if (!video) return
      parted(video, () => {
        video.pause()
        video.removeAttribute("src")
        video.load()
      })
    }
  }, [])
  return <video ref={ref} playsInline {...rest} />
}

function GiftClip({ src }: { src: string }) {
  const box = useRef<HTMLVideoElement>(null)
  const { live, played } = useGiftHover(box)
  useLayoutEffect(() => {
    const video = box.current!
    video.currentTime = 0
    if (live) void video.play().catch(() => {})
    else video.pause()
  }, [live])
  return (
    <Clip box={box} className="sticker-art" muted src={src} onEnded={played} />
  )
}

// A chat that is only looked at: its files are loaded by key, and nothing about them
// is told to Telegram.
export const Aside = createContext(false)

const AUTO = 10 * 1024 * 1024
export function Media({
  file,
  chat,
  id,
  fallback,
  overlay,
  pack,
  once,
  deleted,
}: {
  file: Attachment
  chat: number
  id: number
  fallback?: ReactNode
  overlay?: ReactNode
  // Shows the set of a sticker.
  pack?: (key: string) => void
  // A sticker that moves one time, like the picture of a gift.
  once?: boolean
  deleted?: boolean
}) {
  const aside = useContext(Aside)
  const [mine, setMine] = useState<"wait" | "ready" | "failed">()
  const a: Attachment = aside
    ? {
        ...file,
        ready: file.ready || mine === "ready",
        failed: mine === "failed",
        progress: mine === "wait" ? 0 : null,
      }
    : file
  const [broken, setBroken] = useState(false)
  const src = source(a.key)
  const sticker = isSticker(a)
  const bring = async () => {
    if (a.ready) return
    setMine("wait")
    try {
      halted.current = false
      await inspect({ kind: "fetch", key: a.key })
      setMine("ready")
    } catch (e) {
      setMine(halted.current ? undefined : "failed")
      throw e
    }
  }
  const halted = useRef(false)
  const stop = () => {
    waiting.delete(a.key)
    halted.current = true
    void command({ kind: "cancel", key: a.key }).catch(() => {})
  }
  const load = () =>
    void (aside ? bring() : fetching(chat, id, a)).catch(() => {})
  const use = (what: "save" | "view") =>
    void (
      aside
        ? bring().then(() =>
            what === "save"
              ? saveAs(a.key)
              : showGallery([{ file: a, title: "", date: 0 }], 0),
          )
        : act(chat, id, a, what)
    ).catch(() => {})
  useEffect(() => {
    if (
      !a.ready &&
      !a.lost &&
      !a.spoiler &&
      !a.failed &&
      a.progress === null &&
      (sticker || ["photo", "voice", "gif", "round"].includes(a.kind)) &&
      a.size <= AUTO
    )
      load()
  }, [a.key])
  const busy = a.progress ?? undefined
  const speech = useSpeech({
    chat: aside ? 0 : chat,
    id: aside || !["voice", "round"].includes(a.kind) ? 0 : id,
    duration: a.duration,
    deleted,
    speech: a.speech,
  })
  const sounding = () =>
    soundOf(
      a,
      chat,
      (!aside && around.chat === chat
        ? around.messages.find((m) => m.id === id)
        : undefined) ?? {
        id,
        out: false,
        sender: spoken(a),
        date: 0,
      },
    )
  const played = () => {
    if (!aside)
      void command({ kind: "act", chat, id, action: { kind: "listen" } }).catch(
        () => {},
      )
  }
  // A single emoji stays readable while its animation loads or cannot be played.
  if (fallback && (!a.ready || broken)) return <>{fallback}</>
  if (a.lost)
    return (
      <div className="lost">
        <Icon name="ghost" size={18} />
        {a.kind === "voice"
          ? "Голосовое не успело сохраниться"
          : a.kind === "photo"
            ? "Фото не успело сохраниться"
            : "Файл не успел сохраниться"}
      </div>
    )
  if (a.kind === "audio")
    return (
      <Track
        sound={sounding()}
        queue={() => {
          const all = aside ? [] : tracks(chat)
          return all.some((s) => s.message === id) ? all : [sounding()]
        }}
        bytes={a.size}
        busy={busy}
        start={a.ready ? undefined : load}
        stop={stop}
      />
    )
  if (a.kind === "voice")
    return (
      <>
        <Voice
          sound={sounding()}
          waveform={a.waveform}
          failed={a.failed}
          heard={a.heard !== false}
          busy={busy}
          start={a.ready ? undefined : load}
          stop={stop}
          played={played}
          more={<Hear of={speech} />}
        />
        <Heard of={speech} />
      </>
    )
  if (a.kind === "file")
    return (
      <button
        className="document"
        // The name and the size are seen, but the chat forbids to take the file away.
        disabled={a.locked}
        title={
          a.locked
            ? "В этом чате нельзя сохранять файлы"
            : busy !== undefined
              ? "Отменить загрузку"
              : a.ready
                ? "Сохранить файл"
                : "Скачать файл"
        }
        onClick={() => (busy !== undefined ? stop() : use("save"))}
      >
        <span className="round-button">
          {busy !== undefined ? (
            <Ring value={busy} />
          ) : (
            <Icon name={a.ready ? "file" : "down"} size={24} />
          )}
        </span>
        <span className="document-name">
          <b>{a.name}</b>
          <small>
            {busy !== undefined ? `${busy}% из ${size(a.size)}` : size(a.size)}
          </small>
        </span>
      </button>
    )
  if (sticker && a.ready && pack && a.pack)
    return (
      <button
        className="sticker-open"
        title={a.burst ? "Показать эффект" : "Показать набор"}
        aria-label={a.burst ? "Показать эффект" : "Показать набор стикеров"}
        onClick={(e) =>
          a.burst && !aside
            ? void burst(
                e.currentTarget,
                a,
                !!e.currentTarget.closest(".bubble.out"),
              )
            : pack(a.key)
        }
      >
        {art()}
      </button>
    )
  if (sticker) return art()
  function art() {
    return !a.ready ? (
      <button
        className="sticker-art placeholder"
        onClick={busy !== undefined ? stop : load}
      >
        {busy !== undefined ? <Ring value={busy} /> : <Icon name="sticker" />}
      </button>
    ) : a.kind === "tgs" ? (
      <Animation file={a.key} once={once} fail={() => setBroken(true)} />
    ) : a.kind === "clip" ? (
      once ? (
        <GiftClip src={src} />
      ) : (
        <Clip className="sticker-art" muted autoPlay loop src={src} />
      )
    ) : (
      <img className="sticker-art" alt="Стикер" src={src} />
    )
  }
  if (a.kind === "round")
    return (
      <>
        <Round
          sound={sounding()}
          src={src}
          poster={preview(a)}
          heard={a.heard !== false}
          failed={a.failed}
          busy={busy}
          start={a.ready ? undefined : load}
          stop={stop}
          played={played}
          overlay={overlay}
          more={<Hear of={speech} />}
        />
        <Heard of={speech} />
      </>
    )
  // A photo, a video or a GIF: the same frame, opened in its own window.
  const box = fit(a.width || 320, a.height || 240)
  return (
    <button
      className={"picture" + (a.spoiler && !a.ready ? " veiled" : "")}
      style={{ ...box, backgroundImage: preview(a) }}
      aria-label={
        busy !== undefined
          ? "Отменить загрузку"
          : a.kind === "photo"
            ? "Открыть фото"
            : a.kind === "gif"
              ? "GIF"
              : "Видео"
      }
      title={busy !== undefined ? "Отменить загрузку" : undefined}
      onClick={() =>
        busy !== undefined
          ? stop()
          : a.kind === "photo" && !a.ready
            ? load()
            : use("view")
      }
    >
      {a.ready && !broken ? (
        a.kind === "photo" ? (
          <Photo src={src} broken={() => setBroken(true)} />
        ) : a.kind === "gif" ? (
          <Clip src={src} autoPlay loop muted onError={() => setBroken(true)} />
        ) : (
          <Clip
            src={src}
            preload="metadata"
            muted
            onError={() => setBroken(true)}
          />
        )
      ) : null}
      {(!a.ready || a.kind === "video") && (
        <Badge busy={busy} play={a.kind !== "photo"} />
      )}
      {a.kind !== "photo" && (
        <span className="length">
          {a.kind === "gif" ? "GIF" : length(a.duration)}
          {!a.ready && a.size
            ? " · " + (busy === undefined ? "" : `${busy}% из `) + size(a.size)
            : ""}
        </span>
      )}
      {overlay}
    </button>
  )
}
function Badge({ busy, play }: { busy?: number; play?: boolean }) {
  return (
    <span className="badge">
      {busy !== undefined ? (
        <Ring value={busy} size={40} />
      ) : (
        <Icon name={play ? "play" : "down"} size={28} />
      )}
    </span>
  )
}
// What is answered, beside the words of it: a photo itself, or the small picture of a video.
export function Glimpse({ of }: { of?: Quoted | Message | null }) {
  if (!of) return null
  const a = "attachment" in of ? of.attachment : undefined
  if (a && (a.spoiler || !["photo", "video", "gif", "round"].includes(a.kind)))
    return null
  const mini = a ? a.mini : "mini" in of && of.mini
  const src =
    a?.kind === "photo" && a.ready
      ? source(a.key)
      : mini && `data:image/jpeg;base64,${mini}`
  if (!src) return null
  return (
    <img
      className={"glimpse" + (a?.kind === "round" ? " round" : "")}
      src={src}
      alt=""
      draggable={false}
    />
  )
}
const preview = (a: Attachment) =>
  a.mini ? `url("data:image/jpeg;base64,${a.mini}")` : undefined
// A message with words is as wide as its picture. A narrow one leaves the words some room:
// it grows a little, and what is left at its sides is covered with its own small copy.
const ROOM = 300
export function frameOf(a: Attachment | null) {
  if (!a) return { "--frame": "380px", "--wide": "380px" }
  const { width } = fit(a.width || 320, a.height || 240)
  const high = Math.min(420, (width * (a.height || 240)) / (a.width || 320))
  return {
    "--frame": width + "px",
    "--wide": Math.max(width, ROOM) + "px",
    "--tall": Math.round(Math.min(460, Math.max(high, 60) * 1.35)) + "px",
  }
}
export function fit(width: number, height: number) {
  const scale = Math.min(1, 380 / width, 420 / height)
  const w = Math.max(120, Math.round(width * scale))
  return {
    width: w,
    aspectRatio: `${width} / ${Math.max(height, width / 4)}`,
    maxHeight: 420,
  }
}
