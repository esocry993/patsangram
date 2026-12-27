import { useSyncExternalStore } from "react"

// Everything here stays on this computer. Telegram never receives it.
export type Settings = {
  theme: "telegram" | "violet" | "black" | "light"
  accent: string
  wallpaper: string
  pattern: boolean
  blur: number
  dim: number
  font: number
  radius: number
  tail: boolean
  // The head of a chat, the message line and the menus let the background through.
  glass: boolean
  wide: boolean
  square: boolean
  side: number
  seconds: boolean
  ids: boolean
  ctrlEnter: boolean
  reactions: boolean
  // What a double click on a message does, and which reaction it puts.
  double: "reply" | "react"
  quick: string
  quickCustom: string
  editedMark: string
  dimDeleted: boolean
  confirmSticker: boolean
  confirmVoice: boolean
  animations: boolean
  // Photos open over the whole screen, as the last one was left.
  viewerFull: boolean
  // What the notifications tell, and whether they are heard.
  alertShow: "all" | "name" | "none"
  alertSound: boolean
  // The name of the own sound. Empty means the usual one.
  alertTune: string
  // How loud videos are, from 0 to 1.
  volume: number
  recent: string[]
  recentCustom: string[]
  // Backgrounds that were set for one chat in Telegram.
  chatWalls: boolean
  // The record button makes a round video instead of a voice message.
  round: boolean
  // Which design the record was made with.
  look: number
}
export const defaults: Settings = {
  theme: "telegram",
  accent: "",
  wallpaper: "auto",
  pattern: true,
  blur: 0,
  dim: 0,
  font: 15,
  radius: 16,
  tail: true,
  glass: true,
  wide: false,
  square: false,
  side: 340,
  seconds: false,
  ids: true,
  ctrlEnter: false,
  reactions: true,
  double: "reply",
  quick: "❤️",
  quickCustom: "",
  editedMark: "изменено",
  dimDeleted: true,
  confirmSticker: false,
  confirmVoice: false,
  animations: true,
  viewerFull: false,
  alertShow: "all",
  alertSound: true,
  alertTune: "",
  volume: 1,
  recent: [],
  recentCustom: [],
  chatWalls: true,
  round: false,
  look: 2,
}
const key = "rustgram.settings"
// A damaged or older record must not break the start: unknown and mistyped fields are dropped.
export function restore(raw: string | null): Settings {
  const result: Record<string, unknown> = { ...defaults }
  try {
    const saved = JSON.parse(raw ?? "{}")
    for (const [name, value] of Object.entries(defaults)) {
      const next = saved?.[name]
      const same = Array.isArray(value)
        ? Array.isArray(next) && next.every((x) => typeof x === "string")
        : typeof next === typeof value
      if (same) result[name] = next
    }
    // The wallpaper of the older design was nobody's choice.
    if (saved && saved.look !== defaults.look) {
      if (saved.wallpaper === "night") {
        result.wallpaper = defaults.wallpaper
        if (saved.dim === 20) result.dim = defaults.dim
      }
      result.look = defaults.look
    }
  } catch {}
  return result as Settings
}
function read() {
  try {
    return restore(localStorage.getItem(key))
  } catch {
    return { ...defaults }
  }
}
let current: Settings = typeof localStorage === "undefined" ? defaults : read()
const listeners = new Set<() => void>()
export const settings = () => current

export function change(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(key, JSON.stringify(current))
  } catch {}
  apply()
  listeners.forEach((f) => f())
}
export function watch(f: () => void) {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const useSettings = () => useSyncExternalStore(watch, settings)

const DYED = [
  "--accent",
  "--button",
  "--count",
  "--play",
  "--chosen",
  "--out",
  "--out-dim",
]
export function apply() {
  const root = document.documentElement
  const s = current
  root.dataset.theme = s.theme
  root.toggleAttribute("data-tail", s.tail)
  root.toggleAttribute("data-square", s.square)
  root.toggleAttribute("data-glass", s.glass)
  root.toggleAttribute("data-wide", s.wide)
  root.toggleAttribute("data-still", !s.animations)
  root.style.setProperty("--font", s.font + "px")
  root.style.setProperty("--radius", s.radius + "px")
  if (s.accent) {
    root.style.setProperty("--accent", s.accent)
    // What has white words on it has the same colour, only deeper.
    const deep = (part: number) =>
      `color-mix(in srgb, ${s.accent} ${part}%, #10142a)`
    root.style.setProperty("--button", deep(80))
    root.style.setProperty("--count", deep(88))
    root.style.setProperty("--play", deep(90))
    // Own messages and the open chat go along, except on black, which stays black.
    const dark = s.theme === "telegram" || s.theme === "violet"
    for (const name of ["--chosen", "--out"])
      if (dark) root.style.setProperty(name, deep(62))
      else root.style.removeProperty(name)
    if (s.theme === "light") root.style.setProperty("--chosen", deep(84))
    if (dark)
      root.style.setProperty(
        "--out-dim",
        `color-mix(in srgb, ${s.accent} 28%, #fff)`,
      )
    else root.style.removeProperty("--out-dim")
  } else for (const name of DYED) root.style.removeProperty(name)
}
export function start() {
  apply()
  // The photo window shares the settings with the main one.
  window.addEventListener("storage", (e) => {
    if (e.key !== key) return
    current = read()
    apply()
    listeners.forEach((f) => f())
  })
}

// Stacks of combining marks that spill over the neighbouring lines.
export const clean = (text: string) =>
  /\p{Mn}{4}/u.test(text) ? text.replace(/(\p{Mn}{2})\p{Mn}+/gu, "$1") : text
