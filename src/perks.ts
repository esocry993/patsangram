import { useSyncExternalStore } from "react"
import type { Emote } from "./inbox"
import { onLeave } from "./ipc"

// What the subscription of this account allows, see perks.rs. Nothing here offers to buy it.
export type Perks = {
  premium: boolean
  // The longest voice, in seconds, that can be turned into words now.
  speech: number
  // How long the words under a photo may be.
  caption: number
  // The same for a story.
  tale: number
  // Who may write first can be chosen.
  door: boolean
  // For how many stars at most a stranger may write, 0 when that is not allowed.
  toll: number
  // New chats of strangers can go to the archive by themselves.
  hush: boolean
  // The tones in which the AI can put a text.
  styles: { name: string; title: string; custom: string | null }[]
  // Effects of a message, by their numbers.
  effects: string[]
  // Stories are looked at unseen: until when, and since when it can be done again.
  stealth: [number, number]
  // Marks in the saved messages.
  tags: (Emote & { label: string; count: number })[]
  // The place of all chats among the folders.
  home: number
  // The names of folders are shown beside the chats.
  labels: boolean
}
const none: Perks = {
  premium: false,
  speech: 0,
  caption: 1024,
  tale: 200,
  door: false,
  toll: 0,
  hush: false,
  styles: [],
  effects: [],
  stealth: [0, 0],
  tags: [],
  home: 0,
  labels: false,
}
let now = none
let seal = JSON.stringify(none)
const listeners = new Set<() => void>()
export const perks = () => now
export function tellPerks(next?: Perks) {
  const text = JSON.stringify(next ?? none)
  if (text === seal) return
  seal = text
  now = next ?? none
  listeners.forEach((f) => f())
}
// Another account has its own.
onLeave(() => tellPerks())
export const watchPerks = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const usePerks = () => useSyncExternalStore(watchPerks, perks)
