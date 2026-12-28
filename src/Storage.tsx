import { useEffect, useMemo, useRef, useState } from "react"
import lad from "./assets/lad.svg?raw"
import { Group } from "./Options"
import { still } from "./motion"
import { get } from "./native"
import { tap } from "./phone"
import { change, settings, useSettings } from "./settings"
import { size } from "./when"

type Stats = {
  by_chat: {
    by_file_type: { file_type: { "@type": string }; size: number }[]
  }[]
}
// What lies on the phone, by what a person calls it. Whatever is not named is the rest.
const KINDS: { name: string; tone: string; types: string[] }[] = [
  {
    name: "Видео",
    tone: "#4a7dff",
    types: ["Video", "VideoNote", "Animation"],
  },
  { name: "Фото", tone: "#27b36a", types: ["Photo"] },
  { name: "Файлы", tone: "#f2912b", types: ["Document"] },
  {
    name: "Голосовые и музыка",
    tone: "#8d62f0",
    types: ["VoiceNote", "Audio"],
  },
  { name: "Истории", tone: "#ee4b7c", types: ["PhotoStory", "VideoStory"] },
  { name: "Стикеры", tone: "#1fb3c8", types: ["Sticker"] },
  { name: "Остальное", tone: "#8a94a1", types: [] },
]
const REST = KINDS.length - 1
type Part = { size: number; types: string[] }
function sorted(stats: Stats): Part[] {
  const all: Part[] = KINDS.map(() => ({ size: 0, types: [] }))
  for (const chat of stats.by_chat)
    for (const { file_type, size } of chat.by_file_type) {
      const type = file_type["@type"]
      const at = KINDS.findIndex((k) =>
        k.types.some((t) => type === "fileType" + t),
      )
      const part = all[at < 0 ? REST : at]
      part.size += size
      if (!part.types.includes(type)) part.types.push(type)
    }
  return all
}
export const sweep = (types: string[], days = 0) =>
  get<Stats>("optimizeStorage", {
    // Without a number TDLib takes its own limit, and that is only a hundred megabytes.
    size: days ? Number.MAX_SAFE_INTEGER : 0,
    count: days ? 2147483647 : 0,
    ttl: days * 86400,
    immunity_delay: days ? 3600 : 0,
    file_types: types.map((t) => ({ "@type": t })),
    chat_ids: [],
    exclude_chat_ids: [],
    return_deleted_file_statistics: false,
    chat_limit: 0,
  })

// Once in every run of the program, when it has nothing else to do.
export const tidy = () => {
  const days = settings().keepDays
  if (days) void sweep([], days).catch(() => {})
}

