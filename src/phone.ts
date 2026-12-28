import { invoke } from "./ipc"
import { useEffect, useRef, type RefObject } from "react"
import { watchKeyboard } from "./keys"
import { still } from "./motion"
import { apply } from "./settings"
import { Glide, rubber, springs } from "./spring"

// The iPhone version is the same page. What differs is behind this flag and in phone.css.
export const phone =
  /iPhone|iPod|iPad/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const root = document.documentElement

export const tap = () => {
  if (phone) void invoke("tap").catch(() => {})
}
export const openLink = (url: string) => invoke("open_link", { url })

// The system itself shows photos, the camera and files.
export const pick = (accept = "", many = false) =>
  new Promise<File[]>((done) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = accept
    input.multiple = many
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    input.click()
  })

export const EASE = "cubic-bezier(0.32, 0.72, 0, 1)"
const HOLD = 400

// Only the account on the screen is seen online, so this is also said after a change of it.
export const seen = () => {
  if (phone) void invoke("awake", { on: !document.hidden }).catch(() => {})
}
export function setup() {
  if (!phone) return
  root.dataset.phone = ""
  apply()
  watchKeyboard()
  document.addEventListener("visibilitychange", seen)
  // Dark digits of the clock on a light theme.
  const bar = () =>
    void invoke("status_bar", { light: root.dataset.theme === "light" }).catch(
      () => {},
    )
  bar()
  new MutationObserver(bar).observe(root, { attributeFilter: ["data-theme"] })
  window.addEventListener("click", (e) => {
    const link = (e.target as Element).closest?.("a[href]")
    if (!link || e.defaultPrevented) return
    e.preventDefault()
    void openLink((link as HTMLAnchorElement).href).catch(() => {})
  })
  // A finger does not hover. What would light up under the mouse does so while pressed.
  const calm = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule && rule.selectorText.includes(":hover"))
        rule.selectorText = rule.selectorText.replaceAll(":hover", ":active")
      if ("cssRules" in rule) calm(rule.cssRules as CSSRuleList)
    }
  }
  for (const sheet of document.styleSheets) calm(sheet.cssRules)
  holds()
}

// Whether the finger that has opened a menu is still on the glass, or has just left it.
let used = false
let left = 0
export const holding = () => used || Date.now() - left < 300
// A long press does what the right button of the mouse does.
function holds() {
  let timer = 0
  let press = 0
  let from: Touch | undefined
  let sunk: Animation | undefined
  // The row of the menu under the finger that has opened it.
  let over: Element | null | undefined
  let moved = false
  const stop = () => {
    clearTimeout(timer)
    clearTimeout(press)
    from = undefined
    const back = sunk
    sunk = undefined
    if (!back) return
    back.onfinish = () => back.cancel()
    back.reverse()
  }
  const opened = () => document.querySelectorAll("dialog[open]").length
  const point = (row?: Element | null) => {
    if (row === over) return
    over?.removeAttribute("data-over")
    over = row
    row?.setAttribute("data-over", "")
    if (row) tap()
  }
  window.addEventListener(
    "touchstart",
    (e) => {
      stop()
      used = false
      // A new touch is not the one that has opened the menu, however soon it comes.
      left = 0
      const target = e.target as Element
      if (e.touches.length > 1 || target.closest("input, textarea, [data-own]"))
        return
      from = e.touches[0]
      moved = false
      const { clientX, clientY } = from
      // What is held gives way a little before the menu comes.
      const held = target.closest(".bubble, .dialog-row")
      press = window.setTimeout(() => {
        if (held && !still())
          sunk = held.animate(
            { scale: [1, 0.97] },
            { duration: 260, easing: "ease-out", fill: "forwards" },
          )
      }, 140)
      timer = window.setTimeout(() => {
        // A sticker that is held grows, see Zoom.tsx.
        if (document.querySelector(".zoom")) return
        const before = opened()
        target.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX,
            clientY,
          }),
        )
        // The window opens a moment later.
        setTimeout(() => {
          used = !!from && opened() > before
          if (used) tap()
          // It has risen from there and comes back to its full size.
          sunk?.cancel()
          sunk = undefined
        }, 60)
      }, HOLD)
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    "touchmove",
    (e) => {
      const now = e.touches[0]
      const far =
        from &&
        Math.hypot(now.clientX - from.clientX, now.clientY - from.clientY)
      if (used) {
        // What lies under the menu must not scroll.
        if (e.cancelable) e.preventDefault()
        // Without leaving the glass it chooses in the menu.
        moved ||= !!far && far > 14
        if (moved)
          point(
            document
              .elementFromPoint(now.clientX, now.clientY)
              ?.closest(".lift-menu .row"),
          )
      } else if (far && far > 9) stop()
    },
    { passive: false, capture: true },
  )
  window.addEventListener(
    "touchcancel",
    () => {
      stop()
      point()
      used = false
    },
    { capture: true },
  )
  window.addEventListener(
    "touchend",
    (e) => {
      stop()
      // The finger that has opened a menu does not press anything in it.
      if (used) {
        if (e.cancelable) e.preventDefault()
        left = Date.now()
        const row = over as HTMLElement | undefined
        point()
        row?.click()
      }
      used = false
    },
    { passive: false, capture: true },
  )
}

