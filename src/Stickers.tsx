import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type WheelEvent,
} from "react"
import { onLeave } from "./ipc"
import { Icon } from "./icons"
import { get, limited, quietly } from "./native"
import { scroller } from "./near"
import { counted, oftenCustom } from "./often"
import { change, settings } from "./settings"
import { PackSheet } from "./PackSheet"
import type { Point } from "./Picker"
import { calm, stage, type Stage } from "./reel"
import { firstFrame, StickerArt } from "./StickerArt"
import { useHold } from "./Zoom"

export type Sticker = { file: number; emoji: string; custom?: string | null }
export type Pack = {
  id: string
  title: string
  size: number
  cover: number | null
  // Only for custom emoji: may be a badge of a chat, takes the colour of the text.
  status?: boolean
  plain?: boolean
}
export const moods = "🙂 😂 ❤️ 👍 🥳 😢 😡 👋 🔥 🐱 🤔 😎 😍 👀 💀".split(" ")

// The files of the stickers shown lately. Videos are large, so their size is counted too.
const art = new Map<number, { src: Promise<string>; size: number }>()
const KEEP = 24 * 1024 * 1024
let kept = 0
// The numbers of files belong to one account.
let turn = 0
onLeave(() => {
  turn++
  art.clear()
  covers.clear()
  drawn.clear()
  kept = 0
})
function lose(file: number) {
  kept -= art.get(file)?.size ?? 0
  art.delete(file)
}
export function load(file: number) {
  let one = art.get(file)
  if (one) {
    // The one asked for last is given up last.
    art.delete(file)
    art.set(file, one)
    return one.src
  }
  const src = quietly<string>({ kind: "preview", file })
  one = { src, size: 0 }
  const own = one
  art.set(file, own)
  src.then(
    (s) => {
      if (art.get(file) !== own) return
      kept += own.size = s.length
      for (const old of art.keys()) {
        if (kept <= KEEP && art.size <= 900) break
        if (old !== file) lose(old)
      }
    },
    () => art.get(file) === own && lose(file),
  )
  return src
}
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
// Reports whether the element is seen in its list or close to it.
export function useNear<T extends Element>(margin = "300px", stay = false) {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const watcher = new IntersectionObserver(
      (all) => {
        // Several changes can come at once, only the last one is true now.
        const near = all.at(-1)!.isIntersecting
        setNear(near)
        if (near && stay) watcher.disconnect()
      },
      { root: scroller(ref.current!), rootMargin: margin },
    )
    watcher.observe(ref.current!)
    return () => watcher.disconnect()
  }, [])
  return [ref, near] as const
}

