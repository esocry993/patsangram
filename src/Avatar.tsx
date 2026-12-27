import { invoke } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"
import { Shape } from "./Shapes"
const cache = new Map<number, string>()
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
  const [image, setImage] = useState<{ id: number; src: string }>()
  useEffect(() => {
    let live = true
    if (id && !cache.has(id)) {
      invoke<string | null>("avatar", { id })
        .then((src) => {
          if (!src || !live) return
          if (cache.size >= 128) cache.delete(cache.keys().next().value!)
          cache.set(id, src)
          setImage({ id, src })
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [id])
  const src = image?.id === id ? image.src : cache.get(id)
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
