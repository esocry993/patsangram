import { useSyncExternalStore } from "react"
// With the ending, so that the tests can load this without a build.
import { account, onLeave } from "./ipc.ts"

// Everything here stays on this computer. Telegram never receives it.
export type Settings = {
  // The dark theme that the switch in the menu comes back to.
  night: Settings["theme"]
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
  // The same for the list of chats, by a switch of its own.
  glassSide: boolean
  // How much of the glass is its own colour, in percent. 100 lets nothing through.
  solid: number
  indicator: "number" | "dot" | "off"
  wide: boolean
  square: boolean
  side: number
  // Only the pictures of the chats are left of their list.
  slim: boolean
  seconds: boolean
  ids: boolean
  ctrlEnter: boolean
  reactions: boolean
  // What a double click on a message does.
  double: "reply" | "react"
  // The quick reaction of the account is the first above the menu of a message.
  quickOn: boolean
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
  // How loud videos, the music, and voices with round videos are, from 0 to 1.
  volume: number
  music: number
  voice: number
  recent: string[]
  recentCustom: string[]
  // How many times each emoji was used, see often.ts.
  used: Record<string, number>
  // Backgrounds that were set for one chat in Telegram.
  chatWalls: boolean
  // The record button makes a round video instead of a voice message.
  round: boolean
  // Which design the record was made with.
  look: number
  // Whose habits these are.
  owner: number
}
// Below this even a dimmed picture troubles the words over it.
export const CLEAREST = 40
export const defaults: Settings = {
  night: "telegram",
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
  glassSide: true,
  solid: 76,
  indicator: "number",
  wide: false,
  square: false,
  side: 340,
  slim: false,
  seconds: false,
  ids: true,
  ctrlEnter: false,
  reactions: true,
  double: "reply",
  quickOn: true,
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
  music: 1,
  voice: 1,
  recent: [],
  recentCustom: [],
  used: {},
  chatWalls: true,
  round: false,
  look: 4,
  owner: 0,
}
// Every account looks and behaves in its own way.
const named = (slot: number) => "potsangram.settings" + (slot ? "." + slot : "")
let key = named(account())
// The look can be passed on to another person, the habits cannot.
const bare = (s: Settings): Settings => ({
  ...s,
  recent: [],
  recentCustom: [],
  used: {},
  owner: 0,
})
const counts = (x: unknown) =>
  !!x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  Object.values(x).every((n) => Number.isSafeInteger(n) && n > 0)
// A damaged or older record must not break the start: unknown and mistyped fields are dropped.
export function restore(raw: string | null): Settings {
  const result: Record<string, unknown> = { ...defaults }
  try {
    const saved = JSON.parse(raw ?? "{}")
    for (const [name, value] of Object.entries(defaults)) {
      const next = saved?.[name]
      const same = Array.isArray(value)
        ? Array.isArray(next) && next.every((x) => typeof x === "string")
        : typeof value === "object"
          ? counts(next)
          : typeof next === typeof value
      if (same) result[name] = next
    }
    // The wallpaper of the older design was nobody's choice.
    if (saved && saved.look !== defaults.look) {
      if (saved.wallpaper === "night" && !(saved.look >= 2)) {
        result.wallpaper = defaults.wallpaper
        if (saved.dim === 20) result.dim = defaults.dim
      }
      // Glass is there for everybody now, the list of chats was left out only at first.
      if (!(saved.look >= 3)) result.glassSide = defaults.glassSide
      // Since then it is one glass everywhere. Who had almost closed it sees it once as it is meant.
      if (Number(saved.solid) > 90) result.solid = defaults.solid
      result.look = defaults.look
    }
  } catch {}
  if (!["number", "dot", "off"].includes(String(result.indicator)))
    result.indicator = defaults.indicator
  result.solid = Math.min(100, Math.max(CLEAREST, Number(result.solid)))
  return result as Settings
}
function read(look?: Settings) {
  try {
    const raw = localStorage.getItem(key)
    // A new account begins with the look of the one it was added from.
    if (raw === null && account())
      return bare(look ?? restore(localStorage.getItem(named(0))))
    return restore(raw)
  } catch {
    return { ...defaults }
  }
}
const DARK = ["telegram", "violet", "black"] as const
// The switch of the menu, as in Telegram: the light theme, or the dark one that was there last.
export const nightly = (on: boolean) =>
  change(
    on
      ? { theme: DARK.find((t) => t === current.night) ?? "telegram" }
      : { theme: "light", night: current.theme },
  )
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
onLeave(() => {
  const look = current
  key = named(account())
  current = read(look)
  change({})
})
// Another person has entered where somebody was before.
export function own(id: number) {
  if (!id || current.owner === id) return
  change({ ...(current.owner ? bare(current) : {}), owner: id })
}
// What is left of the accounts that are gone.
export function prune(slots: number[]) {
  try {
    for (const name of Object.keys(localStorage)) {
      const slot = /^potsangram\.settings\.(\d+)$/.exec(name)?.[1]
      if (slot && !slots.includes(Number(slot))) localStorage.removeItem(name)
    }
  } catch {}
}
// For the notifications, they come from any account.
export function settingsOf(slot: number) {
  try {
    return restore(localStorage.getItem(named(slot)))
  } catch {
    return current
  }
}
export function watch(f: () => void) {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const useSettings = () => useSyncExternalStore(watch, settings)

// The accent is anybody's choice, even yellow or nearly black. It is moved only as far as its
// words need to be read, and one that is already fine stays exactly as it was chosen.
type Rgb = number[]
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0)
const light = (c: Rgb) =>
  c
    .map((x) =>
      x / 255 <= 0.03928 ? x / 3294.6 : ((x / 255 + 0.055) / 1.055) ** 2.4,
    )
    .reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0)
