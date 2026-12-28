// Who has stories now, on the phone: small faces beside the title, and a row of large ones
// that comes when the list is pulled down from its top.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import type { Strip } from "./inbox"
import { still } from "./motion"
import { pull, tap } from "./phone"
import { clean } from "./settings"
import { Glide, rubber, springs } from "./spring"
import { StoryView } from "./StoryView"

// As high as .strips in phone.css.
const HIGH = 96

// One arc for every story, those that have been seen are pale.
function Ring({ of: { count, fresh } }: { of: Strip }) {
  const n = Math.min(count, 24)
  const seen = Math.max(0, n - fresh)
  const round = 100
  const gap = n > 1 ? Math.min(5, 60 / n) : 0
  const arc = (from: number, to: number) => (
    <path
      key={from}
      d="M33 2a31 31 0 1 1-.01 0"
      pathLength={round}
      strokeDasharray={`${to - from - gap} ${round}`}
      strokeDashoffset={-(from + gap / 2)}
      className={from < (seen * round) / n - 0.01 ? "seen" : undefined}
    />
  )
  return (
    <svg className="strip-ring" viewBox="0 0 66 66" aria-hidden>
      <defs>
        <linearGradient id="strip-new" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3fdf8f" />
          <stop offset="1" stopColor="#2f9bff" />
        </linearGradient>
      </defs>
      {Array.from({ length: n }, (_, i) =>
        arc((i * round) / n, ((i + 1) * round) / n),
      )}
    </svg>
  )
}

// How far the row is open follows the finger, everything in the list moves with it.
export function useStrips(
  side: React.RefObject<HTMLElement | null>,
  some: boolean,
  closed: boolean,
) {
  const [open, setOpen] = useState(false)
  const glide = useRef<Glide>(undefined)
  const go = (to: 0 | 1, speed?: number) => {
    const g = glide.current
    if (!g) return
    setOpen(to === 1)
    if (still()) g.put(to)
    else g.go(to, springs.sheet, { speed })
  }
  useLayoutEffect(() => {
    const box = side.current
    if (!some || !box) return
    const get = (name: string) => box.querySelector<HTMLElement>(name)
    const down = [get(".dialog-list"), get(".folders"), get(".home-shade")]
    const row = get(".strips")!
    const small = get(".strip-few")!
    glide.current = new Glide(
      [
        ...down.flatMap((node) =>
          node
            ? [
                {
                  node,
                  key: "translate" as const,
                  at: (v: number) => (v ? `0 ${v * HIGH}px` : "none"),
                },
              ]
            : [],
        ),
        {
          node: row,
          key: "transform",
          at: (v) =>
            `translateY(${(Math.min(1, v) - 1) * 34}px) scale(${0.45 + 0.55 * Math.min(1, v)})`,
        },
        {
          node: row,
          key: "opacity",
          at: (v) => String(Math.max(0, Math.min(1, v * 1.5 - 0.5))),
        },
        {
          node: small,
          key: "opacity",
          at: (v) => String(Math.max(0, 1 - v * 2.5)),
        },
      ],
      0,
    )
    let from = 0
    let far = false
    const off = pull(box, {
      axis: "y",
      way: 0,
      start(_, target) {
        if (!target.closest(".dialog-list, .strips, .folders")) return false
        const top = box.querySelector("[data-virtuoso-scroller]")?.scrollTop
        if (top === undefined || top > 0) return false
        // An open row is pushed away upwards, a closed one only comes from above.
        return glide.current!.goal > 0.5 || 1
      },
      begin() {
        glide.current!.stop()
        from = glide.current!.state[0]
        far = from > 0.5
      },
      move(y) {
        const at = from * HIGH + y
        const v =
          at <= 0
            ? 0
            : at < HIGH
              ? // It gives way slowly at first, so that it does not open by chance.
                from
                ? at / HIGH
                : (at / HIGH) ** 1.25
              : 1 + rubber(at - HIGH, 90) / HIGH
        glide.current!.put(v)
        if (v > 0.5 !== far) {
          far = !far
          tap()
        }
      },
      end(y, speed) {
        const v = glide.current!.state[0]
        const to = speed > 0.35 ? 1 : speed < -0.35 ? 0 : v > 0.5 ? 1 : 0
        go(to, (speed * 1000) / HIGH)
      },
    })
    return () => {
      off()
      glide.current?.put(0)
      glide.current = undefined
      setOpen(false)
    }
  }, [some])
  useEffect(() => {
    if (closed && open) go(0)
  }, [closed])
  return { open, go }
}

export function StripFew({ of, open }: { of: Strip[]; open: () => void }) {
  const fresh = of.filter((s) => s.fresh > 0)
  const few = (fresh.length ? fresh : of).slice(0, 3)
  return (
    <button
      className="strip-few"
      data-new={fresh.length > 0 || undefined}
      aria-label={"Истории: " + of.length}
      onClick={open}
    >
      {few.map((s) => (
        <Avatar key={s.id} chat={s} />
      ))}
    </button>
  )
}

export function StripRow({
  of,
  me,
  open,
  report,
}: {
  of: Strip[]
  me: number
  open: boolean
  report: (text: string) => void
}) {
  // The order changes while they are looked at, the row that was pressed stays.
  const [shown, setShown] = useState<{ people: Strip[]; start: number }>()
  const row = useRef<HTMLDivElement>(null)
  return (
    <div
      className="strips"
      role="group"
      aria-label="Истории"
      inert={!open}
      ref={row}
    >
      {of.map((s, i) => (
        <button
          key={s.id}
          data-strip={s.id}
          aria-label={
            (s.id === me ? "Моя история" : clean(s.title)) +
            (s.fresh ? `, новых: ${s.fresh}` : "")
          }
          onClick={() => setShown({ people: of, start: i })}
        >
          <span>
            <Ring of={s} />
            <Avatar chat={s} />
          </span>
          <small dir="auto">
            {s.id === me ? "Моя история" : clean(s.title)}
          </small>
        </button>
      ))}
      {shown && (
        <StoryView
          {...shown}
          me={me}
          from={(id) =>
            row.current?.querySelector(`[data-strip="${id}"] .avatar`)
          }
          report={report}
          close={() => setShown(undefined)}
        />
      )}
    </div>
  )
}
