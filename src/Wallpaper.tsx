import { useEffect, useRef, useState } from "react"
import { behind, title } from "./behind"
import { ChatWall } from "./ChatWall"
import type { Wall } from "./inbox"
import { still } from "./motion"
import { useSettings } from "./settings"
import { doodle, lighten, wallpaper } from "./walls"

const named = (own?: Wall) =>
  own ? [own.kind, own.key, ...own.colors, own.dim, own.blur].join() : ""

// What lies under the whole window: the background of this very chat, or the common one.
// The edge is a strip of the same at the top: the messages melt away under it. It never
// moves, so it costs nothing while they are scrolled.
export function Walls({
  own,
  chat,
  edge,
}: {
  own?: Wall
  chat?: number
  edge?: boolean
}) {
  const name = named(own)
  const s = useSettings()
  // The glass over it, see behind.ts.
  useEffect(() => {
    if (edge) return
    let live = true
    let later = 0
    const look = () =>
      void behind(s, own).then(({ all, under }) => {
        if (!live) return
        const root = document.documentElement
        const { top, strength } = title(under)
        root.style.setProperty("--behind", all.toFixed(2))
        root.style.setProperty("--title", strength + "%")
        root.dataset.top = top
      })
    // Another part of a photo comes under the title of a window of another size.
    const again = () => {
      clearTimeout(later)
      later = window.setTimeout(look, 160)
    }
    look()
    window.addEventListener("resize", again)
    return () => {
      live = false
      clearTimeout(later)
      window.removeEventListener("resize", again)
    }
  }, [edge, name, own?.ready, s.wallpaper, s.theme, s.dim, s.blur])
  // Without the wallpaper, as before the login, the title is what the theme says.
  useEffect(() => {
    if (edge) return
    return () => {
      delete document.documentElement.dataset.top
    }
  }, [edge])
  // Another background comes over the old one, which then goes. That of another chat is there
  // at once, the old one only stays under it while a picture is read from the disk.
  const [shown, setShown] = useState<{
    name: string
    chat?: number
    once?: boolean
    own?: Wall
    before?: [Wall?]
  }>({
    name,
    chat,
    own,
  })
  // It may be known a moment later than the chat itself.
  const since = useRef(0)
  if (shown.chat !== chat) since.current = performance.now()
  if (shown.name !== name)
    setShown({
      name,
      chat,
      own,
      once: performance.now() - since.current < 700,
      before: still() ? undefined : [shown.own],
    })
  else if (shown.chat !== chat) setShown({ ...shown, chat })
  const all = (
    <>
      {shown.before && (
        <Layer key={named(shown.before[0]) + "-"} own={shown.before[0]} />
      )}
      <Layer
        key={name}
        own={own}
        coming={!!shown.before}
        once={shown.once}
        done={() => setShown((s) => ({ ...s, before: undefined }))}
      />
    </>
  )
  return (
    <div className={edge ? "walls edge" : "walls"} aria-hidden>
      {edge ? <div>{all}</div> : all}
    </div>
  )
}

function Layer({
  own,
  coming,
  once,
  done,
}: {
  own?: Wall
  coming?: boolean
  once?: boolean
  done?: () => void
}) {
  const s = useSettings()
  // In case the animation does not run to its end.
  useEffect(() => {
    if (!coming) return
    const timer = setTimeout(() => done?.(), 600)
    return () => clearTimeout(timer)
  }, [coming])
  return (
    <div
      className={coming && !once ? "wall-layer coming" : "wall-layer"}
      onAnimationEnd={(e) => e.target === e.currentTarget && done?.()}
    >
      {own ? (
        <ChatWall wall={own} />
      ) : (
        <>
          <div
            className="wall"
            style={{
              background: wallpaper(s),
              filter: s.blur ? `blur(${s.blur}px)` : undefined,
              inset: s.blur ? -s.blur * 2 : 0,
            }}
          />
          {s.dim > 0 && (
            <div
              className="wall shade"
              style={{ backgroundColor: `rgb(0 0 0 / ${s.dim}%)` }}
            />
          )}
          {s.pattern && (
            <div
              className="wall doodles"
              data-light={lighten(s) || undefined}
              style={{ backgroundImage: doodle(s) }}
            />
          )}
        </>
      )}
    </div>
  )
}
