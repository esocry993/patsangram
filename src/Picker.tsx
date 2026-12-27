import {
  useEffect,
  useRef,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
} from "react"
import { createPortal } from "react-dom"
import { Icon } from "./icons"
import { useFarewell } from "./motion"
import { holding, usePullDown } from "./phone"

export type Point = { x: number; y: number }
// Grow away from the nearest edge, so that late rows do not move the menu.
function place({ x, y }: Point) {
  const left = Math.max(8, Math.min(x, window.innerWidth - 258))
  // A menu never lies over the bar of the window.
  const bar = document.querySelector<HTMLElement>(".frame")?.offsetHeight ?? 0
  // For what grows wider later, see the reactions.
  const edge = { "--left": left + "px" }
  return y > window.innerHeight / 2
    ? {
        ...edge,
        left,
        top: "auto",
        bottom: window.innerHeight - y,
        maxHeight: y - 8 - bar,
      }
    : {
        ...edge,
        left,
        top: y,
        bottom: "auto",
        maxHeight: window.innerHeight - y - 8,
      }
}
// With a point the sheet is a context menu, otherwise a centered dialog.
// A press on the shade: it belongs to the dialog, but lies outside of its window.
export function beside(e: React.MouseEvent) {
  if (e.target !== e.currentTarget) return false
  const box = e.currentTarget.getBoundingClientRect()
  return (
    e.clientX < box.left ||
    e.clientX > box.right ||
    e.clientY < box.top ||
    e.clientY > box.bottom
  )
}
export function Sheet({
  title,
  close,
  busy,
  at,
  kind = "",
  body,
  cover,
  children,
}: {
  title: string
  close: () => void
  busy: boolean
  at?: Point
  kind?: string
  // The part that scrolls.
  body?: RefObject<HTMLDivElement | null>
  // The content reaches under the title, which appears only when it is scrolled.
  cover?: { edge?: string; ink?: string }
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useFarewell(ref)
  usePullDown(ref, close, !at && !busy && !kind.includes("drawer"))
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  // Another page in the same window begins with its own title.
  useLayoutEffect(() => {
    const box = ref.current?.querySelector<HTMLElement>(".sheet-body")
    if (cover && box) settle(box)
  }, [!cover])
  // The blur at the top comes with the first pixels, the title only when the name in the
  // window has gone under it.
  function settle(box: HTMLElement) {
    const top = box.scrollTop
    ref.current?.style.setProperty("--over", String(Math.min(1, top / 56)))
    const name = box.querySelector("h2, h3")
    const edge = box.getBoundingClientRect().top + 46
    ref.current?.toggleAttribute(
      "data-scrolled",
      name ? top > 0 && name.getBoundingClientRect().bottom < edge : top > 60,
    )
  }
  return createPortal(
    <dialog
      ref={ref}
      className={
        "sheet " +
        (at
          ? "context " + kind + (at.y > window.innerHeight / 2 ? " up" : "")
          : "box " + kind + (cover ? " covered" : ""))
      }
      style={
        at
          ? place(at)
          : cover
            ? ({
                "--cover": cover.edge ?? "var(--sheet)",
                "--ink": cover.ink ?? "var(--text)",
              } as React.CSSProperties)
            : undefined
      }
      aria-label={title}
      onMouseDown={(e) => {
        // Lists and cards close with a press outside, unfinished input does not.
        if (
          (at || kind.includes("light")) &&
          !busy &&
          !holding() &&
          e.target === e.currentTarget
        )
          close()
      }}
      onContextMenu={(e) => {
        if (at) e.preventDefault()
      }}
      onCancel={(e) => {
        // React bubbles this event from a nested sheet through the portal.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        if (!busy) close()
      }}
      onClose={(e) => {
        // A repeated Escape closes the dialog without a cancel event.
        if (e.target !== e.currentTarget) return
        if (busy) e.currentTarget.showModal()
        else close()
      }}
    >
      {!at && (
        <header>
          <strong>{title}</strong>
          <button
            className="flat"
            disabled={busy}
            onClick={close}
            aria-label="Закрыть"
          >
            <Icon name="close" size={20} />
          </button>
        </header>
      )}
      <div
        className="sheet-body"
        ref={body}
        onScroll={(e) => {
          if (cover && e.target === e.currentTarget) settle(e.currentTarget)
        }}
      >
        <fieldset disabled={busy}>{children}</fieldset>
      </div>
    </dialog>,
    document.body,
  )
}
