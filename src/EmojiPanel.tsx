import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import groups from "./assets/emoji.json"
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
  onlyCustom,
  reach,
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
const all = groups as unknown as [string, string][][]

export function search(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return all
    .flat()
    .filter(([, text]) => words.every((w) => text.includes(w)))
    .sort(
      // Names that start with the word are closer than a mention among the tags.
      ([, a], [, b]) =>
        Number(b.startsWith(words[0])) - Number(a.startsWith(words[0])),
    )
    .slice(0, 160)
    .map(([e]) => e)
}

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

// One ribbon: the most used ones, the usual groups, and further right the packs of Premium.
function Emoji({
  insert,
  group,
}: {
  insert: (emoji: string, id?: string) => void
  group?: string
}) {
  const [query, setQuery] = useState("")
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
  const [alike, setAlike] = useState<Sticker[]>([])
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
  const list = useRef<HTMLDivElement>(null)
  const text = query.trim()
  const found = useMemo(() => search(query), [query])
  useEffect(() => {
    let live = true
    quietly<Pack[]>({ kind: "packs", custom: true })
      .then((p) => live && setPacks(p))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    setAlike([])
    if (!text || !found.length) return
    let live = true
    const timer = setTimeout(() => {
      const emoji = found.slice(0, 6).join(" ")
      quietly<Sticker[]>({ kind: "stickers", emoji, custom: true })
        .then((s) => live && setAlike(onlyCustom(s)))
        .catch(() => {})
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text])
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
  const go = (group: string) =>
    reach(
      list.current,
      list.current?.querySelector(
        `[data-group="${CSS.escape(group)}"], [data-pack="${CSS.escape(group)}"]`,
      ),
    )
  // The small window follows the list, so that it shows where the user is.
  const reel = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const [here, setHere] = useState("")
  function look() {
    const top = list.current?.getBoundingClientRect().top ?? 0
    const now = [...(list.current?.querySelectorAll("section") ?? [])].findLast(
      (s) => !s.hidden && s.getBoundingClientRect().top <= top + 12,
    )
    setHere(now?.dataset.group ?? now?.dataset.pack ?? "")
  }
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
      <div className="panel-search">
        <Icon name="search" size={18} />
        <input
          type="search"
          placeholder="Поиск эмодзи"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {!text && (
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
      <div
        className="panel-list packs-small"
        ref={list}
        onScroll={() => {
          cancelAnimationFrame(frame.current)
          frame.current = requestAnimationFrame(look)
        }}
      >
        {text ? (
          !found.length ? (
            <p>Ничего не найдено</p>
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
                {grid(group.map(([e]) => e))}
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
