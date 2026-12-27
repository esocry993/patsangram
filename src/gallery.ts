import { view, type Attachment } from "./Media"

// Pictures from outside the open chat, for the separate window.
export type Shot = {
  file: Attachment
  title: string
  date: number
}
const key = "rustgram.gallery"
export function showGallery(shots: Shot[], index: number) {
  try {
    localStorage.setItem(key, JSON.stringify(shots.slice(0, 500)))
  } catch {}
  return view(shots[index].file.key)
}
export function gallery(): Shot[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
