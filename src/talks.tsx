import {
  createContext,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { flushSync } from "react-dom"
import { command } from "./inbox"
import { swapping } from "./motion"

// Another chat is there at once, as in Telegram Desktop. Its messages take some frames to be laid
// out, so for that time there are two: the one that is seen stays as it is, and the next one is
// made under it, out of sight. Then they change places in one frame.
//
// It begins when the button of the mouse goes down. A click takes about a tenth of a second, and
// by its end the next chat is mostly ready. A press that turns out to be something else gives
// everything back, see Command::Touch in messages.rs.

// Whether this chat is still out of sight: nothing in it is read, and it asks for no keys.
export const Coming = createContext(false)

// The one that is seen is not drawn any more while the next one is being made.
export const Held = memo(
  function Held({ children }: { frozen?: boolean; children?: ReactNode }) {
    return children
  },
  (_, next) => !!next.frozen,
)

// What takes longer than this after the click is shown as it is, with outlines.
const LATE = 160

export function useStage(
  // The chat that is open by now, and whether another one may be tried before a click.
  now: number,
  ready: boolean,
) {
  const [front, setFront] = useState(now)
  // There is nothing to hold on to.
  if (front !== now && (!front || !now)) setFront(now)
  const press = useRef<{ chat: number; sure: boolean }>(undefined)
  const laid = useRef(0)
  const since = useRef(0)
  const latest = useRef({ now, front, ready })
  latest.current = { now, front, ready }
  const waits = () => {
    const p = press.current
    return p?.chat === latest.current.now && !p.sure
  }
  const show = () => {
    const { now, front } = latest.current
    if (now === front || waits()) return
    swapping(true)
    setFront(now)
  }
  useLayoutEffect(() => swapping(false), [front])
  useEffect(() => {
    if (now === front) return
    since.current = performance.now()
    const timer = setInterval(() => {
      if (waits()) since.current = performance.now()
      else if (performance.now() - since.current > LATE) flushSync(show)
    }, 30)
    return () => clearInterval(timer)
  }, [now, front])
  const end = useRef(() => {})
  useEffect(() => () => end.current(), [])
  function release() {
    end.current()
    const p = press.current
    if (!p || p.sure) return
    press.current = undefined
    command({ kind: "release" }).catch(() => {})
  }
  return {
    // The chat that is seen.
    front: front && now ? front : now,
    // The button went down on a chat in the list.
    touch(chat: number) {
      const { now, front, ready } = latest.current
      if (!ready || !now || now !== front || chat === now) return
      const own = (press.current = { chat, sure: false })
      laid.current = 0
      // The click comes right after this, if it comes.
      const up = () => void setTimeout(release)
      end.current()
      end.current = () => {
        window.removeEventListener("pointerup", up, true)
        window.removeEventListener("pointercancel", up, true)
        window.removeEventListener("blur", up)
      }
      window.addEventListener("pointerup", up, true)
      window.addEventListener("pointercancel", up, true)
      window.addEventListener("blur", up)
      command({ kind: "touch", chat }).catch(() => {
        if (press.current !== own) return
        press.current = undefined
        // It was clicked before it was refused.
        if (own.sure) command({ kind: "open", chat }).catch(() => {})
      })
    },
    release,
    // It was a click. Says whether the chat is open already.
    settle(chat: number) {
      const p = press.current
      if (p?.chat !== chat) {
        press.current = undefined
        return false
      }
      if (p.sure) return true
      end.current()
      p.sure = true
      since.current = performance.now()
      command({ kind: "settle" }).catch(() => {})
      if (laid.current === chat && latest.current.now === chat) flushSync(show)
      return true
    },
    // The messages of a chat stand in their places.
    laid(chat: number) {
      laid.current = chat
      if (chat === latest.current.now) show()
    },
  }
}