type Press = {
  label?: string
  pick: (s: Sticker) => void
  menu?: (s: Sticker, at: Point) => void
}
// Stickers in rows. Several rows are one band with one canvas for all that move in it.
export function Grid({
  stickers,
  columns,
  ...press
}: Press & { stickers: Sticker[]; columns: number }) {
  const size = columns * (columns > 5 ? 8 : 5)
  const bands: Sticker[][] = []
  for (let i = 0; i < stickers.length; i += size)
    bands.push(stickers.slice(i, i + size))
  return (
    <div className="stickers">
      {bands.map((b) => (
        <Band key={b[0].file} stickers={b} {...press} />
      ))}
    </div>
  )
}
// Custom emoji of one mood, under its usual ones. They are asked for when their place comes
// near. The place is kept meanwhile, so that what stands below does not jump.
const kin = new Map<string, Sticker[]>()
onLeave(() => kin.clear())
const DEEP = 6
export function Kin({
  emojis,
  columns,
  ...press
}: Press & { emojis: string[]; columns: number }) {
  const key = emojis.slice(0, 8).join(" ")
  const [box, near] = useNear<HTMLDivElement>("300px", true)
  const [list, setList] = useState(kin.get(key))
  useEffect(() => {
    if (!near || list) return
    let live = true
    quietly<Sticker[]>({ kind: "stickers", emoji: key, custom: true })
      .then((all) => {
        const some = onlyCustom(all).slice(0, columns * DEEP)
        kin.set(key, some)
        if (live) setList(some)
      })
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [near])
  return (
    <div
      ref={box}
      className="kin"
      style={list ? undefined : { aspectRatio: `${columns} / ${DEEP}` }}
    >
      {!!list?.length && <Grid stickers={list} columns={columns} {...press} />}
    </div>
  )
}
function Band({ stickers, ...press }: Press & { stickers: Sticker[] }) {
  // What was shown once stays: a sticker that goes out of sight only stops moving.
  const [box, near] = useNear<HTMLDivElement>("700px", true)
  const [place, setPlace] = useState<Stage>()
  // The canvas is as large as the band, with another width it is made anew.
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!near) return
    const watcher = new ResizeObserver(() =>
      setWidth(box.current?.offsetWidth ?? 0),
    )
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [near])
  useLayoutEffect(() => {
    if (!width) return
    const own = stage(box.current!, stickers.length)
    setPlace(own)
    return () => {
      setPlace(undefined)
      own.close()
    }
  }, [width])
  return (
    <div className="band" ref={box}>
      {stickers.map((s) => (
        <Tile key={s.file} sticker={s} place={place} {...press} />
      ))}
    </div>
  )
}
function Tile({
  sticker,
  place,
  label = "Отправить стикер",
  pick,
  menu,
}: Press & { sticker: Sticker; place?: Stage }) {
  const held = useHold(sticker, () => pick(sticker))
  const ref = useRef<HTMLButtonElement>(null)
  // A picture that does not move, and what the canvas cannot show.
  const [src, setSrc] = useState("")
  useEffect(() => {
    if (!place) return
    let live = true
    let end = () => {}
    load(sticker.file)
      .then((s) => {
        const tile = ref.current
        if (!live || !tile) return
        if (!/^(tgs|webm):/.test(s)) return setSrc(s)
        const { paddingLeft } = getComputedStyle(tile)
        const edge = parseFloat(paddingLeft)
        end = place.show(
          tile,
          s,
          {
            x: tile.offsetLeft + edge,
            y: tile.offsetTop + edge,
            width: tile.offsetWidth - 2 * edge,
            height: tile.offsetHeight - 2 * edge,
          },
          { still: calm(), fail: () => (end(), setSrc(s)) },
        )
      })
      .catch(() => {})
    return () => {
      live = false
      end()
    }
  }, [place, sticker.file])
  return (
    <button
      ref={ref}
      type="button"
      title={label + " " + sticker.emoji}
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => {
        if (!menu) return
        e.preventDefault()
        menu(sticker, { x: e.clientX, y: e.clientY })
      }}
      {...held}
    >
      {src ? <StickerArt src={src} alt={sticker.emoji} /> : <i />}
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
  const [ref, near] = useNear<HTMLElement>("1200px")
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
      {near && items ? (
        <Grid stickers={items} columns={columns} label={label} pick={pick} />
      ) : (
        <div
          className="stickers"
          style={{
            aspectRatio: `${columns} / ${Math.ceil(count / columns) || 1}`,
          }}
        />
      )}
    </section>
  )
}

