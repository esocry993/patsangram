import { invoke, onLeave } from "./ipc"
import type { Attachment } from "./Media"
import { phone } from "./phone"
import { settings } from "./settings"

export type Shot = {
  file: Attachment
  title: string
  date: number
  // The message, when it is one. Without it these are photos of a profile.
  id?: number
  caption?: string | null
  // A small picture, for the line of all photos of a person.
  thumb?: string | null
  // Telegram counts who has seen a story.
  story?: { chat: number; id: number }
}
// With a chat the window finds the other photos and videos of this chat itself.
export type Album = { shots: Shot[]; chat: number }

// The photo window is another page, it reads this when it opens.
const key = "rustgram.gallery"
export function showGallery(shots: Shot[], index: number, chat = 0) {
  try {
    const from = Math.max(0, index - 499)
    const album: Album = { shots: shots.slice(from, from + 500), chat }
    localStorage.setItem(key, JSON.stringify(album))
  } catch (error) {
    return Promise.reject(error)
  }
  const file = shots[index].file.key
  // On the phone the photo lies over the chat, see Messenger.tsx.
  if (phone) {
    window.dispatchEvent(new CustomEvent("look", { detail: file }))
    return Promise.resolve()
  }
  return invoke("viewer", {
    key: file,
    full: settings().viewerFull,
    secret: shots.some((s) => s.file.locked),
  })
}
export function gallery(): Album {
  try {
    const { shots, chat } = JSON.parse(localStorage.getItem(key) ?? "{}")
    if (Array.isArray(shots)) return { shots, chat: Number(chat) || 0 }
  } catch {}
  return { shots: [], chat: 0 }
}

onLeave(() => localStorage.removeItem(key))