// The numbers run to their new values, and the ring with them.
function useRun(values: number[]) {
  const [shown, setShown] = useState(() => values.map(() => 0))
  const now = useRef(shown)
  const goal = values.join()
  useEffect(() => {
    const from = now.current
    const began = performance.now()
    let frame = 0
    const step = () => {
      const t = still() ? 1 : Math.min(1, (performance.now() - began) / 900)
      const k = 1 - (1 - t) ** 4
      now.current = values.map((v, i) => from[i] + (v - from[i]) * k)
      setShown(now.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [goal])
  return shown
}

const RADIUS = 76
const spot = (turn: number, r: number) => {
  const a = (turn - 0.25) * 2 * Math.PI
  return [Math.cos(a) * r, Math.sin(a) * r]
}
function arc(from: number, to: number) {
  // A whole circle is not an arc.
  const end = Math.min(to, from + 0.9999)
  const [x1, y1] = spot(from, RADIUS)
  const [x2, y2] = spot(end, RADIUS)
  return `M${x1} ${y1}A${RADIUS} ${RADIUS} 0 ${end - from > 0.5 ? 1 : 0} 1 ${x2} ${y2}`
}
const share = (n: number) =>
  n < 0.001 ? "<0,1 %" : (n * 100).toFixed(1).replace(".", ",") + " %"

function Ring({ parts }: { parts: Part[] }) {
  const sizes = useRun(parts.map((p) => p.size))
  const total = sizes.reduce((a, b) => a + b, 0)
  const [at, setAt] = useState(-1)
  const box = useRef<SVGSVGElement>(null)
  let sum = 0
  const pieces = sizes.map((n) => {
    const from = sum
    sum += total ? n / total : 0
    return { from, to: sum, middle: (from + sum) / 2, part: sum - from }
  })
  const under = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const x = e.clientX - r.left - r.width / 2
    const y = e.clientY - r.top - r.height / 2
    if (Math.hypot(x, y) < r.width * 0.12) return -1
    const turn = (Math.atan2(y, x) / (2 * Math.PI) + 1.25) % 1
    return pieces.findIndex((p) => turn >= p.from && turn < p.to)
  }
  const point = (next: number) => {
    if (next === at) return
    setAt(next)
    if (next >= 0) tap()
  }
  const chosen = pieces[at]
  const [x, y] = chosen ? spot(chosen.middle, 106) : [0, 0]
  return (
    <div
      className="hoard"
      data-own
      data-chosen={chosen ? "" : undefined}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        const next = under(e)
        point(next === at ? -1 : next)
      }}
      onPointerMove={(e) => e.buttons && point(under(e))}
    >
      <svg viewBox="-120 -120 240 240" ref={box} aria-hidden>
        <circle className="hoard-bed" r={RADIUS} />
        {pieces.map((p, i) => {
          if (p.part < 0.0015) return null
          const [dx, dy] = spot(p.middle, i === at ? 7 : 0)
          const gap = p.part > 0.012 && p.part < 0.999 ? 0.0035 : 0
          const [tx, ty] = spot(p.middle, RADIUS)
          return (
            <g
              key={i}
              data-on={i === at || undefined}
              style={{ transform: `translate(${dx}px, ${dy}px)` }}
            >
              <path d={arc(p.from + gap, p.to - gap)} stroke={KINDS[i].tone} />
              {p.part > 0.075 && i !== at && (
                <text x={tx} y={ty}>
                  {Math.round(p.part * 100)}%
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <b>{size(chosen ? sizes[at] : total)}</b>
      {chosen && (
        <span
          className="hoard-name"
          style={{
            left: `calc(50% + ${x}px)`,
            top: `calc(50% + ${y}px)`,
          }}
        >
          {KINDS[at].name}
        </span>
      )}
    </div>
  )
}

const TERMS: [number, string][] = [
  [3, "Через 3 дня"],
  [7, "Через неделю"],
  [30, "Через месяц"],
  [0, "Никогда"],
]
export function Storage({ report }: { report: (text: string) => void }) {
  const [parts, setParts] = useState<Part[]>()
  const [off, setOff] = useState(() => new Set([REST]))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { keepDays } = useSettings()
  const load = () => {
    setFailed(false)
    get<Stats>("getStorageStatistics", { chat_limit: 0 })
      .then((s) => setParts(sorted(s)))
      .catch(() => setFailed(true))
  }
  useEffect(load, [])
  const total = useMemo(
    () => parts?.reduce((sum, p) => sum + p.size, 0) ?? 0,
    [parts],
  )
  const picked = parts?.filter((p, i) => p.size && !off.has(i)) ?? []
  const freed = picked.reduce((sum, p) => sum + p.size, 0)
  async function clear() {
    setBusy(true)
    // It is seen that something is done, however quick it was.
    const least = new Promise((done) => setTimeout(done, still() ? 0 : 1300))
    try {
      await sweep(picked.flatMap((p) => p.types))
      await least
      const left = sorted(
        await get<Stats>("getStorageStatistics", { chat_limit: 0 }),
      )
      setParts(left)
      const now = left.reduce((sum, p) => sum + p.size, 0)
      report(
        now < total
          ? `Освобождено ${size(total - now)}`
          : "Очищать было нечего: эти файлы сейчас нужны.",
      )
    } catch {
      report("Не удалось очистить. Попробуйте ещё раз.")
    } finally {
      setBusy(false)
    }
  }
  if (failed)
    return (
      <Group>
        <button className="wide" onClick={load}>
          Не удалось посчитать. Повторить
        </button>
      </Group>
    )
  return (
    <div className="storage" data-busy={busy || undefined}>
      <div className="storage-all" inert={busy}>
        <Ring parts={parts ?? KINDS.map(() => ({ size: 0, types: [] }))} />
        <p className="storage-word">
          {parts
            ? total
              ? "Столько занимают файлы из чатов на этом iPhone"
              : "Файлов из чатов на этом iPhone нет"
            : "Считаем файлы…"}
        </p>
        {total > 0 && (
          <Group>
            {parts!.map(
              (p, i) =>
                p.size > 0 && (
                  <label className="option storage-row" key={i}>
                    <input
                      type="checkbox"
                      checked={!off.has(i)}
                      style={{ "--tone": KINDS[i].tone } as React.CSSProperties}
                      onChange={() =>
                        setOff((old) => {
                          const next = new Set(old)
                          if (!next.delete(i)) next.add(i)
                          return next
                        })
                      }
                    />
                    <span>
                      {KINDS[i].name} <i>{share(p.size / total)}</i>
                    </span>
                    <em>{size(p.size)}</em>
                  </label>
                ),
            )}
            <button
              className="storage-go"
              disabled={!freed || busy}
              onClick={() => void clear()}
            >
              {freed ? `Очистить ${size(freed)}` : "Ничего не выбрано"}
            </button>
          </Group>
        )}
        <p className="note">
          Всё остаётся в Telegram и скачается снова, когда понадобится.
          Сохранённые удалённые сообщения и их файлы не трогаются.
        </p>
        <Group title="Хранить файлы">
          <label className="option">
            <span>
              Удалять с телефона
              <small>Если их не открывали дольше этого срока</small>
            </span>
            <select
              aria-label="Сколько хранить файлы"
              value={keepDays}
              onChange={(e) => {
                const days = Number(e.target.value)
                change({ keepDays: days })
                if (days) void sweep([], days).then(load, () => {})
              }}
            >
              {TERMS.map(([days, name]) => (
                <option key={days} value={days}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </Group>
      </div>
      {busy && (
        <div className="sweeping" role="status">
          <span dangerouslySetInnerHTML={{ __html: lad }} />
          <b>Подчищаем…</b>
          <i />
        </div>
      )}
    </div>
  )
}
