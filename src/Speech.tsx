import { useEffect, useState } from "react"
import { command } from "./inbox"
import { onLeave } from "./ipc"
import { usePerks } from "./perks"

// The words of a voice or a round video. Telegram listens to it, with the subscription always
// and without it a few times a week. The button is there only while it can really do it.
export type Speech = { state: "wait" | "done" | "fail"; text: string }
const opened = new Set<string>()
onLeave(() => opened.clear())

export function useSpeech({
  chat,
  id,
  duration,
  deleted,
  speech,
}: {
  chat: number
  id: number
  duration: number
  // Telegram does not have it any more, only what it said before is left.
  deleted?: boolean
  speech?: Speech
}) {
  const { speech: most } = usePerks()
  const key = chat + "/" + id
  const [open, setOpen] = useState(opened.has(key))
  const [lost, setLost] = useState(false)
  useEffect(() => setLost(false), [speech?.state])
  const said: Speech | undefined = lost ? { state: "fail", text: "" } : speech
  const toggle = () => {
    const next = !open
    if (next) opened.add(key)
    else opened.delete(key)
    setOpen(next)
    if (!next || said?.state === "done" || said?.state === "wait") return
    setLost(false)
    command({
      kind: "set",
      name: "recognizeSpeech",
      args: { chat_id: chat, message_id: id },
    }).catch(() => setLost(true))
  }
  // What is open can always be closed, also when the last try was used for it.
  const able =
    id > 0 &&
    duration > 0 &&
    ((!deleted && duration <= most) ||
      said?.state === "done" ||
      (open && !!said))
  return { able, open, said, toggle }
}
export function Hear({ of }: { of: ReturnType<typeof useSpeech> }) {
  if (!of.able) return null
  const busy = of.open && of.said?.state !== "done" && of.said?.state !== "fail"
  return (
    <button
      type="button"
      className="hear"
      data-open={of.open || undefined}
      data-busy={busy || undefined}
      title={of.open ? "Скрыть текст" : "Показать текстом"}
      aria-label={of.open ? "Скрыть текст" : "Показать текстом"}
      aria-expanded={of.open}
      onClick={(e) => {
        e.stopPropagation()
        of.toggle()
      }}
    >
      <svg viewBox="0 0 30 26" width="30" height="26" aria-hidden>
        <rect x="1" y="1" width="28" height="24" rx="8" pathLength="100" />
        <g className="hear-words">
          <path d="M5.500 13h7M9.800 10l3 3-3 3" />
          <path d="m15.500 18 4-10h.600l4 10M16.900 14.700h5.800" />
        </g>
        <path className="hear-less" d="m10 15.500 5-5 5 5" />
      </svg>
    </button>
  )
}
export function Heard({ of }: { of: ReturnType<typeof useSpeech> }) {
  // What was written stays while the place closes.
  const [last, setLast] = useState(of.said)
  const [shown, setShown] = useState(of.open)
  useEffect(() => {
    if (of.open) setShown(true)
    if (of.said) setLast(of.said)
  }, [of.open, of.said?.text, of.said?.state])
  if (!shown) return null
  const said = of.said ?? last
  return (
    <div
      className="heard-words"
      data-open={of.open || undefined}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !of.open) setShown(false)
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div>
        <p dir="auto" data-dim={said?.state === "fail" || undefined}>
          {said?.state === "fail"
            ? said.text === "long"
              ? "Слишком длинное, Telegram не расшифровал"
              : "Не удалось разобрать слова"
            : said?.state === "done" && !said.text.trim()
              ? "Слов не слышно"
              : said?.text}
          {said?.state !== "done" && said?.state !== "fail" && (
            <span className="hear-dots" aria-label="Расшифровывается">
              <i />
              <i />
              <i />
            </span>
          )}
        </p>
      </div>
    </div>
  )
}
