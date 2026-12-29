import { useLayoutEffect, useState, type RefObject } from "react"
import { calm } from "./reel"

// A keyboard focus and a pointer can be on different gifts at the same time.
let stopCurrent: (() => void) | undefined
export function useGiftHover(
  box: RefObject<HTMLElement | null>,
  enabled = true,
) {
  const [live, setLive] = useState(false)
  useLayoutEffect(() => {
    const art = box.current
    if (!art || !enabled) return
    // The flying picture is transparent to pointer events. Its stage underneath
    // also handles the tilt, so both interactions share the same hit area.
    const target =
      art.closest<HTMLElement>(
        ".gifts > button, .gift-stage, .present, .own-badge, .name-badge",
      ) ??
      art.closest(".gift-scene")?.querySelector<HTMLElement>(".gift-show") ??
      art
    const stop = () => {
      if (stopCurrent === stop) stopCurrent = undefined
      setLive(false)
    }
    const play = () => {
      if (target.matches(":disabled, [data-away]") || calm() || document.hidden)
        return
      stopCurrent?.()
      stopCurrent = stop
      setLive(true)
    }
    const focus = () => {
      if (target.matches(":focus-visible")) play()
    }
    const controller = new AbortController()
    const { signal } = controller
    target.addEventListener("pointerenter", play, { signal })
    target.addEventListener("pointerleave", stop, { signal })
    target.addEventListener("pointercancel", stop, { signal })
    target.addEventListener("click", stop, { signal })
    target.addEventListener("focus", focus, { signal })
    target.addEventListener("blur", stop, { signal })
    if (target.matches(":hover, :focus-visible")) play()
    return () => {
      controller.abort()
      stop()
    }
  }, [enabled])
  return { live, played: () => setLive(false) }
}
