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
}: {
  label: string
  value: number
  min: number
  max: number
  unit: string
  set: (n: number) => void
}) {
  return (
    <label className="option slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        style={
          {
            "--at": ((value - min) / (max - min)) * 100 + "%",
          } as React.CSSProperties
        }
        onChange={(e) => set(Number(e.target.value))}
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
