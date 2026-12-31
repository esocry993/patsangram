import { useState } from "react"
import { readClock } from "./when"

// The fields of the system write in the language of Windows. Here the words are those of the
// program: the day stands over its field, only the calendar itself is that of the system.
export function DayField({
  value,
  min,
  change,
}: {
  // 2026-12-31
  value: string
  min?: string
  change: (value: string) => void
}) {
  const date = new Date(value + "T12:00")
  return (
    <span className="day-field">
      <span aria-hidden>
        {isNaN(+date)
          ? "Выбрать день"
          : date.toLocaleDateString("ru", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
      </span>
      <input
        type="date"
        aria-label="День"
        value={value}
        min={min}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker()
          } catch {
            // It is open already.
          }
        }}
        onChange={(e) => change(e.target.value)}
      />
    </span>
  )
}

const pad = (n: number) => String(n).padStart(2, "0")
export function ClockField({
  value,
  label = "Время",
  change,
}: {
  // 19:03
  value: string
  label?: string
  change: (value: string) => void
}) {
  // What is being typed, the time itself changes as soon as it can be read.
  const [draft, setDraft] = useState<string>()
  return (
    <input
      className="clock-field"
      inputMode="numeric"
      autoComplete="off"
      maxLength={5}
      aria-label={label}
      value={draft ?? value}
      onFocus={(e) => {
        const field = e.currentTarget
        requestAnimationFrame(() => field.select())
      }}
      onChange={(e) => {
        setDraft(e.target.value)
        const next = readClock(e.target.value)
        if (next) change(next)
      }}
      onBlur={() => setDraft(undefined)}
      onKeyDown={(e) => {
        const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0
        if (!step || !readClock(value)) return
        e.preventDefault()
        // Hours with the caret before the colon, minutes after it.
        const field = e.currentTarget
        const caret = field.selectionStart ?? 0
        const [h, m] = value.split(":").map(Number)
        const next =
          caret < 3
            ? pad((h + step + 24) % 24) + ":" + pad(m)
            : pad(h) + ":" + pad((m + step + 60) % 60)
        setDraft(undefined)
        change(next)
        requestAnimationFrame(() =>
          caret < 3 ? field.setSelectionRange(0, 2) : field.setSelectionRange(3, 5),
        )
      }}
    />
  )
}
