import { useEffect, useRef, useState } from "react"
import { command, type Emote } from "./inbox"
import { Icon } from "./icons"
import { quietly } from "./native"
import type { Settings } from "./settings"
import { CustomEmoji } from "./StickerArt"
import { onlyCustom, Shelf, type Pack, type Sticker } from "./Stickers"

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
// What a double click puts, see the settings.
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
const ROW = 6
// Ordinary and premium emoji together, the last used ones stand first.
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
  return (
    <div className="reactions-grid">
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
          columns={ROW}
          label="Поставить"
          pick={(s) => pick({ emoji: "", custom: s.custom! })}
        />
      ))}
    </div>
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
  const { list, any } = allowed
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