export const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}
const blend = (a: Rgb, b: Rgb, part: number) =>
  a.map((x, i) => (x * part + b[i] * (100 - part)) / 100)
const WHITE = [255, 255, 255]
const DEEP = [16, 20, 42]
// How much of the accent is left when white words on it are read.
export function depth(accent: string, part: number, need: number) {
  const own = rgb(accent)
  while (part > 0 && contrast(WHITE, blend(own, DEEP, part)) < need) part -= 2
  return Math.max(0, part)
}
const GROUND: Record<string, string> = {
  telegram: "#1e2833",
  violet: "#232134",
  black: "#1a1a1d",
  light: "#ffffff",
}
// The same for the accent as the colour of words on a window.
export function legible(accent: string, theme: string) {
  const own = rgb(accent)
  const ground = rgb(GROUND[theme] ?? GROUND.telegram)
  const [to, need] = theme === "light" ? [DEEP, 3.6] : [WHITE, 4.5]
  let part = 100
  while (part > 0 && contrast(ground, blend(own, to, part)) < need) part -= 2
  return part === 100
    ? accent
    : `rgb(${blend(own, to, part).map(Math.round).join(" ")})`
}

const DYED = [
  "--accent",
  "--button",
  "--count",
  "--play",
  "--chosen",
  "--out",
  "--out-dim",
]
// Windows is asked for less movement as well.
const less = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
export function apply() {
  const root = document.documentElement
  const s = current
  root.dataset.theme = s.theme
  root.toggleAttribute("data-tail", s.tail)
  root.toggleAttribute("data-square", s.square)
  root.toggleAttribute("data-glass", s.glass)
  root.toggleAttribute("data-glass-side", s.glassSide)
  root.toggleAttribute("data-wide", s.wide)
  root.toggleAttribute("data-still", !s.animations || !!less?.matches)
  root.style.setProperty("--solid", String(s.solid))
  root.style.setProperty("--font", s.font + "px")
  root.style.setProperty("--radius", s.radius + "px")
  if (s.accent) {
    root.style.setProperty("--accent", legible(s.accent, s.theme))
    // What has white words on it has the same colour, only deeper.
    const deep = (part: number, need: number) =>
      `color-mix(in srgb, ${s.accent} ${depth(s.accent, part, need)}%, #10142a)`
    root.style.setProperty("--button", deep(80, 3.6))
    root.style.setProperty("--count", deep(88, 3))
    root.style.setProperty("--play", deep(90, 3))
    // Own messages and the open chat go along, except on black, which stays black.
    const dark = s.theme === "telegram" || s.theme === "violet"
    for (const name of ["--chosen", "--out"])
      if (dark) root.style.setProperty(name, deep(62, 4.5))
      else root.style.removeProperty(name)
    if (s.theme === "light") root.style.setProperty("--chosen", deep(84, 3.2))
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
  less?.addEventListener("change", apply)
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
