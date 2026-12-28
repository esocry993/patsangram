// What a long press shows on the phone: everything else grows dark and loses its sharpness,
// the pressed thing rises over it with the reactions above and the menu below.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { still } from "./motion"
import { holding } from "./phone"
import { Inline } from "./Picker"
import { frames, path, springs, type Spring } from "./spring"

const GAP = 8
// Moves something from another place to where it stands, or away from it.
function glide(
  node: HTMLElement | null,
  look: (left: number) => Keyframe,
  spring: Spring,
) {
  if (!node) return
  const steps = frames(path(spring, 1, 0), 0, 0.002)
  return node.animate(steps.map(look), {
    duration: ((steps.length - 1) * 1000) / 60,
    fill: "both",
  })
}

// A picture of a message. What is drawn by hand has to be drawn once more.
function portrait(of: HTMLElement) {
  const row = (of.closest(".entry") ?? of).cloneNode(false) as HTMLElement
  row.classList.remove("fresh", "matched", "joined")
  row.removeAttribute("aria-selected")
  const copy = of.cloneNode(true) as HTMLElement
  copy.removeAttribute("data-mid")
  copy.querySelectorAll("[data-mid]").forEach((e) => {
    e.removeAttribute("data-mid")
  })
  copy.querySelectorAll("img").forEach((i) => (i.decoding = "sync"))
  const from = of.querySelectorAll<HTMLCanvasElement | HTMLVideoElement>(
    "canvas, video",
  )
  copy
    .querySelectorAll<HTMLCanvasElement | HTMLVideoElement>("canvas, video")
    .forEach((e, i) => {
      const live = from[i]
      const film = live instanceof HTMLVideoElement
      let flat = e as HTMLCanvasElement
      if (film) {
        flat = document.createElement("canvas")
        flat.className = e.className
        flat.style.cssText = e.style.cssText
        flat.style.width = live.offsetWidth + "px"
        flat.style.height = live.offsetHeight + "px"
        e.replaceWith(flat)
      }
      flat.width = film ? live.videoWidth || 1 : live.width
      flat.height = film ? live.videoHeight || 1 : live.height
      try {
        flat.getContext("2d")?.drawImage(live, 0, 0)
      } catch {}
    })
  row.append(copy)
  return row
}

