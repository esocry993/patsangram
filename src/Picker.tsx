import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
} from "react"
import { createPortal } from "react-dom"
import { Icon } from "./icons"
import { useFarewell } from "./motion"
import { Level, useLayer, type Way } from "./layers"
import { holding, phone } from "./phone"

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
// On the phone these take the whole screen and come from the side, the rest comes from below.
const pages =
  /\b(page|settings|profile|manage|stars-home|records-box|find|waits)\b/
export const wayOf = (kind: string): Way | undefined =>
  phone ? (pages.test(kind) ? "page" : "sheet") : undefined
// What stands in a tab of the phone is a part of the page and no window at all.
export const Inline = createContext(false)
const nowhere = { current: null }
export function useWindow(
  ref: RefObject<HTMLDialogElement | null>,
  way: Way | undefined,
  close: () => void,
  // A part of a page, there is nothing to open.
  fixed = false,
) {
  useFarewell(way || fixed ? nowhere : ref)
  useLayer(ref, way, close, useContext(Level))
  useEffect(() => {
    if (!way && !fixed) ref.current?.showModal()
  }, [])
}
export function CloseButton({
  way,
  busy,
  close,
}: {
  way: Way | undefined
  busy?: boolean
  close: () => void
}) {
  const back = way === "page"
  return (
    <button
      className={"flat" + (back ? " side-back" : "")}
      disabled={busy}
      onClick={close}
      aria-label={back ? "Назад" : "Закрыть"}
    >
      <Icon name={back ? "left" : "close"} size={back ? 24 : 20} />
    </button>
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
  const inline = useContext(Inline)
  const level = useContext(Level)
  const way = at || inline ? undefined : wayOf(kind)
  useWindow(ref, way, () => void (busy || close()), !at && inline)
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
    const head = ref.current?.querySelector("header")?.offsetHeight ?? 52
    const edge = box.getBoundingClientRect().top + head - 6
    ref.current?.toggleAttribute(
      "data-scrolled",
      name ? top > 0 && name.getBoundingClientRect().bottom < edge : top > 60,
    )
  }
  const look = cover
    ? ({
        "--cover": cover.edge ?? "var(--sheet)",
        "--ink": cover.ink ?? "var(--text)",
      } as React.CSSProperties)
    : undefined
  const inside = (
    <Inline.Provider value={false}>
      <Level.Provider value={level + 1}>
        <div
          className="sheet-body"
          ref={body}
          onScroll={(e) => {
            if (cover && e.target === e.currentTarget) settle(e.currentTarget)
          }}
        >
          <fieldset disabled={busy}>{children}</fieldset>
        </div>
      </Level.Provider>
    </Inline.Provider>
  )
  if (inline && !at)
    return (
      <section
        ref={ref as RefObject<HTMLElement | null>}
        className={"sheet box tab-page " + kind + (cover ? " covered" : "")}
        style={look}
        aria-label={title}
      >
        <header>
          <strong>{title}</strong>
        </header>
        {inside}
      </section>
    )
  return createPortal(
    <dialog
      ref={ref}
      className={
        "sheet " +
        (at
          ? "context " + kind + (at.y > window.innerHeight / 2 ? " up" : "")
          : "box " + kind + (cover ? " covered" : "")) +
        (way === "page" ? " from-side" : "")
      }
      style={at ? place(at) : look}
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
          <CloseButton way={way} busy={busy} close={close} />
        </header>
      )}
      {inside}
    </dialog>,
    document.body,
  )
}
