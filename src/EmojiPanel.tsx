import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { all, SearchLine, useAlike, useEmojiSearch } from "./EmojiSearch"
import { quietly } from "./native"
import { counted, often, oftenCustom, parse } from "./often"
import { change, settings } from "./settings"
import { Icon } from "./icons"
import { Gifs } from "./Gifs"
import type { Attachment } from "./Media"
import { still, useFarewell } from "./motion"
import { CustomEmoji } from "./StickerArt"
import {
  Cover,
  Grid,
  Kin,
  onlyCustom,
  useNear,
  sideways,
  Shelf,
  Stickers,
  type Pack,
  type Sticker,
} from "./Stickers"

const names = [
  "Смайлы",
  "Люди и жесты",
  "Животные и природа",
  "Еда и напитки",
  "Путешествия",
  "Активность",
  "Предметы",
  "Символы",
  "Флаги",
]
const marks = ["😀", "👋", "🐱", "🍎", "🚗", "⚽️", "💡", "❤️", "🏁"]
export function EmojiPanel({
  chat,
  insert,
  sticker,
  gif,
  close,
}: {
  chat: number
  insert: (emoji: string, id?: string) => void
  sticker: (file: number) => void
  gif: (file: Attachment) => void
  close: () => void
}) {
  const [tab, setTab] = useState<"emoji" | "stickers" | "gifs">("emoji")
  const box = useRef<HTMLDivElement>(null)
  // A big group may give its members a set of stickers and a set of emoji.
  const [given, setGiven] = useState<{ stickers: string; symbols: string }>()
  useEffect(() => {
    if (chat > -1_000_000_000_000) return
    let live = true
    quietly<NonNullable<typeof given>>({ kind: "tools", chat })
      .then((t) => live && setGiven(t))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  useFarewell(box)
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      const at = e.target as Element
      if (
        !box.current?.contains(at) &&
        !at.closest(".composer, dialog") &&
        at.isConnected
      )
        close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return
      e.stopPropagation()
      close()
    }
    document.addEventListener("mousedown", outside)
    document.addEventListener("keydown", escape, true)
    return () => {
      document.removeEventListener("mousedown", outside)
      document.removeEventListener("keydown", escape, true)
    }
  }, [])
  return (
    <div className="emoji-panel" ref={box} role="dialog" aria-label="Эмодзи">
      {tab === "emoji" ? (
        <Emoji insert={insert} group={given?.symbols} />
      ) : tab === "stickers" ? (
        <Stickers send={sticker} group={given?.stickers} />
      ) : (
        <Gifs chat={chat} send={gif} />
      )}
      <nav>
        {(
          [
            ["emoji", "Эмодзи"],
            ["stickers", "Стикеры"],
            ["gifs", "GIF"],
          ] as const
        ).map(([name, label]) => (
          <button
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}

// Keep row heights exact while the picker virtualizes the off-screen buttons.
function Band({
  items,
  glyph,
}: {
  items: string[]
  glyph: (e: string) => ReactNode
}) {
  const [ref, near] = useNear<HTMLDivElement>("150px")
  return (
    <div
      ref={ref}
      className="glyphs"
      style={{ aspectRatio: `9 / ${Math.ceil(items.length / 9)}` }}
    >
      {near && items.map(glyph)}
    </div>
  )
}
function section(items: string[], glyph: (e: string) => ReactNode) {
  const rows = []
  for (let i = 0; i < items.length; i += 45)
    rows.push(<Band key={i} items={items.slice(i, i + 45)} glyph={glyph} />)
  return rows
}
// One ribbon: the most used ones, the usual groups, and further right the packs of Premium.
export function Emoji({
  insert,
  group,
}: {
  insert: (emoji: string, id?: string) => void
  group?: string
}) {
  const s = useEmojiSearch()
  const { found } = s
  const { alike, done } = useAlike(s)
  const [mine, setPacks] = useState<Pack[]>([])
  const packs = useMemo(
    () =>
      group
        ? [
            { id: group, title: "Эмодзи группы", size: 40, cover: null },
            ...mine.filter((p) => p.id !== group),
          ]
        : mine,
    [mine, group],
  )
  // The order stays put while the panel is open.
  const [lately] = useState(() => {
    const s = settings()
    const known = new Set(s.recent.map((x) => parse(x).id))
    return often(s.recent, s.used)
      .map(parse)
      .concat(
        oftenCustom(s)
          .filter((id) => !known.has(id))
          .map((id) => ({ emoji: "🙂", id })),
      )
      .slice(0, 40)
  })
  useEffect(() => {
    let live = true
    quietly<Pack[]>({ kind: "packs", custom: true })
      .then((p) => live && setPacks(p))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  function pick(emoji: string, id?: string | null) {
    change(counted(settings(), emoji, id))
    insert(emoji, id ?? undefined)
  }
  const choose = (s: Sticker) => s.custom && pick(s.emoji || "🙂", s.custom)
  const glyph = (e: string) => (
    <button
      key={e}
      type="button"
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={() => pick(e)}
    >
      {e}
    </button>
  )
  const grid = (items: string[]) => (
    <div className="glyphs">{items.map(glyph)}</div>
  )
  const { go, here } = s
  const reel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = reel.current
    const button = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box && button)
      box.scrollTo({
        left: button.offsetLeft - (box.clientWidth - button.offsetWidth) / 2,
        behavior: still() ? "instant" : "smooth",
      })
  }, [here])
  const mark = (group: string, title: string, content: ReactNode) => (
    <button
      key={group}
      type="button"
      title={title}
      aria-current={here === group || undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => go(group)}
    >
      {content}
    </button>
  )
  return (
    <>
      <SearchLine of={s} label="Поиск эмодзи" />
      {!s.asking && (
        <div className="ribbon" onWheel={sideways}>
          {lately.length > 0 &&
            mark(
              "recent",
              "Часто используемые",
              <Icon name="stories" size={21} />,
            )}
          {/* The usual groups turn in a small window of their own. */}
          <div className="reel" ref={reel} onWheel={sideways}>
            {marks.map((m, i) => mark(String(i), names[i], m))}
          </div>
          {packs.length > 0 && <hr />}
          {packs.map((p) =>
            mark(p.id, p.title, <Cover file={p.cover} pack={p.id} />),
          )}
        </div>
      )}
      <div className="panel-list packs-small" {...s.track}>
        {s.asking ? (
          !found.length ? (
            s.settled && done && <p>Ничего не нашлось</p>
          ) : (
            <>
              {grid(found)}
              {alike.length > 0 && (
                <section>
                  <h4>Премиум</h4>
                  <Grid
                    stickers={alike}
                    columns={8}
                    label="Вставить эмодзи"
                    pick={choose}
                  />
                </section>
              )}
            </>
          )
        ) : (
          <>
            {lately.length > 0 && (
              <section data-group="recent">
                <h4>Часто используемые</h4>
                <div className="glyphs">
                  {lately.map(({ emoji, id }) =>
                    id ? (
                      <button
                        key={id}
                        type="button"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => pick(emoji, id)}
                      >
                        <CustomEmoji id={id} alt={emoji} still />
                      </button>
                    ) : (
                      glyph(emoji)
                    ),
                  )}
                </div>
              </section>
            )}
            {all.map((group, i) => (
              <section key={i} data-group={i}>
                <h4>{names[i]}</h4>
                {section(
                  group.map(([e]) => e),
                  glyph,
                )}
              </section>
            ))}
            {s.categories.map((m) => (
              <section key={m.id} data-group={m.id}>
                <h4>{m.name}</h4>
                {section(m.emojis, glyph)}
                <Kin
                  emojis={m.sense}
                  columns={8}
                  pick={choose}
                  label="Вставить эмодзи"
                />
              </section>
            ))}
            {packs.map((p) => (
              <Shelf
                key={p.id}
                section={{
                  ...p,
                  get: () => quietly<Sticker[]>({ kind: "pack", id: p.id }),
                }}
                columns={8}
                pick={choose}
                label="Вставить эмодзи"
              />
            ))}
          </>
        )}
      </div>
    </>
  )
}
