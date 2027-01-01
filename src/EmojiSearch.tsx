import { useEffect, useMemo, useRef, useState } from "react"
import table from "./assets/emoji.json"
import { still } from "./motion"
import { Icon } from "./icons"
import { lang } from "./lang"
import { onLeave } from "./ipc"
import { get, quietly } from "./native"
import {
  Cover,
  drawCover,
  onlyCustom,
  sideways,
  type Pack,
  type Sticker,
} from "./Stickers"

// Telegram writes the heart without the sign that asks for a coloured picture.
export const bare = (emoji: string) => emoji.replaceAll("\ufe0f", "")
// The table names them in Russian, see scripts/emoji-words.mjs for the others.
const names: Record<string, string> =
  lang === "ru" ? {} : (await import(`../words/emoji/${lang}.json`)).default
export const all = (table as unknown as [string, string][][]).map((group) =>
  group.map(([e, name]) => [e, names[bare(e)] ?? name] as const),
)
// What people here may write in.
export const spoken = [
  ...new Set([lang, navigator.language.slice(0, 2).toLowerCase(), "en"]),
]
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
// The own sets of emoji. The ones known from before are shown at once and then asked for
// again: a set may have been added on the phone.
let symbols: Pack[] | undefined
// The numbers of files belong to one account.
onLeave(() => {
  moods = symbols = undefined
})
const askMoods = () =>
  quietly<Mood[]>({ kind: "moods" }).then((m) => {
    if (!m.length) throw m
    return (moods = m)
  })
const askSymbols = () =>
  quietly<Pack[]>({ kind: "packs", custom: true }).then((p) =>
    JSON.stringify(p) === JSON.stringify(symbols) ? symbols! : (symbols = p),
  )
export function useSymbols(on = true) {
  // Nothing while it is not known, whether there are any.
  const [list, setList] = useState(symbols)
  useEffect(() => {
    if (!on) return
    let live = true
    askSymbols()
      .then((p) => live && setList(p))
      .catch(() => live && setList((was) => was ?? []))
    return () => {
      live = false
    }
  }, [on])
  return on ? list : none
}
const none: Pack[] = []
// The window of reactions and the panel of emoji open complete: what they show first is asked
// for and drawn while nothing else is going on.
export function drawAhead() {
  let live = true
  const covers = async (list: [number | null, string?][]) => {
    for (const one of list) if (live) await drawCover(...one).catch(() => {})
  }
  const timer = setTimeout(async () => {
    const [m, p] = await Promise.allSettled([askMoods(), askSymbols()])
    if (m.status === "fulfilled") await covers(m.value.map((x) => [x.file]))
    if (p.status === "fulfilled")
      await covers(p.value.slice(0, 12).map((x) => [x.cover, x.id]))
  }, 1500)
  return () => {
    live = false
    clearTimeout(timer)
  }
}

