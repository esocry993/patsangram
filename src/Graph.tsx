import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react"
import {
  beside,
  compact,
  moment,
  peak,
  period,
  sides,
  ticks,
  total,
  type Plot,
  type Series,
} from "./plot"

const HIGH = 168
const FOOT = 22
const HEAD = 14
const STRIP = 38

type Range = [number, number]
const limit = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))

// The marks of one picture, without axes: also used for the small one below.
function Marks({
  plot,
  series,
  from,
  to,
  top,
  floor = 0,
  width,
  height,
  thin,
}: {
  plot: Plot
  series: Series[]
  from: number
  to: number
  top: number
  floor?: number
  width: number
  height: number
  thin?: boolean
}) {
  const bars = series.some((s) => s.kind === "bar")
  const count = to - from
  // Bars stand in the middle of their own place, lines go from edge to edge.
  const slot = bars ? width / (count + 1) : width / Math.max(1, count)
  const at = (i: number) => (i - from) * slot + (bars ? slot / 2 : 0)
  const y = (v: number) =>
    height - (top > floor ? ((v - floor) / (top - floor)) * height : 0)
  // One step beyond the edges, so that the lines are not cut before them.
  const a = Math.max(0, from - 1)
  const b = Math.min(plot.x.length - 1, to + 1)
  const steps = Array.from({ length: b - a + 1 }, (_, i) => a + i)
  const share = (v: number, i: number) => {
    if (!plot.percent) return v
    const all = total(series, i)
    return all ? (v / all) * 100 : 0
  }
  const below = (n: number, i: number) =>
    plot.stacked ? share(total(series.slice(0, n), i), i) : 0
  if (bars) {
    const wide = Math.min(24, Math.max(1, slot - (slot > 5 ? 2 : 0.5)))
    return (
      <>
        {series.map((s, n) => (
          <path
            key={s.name + n}
            fill={s.color || "var(--accent)"}
            d={steps
              .map((i) => {
                const low = below(n, i)
                const v = share(s.values[i], i)
                if (!v) return ""
                const [t, u] = [y(low + v), y(low)]
                const h = Math.max(1, u - t - (n && u - t > 3 ? 1.5 : 0))
                // Only the last part of a bar has round corners.
                const last =
                  !plot.stacked ||
                  series.slice(n + 1).every((o) => !o.values[i])
                const r = last && !thin ? Math.min(3, wide / 2, h) : 0
                const x = at(i) - wide / 2
                return `M${x} ${t + h}V${t + r}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}V${t + h}Z`
              })
              .join("")}
          />
        ))}
      </>
    )
  }
  const line = (f: (i: number) => number, back = false) =>
    (back ? [...steps].reverse() : steps)
      .map((i) => `${at(i).toFixed(1)} ${y(f(i)).toFixed(1)}`)
      .join("L")
  return (
    <>
      {series.map((s, n) =>
        plot.stacked ? (
          <path
            key={s.name + n}
            fill={s.color || "var(--accent)"}
            fillOpacity={0.85}
            stroke={thin ? "none" : "var(--card)"}
            strokeWidth={1}
            d={`M${line((i) => below(n, i) + share(s.values[i], i))}L${line((i) => below(n, i), true)}Z`}
          />
        ) : (
          <path
            key={s.name + n}
            fill="none"
            stroke={s.color || "var(--accent)"}
            strokeWidth={thin ? 1 : 2}
            strokeLinejoin="round"
            strokeLinecap="round"
            d={"M" + line((i) => s.values[i])}
          />
        ),
      )}
    </>
  )
}

