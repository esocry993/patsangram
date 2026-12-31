import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  bare,
  SearchLine,
  useAlike,
  useEmojiSearch,
  type Search,
} from "./EmojiSearch"
import { command, type Emote } from "./inbox"
import { Icon } from "./icons"
import { quietly } from "./native"
import { useSettings } from "./settings"
import { CustomEmoji } from "./StickerArt"
import {
  Cover,
  Grid,
  Kin,
  onlyCustom,
  Shelf,
  sideways,
  type Pack,
  type Sticker,
} from "./Stickers"

export type Allowed = { list: Emote[]; any: boolean }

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
// puts. It belongs to the account, so all of its devices have the same.
export const setQuick = (e: Emote) =>
  command({ kind: "quick", emoji: bare(e.emoji), custom: e.custom })
// Everything that Telegram has without Premium.
export const usual =
  "❤️ 👍 👎 🔥 🥰 👏 😁 🤔 🤯 😱 🤬 😢 🎉 🤩 🤮 💩 🙏 👌 🕊 🤡 🥱 🥴 😍 🐳 ❤️‍🔥 🌚 🌭 💯 🤣 ⚡ 🍌 🏆 💔 🤨 😐 🍓 🍾 💋 🖕 😈 😴 😭 🤓 👻 👨‍💻 👀 🎃 🙈 😇 😨 🤝 ✍️ 🤗 🫡 🎅 🎄 ☃️ 💅 🤪 🗿 🆒 💘 🙉 🦄 😘 💊 🙊 😎 👾 🤷 😡"
    .split(" ")
    .map((emoji): Emote => ({ emoji, custom: null }))