// The one that is current stays in the middle of its strip.
export function useMiddle(here: string) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = strip.current
    const button = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!box || !button) return
    const [all, one] = [box, button].map((e) => e.getBoundingClientRect())
    box.scrollTo({
      left: box.scrollLeft + one.left - all.left - (all.width - one.width) / 2,
      behavior: still() ? "instant" : "smooth",
    })
  }, [here])
  return strip
}
// Category buttons and pack covers navigate inside the same list, text filters it. The
// reactions are one list without groups, as in Telegram: there a mood filters them too.
export function useEmojiSearch(
  ready = true,
  allowed?: { emoji: string; custom: string | null }[],
) {
  const [text, setText] = useState("")
  const [groups, setGroups] = useState(moods)
  const [here, setHere] = useState("")
  const [felt, setFelt] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const aim = useRef<string>(undefined)
  const frame = useRef(0)
  useEffect(() => {
    if (!ready) return
    if (moods) return setGroups(moods)
    let live = true
    askMoods()
      .then((m) => live && setGroups(m))
      .catch(() => live && setGroups(spare()))
    return () => {
      live = false
    }
  }, [ready])
  const categories = useMemo(() => {
    const may =
      allowed &&
      new Set(allowed.filter((e) => !e.custom).map((e) => bare(e.emoji)))
    return (groups ?? [])
      .map((m, i) => ({
        ...m,
        id: "mood" + i,
        // What the mood means in full, also what cannot be put here.
        sense: m.emojis,
        emojis: once(m.emojis).filter((e) => !may || may.has(bare(e))),
      }))
      .filter((m) => m.emojis.length)
  }, [groups, allowed])
  const sections = () =>
    Array.from(
      list.current?.querySelectorAll<HTMLElement>(
        "section:is([data-group], [data-pack]):not([hidden])",
      ) ?? [],
    )
  const keyOf = (el?: HTMLElement) =>
    el?.dataset.group ?? el?.dataset.pack ?? ""
  function look() {
    const box = list.current
    if (!box) return
    const top = box.getBoundingClientRect().top
    const all = sections()
    const at = all.findLast((el) => el.getBoundingClientRect().top <= top + 12)
    const end =
      box.scrollTop > 0 &&
      box.scrollTop + box.clientHeight >= box.scrollHeight - 2
    setHere(end ? (aim.current ?? keyOf(all.at(-1))) : keyOf(at))
  }
  const stop = () => {
    aim.current = undefined
    cancelAnimationFrame(frame.current)
  }
  function go(id: string) {
    const box = list.current
    const target = sections().find((el) => keyOf(el) === id)
    if (!box || (id && !target)) return
    stop()
    aim.current = id
    const start = performance.now()
    const from = box.scrollTop
    // A custom pack may get its final height on the way.
    const goal = () =>
      target
        ? Math.min(
            box.scrollHeight - box.clientHeight,
            box.scrollTop +
              target.getBoundingClientRect().top -
              box.getBoundingClientRect().top,
          )
        : 0
    // What is near is turned to. What is far is not raced to through hundreds of others:
    // it comes in its place at once and settles there.
    const way = goal() - from
    const far = !still() && Math.abs(way) > box.clientHeight * 1.5
    const step = (now: number) => {
      if (!box.isConnected || (target && !target.isConnected)) return
      const t = still() ? 1 : Math.min(1, (now - start) / 320)
      const to = goal()
      box.scrollTop = far ? to : from + (to - from) * (1 - (1 - t) ** 3)
      if (t < 1) frame.current = requestAnimationFrame(step)
      else setHere(id)
    }
    step(start)
    if (!far) return
    setHere(id)
    const all = sections()
    all
      .slice(target ? all.indexOf(target) : 0)
      .slice(0, 3)
      .forEach((el, i) =>
        el.animate(
          [
            { opacity: 0, transform: `translateY(${way < 0 ? -22 : 22}px)` },
            { opacity: 1, transform: "none" },
          ],
          {
            duration: 360,
            delay: i * 40,
            easing: "cubic-bezier(0.32, 0.72, 0, 1)",
            fill: "backwards",
          },
        ),
      )
  }
  const mood = categories.find((m) => m.id === (allowed ? felt : here))
  const only = allowed && mood
  const asking = !!text.trim() || !!only
  useEffect(() => {
    if (ready && !asking) look()
    return stop
  }, [ready, asking])
  const track = {
    ref: list,
    onScroll: look,
    onWheel: stop,
    onPointerDown: stop,
    onKeyDown: stop,
  }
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
        input_language_codes: spoken,
      })
        .then((r) => tell(r.emoji_keywords.map((k) => k.emoji)))
        .catch(() => tell([]))
    }, 160)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [word])
  const settled = !word || told?.of === word
  const found = useMemo(
    () =>
      once(
        word
          ? search(word).concat(told?.of === word ? told.list : [])
          : (only?.sense ?? []),
      ).slice(0, 200),
    [word, told, only],
  )
  return {
    text,
    mood,
    found,
    settled,
    asking,
    categories,
    // Their places are kept until they are here.
    awaited: !groups,
    here,
    track,
    go,
    feel: (id: string) => (allowed ? setFelt(id === felt ? "" : id) : go(id)),
    write: (text: string) => {
      setText(text)
      setFelt("")
    },
    clear: () => {
      setText("")
      setFelt("")
      if (!asking) go("")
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
  const list = s.categories
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) input.current!.focus({ preventScroll: true })
  }, [focus])
  return (
    <div className="panel-search emoji-search">
      {s.mood || s.asking ? (
        <button
          type="button"
          className="emoji-back"
          aria-label="Показать все"
          title="Показать все"
          onClick={() => {
            s.clear()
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
        // The moods beside it leave no place for more.
        placeholder={list.length || s.awaited ? "Поиск" : label}
        aria-label="Поиск эмодзи"
        data-asking={s.asking || undefined}
        value={s.text}
        onChange={(e) => s.write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !s.asking) return
          // First what was found goes away, then the window.
          e.preventDefault()
          e.stopPropagation()
          s.clear()
        }}
      />
      {(list.length > 0 || s.awaited) && (
        <div
          className="moods"
          role="group"
          aria-label="Настроения"
          // They give their place to what is written and come back softly to the same place.
          inert={!!s.text}
          data-away={!!s.text || undefined}
        >
          <div onWheel={sideways}>
            {s.awaited && Array.from({ length: 7 }, (_, i) => <i key={i} />)}
            {list.map((m) => (
              <button
                key={m.name + m.file}
                type="button"
                title={m.name}
                aria-pressed={s.mood === m}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => s.feel(m.id)}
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
