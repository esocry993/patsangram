import { useSyncExternalStore } from "react"
// With the ending, so that the tests can load this without a build.
import { account, onLeave } from "./ipc.ts"

// Everything here stays on this computer. Telegram never receives it.
export type Settings = {
  // The dark theme that the switch in the menu comes back to.
  night: Settings["theme"]
  theme: "telegram" | "violet" | "black" | "light"
  accent: string
  // Colours of single things. Empty is the usual one, "accent" goes with the theme.
  onlineHue: string
  countHue: string
  outHue: string
  inHue: string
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
  // The photo of a channel on the left of its posts.
  channelFace: boolean
  // A round video grows while it is watched.
  roundLarge: boolean
  // A message of a single emoji is shown large and moves.
  emojiLarge: boolean
  // Messages in another language: whether a translation of the chat is offered, into which
  // language (empty is that of the program), and the languages that need none.
  offerTranslation: boolean
  translateTo: string
  understood: string[]
  // Chats that are read translated, and those where it is not offered.
  translated: string[]
  untranslated: string[]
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
  onlineHue: "",
  countHue: "",
  outHue: "",
  inHue: "",
  wallpaper: "auto",
  pattern: true,
  blur: 0,
  dim: 0,
  font: 13,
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
  channelFace: true,
  roundLarge: true,
  emojiLarge: true,
  offerTranslation: true,
  translateTo: "",
  understood: [],
  translated: [],
  untranslated: [],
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
  look: 5,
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
  understood: [],
  translated: [],
  untranslated: [],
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
      if (!(saved.look >= 4) && Number(saved.solid) > 90)
        result.solid = defaults.solid
      // The words were larger than those of the interface around them.
      if (!(saved.look >= 5) && saved.font === 15) result.font = defaults.font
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
  const dyed = !!patch.theme && patch.theme !== current.theme
  current = { ...current, ...patch }
  try {
    localStorage.setItem(key, JSON.stringify(current))
  } catch {}
  const show = () => {
    apply()
    listeners.forEach((f) => f())
  }
  const root = document.documentElement
  if (
    !dyed ||
    document.hidden ||
    root.hasAttribute("data-still") ||
    !document.startViewTransition
  )
    return show()
  // Another theme is all other colours at once: one picture flows into the other.
  root.dataset.dyed = ""
  const turn = document.startViewTransition(show)
  turn.ready.catch(() => {})
  turn.finished.catch(() => {}).finally(() => delete root.dataset.dyed)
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
  "--in",
  "--online",
  "--unread",
]
// The words lie on it: dark ones in the light theme, white ones in the others. It goes only as
// far from the chosen colour as they need.
export function ground(hue: string, theme: string, need: number) {
  const own = rgb(hue)
  const [ink, to] = theme === "light" ? [[13, 17, 22], WHITE] : [WHITE, DEEP]
  let part = 100
  while (part > 0 && contrast(ink, blend(own, to, part)) < need) part -= 2
  return blend(own, to, part).map(Math.round)
}
const mixed = (hue: string, part: number, to: string) =>
  `color-mix(in srgb, ${hue} ${part}%, ${to})`
function dyes(s: Settings): Record<string, string> {
  const dye: Record<string, string> = {}
  const light = s.theme === "light"
  if (s.accent) {
    dye["--accent"] = legible(s.accent, s.theme)
    // What has white words on it has the same colour, only deeper.
    const deep = (part: number, need: number) =>
      mixed(s.accent, depth(s.accent, part, need), "#10142a")
    dye["--button"] = deep(80, 3.6)
    dye["--count"] = dye["--unread"] = deep(88, 3)
    dye["--play"] = deep(90, 3)
    // Own messages and the open chat go along, except on black, which stays black.
    if (light) dye["--chosen"] = deep(84, 3.2)
    else if (s.theme !== "black") {
      dye["--chosen"] = dye["--out"] = deep(62, 4.5)
      dye["--out-dim"] = mixed(s.accent, 28, "#fff")
    }
  }
  const hue = (c: string) => /^#[0-9a-f]{6}$/i.test(c)
  if (hue(s.onlineHue)) dye["--online"] = s.onlineHue
  else if (s.onlineHue === "accent") dye["--online"] = "var(--accent)"
  if (hue(s.countHue))
    dye["--unread"] = mixed(s.countHue, depth(s.countHue, 100, 2.6), "#10142a")
  if (hue(s.outHue)) {
    dye["--out"] =
      `rgb(${ground(s.outHue, s.theme, light ? 13 : 4.5).join(" ")})`
    dye["--out-dim"] = light
      ? mixed(s.outHue, depth(s.outHue, 92, 3.6), "#10142a")
      : mixed(s.outHue, 28, "#fff")
  }
  // The times on it are grey, so it stays quieter.
  if (hue(s.inHue))
    dye["--in"] =
      `rgb(${ground(s.inHue, s.theme, light ? 14.5 : 10).join(" ")})`
  return dye
}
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
  const dye = dyes(s)
  for (const name of DYED)
    if (dye[name]) root.style.setProperty(name, dye[name])
    else root.style.removeProperty(name)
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
