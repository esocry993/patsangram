import { useEffect, useRef, useState, type WheelEvent } from "react"
import { Icon } from "./icons"
import { limited, quietly } from "./native"
import { change, settings } from "./settings"
import { PackSheet } from "./PackSheet"
import type { Point } from "./Picker"
import { StickerArt } from "./StickerArt"
import { useHold } from "./Zoom"

export type Sticker = { file: number; emoji: string; custom?: string | null }
export type Pack = {
  id: string
  title: string
  size: number
  cover: number | null
}
const moods = "🙂 😂 ❤️ 👍 🥳 😢 😡 👋 🔥 🐱 🤔 😎 😍 👀 💀".split(" ")

const art = new Map<number, Promise<string>>()
export function load(file: number) {
  let src = art.get(file)
  if (!src) {
    if (art.size >= 600) art.delete(art.keys().next().value!)
    src = quietly<string>({ kind: "preview", file })
    src.catch(() => art.delete(file))
    art.set(file, src)
  }
  return src
}
// Reports whether the element is on the screen or close to it.
// Only this list scrolls. scrollIntoView also moves everything around it, even what has
// no scrollbar, and the head of the chat went out of the window.
export function reach(list: HTMLElement | null, target?: Element | null) {
  // Sections get their real height only when they come near, so a few more looks.
  let looks = 8
  const step = () => {
    if (!list || !target?.isConnected) return
    const far =
      target.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (Math.abs(far) > 1) list.scrollTop += far
    if (--looks > 0) requestAnimationFrame(step)
  }
  step()
}
// The wheel turns a strip to the side, but not the longer one around it.
export function sideways(e: WheelEvent<HTMLElement>) {
  e.stopPropagation()
  e.currentTarget.scrollLeft += e.deltaY || e.deltaX
}
export function useNear<T extends Element>(margin = "300px") {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const watcher = new IntersectionObserver(
      // Several changes can come at once, only the last one is true now.
      (all) => setNear(all.at(-1)!.isIntersecting),
      { rootMargin: margin },
    )
    watcher.observe(ref.current!)
    return () => watcher.disconnect()
  }, [])
  return [ref, near] as const
}

