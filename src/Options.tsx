import type { ReactNode } from "react"

// Rows on one plate, with a name above it.
export const Group = ({
  title,
  children,
}: {
  title?: string
  children: ReactNode
}) => (
  <>
    {title && <h4>{title}</h4>}
    <div className="part">{children}</div>
  </>
)
export function Switch({
  label,
  note,
  on,
  set,
  disabled,
}: {
  label: string
  note?: string
  on: boolean
  set: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="option">
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={disabled}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  )
}
export function Slider({
  label,
  value,
  min,
  max,
  unit,
  set,
  home,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  unit: string
  set: (n: number) => void
  // Where it stood at first: a mark on the line that holds the handle a little.
  home?: number
  disabled?: boolean
}) {
  const part = (n: number) => ((n - min) / (max - min)) * 100 + "%"
  return (
    <label className="option slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        data-home={home !== undefined || undefined}
        style={
          {
            "--at": part(value),
            "--spot":
              home !== undefined ? (home - min) / (max - min) : undefined,
          } as React.CSSProperties
        }
        // The keys go through every number, only the mouse is held by the mark.
        onPointerDown={(e) => (e.currentTarget.dataset.held = "")}
        onPointerUp={(e) => delete e.currentTarget.dataset.held}
        onKeyDown={(e) => delete e.currentTarget.dataset.held}
        onChange={(e) => {
          const next = Number(e.target.value)
          const near =
            "held" in e.target.dataset &&
            home !== undefined &&
            Math.abs(next - home) < 2
          set(near ? home : next)
        }}
      />
      <output>
        {value}
        {unit}
      </output>
    </label>
  )
}
export function Text({
  label,
  value,
  set,
}: {
  label: string
  value: string
  set: (s: string) => void
}) {
  return (
    <label className="option">
      <span>{label}</span>
      <input
        maxLength={16}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
