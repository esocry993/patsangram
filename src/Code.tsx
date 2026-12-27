import { useEffect, useRef } from "react"
import type { Card } from "./Profile"
import { Sheet } from "./Picker"
import { qr } from "./qr"

// The address of a profile as a QR code, for a camera of a phone.
export function Code({ card, close }: { card: Card; close: () => void }) {
  const url = "https://t.me/" + card.username
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const m = qr(url)
    const c = canvas.current!
    const dot = 8
    c.width = c.height = m.length * dot
    const g = c.getContext("2d")!
    g.fillStyle = "#17212b"
    m.forEach((row, y) =>
      row.forEach((on, x) => on && g.fillRect(x * dot, y * dot, dot, dot)),
    )
  }, [url])
  return (
    <Sheet title="QR-код" busy={false} close={close} kind="light code">
      <figure>
        <canvas ref={canvas} aria-label={"QR-код " + url} />
        <figcaption>@{card.username}</figcaption>
      </figure>
      <div className="buttons">
        <button
          onClick={() =>
            void navigator.clipboard
              .write([
                new ClipboardItem({ "image/png": framed(canvas.current!) }),
              ])
              .then(close)
              .catch(() => {})
          }
        >
          Копировать
        </button>
        <button className="primary" onClick={close}>
          Готово
        </button>
      </div>
    </Sheet>
  )
}
// With a white edge, otherwise a camera does not find it on a dark page.
function framed(code: HTMLCanvasElement) {
  const c = document.createElement("canvas")
  c.width = c.height = code.width + 64
  const g = c.getContext("2d")!
  g.fillStyle = "#fff"
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(code, 32, 32)
  return new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(Error("PNG"))), "image/png"),
  )
}
