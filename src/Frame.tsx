import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { SIGN } from "./brand"

const lights = [
  ["hide", "Свернуть", "M3.200 6h5.600"],
  ["size", "Развернуть", "M6 3.200v5.600M3.200 6h5.600"],
  ["close", "Закрыть", "m4 4 4 4M8 4 4 8"],
]
const act = (act: string) => void invoke("frame", { act }).catch(() => {})

// The bar of the window in the colours of the program, with the three lights of macOS.
// An open dialog takes every press, even beside itself. So the bar listens to the whole
// page and looks only at where the pointer is.
export function Frame() {
  const bar = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  const [away, setAway] = useState(!document.hasFocus())
  // Over the whole screen the middle light makes it smaller again, and says so.
  const [whole, setWhole] = useState(false)
  useEffect(() => {
    let timer = 0
    const look = () =>
      void invoke<boolean>("whole").then(
        (on) => setWhole(!!on),
        () => {},
      )
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(look, 120)
    }
    look()
    window.addEventListener("resize", later)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("resize", later)
    }
  }, [])
  useEffect(() => {
    let pressed = ""
    const inside = (e: MouseEvent) => e.clientY < bar.current!.offsetHeight
    const light = (e: MouseEvent) =>
      [...bar.current!.querySelectorAll("button")].find((b) => {
        const { left, right } = b.getBoundingClientRect()
        return e.clientX >= left - 4 && e.clientX < right + 4
      })?.name ?? ""
    const mine = (e: MouseEvent) => {
      if (!inside(e)) return false
      // A refused pointerdown would take the mousedown after it away.
      if (!e.type.startsWith("pointer")) e.preventDefault()
      e.stopImmediatePropagation()
      return true
    }
    const all: [string, (e: MouseEvent) => void][] = [
      ["pointerdown", mine],
      ["pointerup", mine],
      ["contextmenu", mine],
      ["dblclick", mine],
      // From the keyboard it comes without a place.
      ["click", (e) => void (e.detail && mine(e))],
      [
        "mousedown",
        (e) => {
          pressed = ""
          if (!mine(e) || e.button) return
          pressed = light(e)
          if (!pressed) act(e.detail === 2 ? "size" : "drag")
        },
      ],
      [
        "mouseup",
        (e) => {
          const was = pressed
          pressed = ""
          if (mine(e) && was && was === light(e)) act(was)
        },
      ],
      ["pointermove", (e) => setOver(inside(e) && !!light(e))],
    ]
    const out = () => setOver(false)
    const focus = () => setAway(false)
    const blur = () => setAway(true)
    for (const [name, run] of all)
      window.addEventListener(name, run as EventListener, true)
    document.documentElement.addEventListener("pointerleave", out)
    window.addEventListener("focus", focus)
    window.addEventListener("blur", blur)
    return () => {
      for (const [name, run] of all)
        window.removeEventListener(name, run as EventListener, true)
      document.documentElement.removeEventListener("pointerleave", out)
      window.removeEventListener("focus", focus)
      window.removeEventListener("blur", blur)
    }
  }, [])
  return (
    <div
      ref={bar}
      className="frame"
      data-over={over || undefined}
      data-away={away || undefined}
    >
      <span>
        {lights.map(([name, label, d]) => (
          <button
            key={name}
            name={name}
            title={name === "size" && whole ? "Свернуть в окно" : label}
            aria-label={
              name === "size" && whole ? "Свернуть в окно" : label + " окно"
            }
            tabIndex={-1}
            onClick={() => act(name)}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
              <path d={d} />
            </svg>
          </button>
        ))}
      </span>
      <b>{SIGN}</b>
    </div>
  )
}
