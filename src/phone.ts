import { invoke } from "@tauri-apps/api/core"
import { useEffect, useRef, type RefObject } from "react"
import { still } from "./motion"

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
export const pick = (accept = "") =>
  new Promise<File | undefined>((done) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = accept
    input.onchange = () => done(input.files?.[0])
    input.oncancel = () => done(undefined)
    input.click()
  })

export const EASE = "cubic-bezier(0.32, 0.72, 0, 1)"
const HOLD = 400

export function setup() {
  if (!phone) return
  root.dataset.phone = ""
  // The page ends where the keyboard begins.
  const screen = window.visualViewport
  const fit = () => {
    const height = screen?.height ?? window.innerHeight
    root.style.setProperty("--height", height + "px")
    root.toggleAttribute("data-keys", window.innerHeight - height > 120)
    window.scrollTo(0, 0)
  }
  fit()
  screen?.addEventListener("resize", fit)
  screen?.addEventListener("scroll", fit)
  const seen = () =>
    void invoke("awake", { on: !document.hidden }).catch(() => {})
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
  let from: Touch | undefined
  const stop = () => {
    clearTimeout(timer)
    from = undefined
  }
  const opened = () => document.querySelectorAll("dialog[open]").length
  window.addEventListener(
    "touchstart",
    (e) => {
      stop()
      used = false
      const target = e.target as Element
      if (e.touches.length > 1 || target.closest("input, textarea, [data-own]"))
        return
      from = e.touches[0]
      const { clientX, clientY } = from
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
        }, 60)
      }, HOLD)
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    "touchmove",
    (e) => {
      const now = e.touches[0]
      if (
        from &&
        Math.hypot(now.clientX - from.clientX, now.clientY - from.clientY) > 9
      )
        stop()
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    "touchcancel",
    () => {
      stop()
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
        e.preventDefault()
        left = Date.now()
      }
      used = false
    },
    { passive: false, capture: true },
  )
}

