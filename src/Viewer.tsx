import { useEffect, useMemo, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Forward } from "./Actions"
import { gallery, type Shot } from "./gallery"
import type { Upload } from "./Composer"
import { command, set, useInbox } from "./inbox"
import { source, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { still } from "./motion"
import { base64, copyImage, quietly } from "./native"
import { EASE, phone, pull } from "./phone"
import { PhotoEditor } from "./PhotoEditor"
import type { Point } from "./Picker"
import { Icon } from "./icons"
import { Ring } from "./player"
import { change, settings } from "./settings"
import { Thumb, type Page } from "./Shared"
import { day, time } from "./when"

// One of the photos that are looked through. The number of a message, or the place in a list.
type Look = Shot & { id: number; deleted?: boolean }
const NEAR = 4
const names: Record<string, string> = {
  photo: "Фото",
  video: "Видео",
  gif: "GIF",
}
export const HANDOVER = "rustgram.attached"

// A separate window. It has all photos and videos of the chat, from the first to the last.
export function Viewer({
  first,
  done,
}: {
  first: string
  // On the phone it lies over the chat instead.
  done?: () => void
}) {
  const { data } = useInbox()
  const [album, setAlbum] = useState(gallery)
  const [start, setStart] = useState(first)
  const [at, setAt] = useState(() => place(gallery().shots, first))
  const [found, setFound] = useState<Look[]>([])
  const [total, setTotal] = useState(0)
  // One photo and its number, counted from the newest.
  const [known, setKnown] = useState<{ id: number; from: number }>()
  const [error, setError] = useState("")
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [menu, setMenu] = useState<Point>()
  const [note, setNote] = useState("")
  const [turns, setTurns] = useState<Record<number, number>>({})
  const [came, setCame] = useState("")
  const [mode, setMode] = useState<"look" | "edit" | "forward">("look")
  const chat = album.chat
  const origin = place(album.shots, start)
  const items = useMemo(() => {
    const given = album.shots.map((s, i): Look => ({ ...s, id: s.id ?? i }))
    if (!chat) return given
    const all = new Map<number, Look>()
    for (const s of [...found, ...given]) all.set(s.id, s)
    // The open chat knows how the loading goes, and has what was deleted. When it stands at
    // another place, only what lies between the found ones is taken, otherwise there is a hole.
    if (data?.active === chat) {
      const near = data.messages.some((m) => m.id === origin)
      const ids = [...all.keys()]
      const [low, high] = [Math.min(...ids), Math.max(...ids)]
      for (const m of data.messages)
        if (
          m.attachment &&
          !m.attachment.lost &&
          ["photo", "video"].includes(m.attachment.kind) &&
          (near || (m.id >= low && m.id <= high))
        )
          all.set(m.id, {
            id: m.id,
            file: m.attachment,
            title: m.out ? "Вы" : m.sender,
            date: m.date,
            caption: m.caption,
            deleted: m.deleted > 0,
          })
    }
    return [...all.values()].sort((a, b) => a.id - b.id)
  }, [album, found, data?.messages, data?.active, chat, origin])
  const index = items.findIndex((s) => s.id === at)
  const last = useRef<Look>(undefined)
  if (items[index]) last.current = items[index]
  // The chat may be changed meanwhile, the picture stays.
  const shot = items[index] ?? last.current
  const file = shot?.file
  const key = file?.key ?? start
  const mine =
    data?.active === chat &&
    data.messages.some((m) => m.attachment?.key === key)
  const ready = !!file && (file.ready || !!loaded[key])

  // The neighbours: a page around the first photo, and more at the ends.
  const ends = useRef({ old: false, new: false, busy: false })
  function more(from: number, newer: number) {
    const end = newer ? "new" : "old"
    const own = ends.current
    if (own.busy || own[end]) return
    own.busy = true
    quietly<Page>({ kind: "shared", id: chat, filter: "album", from, newer })
      .then((p) => {
        // Another album was opened meanwhile.
        if (ends.current !== own) return
        const next = p.items.flatMap((m): Look[] =>
          m.file
            ? [
                {
                  id: m.id,
                  file: m.file,
                  title: m.out ? "Вы" : m.sender,
                  date: m.date,
                  caption: m.caption,
                },
              ]
            : [],
        )
        if (!next.some((s) => (newer ? s.id > from : s.id < from)))
          own[end] = true
        setTotal(p.total)
        setFound((old) => {
          const ids = new Set(old.map((s) => s.id))
          return [...old, ...next.filter((s) => !ids.has(s.id))]
        })
      })
      .catch(() => (own[end] = true))
      .finally(() => (own.busy = false))
  }
  useEffect(() => {
    ends.current = { old: false, new: false, busy: false }
    setFound([])
    setTotal(0)
    setKnown(undefined)
    if (chat && at && file?.kind !== "gif") more(at, 20)
  }, [chat, start])
  useEffect(() => {
    if (!chat || index < 0 || !found.length) return
    if (index < NEAR) more(items[0].id, 0)
    else if (index >= items.length - NEAR) more(items.at(-1)!.id, 40)
  }, [at, found.length])
  const there = items.filter((s) => !s.deleted)
  const rank = (id: number) => there.findIndex((s) => s.id === id)
  const unknown = found.length > 0 && !known
  useEffect(() => {
    if (!unknown) return
    const own = ends.current
    // What was deleted has no number, the one beside it has.
    const id = found.reduce((a, b) =>
      Math.abs(b.id - at) < Math.abs(a.id - at) ? b : a,
    ).id
    quietly<number>({ kind: "place", chat, id })
      .then((from) => ends.current === own && setKnown({ id, from }))
      .catch(() => {})
  }, [unknown])
  const now = chat
    ? total - (known?.from ?? 0) + 1 + rank(at) - rank(known?.id ?? 0)
    : index + 1
  const all = chat ? (known?.from ? total : 0) : items.length
  // Nothing is shown until both numbers are known.
  const number =
    all > 1 && now > 0 && now <= all && rank(at) >= 0 ? ` ${now} из ${all}` : ""

  // What is looked at is loaded, and its neighbours after it.
  const bring = (s: Look | undefined) => {
    if (!s || s.file.ready || loaded[s.file.key]) return Promise.resolve()
    const { key } = s.file
    return quietly({ kind: "fetch", key }).then(() =>
      setLoaded((old) => (old[key] ? old : { ...old, [key]: true })),
    )
  }
  useEffect(() => {
    if (!file || ready) return
    if (!mine) {
      bring(shot).catch(() => setError("Не удалось загрузить файл."))
      return
    }
    if (file.progress === null && !file.failed)
      command({ kind: "fetch", chat, id: at, key }).catch(() =>
        setError("Не удалось загрузить файл."),
      )
  }, [key, file?.ready, mine])
  useEffect(() => {
    if (!ready) return
    for (const s of [items[index + 1], items[index - 1]])
      if (s?.file.kind === "photo") bring(s).catch(() => {})
  }, [at, ready])
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(""), 2500)
    return () => clearTimeout(timer)
  }, [note])
  function step(by: number) {
    const next = items[index + by]
    if (index < 0 || !next) return
    setError("")
    setCame(by > 0 ? " from-right" : " from-left")
    setAt(next.id)
  }
  // A video that goes on in the corner of the screen, over all programs.
  const [small, setSmall] = useState(false)
  const dock = (size?: [number, number]) =>
    void invoke("dock_viewer", { size: size?.map(Math.round) ?? null })
      .then(() => setSmall(!!size))
      .catch(() => {})
  // The next photos open the same way.
  const [full, setFull] = useState(() => settings().viewerFull)
  const [leaving, setLeaving] = useState(false)
  const close = () => {
    if (leaving) return
    setLeaving(true)
    // What was not waited for is not loaded any further.
    if (file && !ready) command({ kind: "cancel", key }).catch(() => {})
    // The window fades away and only then is closed.
    setTimeout(
      () =>
        done
          ? done()
          : void invoke("close_viewer").catch(() => setLeaving(false)),
      still() ? 0 : 110,
    )
  }
  const expand = () =>
    void invoke<boolean>("expand_viewer")
      .then((viewerFull) => {
        setFull(viewerFull)
        change({ viewerFull })
      })
      .catch(() => {})
  // A press beside the picture closes the window, a pull moves it.
  const grip = useRef<{ x: number; y: number }>(undefined)
  useEffect(() => {
    const show = (e: Event) => {
      const next = (e as CustomEvent<string>).detail
      const album = gallery()
      setLeaving(false)
      setSmall(false)
      setError("")
      setMode("look")
      setCame("")
      setAlbum(album)
      setAt(place(album.shots, next))
      setStart(next)
    }
    window.addEventListener("view", show)
    return () => window.removeEventListener("view", show)
  }, [])
  const frame = useRef<HTMLElement>(null)
  useFingers(frame, step, close)
  // The picture ends where the caption begins, however long it is.
  const foot = useRef<HTMLElement>(null)
  useEffect(() => {
    const line = foot.current
    if (!line) return
    const watcher = new ResizeObserver(() =>
      frame.current?.style.setProperty("--foot", line.offsetHeight + "px"),
    )
    watcher.observe(line)
    return () => watcher.disconnect()
  }, [mode === "edit"])
  const zoom = useRef<(by: number, at?: Point) => void>(undefined)
  const wheel = useRef({ sum: 0, time: 0 })
  const live = useRef({ step, mode, small })
  live.current = { step, mode, small }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (mode !== "look" || document.querySelector("dialog[open]:not(.photo-layer)"))
        return
      if (e.key === "Escape") close()
      if (small) return
      if (e.ctrlKey && e.code === "KeyC") copy()
      if (e.ctrlKey && e.code === "KeyS") save()
      if (e.ctrlKey && ["Equal", "NumpadAdd"].includes(e.code))
        zoom.current?.(1.3)
      if (e.ctrlKey && ["Minus", "NumpadSubtract"].includes(e.code))
        zoom.current?.(1 / 1.3)
      if (e.ctrlKey && e.code === "Digit0") zoom.current?.(0)
      if (e.key === "ArrowLeft") step(-1)
      if (e.key === "ArrowRight") step(1)
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  })
  // The wheel goes to the next photo, with Ctrl it enlarges this one.
  useEffect(() => {
    const turn = (e: WheelEvent) => {
      if (
        live.current.mode !== "look" ||
        live.current.small ||
        document.querySelector("dialog[open]:not(.photo-layer)")
      )
        return
      // A long caption is scrolled itself.
      const text = (e.target as Element).closest<HTMLElement>("footer > p")
      if (text && text.scrollHeight > text.clientHeight + 1 && !e.ctrlKey)
        return
      e.preventDefault()
      const by = e.deltaY || e.deltaX
      if (e.ctrlKey)
        return zoom.current?.(Math.exp(-by / 420), {
          x: e.clientX,
          y: e.clientY,
        })
      const w = wheel.current
      if (e.timeStamp - w.time > 260) w.sum = 0
      w.time = e.timeStamp
      w.sum += by
      if (Math.abs(w.sum) < 60) return
      live.current.step(Math.sign(w.sum))
      w.sum = 0
    }
    const box = frame.current!
    box.addEventListener("wheel", turn, { passive: false })
    return () => box.removeEventListener("wheel", turn)
  }, [])
  const src = source(key)
  // Telegram has to know which stories were seen, their author sees it too.
  const told = shot?.story && `${shot.story.chat}/${shot.story.id}`
  useEffect(() => {
    const story = shot?.story
    if (!story || !ready) return
    const args = { story_poster_chat_id: story.chat, story_id: story.id }
    void set("openStory", args).catch(() => {})
    return () => void set("closeStory", args).catch(() => {})
  }, [told, ready])
  const save = () =>
    !file?.locked &&
    void invoke("save_attachment", { key }).catch(() =>
      setError("Не удалось сохранить файл."),
    )
  function copy() {
    if (file?.kind !== "photo" || !ready || file.locked) return
    copyImage(src)
      .then(() => setNote("Изображение скопировано"))
      .catch(() => setNote("Не удалось скопировать"))
  }
  const quarter = turns[at] ?? 0
  const target = data?.current?.write ? data.current : undefined
  const open = (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    setMenu({ x: box.right - 250, y: box.top - 6 })
  }
  // The photo goes to the open chat, where a caption is written and it is sent.
  async function hand(picture: Blob) {
    if (!target) return
    const data = await base64(picture)
    const file = await invoke<Upload>("paste_file", {
      chat: target.id,
      name: "photo.jpg",
      data,
    })
    file.preview = "data:image/jpeg;base64," + data
    const channel = new BroadcastChannel(HANDOVER)
    channel.postMessage({ chat: target.id, file })
    channel.close()
    await invoke("summon").catch(() => {})
    close()
  }
  async function keep(picture: Blob) {
    const saved = await invoke<boolean>("save_picture", {
      name: "photo.jpg",
      data: await base64(picture),
    })
    if (saved) setNote("Сохранено")
  }
  return (
    <main
      ref={frame}
      className={"viewer" + (leaving ? " leaving-view" : "")}
      data-full={(full && !small) || undefined}
      data-small={small || undefined}
      data-told={shot?.caption ? "" : undefined}
      onPointerDown={(e) => {
        const on = (e.target as Element).closest(
          "button, input, footer, .photo-editor, dialog",
        )
        grip.current =
          e.button || on ? undefined : { x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        const from = grip.current
        if (!from || e.buttons !== 1 || (full && !small) || phone) return
        // A photo that is enlarged is moved itself.
        if ((e.target as Element).closest("[data-zoomed]")) return
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return
        grip.current = undefined
        void invoke("drag_viewer").catch(() => {})
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (ready && mode === "look" && !small)
          setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {mode === "edit" ? (
        <PhotoEditor
          src={src}
          target={target?.title}
          send={hand}
          save={keep}
          close={() => setMode("look")}
        />
      ) : (
        <>
          {!file || !ready ? (
            <div className="viewer-wait" onClick={close}>
              {file ? (
                <>
                  {file.mini && (
                    <img src={"data:image/jpeg;base64," + file.mini} alt="" />
                  )}
                  <Ring value={file.progress ?? 0} size={48} />
                </>
              ) : (
                "Загрузка…"
              )}
            </div>
          ) : file.kind === "photo" && phone ? (
            <Pinched key={key} src={src} came={came} quarter={quarter} />
          ) : file.kind === "photo" ? (
            <Photo
              key={key}
              src={src}
              came={came}
              quarter={quarter}
              zoom={zoom}
              close={close}
            />
          ) : (
            <Film
              key={key}
              src={src}
              came={came}
              quarter={quarter}
              loop={file.kind === "gif"}
              full={full}
              expand={expand}
              small={small}
              dock={dock}
              close={close}
            />
          )}
          {index > 0 && (
            <button
              className="side left"
              aria-label="Предыдущее"
              onClick={() => step(-1)}
            >
              <Icon name="left" size={34} />
            </button>
          )}
          {index >= 0 && index < items.length - 1 && (
            <button
              className="side right"
              aria-label="Следующее"
              onClick={() => step(1)}
            >
              <Icon name="right" size={34} />
            </button>
          )}
          <button
            className="flat viewer-close"
            aria-label="Закрыть"
            onClick={close}
          >
            <Icon name="close" />
          </button>
          <footer ref={foot}>
            {!chat && !shot?.story && items.length > 1 && (
              <Strip items={items} at={index} show={(i) => step(i - index)} />
            )}
            <div className="viewer-who">
              {shot && (
                <>
                  <b>
                    {shot.deleted && <Icon name="trash" size={15} />}
                    {(shot.story
                      ? "История"
                      : (names[shot.file.kind] ?? "Файл")) + number}
                  </b>
                  <small dir="auto">
                    {[
                      shot.title,
                      shot.date > 0 &&
                        day(shot.date).toLowerCase() + " в " + time(shot.date),
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </small>
                </>
              )}
            </div>
            {(error || shot?.caption) && (
              <p dir="auto" role={error ? "alert" : undefined}>
                {error || shot?.caption}
              </p>
            )}
            <div className="viewer-tools">
              <button
                className="flat"
                title="Рисовать"
                aria-label="Рисовать"
                disabled={!ready || file?.kind !== "photo" || file.locked}
                onClick={() => setMode("edit")}
              >
                <Icon name="brush" />
              </button>
              <button
                className="flat"
                title="Сохранить как…"
                aria-label="Сохранить как"
                disabled={!ready || file?.locked}
                onClick={save}
              >
                <Icon name="save" />
              </button>
              <button
                className="flat"
                title="Повернуть"
                aria-label="Повернуть"
                disabled={!ready}
                onClick={() =>
                  setTurns((old) => ({ ...old, [at]: (old[at] ?? 0) + 1 }))
                }
              >
                <Icon name="turn" />
              </button>
              <button
                className="flat"
                title="Ещё"
                aria-label="Ещё"
                onClick={open}
              >
                <Icon name="dots3" />
              </button>
              <button
                className="flat expand"
                title={full ? "Обычный размер" : "На весь экран"}
                aria-label={full ? "Обычный размер" : "На весь экран"}
                onClick={expand}
              >
                <Icon name={full ? "shrink" : "expand"} />
              </button>
            </div>
          </footer>
        </>
      )}
      {menu && (
        <Menu
          title="Просмотр"
          at={menu}
          close={() => setMenu(undefined)}
          items={[
            !!chat &&
              !shot?.deleted && {
                icon: "chat",
                label: "Показать в чате",
                run: () => {
                  void command({ kind: "jump", chat, id: at }).catch(() => {})
                  void invoke("summon").catch(() => {})
                  close()
                },
              },
            file?.kind === "photo" &&
              !file.locked && {
                icon: "copy",
                label: "Копировать",
                hint: phone ? undefined : "Ctrl+C",
                run: copy,
              },
            mine &&
              !shot?.deleted && {
                icon: "forward",
                label: "Переслать",
                run: () => setMode("forward"),
              },
            !file?.locked && {
              icon: "save",
              label: phone ? "Поделиться или сохранить" : "Сохранить как…",
              hint: phone ? undefined : "Ctrl+S",
              run: save,
            },
            { icon: "close", label: "Закрыть", run: close },
          ]}
        />
      )}
      {mode === "forward" && (
        <Forward
          dialogs={data?.dialogs ?? []}
          close={() => setMode("look")}
          pick={(to) => {
            setMode("look")
            void command({
              kind: "act",
              chat,
              id: at,
              action: { kind: "forward", target: to },
            })
              .then(() => setNote("Переслано"))
              .catch(() => setNote("Telegram не дал переслать"))
          }}
        />
      )}
      {note && <div className="notice">{note}</div>}
    </main>
  )
}
const place = (shots: Shot[], key: string) => {
  const i = shots.findIndex((s) => s.file.key === key)
  return i < 0 ? 0 : (shots[i].id ?? i)
}

// To the sides are the other photos, up and down is the way out.
function useFingers(
  frame: React.RefObject<HTMLElement | null>,
  step: (by: number) => void,
  close: () => void,
) {
  const now = useRef({ step, close })
  now.current = { step, close }
  useEffect(() => {
    const box = frame.current
    if (!box || !phone) return
    const stage = () => box.querySelector<HTMLElement>(".stage")
    const free = (_: Touch, target: Element) =>
      !!stage() &&
      !box.querySelector("[data-zoomed]") &&
      !target.closest("input")
    const back = { duration: 220, easing: EASE }
    const settle = (from: string) =>
      stage()?.animate({ transform: [from, "none"] }, back)
    const put = (value: string) => {
      const el = stage()
      if (el) el.style.transform = value
    }
    const ends = [
      pull(box, {
        axis: "x",
        way: 0,
        start: free,
        move: (x) => put(`translateX(${x}px)`),
        end(x, speed) {
          put("")
          const by = x < 0 ? 1 : -1
          if (Math.abs(x) > 90 || Math.abs(speed) > 0.45) now.current.step(by)
          else settle(`translateX(${x}px)`)
        },
      }),
      pull(box, {
        axis: "y",
        way: 0,
        start: free,
        move(y) {
          put(`translateY(${y}px)`)
          box.style.backgroundColor = `rgb(0 0 0 / ${1 - Math.min(0.75, Math.abs(y) / 420)})`
        },
        end(y, speed) {
          if (Math.abs(y) > 110 || Math.abs(speed) > 0.6)
            return now.current.close()
          put("")
          box.style.backgroundColor = ""
          settle(`translateY(${y}px)`)
        },
      }),
    ]
    return () => ends.forEach((end) => end())
  }, [])
}

// Two fingers enlarge a photo, a double tap too.
function Pinched({
  src,
  came,
  quarter,
}: {
  src: string
  came: string
  quarter: number
}) {
  const turn = useRef(quarter)
  turn.current = quarter
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const box = stage.current!
    const v = { scale: 1, x: 0, y: 0 }
    let from = { ...v, gap: 0, at: { x: 0, y: 0 } }
    let before = 0
    let moved = false
    const draw = (smooth = false) => {
      const img = image.current!
      const wide = Math.max(
        0,
        (img.offsetWidth * v.scale - box.offsetWidth) / 2,
      )
      const high = Math.max(
        0,
        (img.offsetHeight * v.scale - box.offsetHeight) / 2,
      )
      v.x = Math.min(wide, Math.max(-wide, v.x))
      v.y = Math.min(high, Math.max(-high, v.y))
      img.style.transition = smooth ? `transform 0.24s ${EASE}` : ""
      img.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.scale}) rotate(${-90 * turn.current}deg)`
      box.toggleAttribute("data-zoomed", v.scale > 1.01)
    }
    const middle = (t: TouchList) => {
      const r = box.getBoundingClientRect()
      const b = t[1] ?? t[0]
      return {
        x: (t[0].clientX + b.clientX) / 2 - r.left - r.width / 2,
        y: (t[0].clientY + b.clientY) / 2 - r.top - r.height / 2,
      }
    }
    const gap = (t: TouchList) =>
      t[1]
        ? Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
        : 0
    const down = (e: TouchEvent) => {
      from = { ...v, gap: gap(e.touches), at: middle(e.touches) }
      moved = e.touches.length > 1
    }
    const move = (e: TouchEvent) => {
      const at = middle(e.touches)
      if (Math.hypot(at.x - from.at.x, at.y - from.at.y) > 6) moved = true
      if (from.gap && e.touches[1])
        v.scale = Math.min(
          6,
          Math.max(1, (from.scale * gap(e.touches)) / from.gap),
        )
      else if (v.scale === 1) return
      e.preventDefault()
      const grown = v.scale / from.scale
      v.x = at.x - (from.at.x - from.x) * grown
      v.y = at.y - (from.at.y - from.y) * grown
      draw()
    }
    const up = (e: TouchEvent) => {
      if (e.touches.length) return down(e)
      if (moved) return
      const again = e.timeStamp - before < 300
      before = again ? 0 : e.timeStamp
      if (!again) return
      const { x, y } = from.at
      Object.assign(
        v,
        v.scale > 1
          ? { scale: 1, x: 0, y: 0 }
          : { scale: 2.5, x: -x * 1.5, y: -y * 1.5 },
      )
      draw(true)
    }
    box.addEventListener("touchstart", down, { passive: true })
    box.addEventListener("touchmove", move, { passive: false })
    box.addEventListener("touchend", up)
    return () => {
      box.removeEventListener("touchstart", down)
      box.removeEventListener("touchmove", move)
      box.removeEventListener("touchend", up)
    }
  }, [])
  return (
    <div
      className={"stage" + came}
      ref={stage}
      data-turned={quarter % 2 ? "" : undefined}
    >
      <img
        ref={image}
        src={src}
        alt="Фотография"
        draggable={false}
        style={{ transform: `rotate(${-90 * quarter}deg)` }}
      />
    </div>
  )
}

function Photo({
  src,
  came,
  quarter,
  zoom,
  close,
}: {
  src: string
  // From which side it comes.
  came: string
  quarter: number
  zoom: React.RefObject<((by: number, at?: Point) => void) | undefined>
  close: () => void
}) {
  const [{ scale, x, y }, move] = useState({ scale: 1, x: 0, y: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const grabbed = useRef(false)
  zoom.current = (by, at) =>
    move((v) => {
      const next = by ? Math.min(10, Math.max(1, v.scale * by)) : 1
      if (next === 1) return { scale: 1, x: 0, y: 0 }
      const box = stage.current!.getBoundingClientRect()
      // The place under the pointer stays where it is.
      const px = at ? at.x - box.left - box.width / 2 : 0
      const py = at ? at.y - box.top - box.height / 2 : 0
      const k = next / v.scale
      return { scale: next, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    })
  return (
    <div
      ref={stage}
      className={"stage" + came}
      data-zoomed={scale > 1 || undefined}
      data-turned={quarter % 2 ? "" : undefined}
      onPointerDown={() => (grabbed.current = false)}
      onPointerMove={(e) => {
        if (e.buttons !== 1 || scale === 1) return
        grabbed.current = true
        move((v) => ({ ...v, x: v.x + e.movementX, y: v.y + e.movementY }))
      }}
      onDoubleClick={(e) => {
        if (e.target !== e.currentTarget)
          zoom.current?.(scale > 1 ? 0 : 2.5, { x: e.clientX, y: e.clientY })
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !grabbed.current) close()
      }}
    >
      <img
        src={src}
        alt="Фотография"
        draggable={false}
        style={{
          transform: `translate(${x}px, ${y}px) scale(${scale}) rotate(${-90 * quarter}deg)`,
        }}
      />
    </div>
  )
}

// All photos of a person under the open one. The wheel and the arrows move through them.
function Strip({
  items,
  at,
  show,
}: {
  items: Look[]
  at: number
  show: (index: number) => void
}) {
  const line = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = line.current
    const one = box?.children[at] as HTMLElement | undefined
    if (!box || !one) return
    box.scrollTo({
      left: one.offsetLeft - (box.clientWidth - one.offsetWidth) / 2,
      behavior: still() ? "instant" : "smooth",
    })
  }, [at, items.length])
  return (
    <div className="strip" ref={line}>
      {items.map((s, i) => (
        <button
          key={s.id}
          aria-label={`Фото ${i + 1}`}
          aria-current={i === at || undefined}
          onClick={() => show(i)}
        >
          <Thumb file={s.thumb ?? s.file.key} mini={s.file.mini} />
        </button>
      ))}
    </div>
  )
}

// "00:02", as on a player.
const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t))
  const pair = (n: number) => String(n).padStart(2, "0")
  const hours = Math.floor(s / 3600)
  return (
    (hours ? hours + ":" : "") +
    pair(Math.floor(s / 60) % 60) +
    ":" +
    pair(s % 60)
  )
}
const speeds = [0.5, 1, 1.25, 1.5, 2]
function Film({
  src,
  came,
  quarter,
  loop,
  full,
  expand,
  small,
  dock,
  close,
}: {
  src: string
  came: string
  quarter: number
  loop: boolean
  full: boolean
  expand: () => void
  small: boolean
  dock: (size?: [number, number]) => void
  close: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, set] = useState({
    time: 0,
    duration: 0,
    come: 0,
    playing: false,
    muted: loop,
    volume: settings().volume,
  })
  const [speed, setSpeed] = useState(1)
  const [menu, setMenu] = useState<Point>()
  const [failed, setFailed] = useState(false)
  // The panel goes away while the video plays and the mouse rests.
  const [idle, setIdle] = useState(false)
  const rest = useRef(0)
  const wake = () => {
    setIdle(false)
    clearTimeout(rest.current)
    rest.current = window.setTimeout(() => setIdle(true), 2500)
  }
  useEffect(() => {
    wake()
    return () => clearTimeout(rest.current)
  }, [])
  const toggle = () => {
    const v = video.current!
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }
  useEffect(() => {
    video.current!.volume = settings().volume
    const keys = (e: KeyboardEvent) => {
      if (e.code !== "Space") return
      e.preventDefault()
      toggle()
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [])
  const sync = () => {
    const v = video.current
    if (!v) return
    const { buffered: b, currentTime: time } = v
    let come = 0
    for (let i = 0; i < b.length; i++)
      if (b.start(i) <= time + 0.5) come = Math.max(come, b.end(i))
    set({
      time,
      duration: v.duration || 0,
      come,
      playing: !v.paused,
      muted: v.muted,
      volume: v.volume,
    })
  }
  // In the corner of the screen it is about as large as in Telegram, whatever its shape.
  function apart() {
    const v = video.current!
    let [w, h] = [v.videoWidth || 16, v.videoHeight || 9]
    if (quarter % 2) [w, h] = [h, w]
    const k = Math.min(400 / w, 400 / h, Math.sqrt(90000 / (w * h)))
    dock([Math.max(150, w * k), Math.max(110, h * k)])
  }
  if (failed)
    return (
      <div className="viewer-wait">
        {phone ? "iPhone" : "Windows"} не воспроизводит этот формат. Сохраните
        файл и откройте в плеере.
      </div>
    )
  const part = (n: number) => (state.duration ? (n / state.duration) * 100 : 0)
  const loud = state.muted ? 0 : state.volume
  return (
    <div
      className={"stage film" + came}
      data-turned={quarter % 2 ? "" : undefined}
      data-idle={(idle && state.playing && !menu) || undefined}
      onPointerMove={wake}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <video
        ref={video}
        src={src}
        autoPlay
        loop={loop}
        muted={loop}
        playsInline
        style={{ transform: `rotate(${-90 * quarter}deg)` }}
        onClick={toggle}
        onTimeUpdate={sync}
        onProgress={sync}
        onDurationChange={sync}
        // Sound without a picture: Windows does not know how the picture is packed.
        onLoadedMetadata={(e) => !e.currentTarget.videoWidth && setFailed(true)}
        onPlay={sync}
        onPause={sync}
        onVolumeChange={sync}
        onError={() => setFailed(true)}
      />
      {small ? (
        <div className="corner">
          <button
            className="flat"
            title="Вернуть большое окно"
            aria-label="Вернуть большое окно"
            onClick={() => dock()}
          >
            <Icon name="apart" size={18} />
          </button>
          <button
            className="flat"
            title="Закрыть"
            aria-label="Закрыть видео"
            onClick={close}
          >
            <Icon name="close" size={18} />
          </button>
          <button
            className="flat player-play"
            aria-label={state.playing ? "Пауза" : "Смотреть"}
            onClick={toggle}
          >
            <Icon name={state.playing ? "pause" : "play"} size={34} />
          </button>
          <i style={{ width: part(state.time) + "%" }} />
        </div>
      ) : (
        <div className="controls" onPointerMove={wake}>
          <div>
            <span className="player-sound">
              <button
                className="flat"
                aria-label={loud ? "Выключить звук" : "Включить звук"}
                onClick={() => {
                  const v = video.current!
                  if (!v.muted && !v.volume) v.volume = 1
                  else v.muted = !v.muted
                }}
              >
                <Icon name={loud ? "volume" : "mute"} size={20} />
              </button>
              <input
                type="range"
                aria-label="Громкость"
                min={0}
                max={1}
                step={0.02}
                value={loud}
                style={{ "--at": loud * 100 + "%" } as React.CSSProperties}
                onChange={(e) => {
                  const v = video.current!
                  v.volume = Number(e.target.value)
                  v.muted = false
                  change({ volume: v.volume })
                }}
              />
            </span>
            <button
              className="flat player-play"
              aria-label={state.playing ? "Пауза" : "Смотреть"}
              onClick={toggle}
            >
              <Icon name={state.playing ? "pause" : "play"} size={30} />
            </button>
            <span>
              <button
                className="flat"
                title={full ? "Обычный размер" : "На весь экран"}
                aria-label={full ? "Свернуть видео" : "Развернуть видео"}
                onClick={expand}
              >
                <Icon name="widen" size={20} />
              </button>
              <button
                className="flat"
                title="В маленьком окне поверх всех"
                aria-label="В маленьком окне"
                onClick={apart}
              >
                <Icon name="apart" size={20} />
              </button>
              <button
                className="flat"
                title="Скорость"
                aria-label="Скорость"
                aria-haspopup="menu"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect()
                  setMenu({ x: box.right - 250, y: box.top - 8 })
                }}
              >
                <Icon name="gear" size={20} />
                {speed !== 1 && <em>{String(speed).replace(".", ",")}×</em>}
              </button>
            </span>
          </div>
          <label>
            <span>{clock(state.time)}</span>
            <input
              type="range"
              aria-label="Перемотка"
              min={0}
              max={state.duration || 1}
              step="any"
              value={state.time}
              style={
                {
                  "--at": part(state.time) + "%",
                  "--come": part(state.come) + "%",
                } as React.CSSProperties
              }
              onChange={(e) => {
                video.current!.currentTime = Number(e.target.value)
                sync()
              }}
            />
            <span>−{clock(state.duration - state.time)}</span>
          </label>
        </div>
      )}
      {menu && (
        <Menu
          title="Скорость"
          at={menu}
          close={() => setMenu(undefined)}
          items={speeds.map((v) => ({
            icon: v === speed ? "check" : "",
            label: v === 1 ? "Обычная" : String(v).replace(".", ",") + "×",
            run: () => {
              video.current!.playbackRate = v
              setSpeed(v)
            },
          }))}
        />
      )}
    </div>
  )
}
