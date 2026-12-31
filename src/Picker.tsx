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
import { overPicture } from "./behind"
import { Icon } from "./icons"
import { useFlow } from "./flow"
import { arrive, still, useFarewell } from "./motion"

export type Point = { x: number; y: number }
// Grow away from the nearest edge, so that late rows do not move the menu.
function place({ x, y }: Point) {
  const left = Math.max(8, Math.min(x, window.innerWidth - 258))
  // A menu never lies over the bar of the window.
  const bar = document.querySelector<HTMLElement>(".frame")?.offsetHeight ?? 0
  // For what grows wider later, see the reactions.
  const up = y > window.innerHeight / 2
  const room = up ? y - 8 - bar : window.innerHeight - y - 8
  // It comes out of the button that was pressed, or of the pointer, and goes back there.
  const button = opener?.isConnected && opener.getBoundingClientRect()
  const from = (button ? button.left + button.width / 2 : x) - left
  const edge = {
    "--left": left + "px",
    "--room": room + "px",
    "--from-x": Math.max(0, Math.min(from, 250)) + "px",
  }
  return up
    ? {
        ...edge,
        left,
        top: "auto",
        bottom: window.innerHeight - y,
        maxHeight: room,
      }
    : {
        ...edge,
        left,
        top: y,
        bottom: "auto",
        maxHeight: room,
      }
}
// A double click belongs to the layer where it began: its second half must not press what
// has just come, or has just been uncovered, under the pointer.
let turned = -Infinity
// Only a repeat on the same menu trigger is intentional. A newly exposed
// action (including a purchase or a destructive button) stays protected.
let opener: Element | null = null
const trigger = (e: { target: EventTarget | null }) =>
  e.target instanceof Element
    ? e.target.closest('[aria-haspopup="menu"]')
    : null
window.addEventListener(
  "mousedown",
  (e) => {
    if (e.detail === 1) opener = trigger(e)
  },
  true,
)
function overOpener(e: React.MouseEvent) {
  if (!opener?.isConnected) return false
  const r = opener.getBoundingClientRect()
  return (
    e.clientX >= r.left &&
    e.clientX <= r.right &&
    e.clientY >= r.top &&
    e.clientY <= r.bottom
  )
}
// A press outside closes only the open list of a choice, not the window under it.
const choosing = () => {
  try {
    return document.querySelector("select:open")
  } catch {
    return null
  }
}
const follows = (e: { detail: number }) =>
  e.detail > 1 && performance.now() - turned < 500
window.addEventListener(
  "click",
  (e) => {
    if (!follows(e) || (opener && trigger(e) === opener)) return
    e.stopPropagation()
    e.preventDefault()
  },
  true,
)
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
// Sheets are portals. Keep earlier screens mounted with their lists and scroll positions.
export const Behind = createContext(false)
export function Sheet({
  title,
  close,
  dismiss,
  back,
  busy,
  at,
  kind = "",
  body,
  cover,
  tools,
  children,
}: {
  title: string
  close: () => void
  dismiss?: () => void
  back?: () => void
  busy: boolean
  at?: Point
  kind?: string
  // The part that scrolls.
  body?: RefObject<HTMLDivElement | null>
  // The content reaches under the title, which appears only when it is scrolled.
  cover?: { edge?: string; ink?: string }
  // Beside the cross.
  tools?: ReactNode
  children: ReactNode
}) {
  const behind = useContext(Behind)
  const ref = useRef<HTMLDialogElement>(null)
  useFarewell(ref)
  useFlow(ref, ":scope > .sheet-body", !!at)
  // The title of another page in the same window comes together with the page.
  const named = useRef(title)
  useLayoutEffect(() => {
    if (named.current === title) return
    named.current = title
    if (!still())
      ref.current
        ?.querySelector(":scope > header > strong")
        ?.animate(
          { opacity: [0, 1] },
          { duration: 240, delay: 60, easing: "ease-out", fill: "backwards" },
        )
  }, [title])
  useEffect(() => {
    const before = document.activeElement
    turned = performance.now()
    ref.current?.showModal()
    if (at && ref.current)
      ref.current.toggleAttribute("data-bright", overPicture(ref.current))
    arrive(ref.current)
    return () => {
      turned = performance.now()
      // The keyboard goes on from where the window was opened.
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          before instanceof HTMLElement &&
          before.isConnected
        )
          before.focus({ preventScroll: true })
      })
    }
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
    ref.current?.style.setProperty("--gone", String(Math.min(1, top / 56)))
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
      data-behind={behind || undefined}
      // The title lies on the window itself, not on a picture.
      data-plain={(cover && !cover.edge) || undefined}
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
          !e.currentTarget.contains(choosing()) &&
          (!follows(e) || (at && overOpener(e))) &&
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
        if (busy) return e.currentTarget.showModal()
        close()
        // It may have been only a step back inside of the window.
        requestAnimationFrame(() => {
          const box = ref.current
          if (!box || box.open) return
          box.dataset.again = ""
          box.showModal()
        })
      }}
    >
      {!at && (
        <header>
          <strong>{title}</strong>
          {tools}
          <button
            className="flat"
            disabled={busy}
            onClick={dismiss ?? close}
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
        <fieldset disabled={busy}>
          {back && (
            <button
              type="button"
              className="flat step-back"
              aria-label="Назад"
              onClick={back}
            >
              <Icon name="back" />
            </button>
          )}
          {children}
        </fieldset>
      </div>
    </dialog>,
    document.body,
  )
}
