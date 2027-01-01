import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { flushSync } from "react-dom"
import {
  bare,
  SearchLine,
  useAlike,
  useEmojiSearch,
  useMiddle,
  useSymbols,
  type Search,
} from "./EmojiSearch"
import { OWN_EMOJI } from "./brand"
import { command, type Emote } from "./inbox"
import { Icon } from "./icons"
import { quietly } from "./native"
import { still } from "./motion"
import { useSettings } from "./settings"
import { ahead, CustomEmoji, MOOD } from "./StickerArt"
import {
  Cover,
  Grid,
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

// Where the emoji of the program do not look like those of Telegram, a reaction is drawn by the
// picture that Telegram has for it, so it is the same for everybody. They come one time, while
// nobody waits for them.
const mood = (e: Emote) => MOOD + bare(e.emoji)
export const moods = () =>
  OWN_EMOJI ? undefined : ahead(usual.slice(0, 40).map(mood))
// How a reaction looks.
export function Face({ of }: { of: Emote }) {
  return of.custom ? (
    <CustomEmoji id={of.custom} alt="" still />
  ) : OWN_EMOJI ? (
    <>{of.emoji}</>
  ) : (
    <CustomEmoji id={mood(of)} alt={of.emoji} still />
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
      {of.custom || !OWN_EMOJI ? <Face of={of} /> : <Glyph emoji={of.emoji} />}
    </span>
  )
}
// Five and a half on the line above a menu and the arrow. In the open window all of them
// stand in columns of the same width, so the line stays where it is and only gets longer.
const ROW = 6
const WIDE = 8
const LINE = 38
const SOME = LINE * 7
type Choice = {
  allowed: Allowed
  chosen: (e: Emote) => boolean
  pick: (e: Emote) => void
}
// The tabs above the search, as in Telegram Desktop: the used ones and the own packs of
// Premium. Without packs there is nothing to choose from.
function Tabs({ search: s, packs }: { search: Search; packs?: Pack[] }) {
  const strip = useMiddle(s.here)
  if (packs && !packs.length) return null
  const mark = (id: string, title: string, content: ReactNode) => (
    <button
      key={id}
      type="button"
      title={title}
      aria-current={(!s.asking && s.here === id) || undefined}
      onClick={() => {
        // What was found gives way to the list first.
        if (s.asking) flushSync(s.clear)
        s.go(id)
      }}
    >
      {content}
    </button>
  )
  return (
    <div className="ribbon" ref={strip} onWheel={sideways}>
      {mark("", "Часто используемые", <Icon name="stories" size={21} />)}
      {packs?.map((p) =>
        mark(p.id, p.title, <Cover file={p.cover} pack={p.id} />),
      )}
    </div>
  )
}
// All the reactions of the chat in one list without parts: the ones put most often, the last
// ones, then the rest. The own packs of Premium stand under it.
function Everything({
  packs = [],
  allowed,
  skip = 0,
  whole = true,
  chosen,
  pick,
}: Choice & {
  packs?: Pack[]
  // So many of them already stand above.
  skip?: number
  // Otherwise only what is seen at first.
  whole?: boolean
}) {
  return (
    <>
      <div className="reactions-bar">
        {allowed.list.slice(skip).map((e) => (
          <One key={e.custom ?? e.emoji} of={e} chosen={chosen} pick={pick} />
        ))}
      </div>
      {packs.slice(0, whole ? undefined : 1).map((p) => (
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
  const packs = useSymbols(all.allowed.any)
  return (
    <>
      <Tabs search={s} packs={packs} />
      <SearchLine of={s} label="Поиск" focus />
      <div className="reactions-stage" data-asking={s.asking || undefined}>
        <div inert={s.asking}>
          <div className="reactions-grid" {...s.track}>
            <Everything packs={packs} {...all} />
          </div>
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
// The line stays under the pointer: the search grows over it and the rest under it, as far as
// the window of the program lets them. Both sizes are measured before anything moves.
function spread(root: HTMLElement) {
  const menu = root.closest<HTMLElement>(".context")
  if (!menu) return
  const fold = menu.querySelector<HTMLElement>(".menu-fold")
  const wide = (on: boolean) => {
    root.toggleAttribute("data-open", on)
    fold?.toggleAttribute("data-away", on)
    return menu.offsetHeight
  }
  const bar = document.querySelector<HTMLElement>(".frame")?.offsetHeight ?? 0
  const [top, bottom] = [bar + 8, window.innerHeight - 8]
  // Not where it is drawn: it may be still coming.
  const { offsetTop: at, offsetHeight: low } = menu
  menu.dataset.measured = ""
  menu.style.setProperty("--highest", bottom - top + "px")
  menu.style.removeProperty("--tall")
  let height = wide(true)
  const tall = (name: string) =>
    root.querySelector<HTMLElement>(name)!.offsetHeight
  const search = tall(".reactions-top")
  const list = tall(".reactions-grid")
  // Near the lower edge the list gives up some of its lines, so that the first one stays where
  // it is. In a low window it gives up as many as it has to.
  const over = at - search + height - bottom
  const spare = Math.max(Math.min(list, SOME), list - Math.max(0, over))
  const room = bottom - top - (height - list)
  menu.style.setProperty(
    "--tall",
    Math.max(LINE * 3, Math.min(spare, room)) + "px",
  )
  height = menu.offsetHeight
  menu.style.setProperty("--below", tall(".reactions-rest") + "px")
  wide(false)
  void menu.offsetHeight
  delete menu.dataset.measured
  const from = Math.max(top, Math.min(at - search, bottom - height))
  menu.style.setProperty("--rise", from - at + "px")
  menu.style.setProperty("--sink", at + low - from - height + "px")
}
// The quick one comes before the others.
export function lead({ list, any }: Allowed, quick: Emote | null) {
  const first =
    quick &&
    (list.find((e) => same(e, quick)) ??
      // A reaction of Premium is not named by the chat, it is enough that it takes any.
      (quick.custom && any ? quick : null))
  return first ? [first, ...list.filter((e) => e !== first)] : list
}
// The row above a menu. It is turned by the wheel, the arrow makes a window of it: the
// search comes above, the rest below, and the actions of the menu give their place. As in
// Telegram, the window is left by choosing, by Escape or by a press beside it.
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
  const list = useMemo(
    () => lead(allowed, own.quickOn ? quick : null),
    [allowed, own.quickOn, quick],
  )
  const [open, setOpen] = useState(!list.length)
  // The rest is made when it is needed for the first time.
  const [made, setMade] = useState(open)
  // Hundreds of emoji are below the edge: they come when nothing moves any more.
  const [whole, setWhole] = useState(open)
  useEffect(() => {
    if (!open || whole) return
    const timer = setTimeout(() => startTransition(() => setWhole(true)), 420)
    return () => clearTimeout(timer)
  }, [open])
  const line = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const s = useEmojiSearch(made, list)
  const packs = useSymbols(made && any)
  const every = { allowed: { list, any }, chosen, pick }
  const measured = useRef(false)
  useEffect(() => opened(open), [])
  // Measured ahead too, so that the press has nothing to wait for. The tabs come with the
  // first pack.
  useEffect(() => {
    if (!made || open) return
    measured.current = false
    const timer = setTimeout(measure, 30)
    return () => clearTimeout(timer)
  }, [made, !packs, packs?.length])
  // Never in the open window: it would close.
  function measure() {
    if (!measured.current) spread(root.current!)
    measured.current = true
  }
  function unfold() {
    line.current!.scrollTo({
      left: 0,
      behavior: still() ? "instant" : "smooth",
    })
    if (still()) setWhole(true)
    if (!made) flushSync(() => setMade(true))
    measure()
    // Both in one frame, or the line would jump.
    setOpen(true)
    opened(true)
  }
  return (
    <div
      ref={root}
      className="reactions"
      data-open={open || undefined}
      // The emoji are drawn before the press, not at the first frame of the movement.
      onPointerEnter={() => startTransition(() => setMade(true))}
    >
      <div className="reactions-top" inert={!open}>
        <div>
          {made && (
            <>
              <Tabs search={s} packs={packs} />
              <SearchLine of={s} label="Поиск" focus={open} />
            </>
          )}
        </div>
      </div>
      <div className="reactions-stage" data-asking={s.asking || undefined}>
        <div inert={s.asking}>
          <div
            className="reactions-grid"
            data-whole={whole || undefined}
            {...s.track}
          >
            {list.length > 0 && (
              <div className="reactions-bar">
                <div
                  className="reactions-line"
                  ref={line}
                  onWheel={(e) => {
                    if (!open) line.current!.scrollLeft += e.deltaY || e.deltaX
                  }}
                >
                  {list.slice(0, whole ? WIDE : 40).map((e) => (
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
                    aria-label="Все реакции"
                    inert={open}
                    onClick={unfold}
                  >
                    <Icon name="chevron" size={17} />
                  </button>
                )}
              </div>
            )}
            <div className="reactions-rest" inert={!open}>
              <div>
                {made && (
                  <Everything
                    packs={packs}
                    {...every}
                    skip={WIDE}
                    whole={whole}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
        {s.asking && <Found of={s} {...every} />}
      </div>
    </div>
  )
}