type Pull = {
  // Whether this finger may pull at all.
  start: (at: Touch, target: Element) => boolean
  // How far the finger is, along the axis.
  move: (by: number) => void
  end: (by: number, speed: number) => void
  axis: "x" | "y"
  // -1 for up and left, 1 for down and right.
  way: 1 | -1 | 0
}
// One finger pulls something in one direction. Whatever scrolls the other way is not held.
export function pull(box: HTMLElement, by: Pull) {
  let from: Touch | undefined
  let on = false
  let last = { at: 0, time: 0, speed: 0 }
  const along = (t: Touch) =>
    by.axis === "x" ? t.clientX - from!.clientX : t.clientY - from!.clientY
  const across = (t: Touch) =>
    by.axis === "x" ? t.clientY - from!.clientY : t.clientX - from!.clientX
  const down = (e: TouchEvent) => {
    on = false
    from =
      e.touches.length === 1 && by.start(e.touches[0], e.target as Element)
        ? e.touches[0]
        : undefined
  }
  const move = (e: TouchEvent) => {
    if (!from) return
    const now = along(e.touches[0])
    if (!on) {
      const aside = Math.abs(across(e.touches[0]))
      if (Math.abs(now) < 8 && aside < 8) return
      if (aside > Math.abs(now) || (by.way && Math.sign(now) !== by.way)) {
        from = undefined
        return
      }
      on = true
      last = { at: now, time: e.timeStamp, speed: 0 }
    }
    if (e.cancelable) e.preventDefault()
    const spent = e.timeStamp - last.time
    if (spent > 0)
      last = {
        at: now,
        time: e.timeStamp,
        speed: (now - last.at) / spent,
      }
    by.move(now)
  }
  const up = () => {
    if (on && from) by.end(last.at, last.speed)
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

// The list is back before Telegram has answered that the chat is closed.
function uncover(list: HTMLElement, from: string, duration: number) {
  list.style.transition = "none"
  list.style.transform = "none"
  list.animate({ transform: [from, "none"] }, { duration, easing: EASE })
}
// The open chat lies on the list. A finger from the left edge takes it away.
export function leave(box: HTMLElement | null, done: () => void) {
  const list = box?.previousElementSibling as HTMLElement | null
  if (!box || !phone || still()) return done()
  const time = { duration: 260, easing: EASE, fill: "forwards" } as const
  if (list) uncover(list, "translateX(-28%)", 260)
  void box
    .animate({ transform: "translateX(100%)" }, time)
    .finished.then(done, done)
}
export function useSwipeBack(
  ref: RefObject<HTMLElement | null>,
  chat: number,
  back: () => void,
) {
  useEffect(() => {
    const box = ref.current
    if (!box || !phone) return
    const list = box.previousElementSibling as HTMLElement
    const place = (x: number) => {
      box.style.transform = x ? `translateX(${x}px)` : ""
      list.style.transform = x
        ? `translateX(${(x / box.offsetWidth - 1) * 28}%)`
        : ""
    }
    list.style.transform = list.style.transition = ""
    const off = pull(box, {
      axis: "x",
      way: 1,
      start: (at) => at.clientX < 32,
      move: (x) => place(Math.max(0, x)),
      end(x, speed) {
        const go = x > box.offsetWidth * 0.4 || speed > 0.45
        const time = { duration: go ? 200 : 240, easing: EASE }
        const from = box.style.transform
        const under = list.style.transform
        place(0)
        if (go) uncover(list, under, time.duration)
        else list.animate({ transform: [under, "translateX(-28%)"] }, time)
        const moving = box.animate(
          { transform: [from, go ? "translateX(100%)" : "none"] },
          { ...time, fill: go ? "forwards" : "none" },
        )
        if (go) void moving.finished.then(back, back)
      },
    })
    return off
  }, [chat])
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
    let arrow: HTMLElement | undefined
    let run: (() => void) | undefined
    let far = false
    return pull(ref.current, {
      axis: "x",
      way: -1,
      start(_, target) {
        if (target.closest("input, .wave, [data-own]")) return false
        row = target.closest<HTMLElement>(".entry")
        const id = row?.querySelector<HTMLElement>("[data-mid]")?.dataset.mid
        run = id ? now.current(Number(id)) : undefined
        far = false
        return !!run
      },
      move(x) {
        if (!arrow) {
          arrow = document.createElement("i")
          arrow.className = "answering"
          arrow.innerHTML =
            '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7 4 12l5 5M4.500 12H14a6 6 0 0 1 6 6"/></svg>'
          row!.style.position = "relative"
          row!.append(arrow)
        }
        // It follows the finger more and more unwillingly.
        const way = Math.min(84, Math.max(0, -x) * 0.75)
        const bubble = row!.querySelector<HTMLElement>("[data-mid]")!
        bubble.style.transform = `translateX(${-way}px)`
        arrow.style.opacity = String(Math.min(1, way / FAR))
        arrow.style.scale = String(Math.min(1, 0.5 + way / FAR / 2))
        if (way >= FAR !== far) {
          far = !far
          if (far) tap()
        }
      },
      end() {
        const bubble = row!.querySelector<HTMLElement>("[data-mid]")!
        const from = bubble.style.transform
        bubble.style.transform = ""
        bubble.animate(
          { transform: [from, "none"] },
          { duration: 240, easing: EASE },
        )
        const gone = arrow
        arrow = undefined
        void gone
          ?.animate({ opacity: 0 }, { duration: 160 })
          .finished.finally(() => gone.remove())
        if (far) run?.()
      },
    })
  }, [])
}

// A window from below is pulled away by its top, or by its content when that is at its start.
export function usePullDown(
  ref: RefObject<HTMLElement | null>,
  close: () => void,
  on: boolean,
) {
  const now = useRef(close)
  now.current = close
  useEffect(() => {
    const box = ref.current
    if (!box || !phone || !on) return
    return pull(box, {
      axis: "y",
      way: 1,
      start(_, target) {
        if (target.closest("input, textarea, [data-own]")) return false
        for (
          let e: Element | null = target;
          e && e !== box;
          e = e.parentElement
        )
          if (e.scrollTop > 0) return false
        return box.contains(target)
      },
      move: (y) => {
        box.style.transform = `translateY(${Math.max(0, y)}px)`
      },
      end(y, speed) {
        const from = box.style.transform
        box.style.transform = ""
        if (y > 110 || speed > 0.5) return now.current()
        box.animate(
          { transform: [from, "none"] },
          { duration: 240, easing: EASE },
        )
      },
    })
  }, [on])
}
