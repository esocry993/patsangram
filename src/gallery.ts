import { invoke } from "./ipc"
import type { Attachment } from "./Media"

export type Shot = {
  file: Attachment
  title: string
  date: number
  // The message, when it is one. Without it these are photos of a profile.
  id?: number
  caption?: string | null
  // A small picture, for the line of all photos of a person.
  thumb?: string | null
  // The photo of a person as it is seen now, until the whole one comes.
  face?: string
  // Telegram counts who has seen a story.
  story?: { chat: number; id: number; erase?: boolean; views?: number }
}
// With a chat the window finds the other photos and videos of this chat itself.
// With a person it opens with the face alone, and asks for all photos when it is on the screen.
export type Album = { shots: Shot[]; chat: number; person?: number }

// The photo window is another page. The program hands the album over to it in memory: names,
// captions and small pictures must not stay on the disk, see viewer in desktop.rs.
declare global {
  interface Window {
    album?: Album
    // Which opening of the window it is, see close_viewer.
    turn?: number
    // Whether the window covers the screen, the program knows it better.
    full?: boolean
  }
}
// Until 0.9.0 it was kept here.
try {
  localStorage.removeItem("potsangram.gallery")
} catch {}
// Photos open over the whole screen until somebody makes the window smaller, and then that is
// kept. One choice for the program, not one for every account.
const SIZE = "potsangram.viewer"
export function wholeScreen() {
  try {
    return localStorage.getItem(SIZE) !== "small"
  } catch {
    return true
  }
}
export function keepSize(full: boolean) {
  try {
    localStorage.setItem(SIZE, full ? "full" : "small")
  } catch {}
}
export function showGallery(shots: Shot[], index: number, chat = 0) {
  const from = Math.max(0, index - 499)
  const album: Album = { shots: shots.slice(from, from + 500), chat }
  return invoke("viewer", {
    key: shots[index].file.key,
    album,
    full: wholeScreen(),
    secret: shots.some((s) => s.file.locked),
  })
}
// The window comes at once, whatever the network does. The number is made up here: the file
// itself is known only together with the list of photos.
export function showFace(person: number, title: string, face?: string) {
  const key = crypto.randomUUID().replaceAll("-", "")
  const file = { key, kind: "photo", width: 640, height: 640 } as Attachment
  const shots = [{ file, title, date: 0, face }]
  const album: Album = { shots, chat: 0, person }
  const full = wholeScreen()
  return invoke("viewer", { key, album, full, secret: false })
}
export function gallery(): Album {
  const { shots, chat, person } = window.album ?? {}
  if (Array.isArray(shots)) return { shots, chat: Number(chat) || 0, person }
  return { shots: [], chat: 0 }
}