type Pull = {
  // Whether this finger may pull at all, or only one way.
  start: (at: Touch, target: Element) => boolean | 1 | -1
  // It pulls now: what was moving by itself stops under the finger.
  begin?: () => void
  // How far the finger is, along the axis.
  move: (by: number) => void
  // The speed is in pixels a millisecond.
  end: (by: number, speed: number) => void
  axis: "x" | "y"
  // -1 for up and left, 1 for down and right.
  way: 1 | -1 | 0
}
const SLOP = 8
// One finger pulls something in one direction. Whatever scrolls the other way is not held.
export function pull(box: HTMLElement, by: Pull) {
  let from: Touch | undefined
  let on = false
  let way: number = by.way
  // The movement begins where the finger was understood, without a jump.
  let skip = 0
  let last: { at: number; time: number }[] = []
  const along = (t: Touch) =>
    by.axis === "x" ? t.clientX - from!.clientX : t.clientY - from!.clientY
  const across = (t: Touch) =>
    by.axis === "x" ? t.clientY - from!.clientY : t.clientX - from!.clientX
  const down = (e: TouchEvent) => {
    if (on) return
    const may =
      e.touches.length === 1 && by.start(e.touches[0], e.target as Element)
    way = typeof may === "number" ? may : by.way
    from = may ? e.touches[0] : undefined
  }
  const move = (e: TouchEvent) => {
    if (!from) return
    const raw = along(e.touches[0])
    if (!on) {
      const aside = Math.abs(across(e.touches[0]))
      if (Math.abs(raw) < SLOP && aside < SLOP) return
      // The system scrolls already, or the finger goes another way.
      if (
        !e.cancelable ||
        aside > Math.abs(raw) ||
        (way && Math.sign(raw) !== way)
      ) {
        from = undefined
        return
      }
      on = true
      skip = Math.sign(raw) * SLOP
      last = []
      by.begin?.()
    }
    if (e.cancelable) e.preventDefault()
    const now = raw - skip
    last.push({ at: now, time: e.timeStamp })
    while (last.length > 2 && e.timeStamp - last[0].time > 90) last.shift()
    by.move(now)
  }
  const up = (e: TouchEvent) => {
    if (on && from) {
      const first = last[0]
      const end = last[last.length - 1]
      const spent = end.time - first.time
      // A finger that has rested before it left throws nothing.
      const rested = e.timeStamp - end.time > 80
      by.end(end.at, spent > 0 && !rested ? (end.at - first.at) / spent : 0)
    }
    from = undefined
    on = false
  }
  box.addEventListener("touchstart", down, { passive: true })
  box.addEventListener("touchmove", move, { passive: false })
  box.addEventListener("touchend", up)
  box.addEventListener("touchcancel", up)
  return () => {
    box.removeEventListener("touchstart", down)
    box.removeEventListener("touchmove", move)
    box.removeEventListener("touchend", up)
    box.removeEventListener("touchcancel", up)
  }
}

// A message pulled to the left is answered.
export function useAnswerPull(
  ref: RefObject<HTMLElement | null>,
  answer: (id: number) => (() => void) | undefined,
) {
  const now = useRef(answer)
  now.current = answer
  useEffect(() => {
    if (!ref.current || !phone) return
    const FAR = 54
    let row: HTMLElement | null = null
    let run: (() => void) | undefined
    let far = false
    // The bubble that is on its way back can be caught again.
    let mine: { row: HTMLElement; arrow: HTMLElement; way: Glide } | undefined
    let from = 0
    const drop = () => {
      mine?.way.put(0)
      mine?.arrow.remove()
      mine = undefined
    }
    return pull(ref.current, {
      axis: "x",
      way: -1,
      start(_, target) {
        if (target.closest("input, .wave, [data-own]")) return false
        row = target.closest<HTMLElement>(".entry")
        const id = row?.querySelector<HTMLElement>("[data-mid]")?.dataset.mid
        run = id ? now.current(Number(id)) : undefined
        return !!run
      },
      begin() {
        far = false
        if (mine?.row !== row) drop()
        mine?.way.stop()
        from = mine?.way.state[0] ?? 0
      },
      move(x) {
        if (!mine) {
          const arrow = document.createElement("i")
          arrow.className = "answering"
          arrow.innerHTML =
            '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7 4 12l5 5M4.500 12H14a6 6 0 0 1 6 6"/></svg>'
          row!.style.position = "relative"
          row!.append(arrow)
          const share = (way: number) => Math.min(1, Math.max(0, way / FAR))
          const way = new Glide(
            [
              {
                node: row!.querySelector<HTMLElement>("[data-mid]")!,
                key: "transform",
                at: (v) => (v ? `translateX(${-v}px)` : "none"),
              },
              { node: arrow, key: "opacity", at: (v) => String(share(v)) },
              {
                node: arrow,
                key: "transform",
                at: (v) => `scale(${0.4 + share(v) * 0.6})`,
              },
            ],
            0,
            0.3,
          )
          mine = { row: row!, arrow, way }
        }
        // After the mark it follows the finger more and more unwillingly.
        const by = Math.max(0, from - x)
        const at = by > FAR ? FAR + rubber(by - FAR, 46) : by
        mine.way.put(at)
        if (at >= FAR !== far) {
          far = !far
          mine.arrow.toggleAttribute("data-far", far)
          if (far) tap()
        }
      },
      end(_, speed) {
        mine?.way.go(0, springs.back, { speed: -speed * 1000, done: drop })
        if (far) run?.()
      },
    })
  }, [])
}
