import { useEffect, useState } from "react"
import { Icon } from "./icons"
import type { Link } from "./inbox"
import { Photo, source, type Attachment } from "./Media"
import { quietly } from "./native"
import { length } from "./when"

// What stands behind a link, under the words or over them.
export function LinkCard({ link }: { link: Link }) {
  const large = !!link.photo && (link.large || link.video)
  return (
    <a
      className={"link-card" + (large ? " large" : link.photo ? " beside" : "")}
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      title={link.url}
    >
      <span className="link-words" dir="auto">
        <b>{link.site || host(link.url)}</b>
        {link.title && <strong>{link.title}</strong>}
        {link.text && <span>{link.text}</span>}
      </span>
      {link.photo && (
        <Shot file={link.photo} large={large}>
          {link.video && (
            <>
              <span className="badge">
                <Icon name="play" size={26} />
              </span>
              {link.duration > 0 && (
                <span className="length">{length(link.duration)}</span>
              )}
            </>
          )}
        </Shot>
      )}
    </a>
  )
}
const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "")
  } catch {
    return url
  }
}
// The pictures that have come once are not asked for again.
const here = new Set<string>()
export function Shot({
  file,
  large,
  children,
}: {
  file: Attachment
  large?: boolean
  children?: React.ReactNode
}) {
  const [ready, setReady] = useState(file.ready || here.has(file.key))
  useEffect(() => {
    if (ready) return
    let live = true
    quietly({ kind: "fetch", key: file.key })
      .then(() => {
        here.add(file.key)
        if (live) setReady(true)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [file.key])
  return (
    <span
      className="link-photo"
      style={{
        backgroundImage: file.mini
          ? `url("data:image/jpeg;base64,${file.mini}")`
          : undefined,
        aspectRatio: large
          ? `${file.width || 16} / ${Math.min(file.height || 9, (file.width || 16) * 1.2)}`
          : undefined,
      }}
    >
      {ready && <Photo src={source(file.key)} />}
      {children}
    </span>
  )
}
