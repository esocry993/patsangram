import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { account } from "./ipc"
import {
  complete,
  countries,
  country,
  digits,
  find,
  finished,
  flag,
  group,
  here,
  missing,
  split,
  trimmed,
  whole,
  whose,
} from "./numbers"
import { Sheet } from "./Picker"

type Typed = { id: string; code: string; rest: string }
// "Другой номер" brings back what was typed. It is only in memory and only for this account.
const kept = new Map<number, Typed>()
// The last number that was sent from here. The same one is never sent again by itself.
const sent = new Map<number, string>()
// Whoever comes to this entrance after a logout does not see the number of the last one.
export const forget = (slot: number) => {
  kept.delete(slot)
  sent.delete(slot)
}
// How long a finished number stays on the screen before it goes: a moment to see the last
// digit, and longer where one more digit may follow.
const WAIT = { yes: 500, maybe: 3000 }
function fresh(place: string): Typed {
  const id = country(place)?.id ?? here(navigator.language)
  return { id, code: country(id)!.codes[0], rest: "" }
}

// The country, its code and the number: one card, and each part keeps the others right.
export function Phone({ name, place }: { name: string; place: string }) {
  const [typed, setTyped] = useState(() => kept.get(account()) ?? fresh(place))
  useEffect(() => {
    if (place && !kept.has(account())) setTyped(fresh(place))
  }, [place])
  const { id, code, rest } = typed
  const [listed, setListed] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  const second = useRef<HTMLInputElement>(null)
  // How many digits are before the caret: the spaces move while the number grows.
  const caret = useRef<number | null>(null)
  // Only what was typed or pasted goes on by itself, not what was there already.
  const [typing, setTyping] = useState(false)
  const value = "+" + code + rest
  useEffect(() => {
    const form = second.current!.form!
    const note = () => {
      sent.set(account(), value)
      setTyping(false)
    }
    form.addEventListener("submit", note)
    return () => form.removeEventListener("submit", note)
  }, [value])
  // A whole number needs no button. Every further key begins the wait again.
  useEffect(() => {
    const sure = finished(code, rest)
    if (!typing || listed || sure === "no" || sent.get(account()) === value)
      return
    const timer = setTimeout(
      () => second.current?.form?.requestSubmit(),
      WAIT[sure],
    )
    return () => clearTimeout(timer)
  }, [value, typing, listed])
  function change(code: string, long: string, picked?: string) {
    const rest = long.slice(0, 15)
    const next = { id: picked ?? whose(code, rest, id), code, rest }
    kept.set(account(), next)
    setTyped(next)
    setTyping(!picked)
  }
  const goOn = (before: number) => {
    caret.current = before
    second.current?.focus()
    // The caret is set after drawing, and there may be nothing new to draw.
    setTyped((t) => ({ ...t }))
  }
  function take(found: { code: string; rest: string }) {
    // Only a code: the number that is there already stays.
    change(found.code, found.rest || rest)
    goOn(found.rest.length)
  }
  function typeCode(text: string) {
    const all = digits(text)
    // Erasing goes digit by digit and never jumps to the number.
    if (all.length < code.length) return change(all, rest)
    const found = whole(text) ?? split(all)
    if (found?.rest) return take({ ...found, rest: found.rest + rest })
    change(all, rest)
    if (complete(all)) goOn(0)
  }
  function typeNumber(field: HTMLInputElement) {
    // A whole number may also come from the clipboard, a drop or a password manager.
    const found = field.value.includes("+") ? whole(field.value) : undefined
    if (found) return take(found)
    const before = digits(field.value.slice(0, field.selectionStart ?? 0))
    const all = digits(field.value)
    const next = trimmed(all, code, all.length - rest.length > 1)
    change(code, next)
    caret.current = Math.max(0, before.length - (all.length - next.length))
  }
  useLayoutEffect(() => {
    const field = second.current
    if (caret.current === null || !field) return
    let at = 0
    for (let left = caret.current; left > 0 && at < field.value.length; at++)
      if (field.value[at] !== " ") left--
    caret.current = null
    if (document.activeElement === field) field.setSelectionRange(at, at)
  })
  function paste(e: React.ClipboardEvent, inCode: boolean) {
    const text = e.clipboardData.getData("text")
    const found = whole(text) ?? (inCode ? split(digits(text)) : undefined)
    if (!found) return
    e.preventDefault()
    take(found)
  }
  function choose(id: string, found: string) {
    setListed(false)
    const next = country(id)!.codes.includes(code) ? code : found
    // The code of the Bahamas may be typed already, as +1 and 242.
    const all = code + rest
    const long = all.length > next.length && all.startsWith(next)
    change(next, long ? all.slice(next.length) : rest, id)
    // The window gives the focus back when it is gone.
    requestAnimationFrame(() => goOn(15))
  }
  const shown = country(id)
  const guess = countries.some((c) => c.codes.some((k) => k.startsWith(code)))
  return (
    <div className="phone">
      <button
        type="button"
        className="phone-land"
        aria-haspopup="dialog"
        aria-label={"Страна: " + (shown?.name ?? "не выбрана")}
        onClick={() => setListed(true)}
      >
        <Flag id={id} />
        <span key={id} className="phone-name">
          {shown?.name ?? (guess ? "Выберите страну" : "Неизвестный код")}
        </span>
        <Icon name="chevron" size={17} />
      </button>
      <div className="phone-line">
        <input
          ref={first}
          className="phone-code"
          aria-label="Код страны"
          inputMode="tel"
          autoComplete="off"
          autoFocus={!code}
          value={"+" + code}
          onChange={(e) => typeCode(e.target.value)}
          onPaste={(e) => paste(e, true)}
          onKeyDown={(e) => {
            const { selectionStart, selectionEnd, value } = e.currentTarget
            const end =
              selectionStart === value.length && selectionEnd === value.length
            if (e.key === " " || (e.key === "ArrowRight" && end)) {
              e.preventDefault()
              goOn(0)
            }
          }}
        />
        <label className="phone-rest">
          <span aria-hidden="true">
            <i>{group(rest, code)}</i>
            {missing(rest, code) || (!rest && "Номер телефона")}
          </span>
          <input
            ref={second}
            aria-label="Номер телефона"
            type="tel"
            autoComplete="off"
            autoFocus={!!code}
            required
            pattern="[\d ]{4,24}"
            title="Номер без кода страны"
            value={group(rest, code)}
            onChange={(e) => typeNumber(e.target)}
            onPaste={(e) => paste(e, false)}
            onKeyDown={(e) => {
              const field = e.currentTarget
              const at = field.selectionStart ?? 0
              if (at !== field.selectionEnd) return
              if (e.key === "Backspace" && field.value[at - 1] === " ")
                return field.setSelectionRange(at - 1, at - 1)
              if (e.key === "Delete" && field.value[at] === " ")
                return field.setSelectionRange(at + 1, at + 1)
              if (at || (e.key !== "ArrowLeft" && e.key !== "Backspace")) return
              e.preventDefault()
              first.current?.focus()
              // An empty number: one more press goes on erasing in the code.
              if (e.key === "Backspace" && !rest) change(code.slice(0, -1), "")
            }}
          />
        </label>
      </div>
      <input type="hidden" name={name} value={value} />
      {listed && (
        <Lands id={id} choose={choose} close={() => setListed(false)} />
      )}
    </div>
  )
}

