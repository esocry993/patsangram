import { useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { plural } from "./when"

// More than this Telegram does not take in one message.
export const MOST = 50
// Files are carried over the window: the whole open chat is the place for them. It lies
// above everything and moves nothing. The window with the files that are here already goes
// out of sight for this time.
export function DropArea({ count, held }: { count: number; held: number }) {
  const ref = useRef<HTMLDivElement>(null)
  // The words stay while it fades away.
  const [last, setLast] = useState({ count, held })
  if (count && (count !== last.count || held !== last.held))
    setLast({ count, held })
  useEffect(() => {
    const el = ref.current
    const chat = el?.closest(".conversation")
    if (!el || !chat || !count) return
    const lie = () => {
      const { x, y, width, height } = chat.getBoundingClientRect()
      Object.assign(el.style, {
        left: x + "px",
        top: y + "px",
        width: width + "px",
        height: height + "px",
      })
    }
    lie()
    const size = new ResizeObserver(lie)
    size.observe(chat)
    const sheet = document.querySelector("dialog.attached[open]")
    sheet?.toggleAttribute("data-under", true)
    el.showPopover()
    return () => {
      size.disconnect()
      sheet?.removeAttribute("data-under")
      if (el.matches(":popover-open")) el.hidePopover()
    }
  }, [!count])
  const full = last.held >= MOST
  return (
    <div className="drop-area" popover="manual" ref={ref}>
      <div data-full={full || undefined}>
        <span className="drop-icon">
          <Icon name={full ? "close" : "down"} size={44} />
        </span>
        <b>
          {full
            ? `Здесь уже ${plural(last.held, "файл", "файла", "файлов")}`
            : last.count > 1
              ? `Отпустите ${plural(last.count, "файл", "файла", "файлов")}`
              : "Отпустите файл"}
        </b>
        <small>
          {full
            ? "Больше за один раз не отправить. Уберите лишние или отправьте эти."
            : last.held
              ? `Добавим к выбранным, там уже ${plural(last.held, "файл", "файла", "файлов")}`
              : "Перед отправкой можно всё проверить и добавить подпись"}
        </small>
      </div>
    </div>
  )
}
