import { invoke } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"
import { Shape } from "./Shapes"
// Pictures by the numbers of their files. What is on the screen is never dropped.
// The open image keeps its place in the memory of the browser: a row that comes back
// gets the same unpacked picture instead of another copy of it.
const cache = new Map<number, HTMLImageElement>()
const coming = new Map<number, Promise<void>>()
const shown = new Map<number, number>()
function fetch(id: number) {
  let work = coming.get(id)
  if (!work) {
    work = invoke<string | null>("avatar", { id })
      .then((src) => {
        if (!src) return
        const image = new Image()
        image.src = src
        cache.set(id, image)
      })
      .catch(() => {})
      .finally(() => coming.delete(id))
    coming.set(id, work)
  }
  return work
}
function hold(id: number) {
  shown.set(id, (shown.get(id) ?? 0) + 1)
  return () => {
    const left = shown.get(id)! - 1
    if (left) shown.set(id, left)
    else shown.delete(id)
    for (const old of cache.keys()) {
      if (cache.size <= 300) break
      if (!shown.has(old)) cache.delete(old)
    }
  }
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
  const initials = chat.title
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join("")
  if (chat.saved)
    return (
      <span className={"avatar saved" + (large ? " large" : "")} aria-hidden>
        <Shape name="bookmark" size={large ? 58 : 25} />
      </span>
    )
  return (
    <span
      className={
        "avatar tone" + Math.abs(chat.id % 7) + (large ? " large" : "")
      }
      aria-hidden
    >
      {src ? <img src={src} alt="" /> : initials.toUpperCase() || "·"}
      {online && <i className="dot" />}
    </span>
  )
}