// The new flag rolls in from below while the old one leaves upwards.
function Flag({ id }: { id: string }) {
  const [turn, setTurn] = useState({
    now: id,
    old: null as string | null,
    n: 0,
  })
  if (turn.now !== id) setTurn({ now: id, old: turn.now, n: turn.n + 1 })
  return (
    <span className="phone-flag" aria-hidden="true">
      {turn.old !== null && (
        <i key={turn.n - 1} className="gone">
          {flag(turn.old)}
        </i>
      )}
      <i key={turn.n} className={turn.old === null ? "" : "come"}>
        {flag(turn.now)}
      </i>
    </span>
  )
}

const shownCode = (code: string) =>
  "+" + (/^1\d{3}$/.test(code) ? "1 " + code.slice(1) : code)
function Lands({
  id,
  choose,
  close,
}: {
  id: string
  choose: (id: string, code: string) => void
  close: () => void
}) {
  const [query, setQuery] = useState("")
  const shown = find(query)
  // A country with several codes shows the one that was looked for.
  const wanted = digits(query)
  const codeOf = (c: (typeof shown)[number]) =>
    (wanted && c.codes.find((k) => k.startsWith(wanted))) || c.codes[0]
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      shown.findIndex((c) => c.id === id),
    ),
  )
  const list = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const search = useRef<HTMLInputElement>(null)
  // The window opens first and would give the focus to its close button.
  useEffect(() => search.current?.focus(), [])
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({
      block: moved.current ? "nearest" : "center",
    })
    moved.current = true
  }, [at, query])
  return (
    <Sheet title="Страна" busy={false} close={close} kind="light card">
      <input
        ref={search}
        type="search"
        placeholder="Название или код"
        aria-label="Поиск страны"
        role="combobox"
        aria-expanded="true"
        aria-controls="lands"
        aria-activedescendant={shown[at] && "land-" + shown[at].id}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[
            e.key
          ]
          if (step) {
            e.preventDefault()
            setAt(Math.max(0, Math.min(shown.length - 1, at + step)))
          } else if (e.key === "Enter" && shown[at]) {
            e.preventDefault()
            choose(shown[at].id, codeOf(shown[at]))
          }
        }}
      />
      <div className="people lands" id="lands" role="listbox" ref={list}>
        {shown.map((c, i) => (
          <button
            key={c.id}
            id={"land-" + c.id}
            role="option"
            tabIndex={-1}
            aria-selected={i === at}
            onMouseMove={() => i !== at && setAt(i)}
            onClick={() => choose(c.id, codeOf(c))}
          >
            <i className="phone-flag" aria-hidden="true">
              {flag(c.id)}
            </i>
            <span>{c.name}</span>
            {c.id === id && <Icon name="check" size={17} />}
            <em>{shownCode(codeOf(c))}</em>
          </button>
        ))}
        {!shown.length && <p>Такой страны нет.</p>}
      </div>
    </Sheet>
  )
}