function Panel({
  plot,
  series,
  range: [from, to],
  width: whole,
  point,
  hover,
}: {
  plot: Plot
  series: Series[]
  range: Range
  width: number
  point?: number
  hover: (i?: number) => void
}) {
  const clip = useId()
  const [near, far] = sides(plot, series, from, to)
  const marks = plot.percent
    ? [0, 25, 50, 75, 100]
    : ticks(
        peak(plot, near, from, to),
        plot.stacked || plot.apart || near.some((s) => s.kind !== "line")
          ? 0
          : Math.min(...near.flatMap((s) => s.values.slice(from, to + 1))),
      )
  const top = marks[marks.length - 1]
  const floor = marks[0]
  // The numbers stand beside the picture, not on it.
  const number = (v: number) => compact(v) + (plot.percent ? "%" : "")
  const gap =
    Math.max(...marks.map((v) => number(v).length)) * 6.4 +
    (plot.percent ? 14 : 9)
  const other = far.length
    ? beside(peak(plot, far, from, to), marks.length - 1)
    : []
  const right = other.length
    ? Math.max(...other.map((v) => compact(v).length)) * 6.4 + 9
    : 0
  const width = whole - gap - right
  const height = HIGH - FOOT - HEAD
  const y = (v: number) =>
    HEAD + height - ((v - floor) / (top - floor)) * height
  const beyond = (v: number) =>
    HEAD + height - (v / other[other.length - 1]) * height
  const bars = series.some((s) => s.kind === "bar")
  const count = to - from
  const slot = bars ? width / (count + 1) : width / Math.max(1, count)
  const x = (i: number) => (i - from) * slot + (bars ? slot / 2 : 0)
  // As many dates as fit side by side.
  const step = Math.max(1, Math.ceil((count + 1) / Math.max(2, width / 88)))
  const dates = []
  for (let i = from + Math.floor((count % step) / 2); i <= to; i += step)
    dates.push(i)
  const track = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const spot = (e.clientX - box.left - gap) / slot - (bars ? 0.5 : 0)
    hover(limit(from + Math.round(spot), from, to))
  }
  const shown = point !== undefined && point >= from && point <= to
  return (
    <svg
      className="graph-panel"
      width={whole}
      height={HIGH}
      role="img"
      aria-label={series.map((s) => s.name).join(", ")}
      onPointerMove={track}
      onPointerDown={track}
      onPointerLeave={() => hover(undefined)}
    >
      <defs>
        <clipPath id={clip}>
          <rect x={gap} y={HEAD - 2} width={width} height={height + 4} />
        </clipPath>
      </defs>
      {marks.map((v) => (
        <line
          key={v}
          className="graph-grid"
          x1={gap}
          x2={whole - right}
          y1={y(v)}
          y2={y(v)}
        />
      ))}
      <g clipPath={`url(#${clip})`}>
        <g transform={`translate(${gap} ${HEAD})`}>
          <Marks
            plot={plot}
            series={near}
            from={from}
            to={to}
            top={top}
            floor={floor}
            width={width}
            height={height}
          />
          {far.length > 0 && (
            <Marks
              plot={plot}
              series={far}
              from={from}
              to={to}
              top={other[other.length - 1]}
              width={width}
              height={height}
            />
          )}
        </g>
      </g>
      {marks.map((v) => (
        <text
          key={v}
          className="graph-number"
          x={gap - 8}
          y={y(v) + 4}
          // With two scales the colour tells whose numbers these are.
          style={right ? { fill: near[0].color } : undefined}
        >
          {number(v)}
        </text>
      ))}
      {other.map((v) => (
        <text
          key={v}
          className="graph-number beside"
          x={whole - right + 8}
          y={beyond(v) + 4}
          style={{ fill: far[0].color }}
        >
          {compact(v)}
        </text>
      ))}
      {dates.map((i) => {
        const middle = limit(gap + x(i), gap + 14, whole - Math.max(right, 22))
        return (
          <text key={i} className="graph-date" x={middle} y={HIGH - 6}>
            {moment(plot, i)}
          </text>
        )
      })}
      {shown && (
        <>
          <line
            className="graph-cross"
            x1={gap + x(point)}
            x2={gap + x(point)}
            y1={HEAD}
            y2={HEAD + height}
          />
          {!plot.stacked &&
            !bars &&
            series.map((s, n) => (
              <circle
                key={n}
                cx={gap + x(point)}
                cy={(far.includes(s) ? beyond : y)(s.values[point])}
                r={4}
                fill={s.color || "var(--accent)"}
                stroke="var(--card)"
                strokeWidth={2}
              />
            ))}
        </>
      )}
    </svg>
  )
}

