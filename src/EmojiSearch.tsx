import { useEffect, useMemo, useRef, useState } from "react"
import groups from "./assets/emoji.json"
import { Icon } from "./icons"
import { onLeave } from "./ipc"
import { get, quietly } from "./native"
import { Cover, onlyCustom, sideways, type Sticker } from "./Stickers"

export const all = groups as unknown as [string, string][][]
// Telegram writes the heart without the sign that asks for a coloured picture.
export const bare = (emoji: string) => emoji.replaceAll("\ufe0f", "")
const full = new Map(all.flat().map(([e]) => [bare(e), e]))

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
// The same emoji once, as it is drawn here.
const once = (list: string[]) => [
  ...new Set(list.map((e) => full.get(bare(e)) ?? e)),
]

// The moods beside the search are those of Telegram: a picture and the emoji that belong
// to it. Without a connection there are a few of our own.
type Mood = { name: string; file: number | null; emojis: string[] }
const spare = (): Mood[] =>
  "любовь радость смех грусть злость удивление праздник"
    .split(" ")
    .map((name) => ({ name, file: null, emojis: search(name) }))
let moods: Mood[] | undefined
// The numbers of files belong to one account.
onLeave(() => {
  moods = undefined
})

// What is looked for: a word, or one of the moods.
export function useEmojiSearch() {
  const [text, setText] = useState("")
  const [mood, setMood] = useState<Mood>()
  const [told, setTold] = useState<{ of: string; list: string[] }>()
  const word = text.trim().toLowerCase()
  // Telegram knows more words than the names here, slang and other languages too.
  useEffect(() => {
    if (!word) return
    let live = true
    const tell = (list: string[]) => live && setTold({ of: word, list })
    const timer = setTimeout(() => {
      get<{ emoji_keywords: { emoji: string }[] }>("searchEmojis", {
        text: word,
        input_language_codes: ["ru", "en"],
      })
        .then((r) => tell(r.emoji_keywords.map((k) => k.emoji)))
        .catch(() => tell([]))
    }, 160)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [word])
  const settled = !!mood || told?.of === word
  const found = useMemo(
    () =>
      mood
        ? once(mood.emojis)
        : once(
            search(word).concat(told && told.of === word ? told.list : []),
          ).slice(0, 200),
    [word, mood, told],
  )
  return {
    text,
    mood,
    found,
    settled,
    asking: !!(word || mood),
    write: (text: string) => {
      setMood(undefined)
      setText(text)
    },
    choose: (next?: Mood) => {
      setText("")
      setMood(next === mood ? undefined : next)
    },
  }
}
export type Search = ReturnType<typeof useEmojiSearch>

// Custom emoji that mean the same. The former ones stay until the new ones are here.
export function useAlike({ found, asking, settled }: Search, on = true) {
  const [alike, setAlike] = useState<{ of: string; list: Sticker[] }>()
  const key = on && asking && settled ? found.slice(0, 8).join(" ") : ""
  useEffect(() => {
    if (!key) return
    let live = true
    const timer = setTimeout(() => {
      quietly<Sticker[]>({ kind: "stickers", emoji: key, custom: true })
        .then((s) => live && setAlike({ of: key, list: onlyCustom(s) }))
        .catch(() => live && setAlike({ of: key, list: [] }))
    }, 140)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key])
  const none = settled && !found.length
  return {
    alike: on && asking && !none ? (alike?.list ?? []) : [],
    // Nothing more will come.
    done: !on || none || (!!key && alike?.of === key),
  }
}

// The line to write in, with the moods in the same line, as in Telegram.
export function SearchLine({
  of: s,
  label,
  focus,
}: {
  of: Search
  label: string
  // Ready to be written in from the beginning.
  focus?: boolean
}) {
  const [list, setList] = useState(moods ?? [])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (moods) return
    let live = true
    quietly<Mood[]>({ kind: "moods" })
      .then((m) => {
        if (!m.length) throw m
        moods = m
        if (live) setList(m)
      })
      .catch(() => live && setList(spare()))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    if (focus) input.current!.focus({ preventScroll: true })
  }, [focus])
  return (
    <div className="panel-search emoji-search">
      {s.mood ? (
        <button
          type="button"
          className="emoji-back"
          aria-label="Показать все"
          title="Показать все"
          onClick={() => {
            s.choose()
            input.current!.focus({ preventScroll: true })
          }}
        >
          <Icon name="back" size={18} />
        </button>
      ) : (
        <Icon name="search" size={18} />
      )}
      <input
        ref={input}
        type="search"
        placeholder={label}
        aria-label="Поиск эмодзи"
        value={s.text}
        onChange={(e) => s.write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !s.asking) return
          // First what was found goes away, then the window.
          e.preventDefault()
          e.stopPropagation()
          s.choose()
        }}
      />
      {!s.text && list.length > 0 && (
        <div className="moods" role="group" aria-label="Настроения">
          <div onWheel={sideways}>
            {list.map((m) => (
              <button
                key={m.name + m.file}
                type="button"
                title={m.name}
                aria-pressed={s.mood === m}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => s.choose(m)}
              >
                {m.file ? <Cover file={m.file} /> : m.emojis[0]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
