import { useEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import { Avatar } from "./Avatar"
import type { Dialog } from "./inbox"
import { fromBelow } from "./layers"
import { phone, pull, tap } from "./phone"
import { clean } from "./settings"
import { Glide, rubber, springs } from "./spring"

// How far the last messages have gone when letting go opens the next channel.
const FAR = 96

// At the end of a channel the next one with something new is pulled in from below.
export function NextUp({
  box,
  chat,
  dialogs,
  ready,
  open,
}: {
  box: RefObject<HTMLElement | null>
  chat: Dialog
  dialogs: Dialog[]
  // Nothing newer is left to read here.
  ready: boolean
  open: (id: number) => void
}) {
  const [next, setNext] = useState<Dialog | null>()
  const now = useRef({ dialogs, ready, open })
  now.current = { dialogs, ready, open }
  const own = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const area = box.current
    if (!phone || !area || chat.kind !== "channel") return
    let glide: Glide | undefined
    let to: Dialog | undefined
    let ripe = false
    let from = 0
    let timer = 0
    const list = () =>
      area.querySelector<HTMLElement>(":scope > .scroll-area:not(.cover)")
    const clear = () => {
      glide = undefined
      delete area.dataset.next
      setNext(undefined)
    }
    const turn = (on: boolean) => {
      ripe = on
      if (on) tap()
      area.dataset.next = on ? "ripe" : "turning"
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (glide && !ripe) area.dataset.next = "pull"
      }, 260)
    }
    const off = pull(area, {
      axis: "y",
      way: -1,
      start() {
        const scroller = list()?.querySelector("[data-virtuoso-scroller]")
        if (glide) return true
        if (!now.current.ready || !list()) return false
        if (!scroller) return true
        const { scrollHeight, clientHeight, scrollTop } = scroller
        return scrollHeight - clientHeight - scrollTop < 2
      },
      begin() {
        if (glide) {
          glide.stop()
          from = glide.state[0]
          return
        }
        from = 0
        ripe = false
        to = now.current.dialogs.find(
          (d) =>
            d.kind === "channel" &&
            d.id !== chat.id &&
            d.unread > 0 &&
            !d.archived,
        )
        area.dataset.next = "pull"
        flushSync(() => setNext(to ?? null))
        const pill = own.current!.querySelector<HTMLElement>(".next-pill")!
        glide = new Glide(
          [
            {
              node: list()!,
              key: "transform",
              at: (v) => (v ? `translateY(${-v}px)` : "none"),
            },
            {
              node: own.current!,
              key: "opacity",
              at: (v) => String(Math.min(1, Math.max(0, v / 34))),
            },
            {
              node: pill,
              key: "height",
              at: (v) => Math.max(74, v - 12) + "px",
            },
            {
              node: pill,
              key: "transform",
              at: (v) => `scale(${Math.min(1, Math.max(0.3, v / 88))})`,
            },
          ],
          0,
          0.3,
        )
      },
      move(y) {
        const way = Math.max(0, from - y)
        const at = rubber(way, 560)
        glide!.put(at)
        if (to && at >= FAR !== ripe) turn(!ripe)
      },
      end(_, speed) {
        const mine = glide!
        const back = () =>
          mine.go(0, springs.back, { speed: -speed * 600, done: clear })
        if (!ripe || !to) return back()
        fromBelow()
        now.current.open(to.id)
        // It did not open.
        setTimeout(() => glide === mine && area.isConnected && back(), 1200)
      },
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])
  if (next === undefined) return null
  return (
    <div className="next-up" ref={own} role="status">
      <span className="next-pill">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M12 19V5m-6 6 6-6 6 6" />
        </svg>
        {next && (
          <span className="next-face">
            <Avatar chat={next} />
            <em>{next.unread > 999 ? "999+" : next.unread}</em>
          </span>
        )}
      </span>
      {next && <b dir="auto">{clean(next.title)}</b>}
      <small>
        {next ? (
          <>
            <span>Потяните, чтобы открыть следующий канал</span>
            <span>Отпустите, чтобы открыть</span>
          </>
        ) : (
          <span>Непрочитанных каналов больше нет</span>
        )}
      </small>
    </div>
  )
}
