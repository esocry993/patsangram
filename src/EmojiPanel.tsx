import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type WheelEvent,
} from "react"
import groups from "./assets/emoji.json"
import { quietly } from "./native"
import { change, settings } from "./settings"
import { Icon } from "./icons"
import { still, useFarewell } from "./motion"
import { CustomEmoji } from "./StickerArt"
import {
  Cover,
  onlyCustom,
  reach,
  Shelf,
  Stickers,
  Tile,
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

// Ordinary and custom emoji are remembered together: "c:<id>:<emoji>" is a custom one.
export const token = (emoji: string, id?: string | null) =>
  id ? `c:${id}:${emoji}` : emoji
export function parse(item: string): { emoji: string; id?: string } {
  const [, id, emoji] = item.match(/^c:(\d+):(.*)$/s) ?? []
  return id ? { emoji: emoji || "🙂", id } : { emoji: item }
}
function remember(emoji: string, id?: string | null) {
  const { recent, recentCustom } = settings()
  const next = token(emoji, id)
  change({
    recent: [
      next,
      ...recent.filter((x) => (id ? parse(x).id !== id : x !== next)),
    ].slice(0, 40),
    ...(id && {
      recentCustom: [id, ...recentCustom.filter((x) => x !== id)].slice(0, 40),
    }),
  })
}

export function EmojiPanel({
  insert,
  sticker,
  close,
}: {
  insert: (emoji: string, id?: string) => void
  sticker: (file: number) => void
  close: () => void
}) {
  const [tab, setTab] = useState<"emoji" | "stickers">("emoji")
  const box = useRef<HTMLDivElement>(null)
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
        <Emoji insert={insert} />
      ) : (
        <Stickers send={sticker} />
      )}
      <nav>
        {(
          [
            ["emoji", "Эмодзи"],
            ["stickers", "Стикеры"],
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

// The wheel turns a strip to the side, but not the longer one around it.
function sideways(e: WheelEvent<HTMLElement>) {
  e.stopPropagation()
  e.currentTarget.scrollLeft += e.deltaY || e.deltaX
}
// One ribbon: the recent ones, the usual groups, and further right the packs of Premium.
function Emoji({ insert }: { insert: (emoji: string, id?: string) => void }) {
  const [query, setQuery] = useState("")
  const [packs, setPacks] = useState<Pack[]>([])
  const [alike, setAlike] = useState<Sticker[]>([])
  // The order stays put while the panel is open.
  const [lately] = useState(() => {
    const { recent, recentCustom } = settings()
    const known = new Set(recent.map((x) => parse(x).id))
    return recent
      .map(parse)
      .concat(
        recentCustom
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
    remember(emoji, id)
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
            mark("recent", "Недавние", <Icon name="stories" size={21} />)}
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
                  <div className="stickers">
                    {alike.map((s) => (
                      <Tile
                        key={s.file}
                        sticker={s}
                        label="Вставить эмодзи"
                        pick={() => choose(s)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )
        ) : (
          <>
            {lately.length > 0 && (
              <section data-group="recent">
                <h4>Недавние</h4>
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
