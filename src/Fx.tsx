import { useEffect, useState } from "react"
import type { Message } from "./inbox"
import { onLeave } from "./ipc"
import { inspect, quietly } from "./native"
import { usePerks } from "./perks"
import { Sheet, type Point } from "./Picker"
import { settings } from "./settings"
import { StickerArt } from "./StickerArt"
import { Cover, useNear } from "./Stickers"
import type { Attachment } from "./Media"

// What flies over the chat with a message: an effect that was chosen for it, or the one of a
// sticker of the subscription. The files are those of Telegram, see perks.rs.
type Effect = {
  id: string
  emoji: string
  premium: boolean
  icon: { file: number } | null
  art: { file: number } | null
  play: number | null
}
const known = new Map<string, Promise<Effect>>()
onLeave(() => {
  known.clear()
  played.clear()
})
const about = (id: string) => {
  const old = known.get(id)
  if (old) return old
  const next = quietly<Effect>({ kind: "effect", id })
  known.set(id, next)
  next.catch(() => known.delete(id))
  return next
}
function useEffectOf(id = "") {
  const [one, setOne] = useState<Effect>()
  useEffect(() => {
    let live = true
    setOne(undefined)
    if (id)
      void about(id)
        .then((e) => live && setOne(e))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  return one
}

type Flight = {
  key: number
  src: string
  x: number
  y: number
  side: number
  mirror: boolean
}
const FLY = "potsangram.fly"
let flights = 0
async function fly(
  node: Element | null | undefined,
  src: Promise<string>,
  grown: boolean,
  out: boolean,
) {
  if (!node || !settings().animations || document.hidden) return
  const picture = await src.catch(() => "")
  const at = node.getBoundingClientRect()
  if (!picture || !node.isConnected || !at.width) return
  // Around a sticker it is half as large again, beside words it has one size.
  const side = grown ? at.width * 1.49 : Math.min(340, window.innerHeight * 0.6)
  const middle = grown
    ? at.left + at.width / 2
    : out
      ? at.right - side * 0.42
      : at.left + side * 0.42
  const flight: Flight = {
    key: ++flights,
    src: picture,
    x: middle - side / 2,
    y: at.top + at.height / 2 - side / 2,
    side,
    // It is drawn for messages on the right.
    mirror: !out,
  }
  window.dispatchEvent(new CustomEvent(FLY, { detail: flight }))
}
// The effect of a sticker, by the key of its file.
export const burst = (node: Element | null, a: Attachment, out: boolean) =>
  fly(node, inspect<string>({ kind: "burst", key: a.key }), true, out)

// The same message comes twice while it is being sent, and a chat that is opened again does
// not repeat what was seen.
const played = new Map<string, number>()
const FRESH = 25
function once(name: string, date: number) {
  const now = Date.now()
  if (now / 1000 - date > FRESH || now - (played.get(name) ?? 0) < 8000)
    return false
  for (const [old, at] of played) if (now - at > 60_000) played.delete(old)
  played.set(name, now)
  return true
}
const bubbleOf = (e: Element | null) => e?.closest(".bubble") ?? null

// The small sign near the time. A press shows the effect once more.
export function EffectMark({ m, chat }: { m: Message; chat: number }) {
  const effect = useEffectOf(m.effect)
  const [node, setNode] = useState<HTMLElement | null>(null)
  const show = () =>
    effect?.play &&
    void fly(
      bubbleOf(node),
      quietly<string>({ kind: "preview", file: effect.play }),
      false,
      m.out,
    )
  useEffect(() => {
    if (node && effect?.play && once(chat + "/" + m.effect, m.date)) show()
  }, [node, effect])
  if (!effect) return null
  return (
    <button
      type="button"
      className="fx-mark"
      ref={setNode}
      title="Показать эффект"
      aria-label="Показать эффект"
      onClick={(e) => {
        e.stopPropagation()
        show()
      }}
    >
      {effect.emoji}
    </button>
  )
}
// A sticker of the subscription shows its effect when it has just come.
export function useBurst(
  node: React.RefObject<Element | null>,
  a: Attachment | null,
  date: number,
  out: boolean,
) {
  useEffect(() => {
    if (a?.burst && a.ready && once("s" + a.burst, date))
      void burst(node.current, a, out)
  }, [a?.ready, a?.burst])
}

// Everything that flies lies over the whole window and takes no presses.
export function Fx() {
  const [list, setList] = useState<Flight[]>([])
  useEffect(() => {
    const come = (e: Event) => {
      const flight = (e as CustomEvent<Flight>).detail
      setList((old) => [...old.slice(-2), flight])
      // Nothing stays over the chat when its end is not told.
      setTimeout(
        () => setList((old) => old.filter((x) => x !== flight)),
        15_000,
      )
    }
    window.addEventListener(FLY, come)
    return () => window.removeEventListener(FLY, come)
  }, [])
  return (
    <div className="fx" aria-hidden>
      {list.map((f) => (
        <span
          key={f.key}
          style={{
            left: f.x,
            top: f.y,
            width: f.side,
            height: f.side,
            transform: f.mirror ? "scaleX(-1)" : undefined,
          }}
        >
          <StickerArt
            src={f.src}
            alt=""
            once
            full
            front
            played={() => setList((old) => old.filter((x) => x !== f))}
            onError={() => setList((old) => old.filter((x) => x !== f))}
          />
        </span>
      ))}
    </div>
  )
}

function Choice({ id, pick }: { id: string; pick: () => void }) {
  // There are hundreds with the subscription, each is asked for when it comes near.
  const [ref, near] = useNear<HTMLButtonElement>("120px", true)
  const effect = useEffectOf(near ? id : "")
  return (
    <button
      ref={ref}
      type="button"
      onClick={pick}
      disabled={!effect}
      aria-label={effect ? "Эффект " + effect.emoji : "Загрузка…"}
    >
      {effect && (effect.art ? <Cover file={effect.art.file} /> : effect.emoji)}
    </button>
  )
}
export function EffectPick({
  at,
  pick,
  close,
}: {
  at: Point
  pick: (id: string) => void
  close: () => void
}) {
  const { effects, premium } = usePerks()
  // Without the subscription only the free ones are shown, once it is known which they are.
  const [free, setFree] = useState<string[]>()
  useEffect(() => {
    if (premium) return
    let live = true
    void Promise.all(
      effects.map((id) =>
        about(id).then(
          (e) => (e.premium ? "" : id),
          () => "",
        ),
      ),
    ).then((all) => live && setFree(all.filter(Boolean)))
    return () => {
      live = false
    }
  }, [premium])
  const list = premium ? effects : free
  const row = Math.min(6, Math.max(list?.length ?? 6, 4))
  // It is wider than a menu, and keeps inside the window as well.
  const wide = row * 48 + 25
  const spot = { x: Math.min(at.x, window.innerWidth - wide), y: at.y }
  return (
    <Sheet
      title="Отправить с эффектом"
      at={spot}
      close={close}
      busy={false}
      kind="fx-pick"
    >
      <div
        className="fx-grid"
        style={{ "--row": row } as React.CSSProperties}
        aria-busy={!list}
      >
        {list && !list.length && <p className="note">Сейчас эффектов нет</p>}
        {list?.map((id) => (
          <Choice
            key={id}
            id={id}
            pick={() => {
              close()
              pick(id)
            }}
          />
        ))}
      </div>
    </Sheet>
  )
}
