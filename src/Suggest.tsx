import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { regular, replies } from "./businessData"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import type { Entity } from "./format"
import type { Dialog } from "./inbox"
import { spoken } from "./EmojiSearch"
import { useFarewell } from "./motion"
import { get, quietly } from "./native"
import { clean } from "./settings"

type Person = {
  id: number
  title: string
  username: string
  avatar: number
  emoji: string
  premium: boolean
}
type Command = { name: string; about: string; bot?: string }
type Row = {
  shortcut?: number
  key: string
  text: string
  entity?: Entity["type"]
  person?: Person
  title: string
  note?: string
  face?: string
}
type Wish = { sort: "@" | "#" | ":" | "/"; word: string; from: number }

// What is being written before the caret: a name, a tag, an emoji or a command.
export function wish(text: string, caret: number): Wish | undefined {
  const before = text.slice(0, caret)
  const command = /^\/([\p{L}\p{N}_]*)$/u.exec(before)
  if (command) return { sort: "/", word: command[1], from: 0 }
  const found = /(?:^|[\s(])([@#:])([\p{L}\p{N}_+-]*)$/u.exec(before)
  if (!found) return
  const [, sort, word] = found
  // A smile like ":)" or a time like "12:30" is no wish for an emoji.
  if (sort === ":" && (word.length < 2 || !/^\p{L}/u.test(word))) return
  if (sort === "#" && !word) return
  return {
    sort: sort as Wish["sort"],
    word,
    from: caret - word.length - 1,
  }
}
const ask = async (w: Wish, chat: Dialog, quick: boolean): Promise<Row[]> => {
  const word = w.word.toLowerCase()
  if (w.sort === "@") {
    const people = await quietly<Person[]>({
      kind: "mention",
      chat: chat.id,
      query: w.word,
    })
    return people.map((p) => ({
      key: "p" + p.id,
      // Without a public name the words themselves lead to the person.
      text: p.username ? "@" + p.username : clean(p.title),
      entity: p.username
        ? undefined
        : { "@type": "textEntityTypeMentionName", user_id: p.id },
      person: p,
      title: clean(p.title),
      note: p.username && "@" + p.username,
    }))
  }
  if (w.sort === "#") {
    const r = await get<{ hashtags: string[] }>("searchHashtags", {
      prefix: w.word,
      limit: 12,
    })
    return r.hashtags.map((t) => ({ key: t, text: "#" + t, title: "#" + t }))
  }
  if (w.sort === ":") {
    const r = await get<{
      emoji_keywords: { emoji: string; keyword: string }[]
    }>("searchEmojis", { text: w.word, input_language_codes: spoken })
    const seen = new Set<string>()
    return r.emoji_keywords
      .filter((k) => !seen.has(k.emoji) && seen.add(k.emoji))
      .slice(0, 24)
      .map((k) => ({
        key: k.emoji,
        text: k.emoji,
        face: k.emoji,
        title: k.keyword,
      }))
  }
  if (quick)
    return (await replies())
      .filter((r) => regular(r) && r.name.toLowerCase().startsWith(word))
      .map((r) => ({
        key: "quick" + r.id,
        shortcut: r.id,
        text: "",
        title: "/" + r.name,
        note: r.text,
      }))
  const r = await quietly<{ commands: Command[] }>({
    kind: "commands",
    id: chat.id,
  })
  return r.commands
    .filter((c) => c.name.toLowerCase().startsWith(word))
    .map((c) => ({
      key: c.name + c.bot,
      text: "/" + c.name + (c.bot ? "@" + c.bot : ""),
      title: "/" + c.name,
      note: c.about,
    }))
}

export type Chosen = {
  shortcut?: number
  from: number
  text: string
  entity?: Entity["type"]
}
// The list over the message line. It takes the arrows, Enter and Tab from the field.
export function Suggest({
  chat,
  bot,
  text,
  caret,
  keys,
  choose,
}: {
  chat: Dialog
  bot: boolean
  text: string
  caret: number
  keys: React.RefObject<((e: React.KeyboardEvent) => boolean) | undefined>
  choose: (row: Chosen) => void
}) {
  const quick =
    chat.kind === "user" &&
    !bot &&
    !chat.saved &&
    chat.write &&
    caret === text.length
  const now = wish(text, caret)
  const useful =
    now &&
    (now.sort === "@"
      ? chat.kind === "group"
      : now.sort === "/"
        ? quick || bot || chat.kind === "group"
        : true)
      ? now
      : undefined
  const id =
    useful &&
    chat.id + ":" + quick + useful.sort + useful.word + "/" + useful.from
  const [found, setFound] = useState<{ id: string; rows: Row[] }>()
  const [at, setAt] = useState(0)
  const [shut, setShut] = useState("")
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!useful || !id) {
      setShut("")
      return setFound(undefined)
    }
    let live = true
    const timer = setTimeout(
      () =>
        ask(useful, chat, quick)
          .then((rows) => {
            if (!live) return
            setFound({ id, rows })
            setAt(0)
          })
          .catch(() => live && setFound(undefined)),
      useful.word ? 120 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id])
  const rows =
    useful && found && found.id === id && shut !== useful.sort + useful.from
      ? found.rows
      : []
  const pick = (row: Row) =>
    choose({
      shortcut: row.shortcut,
      from: useful!.from,
      text: row.text,
      entity: row.entity,
    })
  keys.current = rows.length
    ? (e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (step) setAt((at + step + rows.length) % rows.length)
        else if (e.key === "Enter" || e.key === "Tab") pick(rows[at] ?? rows[0])
        else if (e.key === "Escape") setShut(useful!.sort + useful!.from)
        else return false
        return true
      }
    : undefined
  useLayoutEffect(() => {
    box.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" })
  }, [at])
  if (!rows.length) return null
  return (
    <Plate faces={!!rows[0].face} box={box}>
      {rows.map((r, i) => (
        <button
          type="button"
          role="option"
          key={r.key}
          title={r.face ? r.title : undefined}
          aria-selected={i === at}
          onMouseMove={() => i !== at && setAt(i)}
          onClick={() => pick(r)}
        >
          {r.face ? (
            <span className="face">{r.face}</span>
          ) : (
            <>
              {r.person && <Avatar chat={r.person} />}
              <span className="with-badge">
                <span dir="auto">{r.title}</span>
                {r.person && <Badge who={r.person} still size={16} />}
              </span>
              {r.note && <small>{r.note}</small>}
            </>
          )}
        </button>
      ))}
    </Plate>
  )
}
function Plate({
  faces,
  box,
  children,
}: {
  faces: boolean
  box: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  useFarewell(box)
  return (
    <div
      className={"suggest" + (faces ? " faces" : "")}
      role="listbox"
      aria-label="Подсказки"
      ref={box}
      // The field keeps the focus.
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>
  )
}
