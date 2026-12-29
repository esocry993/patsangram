import { invoke } from "./ipc"
import type { Attachment } from "./Media"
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
  story?: { chat: number; id: number; erase?: boolean; views?: number }
}
// With a chat the window finds the other photos and videos of this chat itself.
export type Album = { shots: Shot[]; chat: number }

// The photo window is another page. The program hands the album over to it in memory: names,
// captions and small pictures must not stay on the disk, see viewer in desktop.rs.
declare global {
  interface Window {
    album?: Album
  }
}
// Until 0.9.0 it was kept here.
try {
  localStorage.removeItem("potsangram.gallery")
} catch {}
export function showGallery(shots: Shot[], index: number, chat = 0) {
  const from = Math.max(0, index - 499)
  const album: Album = { shots: shots.slice(from, from + 500), chat }
  return invoke("viewer", {
    key: shots[index].file.key,
    album,
    full: settings().viewerFull,
    secret: shots.some((s) => s.file.locked),
  })
}
export function gallery(): Album {
  const { shots, chat } = window.album ?? {}
  if (Array.isArray(shots)) return { shots, chat: Number(chat) || 0 }
  return { shots: [], chat: 0 }
}
