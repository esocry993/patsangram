import { useLayoutEffect, type RefObject } from "react"

// What stays of the top of a profile when it is folded.
const BAR = 56
// How fast it goes on by itself: it is there in about a third of a second, without a swing.
const PULL = 17
const still = () => document.documentElement.hasAttribute("data-still")

// The folding itself is in profile.css and belongs to the scrolling. Here the sizes are
// measured, and a window that was let go half way goes on to the nearer end by itself.
export function useFold(hero: RefObject<HTMLElement | null>, on?: boolean) {
  useLayoutEffect(() => {
    const top = hero.current
    const box = top?.closest<HTMLElement>(".sheet-body")
    const place = top?.parentElement
    if (!on || !top || !box || !place) return
    let fold = 0
    let more = 0
    let soon = 0
    let sizes = ""
    function measure() {
      if (!top || !box || !place) return
      let now = ""
      const put = (e: HTMLElement, name: string, value: string) => {
        e.style.setProperty(name, value)
        now += value + " "
      }
      fold = Math.max(0, top.offsetHeight - BAR)
      put(top, "--fold", fold + "px")
      const from = (e: HTMLElement) => {
        let y = 0
        for (let at: HTMLElement | null = e; at && at !== top;) {
          y += at.offsetTop
          at = at.offsetParent as HTMLElement | null
        }
        return y
      }
      for (const row of top.children)
        if (row instanceof HTMLElement) put(row, "--at", from(row) + "px")
      for (const line of top.querySelectorAll<HTMLElement>(
        ".portrait > :is(h2, small)",
      ))
        put(line, "--mid", from(line) + line.offsetHeight / 2 + "px")
      // A long name leaves the buttons on both sides of it free.
      const name = top.querySelector<HTMLElement>(".portrait > h2")
      if (name)
        put(
          name,
          "--small",
          String(
            Math.min(
              0.86,
              (top.offsetWidth - 104) / name.offsetWidth,
              27 / name.offsetHeight,
            ),
          ),
        )
      // A page that is only a little longer than the window could not fold to the end.
      const rest = place.offsetHeight - more - box.clientHeight
      const next = rest > 0 && rest < fold ? Math.ceil(fold - rest) : 0
      if (next !== more) box.style.setProperty("--more", (more = next) + "px")
      // A page that has nowhere to scroll has no way for the top to go. The movements are tied
      // to the scrolling once the browser has drawn it: tied before that, they count from
      // a wrong place and stay moved.
      cancelAnimationFrame(soon)
      if (!fold || box.scrollHeight <= box.clientHeight)
        top.removeAttribute("data-folds")
      else if (!top.hasAttribute("data-folds"))
        soon = requestAnimationFrame(() => {
          soon = requestAnimationFrame(() => top.setAttribute("data-folds", ""))
        })
      else if ((now += box.scrollHeight) !== sizes) {
        // They begin where they began at first, whatever the sizes are now. So they are made anew,
        // within the same frame.
        top.removeAttribute("data-folds")
        void top.offsetHeight
        top.setAttribute("data-folds", "")
      }
      sizes = now
    }
    measure()
    const watcher = new ResizeObserver(measure)
    for (const e of [top, place, box, ...top.children]) watcher.observe(e)

    let last = box.scrollTop
    let down = true
    let frame = 0
    // One spring moves it, so a new turn of the wheel only bends the way it goes.
    let at = 0
    let speed = 0
    let goal = 0
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    function glide(to: number) {
      if (!box) return
      goal = Math.min(to, box.scrollHeight - box.clientHeight)
      if (still()) return void (box.scrollTop = goal)
      if (frame) return
      at = box.scrollTop
      speed = 0
      let put = at
      let before = performance.now()
      const step = (now: number) => {
        // Something else has moved the page: it stays where it was put.
        if (Math.abs(box.scrollTop - put) > 1.5) {
          frame = 0
          return settle()
        }
        // Small even steps, so that a late frame does not throw it over.
        for (let left = Math.min(64, Math.max(0, now - before)); left > 0;) {
          const dt = Math.min(4, left) / 1000
          speed += (PULL * PULL * (goal - at) - 2 * PULL * speed) * dt
          at += speed * dt
          left -= 4
        }
        before = now
        const there = Math.abs(goal - at) < 0.4 && Math.abs(speed) < 12
        box.scrollTop = there ? goal : at
        put = box.scrollTop
        frame = there ? 0 : requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }
    const moved = () => {
      const now = box.scrollTop
      if (now !== last) down = now > last
      last = now
    }
    // A touchpad or a finger let it go half way.
    const settle = () => {
      const now = box.scrollTop
      if (!frame && now > 0 && now < fold - 0.5) glide(down ? fold : 0)
    }
    // A wheel goes by leaps: one of them folds the whole top in one movement, the next go on
    // from there. A touchpad moves the page by itself, point by point.
    const wheel = (e: WheelEvent) => {
      const turn = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0
      if (e.defaultPrevented || e.ctrlKey || e.shiftKey) return
      if (!turn || turn % 120) return stop()
      const from = frame ? goal : box.scrollTop
      let to = from + e.deltaY
      if (e.deltaY > 0) {
        if (from >= fold && !frame) return
        to = Math.max(fold, to)
      } else {
        if (from > fold && to >= fold && !frame) return
        to = from > fold && to > 0 ? Math.max(fold, to) : 0
      }
      e.preventDefault()
      glide(to)
    }
    // A button that has folded away is shown again when the keyboard comes to it.
    const reached = (e: FocusEvent) => {
      if ((e.target as Element).matches(":focus-visible")) {
        stop()
        box.scrollTop = 0
      }
    }
    const hands = ["pointerdown", "touchstart", "keydown"] as const
    box.addEventListener("scroll", moved, { passive: true })
    box.addEventListener("scrollend", settle)
    box.addEventListener("wheel", wheel, { passive: false })
    top.addEventListener("focusin", reached)
    for (const name of hands)
      box.addEventListener(name, stop, { passive: true })
    return () => {
      stop()
      cancelAnimationFrame(soon)
      watcher.disconnect()
      box.style.removeProperty("--more")
      box.removeEventListener("scroll", moved)
      box.removeEventListener("scrollend", settle)
      box.removeEventListener("wheel", wheel)
      top.removeEventListener("focusin", reached)
      for (const name of hands) box.removeEventListener(name, stop)
    }
  }, [])
}
