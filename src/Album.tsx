import { useMemo, type ReactNode } from "react"
import type { Message } from "./inbox"
import { Media } from "./Media"
import { mosaic } from "./rows"

// Several photos and videos of one post lie side by side, files stand under each other.
export function Album({
  parts,
  chat,
  overlay,
  words,
}: {
  parts: Message[]
  chat: number
  overlay?: ReactNode
  words: (m: Message) => ReactNode
}) {
  const seen = parts.filter((m) => m.attachment)
  const pictures = seen.every((m) =>
    ["photo", "video", "gif"].includes(m.attachment!.kind),
  )
  const { tiles, height } = useMemo(
    () => mosaic(seen.map((m) => m.attachment!)),
    [parts],
  )
  if (!pictures)
    return (
      <div className="album-files">
        {seen.map((m) => (
          <div key={m.id} data-mid={m.id}>
            <Media chat={chat} id={m.id} file={m.attachment!} />
            {m.caption && words(m)}
          </div>
        ))}
      </div>
    )
  return (
    <div className="album" style={{ aspectRatio: `380 / ${height}` }}>
      {tiles.map((t, i) => (
        <div
          key={seen[i].id}
          data-mid={seen[i].id}
          style={{
            left: (t.x / 380) * 100 + "%",
            top: (t.y / height) * 100 + "%",
            width: (t.w / 380) * 100 + "%",
            height: (t.h / height) * 100 + "%",
          }}
        >
          <Media
            chat={chat}
            id={seen[i].id}
            file={seen[i].attachment!}
            overlay={i === tiles.length - 1 ? overlay : undefined}
          />
        </div>
      ))}
    </div>
  )
}
