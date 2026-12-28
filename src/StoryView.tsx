// Stories on the phone: they go on by themselves, a press on a side leads further or back,
// a finger that rests stops them, a pull down puts them back into the face they came from.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Avatar } from "./Avatar"
import { command, explain, set, type Strip } from "./inbox"
import { Icon } from "./icons"
import { source } from "./Media"
import { still } from "./motion"
import { quietly } from "./native"
import { pull, tap } from "./phone"
import { clean } from "./settings"
import { Glide, springs } from "./spring"
import { live, type Live } from "./Stories"
import type { Item } from "./Shared"
import { stamp } from "./when"

const LOOK = 6000
const fetched = new Set<string>()
const bring = (item?: Item) => {
  const file = item?.file
  if (!file || file.ready || fetched.has(file.key)) return Promise.resolve()
  return quietly({ kind: "fetch", key: file.key }).then(
    () => void fetched.add(file.key),
  )
}

export function StoryView({
  people,
  start,
  from,
  me,
  report,
  close,
}: {
  people: Strip[]
  start: number
  // The face it grows out of.
  from: (id: number) => Element | null | undefined
  me: number
  report: (text: string) => void
  close: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const shade = useRef<HTMLElement>(null)
  const track = useRef<HTMLDivElement>(null)
  // Whose stories are shown, and which of them.
  const [who, setWho] = useState(start)
  const [held, setHeld] = useState(false)
  const away = useRef<Glide>(undefined)
  const slide = useRef<Glide>(undefined)
  const now = useRef({ who, leave: () => {} })

  // Into the face and out of it. 1 is the whole screen, or where the finger has left it.
  const pulled = useRef({ y: 0, size: 1, dim: 1 })
  const shape = () => {
    const { y, size, dim } = pulled.current
    // Those who stand beside do not take part.
    track.current!.toggleAttribute("data-alone", true)
    const node = track.current!
    const face = from(people[now.current.who]?.id)?.getBoundingClientRect()
    const wide = window.innerWidth
    const high = window.innerHeight
    const to = face?.width
      ? {
          x: face.left + face.width / 2 - wide / 2,
          y: face.top + face.height / 2 - high / 2,
          size: face.width / wide,
        }
      : { x: 0, y: high * 0.2, size: 0.6 }
    const mix = (a: number, v: number) => a * (1 - v)
    return [
      {
        node,
        key: "transform" as const,
        at: (v: number) =>
          v === 1 && !y
            ? "none"
            : `translate(${mix(to.x, v)}px, ${mix(to.y, v) + y * v}px) scale(${to.size + (size - to.size) * v})`,
      },
      {
        node,
        key: "opacity" as const,
        at: (v: number) => String(Math.max(0, Math.min(1, v * 5))),
      },
      {
        node: shade.current!,
        key: "opacity" as const,
        at: (v: number) => String(Math.max(0, Math.min(1, v * dim))),
      },
    ]
  }
  now.current.who = who
  now.current.leave = () => {
    const g = away.current
    if (!g || still()) return close()
    g.parts = shape()
    box.current!.style.pointerEvents = "none"
    g.go(0, springs.page, { done: close })
  }
  useLayoutEffect(() => {
    const node = box.current!
    node.showModal()
    const g = (away.current = new Glide(shape(), 0))
    if (still()) {
      g.put(1)
      track.current!.removeAttribute("data-alone")
    } else {
      g.put(0)
      g.go(1, springs.page, {
        done: () => track.current?.removeAttribute("data-alone"),
      })
    }
    // Down: the whole thing goes with the finger and becomes smaller.
    const high = () => window.innerHeight
    const offs = [
      pull(node, {
        axis: "y",
        way: 1,
        start: (_, target) => !target.closest("input, textarea"),
        begin() {
          g.stop()
          setHeld(true)
          ;(document.activeElement as HTMLElement | null)?.blur()
        },
        move(y) {
          const k = Math.max(0, y) / high()
          const at = { y: y * 0.8, size: 1 - k * 0.28, dim: 1 - k * 0.9 }
          pulled.current = at
          track.current!.toggleAttribute("data-alone", true)
          track.current!.style.transform = `translateY(${at.y}px) scale(${at.size})`
          shade.current!.style.opacity = String(at.dim)
        },
        end(y, speed) {
          setHeld(false)
          const gone = y > high() * 0.16 || speed > 0.5
          if (gone) return now.current.leave()
          pulled.current = { y: 0, size: 1, dim: 1 }
          track.current!.removeAttribute("data-alone")
          const back = track.current!.style.transform
          const dim = shade.current!.style.opacity
          track.current!.style.transform = "none"
          shade.current!.style.opacity = "1"
          const soft = { duration: 340, easing: "cubic-bezier(0.32,0.72,0,1)" }
          track.current!.animate({ transform: [back, "none"] }, soft)
          shade.current!.animate({ opacity: [dim, "1"] }, soft)
        },
      }),
    ]
    return () => {
      offs.forEach((off) => off())
      node.close()
    }
  }, [])

  // From one person to the next one: the cards stand in a row and move together.
  const place = (v: number) => {
    const cards = track.current?.querySelectorAll<HTMLElement>(".story-card")
    cards?.forEach((card) => {
      const at = Number(card.dataset.at) - v
      card.style.transform = at ? `translateX(${at * 104}%)` : "none"
    })
  }
  useLayoutEffect(() => {
    const g = slide.current
    const parts = [
      ...track.current!.querySelectorAll<HTMLElement>(".story-card"),
    ].map((node) => ({
      node,
      key: "transform" as const,
      at: (v: number) => {
        const at = Number(node.dataset.at) - v
        return Math.abs(at) < 0.0005 ? "none" : `translateX(${at * 104}%)`
      },
    }))
    if (!g) {
      slide.current = new Glide(parts, who)
      place(who)
      return
    }
    const [value, speed] = g.state
    g.put(value)
    g.parts = parts
    g.put(value)
    if (still()) g.put(who)
    else g.go(who, springs.page, { speed })
  }, [who])
  useEffect(() => {
    let begun = 0
    const wide = () => window.innerWidth
    return pull(track.current!, {
      axis: "x",
      way: 0,
      start: (_, target) => !target.closest("input, textarea"),
      begin() {
        slide.current!.stop()
        begun = slide.current!.state[0]
        setHeld(true)
      },
      move(x) {
        const at = begun - x / wide()
        const last = people.length - 1
        const over = at < 0 ? at * 0.35 : at > last ? (at - last) * 0.35 : 0
        slide.current!.put(at < 0 ? over : at > last ? last + over : at)
      },
      end(x, speed) {
        setHeld(false)
        const turn = Math.abs(x) > wide() * 0.3 || Math.abs(speed) > 0.35
        const next = Math.max(
          0,
          Math.min(people.length - 1, Math.round(begun) - Math.sign(x)),
        )
        const g = slide.current!
        if (turn && next !== now.current.who) return setWho(next)
        // Past the last one there is only the way out.
        if (turn && x < 0) return now.current.leave()
        g.go(now.current.who, springs.back, { speed: (-speed * 1000) / wide() })
      },
    })
  }, [])
  const go = (by: number) => {
    if (people[who + by]) return setWho(who + by)
    if (by > 0) now.current.leave()
  }
  return createPortal(
    <dialog
      ref={box}
      className="stories-view"
      aria-label="Истории"
      onCancel={(e) => {
        e.preventDefault()
        now.current.leave()
      }}
    >
      <i className="stories-shade" ref={shade} />
      <div className="stories-track" ref={track}>
        {people.map(
          (p, i) =>
            Math.abs(i - who) < 2 && (
              <Card
                key={p.id}
                at={i}
                of={p}
                own={p.id === me}
                on={i === who}
                held={held}
                hold={setHeld}
                past={go}
                report={report}
                close={() => now.current.leave()}
              />
            ),
        )}
      </div>
    </dialog>,
    document.body,
  )
}

function Card({
  of,
  at,
  own,
  on,
  held,
  hold,
  past,
  report,
  close,
}: {
  of: Strip
  at: number
  own: boolean
  on: boolean
  held: boolean
  hold: (on: boolean) => void
  // To the person before or after.
  past: (by: number) => void
  report: (text: string) => void
  close: () => void
}) {
  const [all, setAll] = useState<Live>()
  const [index, setIndex] = useState(0)
  const [ready, setReady] = useState("")
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState("")
  const [writing, setWriting] = useState(false)
  const [liked, setLiked] = useState<Record<number, boolean>>({})
  const bar = useRef<HTMLElement>(null)
  const film = useRef<HTMLVideoElement>(null)
  const run = useRef<Animation>(undefined)
  const item = all?.items[index]
  const key = item?.file?.key ?? ""
  const stop = held || writing || !on
  useEffect(() => {
    let here = true
    live(of.id)
      .then((next) => {
        if (!here) return
        const items = next.items.filter((i) => i.file)
        // It goes on after the last one that was seen.
        const first = items.findIndex((i) => i.id > next.read)
        setAll({ ...next, items })
        setIndex(Math.max(0, first))
        if (!items.length) setFailed(true)
      })
      .catch(() => here && setFailed(true))
    return () => {
      here = false
    }
  }, [of.id])
  useEffect(() => {
    if (!item) return
    let here = true
    setFailed(false)
    bring(item)
      .then(() => {
        if (!here) return
        setReady(key)
        void bring(all!.items[index + 1]).catch(() => {})
      })
      .catch(() => here && setFailed(true))
    return () => {
      here = false
    }
  }, [key])
  const shown = !!item && ready === key
  // Telegram counts a view when it is told about it.
  useEffect(() => {
    if (!on || !shown) return
    const args = { story_poster_chat_id: of.id, story_id: item.id }
    void set("openStory", args).catch(() => {})
    return () => void set("closeStory", args).catch(() => {})
  }, [on, shown, item?.id])
  const step = (by: number) => {
    if (all?.items[index + by]) setIndex(index + by)
    else past(by)
  }
  const next = useRef(step)
  next.current = step
  // The line at the top is the clock itself.
  const length = item?.file?.kind === "video" ? item.file.duration * 1000 : LOOK
  useEffect(() => {
    if (!on || !shown || !bar.current) return
    const clock = bar.current.animate(
      { transform: ["scaleX(0)", "scaleX(1)"] },
      { duration: Math.max(1000, length), fill: "both" },
    )
    clock.onfinish = () => next.current(1)
    run.current = clock
    if (film.current) film.current.currentTime = 0
    return () => {
      clock.onfinish = null
      clock.cancel()
      run.current = undefined
    }
  }, [on, shown, key])
  useEffect(() => {
    if (stop) {
      run.current?.pause()
      film.current?.pause()
    } else {
      run.current?.play()
      void film.current?.play().catch(() => {})
    }
  }, [stop, shown, key])
  const press = useRef({ time: 0, timer: 0, x: 0, y: 0 })
  const heart = item ? (liked[item.id] ?? !!item.liked) : false
  function like() {
    if (!item) return
    tap()
    setLiked((old) => ({ ...old, [item.id]: !heart }))
    void set("setStoryReaction", {
      story_poster_chat_id: of.id,
      story_id: item.id,
      reaction_type: heart
        ? null
        : { "@type": "reactionTypeEmoji", emoji: "❤" },
      update_recent_reactions: false,
    }).catch((e) => {
      setLiked((old) => ({ ...old, [item.id]: heart }))
      report(explain(e))
    })
  }
  function send(e: React.FormEvent) {
    e.preventDefault()
    if (!item || !text.trim()) return
    command({ kind: "storyReply", chat: of.id, id: item.id, text: text.trim() })
      .then(() => {
        setText("")
        ;(document.activeElement as HTMLElement | null)?.blur()
        report("Ответ отправлен.")
      })
      .catch((e) => report(explain(e)))
  }
  return (
    <article
      className="story-card"
      data-at={at}
      data-quiet={(held && !writing) || undefined}
      inert={!on}
      aria-label={clean(of.title)}
    >
      <div
        className="story-frame"
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button, input")) return
          press.current = {
            time: e.timeStamp,
            timer: window.setTimeout(() => hold(true), 180),
            x: e.clientX,
            y: e.clientY,
          }
        }}
        onPointerCancel={() => {
          clearTimeout(press.current.timer)
          press.current.time = 0
        }}
        onPointerUp={(e) => {
          clearTimeout(press.current.timer)
          const { time, x, y } = press.current
          press.current.time = 0
          // A finger that has pulled it presses nothing.
          if (!time || Math.hypot(e.clientX - x, e.clientY - y) > 8) return
          if (writing)
            return (document.activeElement as HTMLElement | null)?.blur()
          if (e.timeStamp - time > 180) return hold(false)
          step(e.clientX < window.innerWidth * 0.32 ? -1 : 1)
        }}
      >
        {shown && item.file!.kind === "video" ? (
          <video ref={film} key={key} src={source(key)} playsInline autoPlay />
        ) : (
          shown && <img key={key} src={source(key)} alt={item.caption ?? ""} />
        )}
        {!shown && (
          <p role="status">{failed ? "Эту историю не открыть" : "Загрузка…"}</p>
        )}
        {item?.caption && <p className="story-words">{item.caption}</p>}
      </div>
      <header>
        <div className="story-lines" aria-hidden>
          {(all?.items ?? [0]).map((_, i) => (
            <i key={i} data-past={i < index || undefined}>
              {i === index && <b ref={bar} />}
            </i>
          ))}
        </div>
        <Avatar chat={of} />
        <span>
          <b dir="auto">{own ? "Моя история" : clean(of.title)}</b>
          {item && <small>{stamp(item.date)}</small>}
        </span>
        <button className="flat" aria-label="Закрыть" onClick={close}>
          <Icon name="close" size={24} />
        </button>
      </header>
      {own ? (
        <footer className="story-own">
          <Icon name="eye" size={20} />
          {item?.views
            ? item.views.toLocaleString("ru")
            : "Пока никто не видел"}
        </footer>
      ) : (
        <footer>
          {item?.answer && (
            <form onSubmit={send}>
              <input
                enterKeyHint="send"
                placeholder="Ответить…"
                aria-label="Ответ на историю"
                value={text}
                maxLength={4096}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setWriting(true)}
                onBlur={() => setWriting(false)}
              />
            </form>
          )}
          {text.trim() && item?.answer ? (
            <button
              className="flat"
              aria-label="Отправить"
              onMouseDown={(e) => e.preventDefault()}
              onClick={send}
            >
              <Icon name="send" size={26} />
            </button>
          ) : (
            <button
              className="flat"
              aria-label="Нравится"
              aria-pressed={heart}
              onClick={like}
            >
              <Icon name="heart" size={27} />
            </button>
          )}
        </footer>
      )}
    </article>
  )
}
