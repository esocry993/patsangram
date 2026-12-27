import { ChatWall } from "./ChatWall"
import type { Wall } from "./inbox"
import { useSettings } from "./settings"
import { doodle, lighten, wallpaper } from "./walls"

// What lies under the whole window: the background of this very chat, or the common one.
// The edge is a strip of the same at the top: the messages melt away under it. It never
// moves, so it costs nothing while they are scrolled.
export function Walls({ own, edge }: { own?: Wall; edge?: boolean }) {
  const s = useSettings()
  const all = own ? (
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
  )
  return (
    <div className={edge ? "walls edge" : "walls"} aria-hidden>
      {edge ? <div>{all}</div> : all}
    </div>
  )
}
