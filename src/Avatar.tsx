import { invoke, invokeFor, onLeave } from "./ipc"
import { useEffect, useState } from "react"
import { Shape } from "./Shapes"
// Pictures by the numbers of their files. What is on the screen is never dropped.
// The open image keeps its place in the memory of the browser: a row that comes back
// gets the same unpacked picture instead of another copy of it.
const cache = new Map<number, HTMLImageElement>()
const coming = new Map<number, Promise<void>>()
const shown = new Map<number, number>()
onLeave(() => {
  cache.clear()
  coming.clear()
  shown.clear()
})
function fetch(id: number) {
  let work = coming.get(id)
  if (!work) {
    work = invoke<string | null>("avatar", { id })
      .then((src) => {
        if (!src) return
        const image = new Image()
        image.src = src
        // Unpacked before it is shown: the letters give way to a whole picture.
        return image
          .decode()
          .catch(() => {})
          .then(() => void cache.set(id, image))
      })
      .catch(() => {})
      .finally(() => coming.delete(id))
    coming.set(id, work)
  }
  return work
}
// The best picture that is here already, to show it at once in another place.
export const drawn = (...ids: number[]) =>
  ids.map((id) => cache.get(id)?.src).find(Boolean)
function hold(id: number) {
  shown.set(id, (shown.get(id) ?? 0) + 1)
  return () => {
    const left = (shown.get(id) ?? 1) - 1
    if (left) shown.set(id, left)
    else shown.delete(id)
    for (const old of cache.keys()) {
      if (cache.size <= 300) break
      if (!shown.has(old)) cache.delete(old)
    }
  }
}
const letters = (title: string) =>
  title
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join("")
    .toUpperCase() || "·"

// Faces for the list of accounts and for the notifications. They come from any account, and
// each of them counts its files by itself.
const faces = new Map<string, Promise<string | null>>()
export function Face(props: {
  slot: number
  id: number
  title: string
  photo: number
}) {
  const { slot, id, title, photo } = props
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!photo) return setSrc(null)
    let live = true
    const key = slot + "/" + photo
    let work = faces.get(key)
    if (!work) {
      if (faces.size >= 60) faces.delete(faces.keys().next().value!)
      work = invokeFor<string | null>(slot, "avatar", { id: photo })
      work.catch(() => faces.delete(key))
      faces.set(key, work)
    }
    work.then((s) => live && setSrc(s)).catch(() => {})
    return () => {
      live = false
    }
  }, [slot, photo])
  return (
    <span
      className={"avatar " + (src ? "pic" : "tone" + Math.abs(id % 7))}
      aria-hidden
    >
      {src ? <img src={src} alt="" /> : letters(title)}
    </span>
  )
}

export function Avatar({
  chat,
  large,
  online,
}: {
  chat: { id: number; title: string; avatar: number; saved?: boolean }
  large?: boolean
  online?: boolean
}) {
  const id = chat.saved ? 0 : chat.avatar
  const [, came] = useState(0)
  useEffect(() => {
    if (!id) return
    let live = true
    const release = hold(id)
    if (!cache.has(id)) void fetch(id).then(() => live && came(id))
    return () => {
      live = false
      release()
    }
  }, [id])
  const src = cache.get(id)?.src
  if (chat.saved)
    return (
      <span className={"avatar saved" + (large ? " large" : "")} aria-hidden>
        <Shape name="bookmark" size={large ? 58 : 25} />
      </span>
    )
  return (
    <span
      className={
        "avatar " +
        (src ? "pic" : "tone" + Math.abs(chat.id % 7)) +
        (large ? " large" : "")
      }
      aria-hidden
    >
      {src ? <img src={src} alt="" /> : letters(chat.title)}
      {online && <i className="dot" />}
    </span>
  )
}