// The whole time below the picture: the light part is what is shown above.
function Strip({
  plot,
  series,
  range,
  width,
  set,
}: {
  plot: Plot
  series: Series[]
  range: Range
  width: number
  set: (r: Range) => void
}) {
  const last = plot.x.length - 1
  const least = Math.min(last, 4)
  const held = useRef<{ part: "from" | "to" | "all"; x: number; was: Range }>(
    undefined,
  )
  const at = (i: number) => (i / last) * width
  const grab = (part: "from" | "to" | "all") => (e: PointerEvent) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { part, x: e.clientX, was: range }
  }
  const move = (e: PointerEvent) => {
    const h = held.current
    if (!h || e.buttons !== 1) return
    const by = Math.round(((e.clientX - h.x) / width) * last)
    const [a, b] = h.was
    if (h.part === "from") set([limit(a + by, 0, b - least), b])
    else if (h.part === "to") set([a, limit(b + by, a + least, last)])
    else {
      const shift = limit(by, -a, last - b)
      set([a + shift, b + shift])
    }
  }
  const [a, b] = range
  const parts = sides(plot, series, 0, last).filter((p) => p.length > 0)
  return (
    <div className="graph-strip" style={{ width, height: STRIP }}>
      <svg width={width} height={STRIP} aria-hidden>
        {parts.map((p, i) => (
          <g key={i} transform="translate(0 4)">
            <Marks
              plot={plot}
              series={p}
              from={0}
              to={last}
              top={peak(plot, p, 0, last) || 1}
              width={width}
              height={STRIP - 8}
              thin
            />
          </g>
        ))}
      </svg>
      <i style={{ left: 0, width: at(a) }} />
      <i style={{ right: 0, width: width - at(b) }} />
      <div
        className="graph-window"
        style={{ left: at(a), width: at(b) - at(a) }}
        onPointerDown={grab("all")}
        onPointerMove={move}
      >
        <button
          type="button"
          aria-label="Начало"
          onPointerDown={grab("from")}
          onPointerMove={move}
          onKeyDown={(e) => {
            const by =
              e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
            if (by) set([limit(a + by, 0, b - least), b])
          }}
        />
        <button
          type="button"
          aria-label="Конец"
          onPointerDown={grab("to")}
          onPointerMove={move}
          onKeyDown={(e) => {
            const by =
              e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
            if (by) set([a, limit(b + by, a + least, last)])
          }}
        />
      </div>
    </div>
  )
}

export function Graph({ plot }: { plot: Plot }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const last = plot.x.length - 1
  const [range, setRange] = useState<Range>([
    last > 60 ? Math.round(last * 0.55) : 0,
    last,
  ])
  const [off, setOff] = useState<number[]>([])
  const [point, setPoint] = useState<number>()
  useEffect(() => {
    const watcher = new ResizeObserver(([e]) =>
      setWidth(Math.round(e.contentRect.width)),
    )
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [])
  const series = useMemo(
    () => plot.series.filter((_, i) => !off.includes(i)),
    [plot, off],
  )
  const several = plot.series.length > 1
  const seen = point !== undefined && point >= range[0] && point <= range[1]
  const all = seen && plot.stacked ? total(series, point) : 0
  const side =
    seen && (point - range[0]) / Math.max(1, range[1] - range[0]) > 0.5
  return (
    <div className="graph" ref={box}>
      <small>{period(plot, ...range)}</small>
      {width > 0 && (
        <>
          <div className="graph-view">
            <Panel
              plot={plot}
              series={series}
              range={range}
              width={width}
              point={point}
              hover={setPoint}
            />
            {seen && (
              <div className="graph-tip" data-side={side || undefined}>
                <small>{moment(plot, point, true)}</small>
                {series.map((s, i) => (
                  <span key={i}>
                    <i style={{ background: s.color || "var(--accent)" }} />
                    <b>
                      {s.values[point].toLocaleString("ru")}
                      {plot.percent &&
                        all > 0 &&
                        ` (${Math.round((s.values[point] / all) * 100)}%)`}
                    </b>
                    {s.name}
                  </span>
                ))}
              </div>
            )}
          </div>
          {last > 6 && plot.unit !== "hour" && (
            <Strip
              plot={plot}
              series={series}
              range={range}
              width={width}
              set={setRange}
            />
          )}
        </>
      )}
      {several && (
        <div className="graph-names">
          {plot.series.map((s, i) => (
            <button
              key={i}
              aria-pressed={!off.includes(i)}
              onClick={() =>
                setOff((old) =>
                  old.includes(i)
                    ? old.filter((x) => x !== i)
                    : // One line always stays.
                      old.length < plot.series.length - 1
                      ? [...old, i]
                      : old,
                )
              }
            >
              <i style={{ background: s.color || "var(--accent)" }} />
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
