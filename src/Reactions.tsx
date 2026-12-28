import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { command, type Emote } from "./inbox"
import { Icon } from "./icons"
import { quietly } from "./native"
import { useSettings, type Settings } from "./settings"
import { CustomEmoji } from "./StickerArt"
import {
  Cover,
  onlyCustom,
  reach,
  Shelf,
  sideways,
  type Pack,
  type Sticker,
} from "./Stickers"

export type Allowed = { list: Emote[]; any: boolean }

// Telegram writes the heart without the sign that asks for a coloured picture.
const bare = (emoji: string) => emoji.replaceAll("\ufe0f", "")
export const same = (a: Emote, b: Emote) =>
  b.custom
    ? a.custom === b.custom
    : !a.custom && bare(a.emoji) === bare(b.emoji)
export const react = (chat: number, id: number, e: Emote, remove: boolean) =>
  command({
    kind: "act",
    chat,
    id,
    action: { kind: "react", emoji: e.emoji, custom: e.custom, remove },
  })
// The one reaction that is always at hand: the first above a menu, and what a double click
// puts. See the settings.
export const quick = (s: Settings): Emote =>
  s.quickCustom
    ? { emoji: "", custom: s.quickCustom }
    : { emoji: bare(s.quick), custom: null }
// Everything that Telegram has without Premium.
export const usual =
  "❤️ 👍 👎 🔥 🥰 👏 😁 🤔 🤯 😱 🤬 😢 🎉 🤩 🤮 💩 🙏 👌 🕊 🤡 🥱 🥴 😍 🐳 ❤️‍🔥 🌚 🌭 💯 🤣 ⚡ 🍌 🏆 💔 🤨 😐 🍓 🍾 💋 🖕 😈 😴 😭 🤓 👻 👨‍💻 👀 🎃 🙈 😇 😨 🤝 ✍️ 🤗 🫡 🎅 🎄 ☃️ 💅 🤪 🗿 🆒 💘 🙉 🦄 😘 💊 🙊 😎 👾 🤷 😡"
    .split(" ")
    .map((emoji): Emote => ({ emoji, custom: null }))

// Safari draws a bare heart as a letter, the sign after it asks for the picture.
const coloured = (emoji: string) =>
  emoji.replace(
    /\p{Extended_Pictographic}(?![\ufe0f\p{Emoji_Modifier}])/gu,
    (c) => (/\p{Emoji_Presentation}/u.test(c) ? c : c + "\ufe0f"),
  )
// How a reaction looks.
export function Face({ of }: { of: Emote }) {
  return of.custom ? (
    <CustomEmoji id={of.custom} alt="" still />
  ) : (
    <>{coloured(of.emoji)}</>
  )
}
// Five on the line above a menu and the arrow, more in the window under it.
const ROW = 6
const WIDE = 7
// The reactions of the chat and the own packs of Premium, chosen with a ribbon of covers as
// in the panel of emoji.
export function ReactionGrid({
  allowed,
  chosen,
  pick,
}: {
  allowed: Allowed
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}) {
  const [packs, setPacks] = useState<Pack[]>([])
  const list = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const [here, setHere] = useState("")
  useEffect(() => {
    if (!allowed.any) return
    let live = true
    quietly<Pack[]>({ kind: "packs", custom: true })
      .then((p) => live && setPacks(p))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [allowed.any])
  // The ribbon shows where the list is.
  function look() {
    const top = list.current?.getBoundingClientRect().top ?? 0
    const now = [
      ...(list.current?.querySelectorAll<HTMLElement>("[data-pack]") ?? []),
    ].findLast((s) => s.getBoundingClientRect().top <= top + 12)
    setHere(now?.dataset.pack ?? "")
  }
  const mark = (id: string, title: string, content: ReactNode) => (
    <button
      key={id}
      type="button"
      title={title}
      aria-current={here === id || undefined}
      onClick={() =>
        id
          ? reach(
              list.current,
              list.current?.querySelector(`[data-pack="${CSS.escape(id)}"]`),
            )
          : list.current?.scrollTo({ top: 0 })
      }
    >
      {content}
    </button>
  )
  return (
    <>
      {packs.length > 0 && (
        <div className="ribbon" onWheel={sideways}>
          {mark("", "Реакции", <Icon name="smile" size={21} />)}
          <hr />
          {packs.map((p) =>
            mark(p.id, p.title, <Cover file={p.cover} pack={p.id} />),
          )}
        </div>
      )}
      <div
        className="reactions-grid"
        ref={list}
        onScroll={() => {
          cancelAnimationFrame(frame.current)
          frame.current = requestAnimationFrame(look)
        }}
      >
        <div className="reactions-bar">
          {allowed.list.map((e) => (
            <One key={e.custom ?? e.emoji} of={e} chosen={chosen} pick={pick} />
          ))}
        </div>
        {packs.map((p) => (
          <Shelf
            key={p.id}
            section={{
              ...p,
              get: () =>
                quietly<Sticker[]>({ kind: "pack", id: p.id }).then(onlyCustom),
            }}
            columns={WIDE}
            label="Поставить"
            pick={(s) => pick({ emoji: "", custom: s.custom! })}
          />
        ))}
      </div>
    </>
  )
}
function One({
  of: e,
  chosen,
  pick,
}: {
  of: Emote
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}) {
  return (
    <button aria-pressed={chosen(e)} onClick={() => pick(e)}>
      <Face of={e} />
    </button>
  )
}
// The row above a menu. It is turned by the wheel, the arrow opens everything.
export function Reactions({
  allowed,
  chosen,
  pick,
}: {
  allowed: Allowed
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}) {
  const { any } = allowed
  const s = useSettings()
  const list = useMemo(() => {
    const own = quick(s)
    const first =
      allowed.list.find((e) => same(e, own)) ??
      // A reaction of Premium is not named by the chat, it is enough that it takes any.
      (own.custom && any ? own : null)
    if (!s.quickOn || !first) return allowed.list
    return [first, ...allowed.list.filter((e) => e !== first)]
  }, [allowed, s.quickOn, s.quick, s.quickCustom])
  const [open, setOpen] = useState(!list.length)
  // The rest is made when it is needed for the first time.
  const [made, setMade] = useState(open)
  const line = useRef<HTMLDivElement>(null)
  return (
    <div className="reactions" data-open={open || undefined}>
      {list.length > 0 && (
        <div className="reactions-bar">
          <div
            className="reactions-line"
            ref={line}
            onWheel={(e) => {
              if (!open) line.current!.scrollLeft += e.deltaY || e.deltaX
            }}
          >
            {list.slice(0, 40).map((e) => (
              <One
                key={e.custom ?? e.emoji}
                of={e}
                chosen={chosen}
                pick={pick}
              />
            ))}
          </div>
          {(list.length >= ROW || any) && (
            <button
              className="reactions-more"
              aria-label={open ? "Свернуть реакции" : "Все реакции"}
              aria-expanded={open}
              onClick={() => {
                line.current!.scrollTo({ left: 0, behavior: "smooth" })
                setMade(true)
                setOpen(!open)
              }}
            >
              <Icon name="chevron" size={17} />
            </button>
          )}
        </div>
      )}
      <div className="reactions-rest" inert={!open}>
        <div>
          {made && (
            <ReactionGrid
              allowed={{ list: list.slice(ROW - 1), any }}
              chosen={chosen}
              pick={pick}
            />
          )}
        </div>
      </div>
    </div>
  )
}
