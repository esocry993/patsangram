import { useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import type { Pin } from "./inbox"
import { useFarewell } from "./motion"
import { Sheet } from "./Picker"
import { clean } from "./settings"

const SEEN = 4
// One line under the head of a chat, as in Telegram: it shows the last pinned message.
// A press leads to the shown message, and the line goes on to the one pinned before it.
export function Pinned({
  pins,
  show,
}: {
  pins: Pin[]
  show: (id: number) => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  useFarewell(bar)
  const [at, setAt] = useState(0)
  const [all, setAll] = useState(false)
  const newest = pins[0]?.id
  useEffect(() => setAt(0), [newest])
  const place = Math.min(at, pins.length - 1)
  const pin = pins[place]
  // The marks go from the oldest one at the top to the newest one at the bottom.
  const row = pins.length - 1 - place
  const marks = Math.min(SEEN, pins.length)
  const first = Math.max(0, Math.min(row - 1, pins.length - marks))
  return (
    <div className="pinned" ref={bar}>
      <button
        className="pin-main"
        onClick={() => {
          show(pin.id)
          setAt((place + 1) % pins.length)
        }}
      >
        <i className="pin-marks" aria-hidden>
          {Array.from({ length: marks }, (_, i) => (
            <u key={i} data-on={first + i === row || undefined} />
          ))}
        </i>
        {pin.mini && (
          <img key={pin.id} src={`data:image/jpeg;base64,${pin.mini}`} alt="" />
        )}
        <span className="pin-text" key={"t" + pin.id}>
          <b>
            Закреплённое сообщение
            {place > 0 && ` #${pins.length - place}`}
          </b>
          <small dir="auto">{clean(pin.text)}</small>
        </span>
      </button>
      <button
        className="flat"
        title="Все закреплённые"
        aria-label="Все закреплённые"
        onClick={() => setAll(true)}
      >
        <Icon name="pins" size={21} />
      </button>
      {all && (
        <Sheet
          title="Закреплённые сообщения"
          busy={false}
          close={() => setAll(false)}
          kind="light card"
        >
          <div className="people pin-list">
            {pins.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setAll(false)
                  show(p.id)
                }}
              >
                {p.mini ? (
                  <img src={`data:image/jpeg;base64,${p.mini}`} alt="" />
                ) : (
                  <Icon name="chat" size={22} />
                )}
                <span dir="auto">{clean(p.text)}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  )
}
