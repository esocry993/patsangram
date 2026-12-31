import { useLayoutEffect, useState, type RefObject } from "react"
import { calm } from "./reel"

// What the pointer or the keyboard has started plays to its end, wherever they are by then.
// It begins again only when they come anew after that.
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
    const stop = () => setLive(false)
    const play = () => {
      if (target.matches(":disabled, [data-away]") || calm() || document.hidden)
        return
      setLive(true)
    }
    const focus = () => {
      if (target.matches(":focus-visible")) play()
    }
    const controller = new AbortController()
    const { signal } = controller
    target.addEventListener("pointerenter", play, { signal })
    target.addEventListener("focus", focus, { signal })
    // A pressed gift flies into its window and has to be the picture that flies. In the window
    // itself a press does nothing.
    if (!target.matches(".gift-stage, .gift-show"))
      target.addEventListener("click", stop, { signal })
    if (target.matches(":hover, :focus-visible")) play()
    return () => {
      controller.abort()
      stop()
    }
  }, [enabled])
  return { live, played: () => setLive(false) }
}