// How a reaction looks.
export function Face({ of }: { of: Emote }) {
  return of.custom ? (
    <CustomEmoji id={of.custom} alt="" still />
  ) : (
    <>{of.emoji}</>
  )
}
// Under a message all of them have one size: some emoji fill their square, others leave a
// part of it empty, and a thumb looked larger than a heart. The size is told by what is
// really drawn.
const drawn = new Map<string, string>()
const SIDE = 40
const font = () => `${SIDE}px ${getComputedStyle(document.body).fontFamily}`
function measure(emoji: string) {
  const wide = SIDE * 2
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = wide
  const g = canvas.getContext("2d", { willReadFrequently: true })!
  g.font = font()
  g.textAlign = "center"
  g.textBaseline = "middle"
  g.fillText(emoji, SIDE, SIDE)
  const { data } = g.getImageData(0, 0, wide, wide)
  let [left, right, top, bottom, ink] = [wide, 0, wide, 0, 0]
  for (let i = 0; i < wide * wide; i++)
    if (data[i * 4 + 3] > 60) {
      const [x, y] = [i % wide, Math.floor(i / wide)]
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
      ink++
    }
  if (!ink) return ""
  const long = Math.max(right - left, bottom - top)
  // Heavy ones a little smaller, as the eye weighs them, and none larger than its place.
  const scale = Math.min(
    (SIDE * 0.99) / ((long + Math.sqrt(ink)) / 2),
    (SIDE * 1.1) / long,
  )
  const move = (from: number, to: number) =>
    (((SIDE - (from + to) / 2) / SIDE) * scale).toFixed(3)
  return `translate(${move(left, right)}em, ${move(top, bottom)}em) scale(${scale.toFixed(3)})`
}
function useFit(emoji: string) {
  const [, again] = useState(0)
  // The font of the emoji comes with the first of them. Another one has other sizes.
  const ready = drawn.has(emoji) || document.fonts.check(font(), emoji)
  useEffect(() => {
    if (ready) return
    let live = true
    void document.fonts
      .load(font(), emoji)
      .catch(() => {})
      .then(() => live && again((n) => n + 1))
    return () => {
      live = false
    }
  }, [emoji, ready])
  if (ready && !drawn.has(emoji)) drawn.set(emoji, measure(emoji))
  return drawn.get(emoji)
}
function Glyph({ emoji }: { emoji: string }) {
  return <i style={{ transform: useFit(emoji) }}>{emoji}</i>
}
export function SmallFace({ of }: { of: Emote }) {
  return (
    <span className="small-face">
      {of.custom ? (
        <CustomEmoji id={of.custom} alt="" still />
      ) : (
        <Glyph emoji={of.emoji} />
      )}
    </span>
  )
}
// Five on the line above a menu and the arrow, more in the window under it.
const ROW = 6
const WIDE = 7
type Choice = {
  allowed: Allowed
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}
// The reactions of the chat and the own packs of Premium, chosen with a ribbon of covers as
// in the panel of emoji.
function Everything({
  search,
  allowed,
  skip = 0,
  chosen,
  pick,
}: Choice & {
  search: Search
  // So many of them already stand above.
  skip?: number
}) {
  const [packs, setPacks] = useState<Pack[]>([])
  const { here, go } = search
  const may = useMemo(
    () =>
      new Map(
        allowed.list.filter((e) => !e.custom).map((e) => [bare(e.emoji), e]),
      ),
    [allowed.list],
  )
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
  const mark = (id: string, title: string, content: ReactNode) => (
    <button
      key={id}
      type="button"
      title={title}
      aria-current={here === id || undefined}
      onClick={() => go(id)}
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
      <div className="reactions-grid" {...search.track}>
        <div className="reactions-bar">
          {allowed.list.slice(skip).map((e) => (
            <One key={e.custom ?? e.emoji} of={e} chosen={chosen} pick={pick} />
          ))}
        </div>
        {search.categories.map((m) => (
          <section key={m.id} data-group={m.id}>
            <h4>{m.name}</h4>
            <div className="reactions-bar">
              {m.emojis.map((e) => (
                <One
                  key={e}
                  of={may.get(bare(e))!}
                  chosen={chosen}
                  pick={pick}
                />
              ))}
            </div>
            {allowed.any && (
              <Kin
                emojis={m.sense}
                columns={WIDE}
                label="Поставить"
                pick={(s) => pick({ emoji: "", custom: s.custom! })}
              />
            )}
          </section>
        ))}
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
// What was found, over everything else: the window keeps its size, and the list its place.
function Found({ of: s, allowed, chosen, pick }: Choice & { of: Search }) {
  const plain = useMemo(() => {
    const may = new Map(
      allowed.list.filter((e) => !e.custom).map((e) => [bare(e.emoji), e]),
    )
    return s.found.flatMap((e) => may.get(bare(e)) ?? [])
  }, [s.found, allowed])
  const { alike, done } = useAlike(s, allowed.any)
  return (
    <div className="reactions-found">
      {plain.length > 0 && (
        <div className="reactions-bar">
          {plain.map((e) => (
            <One key={e.emoji} of={e} chosen={chosen} pick={pick} />
          ))}
        </div>
      )}
      {alike.length > 0 && (
        <section>
          <h4>Премиум</h4>
          <Grid
            stickers={alike}
            columns={WIDE}
            label="Поставить"
            pick={(x) => pick({ emoji: "", custom: x.custom! })}
          />
        </section>
      )}
      {!plain.length && !alike.length && s.settled && done && (
        <p>
          {s.found.length
            ? "Такую реакцию здесь поставить нельзя"
            : "Ничего не нашлось"}
        </p>
      )}
    </div>
  )
}
// All of them with the search, as a window of its own.
export function ReactionGrid(all: Choice) {
  const s = useEmojiSearch(true, all.allowed.list)
  return (
    <>
      <SearchLine of={s} label="Поиск" focus />
      <div className="reactions-stage" data-asking={s.asking || undefined}>
        <div inert={s.asking}>
          <Everything search={s} {...all} />
        </div>
        {s.asking && <Found of={s} {...all} />}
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
// The row above a menu. It is turned by the wheel, the arrow makes a window of it: the
// search comes above, the rest below, and the actions of the menu give their place.
export function Reactions({
  allowed,
  quick,
  chosen,
  pick,
  opened,
}: Choice & {
  quick: Emote | null
  opened: (open: boolean) => void
}) {
  const { any } = allowed
  const own = useSettings()
  const list = useMemo(() => {
    if (!own.quickOn || !quick) return allowed.list
    const first =
      allowed.list.find((e) => same(e, quick)) ??
      // A reaction of Premium is not named by the chat, it is enough that it takes any.
      (quick.custom && any ? quick : null)
    if (!first) return allowed.list
    return [first, ...allowed.list.filter((e) => e !== first)]
  }, [allowed, own.quickOn, quick])
  const [open, setOpen] = useState(!list.length)
  // The rest is made when it is needed for the first time.
  const [made, setMade] = useState(open)
  const line = useRef<HTMLDivElement>(null)
  const s = useEmojiSearch(made, list)
  const every = { allowed: { list, any }, chosen, pick }
  useEffect(() => opened(open), [open])
  return (
    <div className="reactions" data-open={open || undefined}>
      <div className="reactions-top" inert={!open}>
        <div>{made && <SearchLine of={s} label="Поиск" focus={open} />}</div>
      </div>
      <div className="reactions-stage" data-asking={s.asking || undefined}>
        <div inert={s.asking}>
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
                  // Hundreds of emoji are drawn before the press, not at the first frame
                  // of the movement.
                  onPointerEnter={() => startTransition(() => setMade(true))}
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
              {made && <Everything search={s} {...every} skip={ROW - 1} />}
            </div>
          </div>
        </div>
        {s.asking && <Found of={s} {...every} />}
      </div>
    </div>
  )
}