export function Tile({
  sticker,
  label = "Отправить стикер",
  pick,
  menu,
}: {
  sticker: Sticker
  label?: string
  pick: () => void
  menu?: (at: Point) => void
}) {
  const held = useHold(sticker, pick)
  const [ref, near] = useNear<HTMLButtonElement>("60px")
  const [src, setSrc] = useState("")
  useEffect(() => {
    if (!near) return
    let live = true
    load(sticker.file)
      .then((s) => live && setSrc(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near, sticker.file])
  return (
    <button
      ref={ref}
      type="button"
      title={label + " " + sticker.emoji}
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => {
        if (!menu) return
        e.preventDefault()
        menu({ x: e.clientX, y: e.clientY })
      }}
      {...held}
    >
      {near && (src ? <StickerArt src={src} alt={sticker.emoji} /> : <i />)}
    </button>
  )
}

type Section = {
  id: string
  title: string
  // How many rows to reserve while the pack is not loaded.
  size: number
  cover: number | null
  icon?: string
  get: () => Promise<Sticker[]>
}
export function Shelf({
  section,
  columns,
  pick,
  label,
  open,
}: {
  section: Section
  columns: number
  pick: (s: Sticker) => void
  label: string
  // Shows the set in a window of its own.
  open?: () => void
}) {
  const [ref, near] = useNear<HTMLElement>("500px")
  const [items, setItems] = useState<Sticker[]>()
  useEffect(() => {
    if (!near || items) return
    let live = true
    limited(section.get)
      .then((s) => live && setItems(s))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [near])
  const count = items?.length ?? section.size
  if (items && !items.length) return <section ref={ref} hidden />
  return (
    <section ref={ref} data-pack={section.id}>
      {open ? (
        <h4 dir="auto">
          <button type="button" title="Показать набор" onClick={open}>
            {section.title}
          </button>
        </h4>
      ) : (
        <h4 dir="auto">{section.title}</h4>
      )}
      <div
        className="stickers"
        style={
          near && items
            ? undefined
            : { aspectRatio: `${columns} / ${Math.ceil(count / columns) || 1}` }
        }
      >
        {near &&
          items?.map((s) => (
            <Tile key={s.file} sticker={s} label={label} pick={() => pick(s)} />
          ))}
      </div>
    </section>
  )
}

export const onlyCustom = (s: Sticker[]) => s.filter((x) => x.custom)
// The user's own packs, as in Telegram, and a search by mood.
export function Stickers({
  send,
  insert,
}: {
  send?: (file: number) => void
  insert?: (emoji: string, id: string) => void
}) {
  const custom = !!insert
  const list = useRef<HTMLDivElement>(null)
  const [packs, setPacks] = useState<Pack[]>()
  const [failed, setFailed] = useState(false)
  const [mood, setMood] = useState("")
  const [found, setFound] = useState<Sticker[]>()
  const [used] = useState(() => settings().recentCustom)
  const [opened, setOpened] = useState("")
  useEffect(() => {
    // Asked again after a set was looked at: it could have been taken away.
    if (opened) return
    let live = true
    quietly<Pack[]>({ kind: "packs", custom })
      .then((p) => live && setPacks(p))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [opened])
  useEffect(() => {
    if (!mood) return
    let live = true
    setFound(undefined)
    quietly<Sticker[]>({ kind: "stickers", emoji: mood, custom })
      .then((s) => live && setFound(custom ? onlyCustom(s) : s))
      .catch(() => live && setFound([]))
    return () => {
      live = false
    }
  }, [mood])
  function pick(s: Sticker) {
    if (!insert) return send?.(s.file)
    if (!s.custom) return
    const recent = settings().recentCustom
    change({
      recentCustom: [s.custom, ...recent.filter((x) => x !== s.custom)].slice(
        0,
        40,
      ),
    })
    insert(s.emoji || "🙂", s.custom)
  }
  const label = custom ? "Выбрать" : "Отправить стикер"
  const columns = custom ? 8 : 5
  const own: Section[] = custom
    ? used.length
      ? [
          {
            id: "recent",
            title: "Недавние",
            size: used.length,
            cover: null,
            icon: "clock",
            get: () => quietly<Sticker[]>({ kind: "known", ids: used }),
          },
        ]
      : []
    : [
        {
          id: "recent",
          title: "Недавние",
          size: 10,
          cover: null,
          icon: "clock",
          get: () => quietly<Sticker[]>({ kind: "recent" }),
        },
        {
          id: "favorites",
          title: "Избранные",
          size: 5,
          cover: null,
          icon: "star",
          get: () => quietly<Sticker[]>({ kind: "favorites" }),
        },
      ]
  const sections = own.concat(
    packs?.map((p) => ({
      ...p,
      get: () => quietly<Sticker[]>({ kind: "pack", id: p.id }),
    })) ?? [],
  )
  return (
    <div className={"packs" + (custom ? " small" : "")}>
      {opened && (
        <PackSheet
          from={{ id: opened }}
          send={send && (async (file) => send(file))}
          report={() => {}}
          close={() => setOpened("")}
        />
      )}
      <div
        className="pack-row"
        onWheel={(e) => {
          e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            title={s.title}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setMood("")
              requestAnimationFrame(() =>
                reach(
                  list.current,
                  list.current?.querySelector(
                    `[data-pack="${CSS.escape(s.id)}"]`,
                  ),
                ),
              )
            }}
          >
            {s.icon ? (
              <Icon name={s.icon} />
            ) : (
              <Cover file={s.cover} pack={s.id} />
            )}
          </button>
        ))}
      </div>
      <div className="categories">
        {moods.map((e) => (
          <button
            key={e}
            type="button"
            aria-pressed={mood === e}
            title={mood === e ? "Показать свои" : "Найти похожие"}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => setMood(mood === e ? "" : e)}
          >
            {e}
          </button>
        ))}
      </div>
      <div className="panel-list" ref={list}>
        {mood ? (
          !found ? (
            <p>Загрузка…</p>
          ) : !found.length ? (
            <p>Ничего не нашлось</p>
          ) : (
            <div className="stickers">
              {found.map((s) => (
                <Tile
                  key={s.file}
                  sticker={s}
                  label={label}
                  pick={() => pick(s)}
                />
              ))}
            </div>
          )
        ) : failed ? (
          <p>Не удалось загрузить наборы</p>
        ) : !packs ? (
          <p>Загрузка…</p>
        ) : (
          <>
            {sections.map((s) => (
              <Shelf
                key={s.id}
                section={s}
                columns={columns}
                pick={pick}
                label={label}
                open={/^\d+$/.test(s.id) ? () => setOpened(s.id) : undefined}
              />
            ))}
            {!packs.length && (
              <p>
                {custom
                  ? "Своих наборов пока нет. Выберите настроение выше."
                  : "Наборы, которые вы добавите в Telegram, появятся здесь."}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
const covers = new Map<string, Promise<number>>()
// Telegram knows the picture of a pack only after the pack itself was loaded.
function find(pack: string) {
  let found = covers.get(pack)
  if (!found) {
    found = quietly<number>({ kind: "cover", id: pack })
    found.catch(() => covers.delete(pack))
    covers.set(pack, found)
  }
  return found
}
export function Cover({ file, pack }: { file: number | null; pack?: string }) {
  const [ref, near] = useNear<HTMLSpanElement>("40px")
  const [src, setSrc] = useState("")
  useEffect(() => {
    if (!near || src) return
    let live = true
    const ready = file ? Promise.resolve(file) : pack ? find(pack) : null
    ready
      ?.then(load)
      // The number of a file is forgotten when too many of them were shown.
      .catch(() => (file && pack ? find(pack).then(load) : ""))
      .then((s) => live && setSrc(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near])
  return (
    <span className="cover" ref={ref}>
      {near && src && <StickerArt src={src} alt="" still />}
    </span>
  )
}