export const onlyCustom = (s: Sticker[]) => s.filter((x) => x.custom)
// The user's own packs, as in Telegram, and a search by mood.
export function Stickers({
  send,
  insert,
  only,
  first,
  group,
}: {
  send?: (file: number) => void
  insert?: (emoji: string, id: string) => void
  // Not every emoji fits everywhere: then only such sets, and what Telegram offers first.
  only?: "plain" | "status"
  first?: () => Promise<Sticker[]>
  // The set that the open group gives to its members.
  group?: string
}) {
  const custom = !!insert
  const list = useRef<HTMLDivElement>(null)
  const [packs, setPacks] = useState<Pack[]>()
  const [failed, setFailed] = useState(false)
  const [mood, setMood] = useState("")
  const [found, setFound] = useState<Sticker[]>()
  const [used] = useState(() => oftenCustom(settings()).slice(0, 40))
  const [excluded, setExcluded] = useState<Set<string>>()
  const [opened, setOpened] = useState("")
  useEffect(() => {
    // Asked again after a set was looked at: it could have been taken away.
    if (opened) return
    let live = true
    // Even a pack allowed for chat statuses can contain individual exceptions.
    Promise.all([
      quietly<Pack[]>({ kind: "packs", custom }),
      only === "status"
        ? get<{ custom_emoji_ids: string[] }>("getDisallowedChatEmojiStatuses")
        : undefined,
    ])
      .then(([p, blocked]) => {
        if (!live) return
        setExcluded(blocked && new Set(blocked.custom_emoji_ids))
        setPacks(p)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [opened, custom, only])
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
    if (!only) change(counted(settings(), s.emoji || "🙂", s.custom))
    insert(s.emoji || "🙂", s.custom)
  }
  const label = custom ? "Выбрать" : "Отправить стикер"
  const columns = custom ? 8 : 5
  const own: Section[] = first
    ? [
        {
          id: "offered",
          title: "Предлагает Telegram",
          size: 40,
          cover: null,
          icon: "star",
          get: first,
        },
      ]
    : custom
      ? used.length
        ? [
            {
              id: "recent",
              title: "Часто используемые",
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
          ...(group
            ? [
                {
                  id: group,
                  title: "Стикеры группы",
                  size: 20,
                  cover: null,
                  get: () => quietly<Sticker[]>({ kind: "pack", id: group }),
                },
              ]
            : []),
        ]
  const sections = own.concat(
    packs
      ?.filter((p) => p.id !== group && (!only || p[only]))
      .map((p) => ({
        ...p,
        get: async () => {
          const stickers = await quietly<Sticker[]>({ kind: "pack", id: p.id })
          return excluded
            ? stickers.filter((s) => s.custom && !excluded.has(s.custom))
            : stickers
        },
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
      {!only && (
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
      )}
      <div className="panel-list" ref={list}>
        {mood ? (
          !found ? (
            <p>Загрузка…</p>
          ) : !found.length ? (
            <p>Ничего не нашлось</p>
          ) : (
            <Grid
              stickers={found}
              columns={columns}
              label={label}
              pick={pick}
            />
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
            {!packs.length && !only && (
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
// Covers that were drawn once stand in their places from the first frame.
const drawn = new Map<string, string>()
const known = (file: number | null, pack = "") => (file ? file + "" : pack)
export async function drawCover(file: number | null, pack?: string) {
  const key = known(file, pack)
  const mine = turn
  const ready = drawn.get(key)
  if (ready || !key) return ready ?? ""
  const raw = await (file ? load(file) : find(pack!).then(load))
    // The number of a file is forgotten when too many of them were shown.
    .catch((e) => {
      if (!file || !pack) throw e
      return find(pack).then(load)
    })
  // What cannot be drawn ahead is shown the usual way.
  const side = Math.round(28 * Math.max(1, devicePixelRatio || 1))
  const image = await firstFrame(raw, side).catch(() => null)
  // The numbers of files are those of one account.
  if (!image || mine !== turn) return raw
  const src = (raw.startsWith("tint:") ? "tint:" : "") + image.toDataURL()
  if (drawn.size >= 400) drawn.delete(drawn.keys().next().value!)
  drawn.set(key, src)
  return src
}
export function Cover({ file, pack }: { file: number | null; pack?: string }) {
  const [ref, near] = useNear<HTMLSpanElement>("40px")
  const [src, setSrc] = useState(() => drawn.get(known(file, pack)) ?? "")
  useEffect(() => {
    if (!near || src) return
    let live = true
    drawCover(file, pack)
      .then((s) => live && setSrc(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near])
  return (
    <span className="cover" ref={ref}>
      {src && <StickerArt src={src} alt="" still />}
    </span>
  )
}