export function Lift({
  of,
  title,
  top,
  face,
  close,
  children,
}: {
  // What is held.
  of: () => HTMLElement | null | undefined
  title: string
  // The reactions.
  top?: ReactNode
  // Shown in place of the thing itself, a look into a chat.
  face?: ReactNode
  close: () => void
  children: ReactNode
}) {
  const [source] = useState(of)
  const [host] = useState(
    () => source?.closest(".conversation, .base") ?? document.body,
  )
  const ref = useRef<HTMLDialogElement>(null)
  const leave = useRef(() => {})
  useLayoutEffect(() => {
    const box = ref.current!
    const part = (name: string) =>
      box.querySelector<HTMLElement>(".lift-" + name)
    const [shade, scroll, column, high, body, low] = [
      "shade",
      "scroll",
      "column",
      "top",
      "body",
      "menu",
    ].map(part) as HTMLElement[]
    box.showModal()
    // Only a window that was opened by a key needs a ring on its first button.
    if (document.activeElement !== box) box.focus()
    // The finger still presses it in, and its true size is needed.
    source?.getAnimations().forEach((a) => a.cancel())
    const wide = window.innerWidth
    const from = source?.getBoundingClientRect()
    const pads = getComputedStyle(scroll)
    const [head, foot] = [
      parseFloat(pads.paddingTop),
      parseFloat(pads.paddingBottom),
    ]
    if (!face && source && from) {
      body.replaceChildren(portrait(source))
      Object.assign(body.style, {
        width: from.width + "px",
        height: from.height + "px",
        marginLeft: from.left + "px",
      })
    }
    // Everything stands at the side of what is held.
    const right = !!from && !face && from.left + from.right > wide
    const edge = from
      ? Math.max(GAP, right ? wide - from.right : from.left)
      : GAP
    for (const e of [high, low])
      if (e) {
        e.style.marginInline = right ? `auto ${edge}px` : `${edge}px auto`
        e.style.setProperty("--grow", right ? "100%" : "0%")
        // The reactions are wider and begin where there is room for them.
        const over = e.offsetWidth + edge + GAP - wide
        if (over > 0)
          e.style.marginInline = right
            ? `auto ${Math.max(GAP, edge - over)}px`
            : `${Math.max(GAP, edge - over)}px auto`
      }
    const above = high ? high.offsetHeight + GAP : 0
    const tall = body.offsetHeight
    const least = head + above
    const most = window.innerHeight - foot - low.offsetHeight - GAP - tall
    const at = Math.max(least, Math.min(from ? from.top : least, most))
    column.style.paddingTop = at - least + "px"
    // Too much for the screen: the menu is in sight, the rest is reached by scrolling.
    if (most < least) scroll.scrollTop = scroll.scrollHeight
    // The whole set of reactions may need more room than there is under them.
    if (high) {
      const room =
        window.innerHeight - foot - high.getBoundingClientRect().top - 352
      high.style.setProperty("--raise", Math.min(0, room) + "px")
    }
    const place = () => body.getBoundingClientRect().top
    if (source && !face) source.style.visibility = "hidden"
    if (!still()) {
      const by = from ? from.top - place() : 0
      const small = (v: number) => ({
        opacity: Math.min(1, (1 - v) * 1.8),
        transform: `scale(${1 - v * 0.62})`,
      })
      glide(shade, (v) => ({ opacity: Math.min(1, 1 - v) }), {
        response: 0.36,
        ratio: 1,
      })
      if (face)
        glide(
          body,
          (v) => ({
            opacity: Math.min(1, (1 - v) * 2),
            transform: `translateY(${by * 0.3 * v}px) scale(${1 - v * 0.24})`,
          }),
          springs.menu,
        )
      else {
        glide(
          column,
          (v) => ({ transform: `translateY(${by * v}px)` }),
          springs.menu,
        )
        // It was pressed in a little, see holds() in phone.ts.
        glide(body, (v) => ({ transform: `scale(${1 - v * 0.03})` }), {
          response: 0.4,
          ratio: 0.55,
        })
      }
      glide(low, small, springs.menu)
    } else box.animate({ opacity: [0, 1] }, { duration: still() ? 160 : 0 })

    return () => {
      const show = () => {
        if (source) source.style.visibility = ""
      }
      if (still()) {
        leave.current = show
        return
      }
      const top = scroll.scrollTop
      leave.current = () => {
        if (!host.isConnected) return show()
        box.removeAttribute("open")
        box.inert = true
        box.ariaHidden = "true"
        box.classList.add("ghost")
        host.append(box)
        box.popover = "manual"
        try {
          box.showPopover()
        } catch {}
        scroll.scrollTop = top
        const now = source?.isConnected && source.getBoundingClientRect()
        const by = now ? now.top - place() : 0
        const quick = { response: 0.3, ratio: 1 }
        const dim = glide(shade, (v) => ({ opacity: v }), quick)
        for (const e of [high, low])
          glide(
            e,
            (v) => ({
              opacity: Math.max(0, v * 1.6 - 0.6),
              transform: `scale(${0.7 + v * 0.3})`,
            }),
            quick,
          )
        if (face || !now)
          glide(
            body,
            (v) => ({
              opacity: Math.max(0, v * 1.4 - 0.4),
              transform: `scale(${0.86 + v * 0.14})`,
            }),
            quick,
          )
        else
          glide(
            column,
            (v) => ({ transform: `translateY(${by * (1 - v)}px)` }),
            quick,
          )
        const end = () => {
          box.remove()
          show()
        }
        if (dim) dim.onfinish = end
        else end()
      }
    }
  }, [])
  useEffect(() => () => leave.current(), [])
  return createPortal(
    <dialog
      className="lift"
      ref={ref}
      aria-label={title}
      tabIndex={-1}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        close()
      }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        const on = e.target as Element
        if (!holding() && !on.closest("button, .lift-menu, .reactions, .peek"))
          close()
      }}
    >
      <i className="lift-shade" />
      <div className="lift-scroll">
        <div className="lift-column">
          {top && <div className="lift-top">{top}</div>}
          <div className={"lift-body" + (face ? " faced" : "")}>
            {face && <Inline.Provider value={true}>{face}</Inline.Provider>}
          </div>
          <div className="lift-menu context">{children}</div>
        </div>
      </div>
    </dialog>,
    host,
  )
}
