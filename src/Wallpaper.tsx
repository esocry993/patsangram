import { ChatWall } from "./ChatWall"
import type { Wall } from "./inbox"
import { useSettings } from "./settings"
import { doodles, wallpaper } from "./walls"

// What lies under the whole window: the background of this very chat, or the common one.
export function Walls({ own }: { own?: Wall }) {
  const s = useSettings()
  return (
    <div className="walls" aria-hidden>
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
          <div
            className="wall shade"
            style={{ backgroundColor: `rgb(0 0 0 / ${s.dim}%)` }}
          />
          {s.pattern && (
            <div
              className="wall doodles"
              style={{ backgroundImage: doodles }}
            />
          )}
        </>
      )}
    </div>
  )
}
