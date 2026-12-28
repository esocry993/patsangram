import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  nameOf,
  endOf,
  covered,
  revise,
  toggle,
  insertEmoji,
  type Draft,
  type Entity,
} from "./format"
import { go } from "./native"
import { CustomEmoji } from "./StickerArt"
import { phone } from "./phone"
import { Sheet, type Point } from "./Picker"
import { Menu, type Item } from "./Menu"

function safeLink(url: string) {
  try {
    const parsed = new URL(url)
    if (["https:", "http:"].includes(parsed.protocol)) return parsed.href
  } catch {}
}
function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  return shown ? (
    <>{children}</>
  ) : (
    <span
      role="button"
      tabIndex={0}
      className="hidden-text"
      aria-label="Показать спойлер"
      onClick={(e) => {
        e.preventDefault()
        setShown(true)
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          setShown(true)
        }
      }}
    >
      {children}
    </span>
  )
}
// The edges of all ranges cut the text into parts with one set of styles.
function parts(text: string, entities: Entity[], from: number, to: number) {
  const points = [
    ...new Set([from, to, ...entities.flatMap((e) => [e.offset, endOf(e)])]),
  ]
    .filter((p) => p >= from && p <= to)
    .sort((a, b) => a - b)
  return points.slice(0, -1).map((start, i) => ({
    start,
    text: text.slice(start, points[i + 1]),
    active: entities.filter((e) => e.offset <= start && endOf(e) > start),
  }))
}
const blocks = ["Pre", "PreCode", "BlockQuote", "ExpandableBlockQuote"]
export function RichText({
  value: { text, entities },
  person,
}: {
  value: Draft
  person?: (id: number) => void
}) {
  function inline(from: number, to: number) {
    return parts(text, entities, from, to).map(
      ({ start, text: part, active }) => {
        const custom = active.find((e) => nameOf(e) === "CustomEmoji")?.type
          .custom_emoji_id
        let content: ReactNode = custom ? (
          <CustomEmoji key={custom} id={custom} alt={part} />
        ) : (
          part
        )
        for (const e of active) {
          switch (nameOf(e)) {
            case "Bold":
              content = <strong>{content}</strong>
              break
            case "Italic":
              content = <em>{content}</em>
              break
            case "Strikethrough":
              content = <s>{content}</s>
              break
            case "Underline":
              content = <u>{content}</u>
              break
            case "Code":
              content = <code>{content}</code>
              break
            case "MentionName": {
              const id = Number(e.type.user_id)
              content = (
                <button className="mention" onClick={() => person?.(id)}>
                  {content}
                </button>
              )
              break
            }
            case "Mention":
            case "Hashtag":
            case "Cashtag":
            case "BotCommand": {
              const word = text.slice(e.offset, endOf(e))
              content = (
                <button className="mark" onClick={() => go(word)}>
                  {content}
                </button>
              )
              break
            }
            case "TextUrl":
            case "Url": {
              const raw = e.type.url ?? text.slice(e.offset, endOf(e))
              const href = safeLink(
                nameOf(e) === "Url" && !raw.includes("://")
                  ? "https://" + raw
                  : raw,
              )
              if (href)
                content = (
                  <a
                    href={href}
                    title={href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {content}
                  </a>
                )
              break
            }
          }
        }
        return (
          <span key={start}>
            {active.some((e) => nameOf(e) === "Spoiler") ? (
              <Spoiler key={part}>{content}</Spoiler>
            ) : (
              content
            )}
          </span>
        )
      },
    )
  }
  const pieces: ReactNode[] = []
  let at = 0
  for (const e of entities
    .filter((e) => blocks.includes(nameOf(e)))
    .sort((a, b) => a.offset - b.offset || b.length - a.length)) {
    if (e.offset < at) continue
    if (e.offset > at) {
      // The block brings its own line breaks.
      const end = text[e.offset - 1] === "\n" ? e.offset - 1 : e.offset
      pieces.push(...inline(at, end))
    }
    const inner = inline(e.offset, endOf(e))
    pieces.push(
      nameOf(e).endsWith("BlockQuote") ? (
        <blockquote key={"b" + e.offset}>{inner}</blockquote>
      ) : (
        <pre key={"b" + e.offset} data-language={e.type.language || undefined}>
          {inner}
        </pre>
      ),
    )
    at = endOf(e)
    if (text[at] === "\n") at++
  }
  if (at < text.length) pieces.push(...inline(at, text.length))
  return (
    <span className="rich" dir="auto">
      {pieces}
    </span>
  )
}

const tools: { kind: string; label: string; hint?: string; icon: string }[] = [
  { kind: "Bold", label: "Жирный", hint: "Ctrl+B", icon: "bold" },
  { kind: "Italic", label: "Курсив", hint: "Ctrl+I", icon: "italic" },
  { kind: "Underline", label: "Подчёркнутый", hint: "Ctrl+U", icon: "under" },
  {
    kind: "Strikethrough",
    label: "Зачёркнутый",
    hint: "Ctrl+Shift+X",
    icon: "strike",
  },
  { kind: "Code", label: "Моноширинный", hint: "Ctrl+Shift+M", icon: "code" },
  { kind: "Spoiler", label: "Спойлер", hint: "Ctrl+Shift+P", icon: "spoiler" },
  { kind: "BlockQuote", label: "Цитата", icon: "quote" },
  { kind: "TextUrl", label: "Ссылка…", hint: "Ctrl+K", icon: "link" },
  {
    kind: "Clear",
    label: "Обычный текст",
    hint: "Ctrl+Shift+N",
    icon: "close",
  },
]
const shortcut = (e: React.KeyboardEvent) => {
  const keys = ["Ctrl", e.shiftKey && "Shift", e.code.replace("Key", "")]
  const hint = keys.filter(Boolean).join("+")
  return tools.find((t) => t.hint === hint)?.kind
}

type Step = { value: Draft; a: number; b: number }
export type EditorHandle = {
  focus: () => void
  insert: (emoji: string, id?: string) => void
  // Puts something in place of the part before the caret that begins there.
  complete: (from: number, text: string, type?: Entity["type"]) => void
}
export function Editor({
  value,
  change,
  limit,
  disabled,
  send,
  ctrlEnter,
  escape,
  previous,
  handle,
  keys,
  moved,
  label = "Сообщение",
  touched,
  hint,
}: {
  value: Draft
  change: (d: Draft) => void
  limit: number
  disabled?: boolean
  send: () => void
  ctrlEnter: boolean
  escape?: () => void
  // Arrow up in an empty field edits the last own message.
  previous?: () => void
  handle: React.RefObject<EditorHandle | null>
  // Takes a key before the field does.
  keys?: React.RefObject<((e: React.KeyboardEvent) => boolean) | undefined>
  // Where the caret stands, -1 with a selection.
  moved?: (at: number) => void
  label?: string
  touched?: () => void
  // Seen in the empty field instead of the label.
  hint?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const [link, setLink] = useState<string>()
  const [menu, setMenu] = useState<Point>()
  const [[a, b], select] = useState([0, 0])
  // Native undo knows nothing about styles and is lost when React sets the value.
  const past = useRef<Step[]>([])
  const future = useRef<Step[]>([])
  const last = useRef({ value, time: 0 })
  function update(next: Draft, typing = false) {
    if (last.current.value !== value) {
      // The draft was sent or replaced from outside.
      past.current = []
      last.current.time = 0
    }
    const time = Date.now()
    if (!typing || a !== b || time - last.current.time > 800)
      past.current = [...past.current.slice(-199), { value, a, b }]
    future.current = []
    last.current = { value: next, time: typing ? time : 0 }
    change(next)
  }
  function travel(from: typeof past, to: typeof past) {
    if (disabled || last.current.value !== value) return
    const step = from.current.pop()
    if (!step) return
    to.current.push({ value, a, b })
    last.current = { value: step.value, time: 0 }
    change(step.value)
    focus(step.a, step.b)
  }
  // React's onSelect misses changes made without the keyboard or mouse.
  useEffect(() => {
    function sync() {
      const box = ref.current
      if (!box || document.activeElement !== box) return
      const { selectionStart: start, selectionEnd: end } = box
      select((old) => (old[0] === start && old[1] === end ? old : [start, end]))
    }
    document.addEventListener("selectionchange", sync)
    return () => document.removeEventListener("selectionchange", sync)
  }, [])
  // Restore the selection in the same commit, before the next key press.
  const restore = useRef<[number, number]>(undefined)
  useEffect(() => moved?.(a === b ? a : -1), [a, b])
  useLayoutEffect(() => {
    if (!restore.current) return
    // Emoji from the panel do not bring the keyboard of the phone back.
    if (!phone || !document.querySelector(".emoji-panel")) ref.current?.focus()
    ref.current?.setSelectionRange(...restore.current)
    restore.current = undefined
  })
  function focus(start: number, end: number) {
    restore.current = [start, end]
    select([start, end])
  }
  const range = () =>
    [ref.current!.selectionStart, ref.current!.selectionEnd] as const
  function apply(kind: string) {
    if (disabled) return
    const [start, end] = range()
    if (start === end) return
    if (kind === "TextUrl") {
      select([start, end])
      setLink(
        value.entities.find(
          (e) =>
            nameOf(e) === "TextUrl" &&
            covered(value, start, end, "TextUrl", e.type.url),
        )?.type.url ?? "https://",
      )
      return
    }
    update(toggle(value, start, end, kind))
    focus(start, end)
  }
  function replace(text: string) {
    const [start, end] = range()
    const next = value.text.slice(0, start) + text + value.text.slice(end)
    update(revise(value, next, start + text.length))
    focus(start + text.length, start + text.length)
  }
  handle.current = {
    focus: () => ref.current?.focus(),
    insert(emoji, id) {
      const [start, end] = range()
      if (!id) return replace(emoji)
      update(insertEmoji(value, start, end, emoji, id))
      focus(start + emoji.length, start + emoji.length)
    },
    complete(from, text, type) {
      const [, end] = range()
      const words = value.text.slice(0, from) + text + " "
      const next = revise(value, words + value.text.slice(end), words.length)
      if (type)
        next.entities = [
          ...next.entities,
          { offset: from, length: text.length, type },
        ]
      update(next)
      focus(words.length, words.length)
    },
  }
  function items(): Item[] {
    const [start, end] = range()
    const picked = value.text.slice(start, end)
    return [
      !!picked && {
        icon: "cut",
        label: "Вырезать",
        hint: "Ctrl+X",
        run: () =>
          void navigator.clipboard.writeText(picked).then(() => replace("")),
      },
      !!picked && {
        icon: "copy",
        label: "Копировать",
        hint: "Ctrl+C",
        run: () => void navigator.clipboard.writeText(picked),
      },
      {
        icon: "paste",
        label: "Вставить",
        hint: "Ctrl+V",
        run: () =>
          void navigator.clipboard
            .readText()
            .then((text) => text && replace(text.replace(/\r\n/g, "\n")))
            .catch(() => {}),
      },
      !picked &&
        !!value.text && {
          icon: "check",
          label: "Выделить всё",
          hint: "Ctrl+A",
          run: () => {
            ref.current?.focus()
            ref.current?.select()
          },
        },
      !!picked && "line",
      ...(picked
        ? tools.map((t) => ({
            icon: t.icon,
            label: t.label,
            hint: t.hint,
            on: covered(value, start, end, t.kind),
            run: () => apply(t.kind),
          }))
        : []),
    ]
  }
  return (
    <div className="editor">
      <div className="mirror" ref={mirror} aria-hidden dir="auto">
        {parts(value.text, value.entities, 0, value.text.length).map((p) => {
          const id = p.active.find((e) => nameOf(e) === "CustomEmoji")?.type
            .custom_emoji_id
          return (
            <span
              key={p.start}
              className={p.active.map((e) => "m-" + nameOf(e)).join(" ")}
            >
              {p.text}
              {id && (
                <i>
                  <CustomEmoji key={id} id={id} alt="" />
                </i>
              )}
            </span>
          )
        })}
        {"\u200b"}
      </div>
      {phone && a !== b && (
        <button
          type="button"
          className="styling"
          aria-label="Оформить выделенное"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setMenu({ x: box.left - 200, y: box.top })
          }}
        >
          Aa
        </button>
      )}
      <textarea
        ref={ref}
        rows={1}
        dir="auto"
        aria-label={label}
        placeholder={hint || label}
        readOnly={disabled}
        value={value.text}
        onFocus={touched}
        onScroll={(e) => {
          if (mirror.current)
            mirror.current.scrollTop = e.currentTarget.scrollTop
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!disabled) setMenu({ x: e.clientX, y: e.clientY })
        }}
        onChange={(e) =>
          update(revise(value, e.target.value, e.target.selectionEnd), true)
        }
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (keys?.current?.(e)) {
            e.preventDefault()
            e.stopPropagation()
            return
          }
          const control = (e.ctrlKey || e.metaKey) && !e.altKey
          const style = control ? shortcut(e) : undefined
          if (style) {
            e.preventDefault()
            apply(style)
          } else if (control && (e.code === "KeyZ" || e.code === "KeyY")) {
            e.preventDefault()
            if (e.code === "KeyY" || e.shiftKey) travel(future, past)
            else travel(past, future)
          } else if (e.key === "Enter" && (ctrlEnter ? control : !e.shiftKey)) {
            e.preventDefault()
            send()
          } else if (e.key === "Escape" && escape) {
            e.preventDefault()
            e.stopPropagation()
            escape()
          } else if (e.key === "ArrowUp" && !value.text && previous) {
            e.preventDefault()
            previous()
          }
        }}
      />
      {menu && (
        <Menu
          title="Действия с текстом"
          at={menu}
          items={items()}
          close={() => {
            setMenu(undefined)
            focus(...range())
          }}
        />
      )}
      {link !== undefined && (
        <Sheet
          title="Ссылка"
          busy={false}
          close={() => {
            setLink(undefined)
            focus(a, b)
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (!safeLink(link)) return
              update(toggle(value, a, b, "TextUrl", link))
              setLink(undefined)
              focus(a, b)
            }}
          >
            <input
              type="url"
              aria-label="Адрес"
              value={link}
              autoFocus
              onChange={(e) => setLink(e.target.value)}
            />
            <button className="primary" disabled={!safeLink(link)}>
              {covered(value, a, b, "TextUrl", link)
                ? "Убрать ссылку"
                : "Применить"}
            </button>
          </form>
        </Sheet>
      )}
    </div>
  )
}
