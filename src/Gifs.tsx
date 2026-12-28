import { useEffect, useMemo, useRef, useState } from "react"
import { onLeave } from "./ipc"
import { Icon } from "./icons"
import { command } from "./inbox"
import { Clip, source, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { quietly } from "./native"
import { scroller, whenNear } from "./near"
import type { Point } from "./Picker"
import { fetchFile } from "./Shared"
import { moods, useNear } from "./Stickers"

type Gif = { file: Attachment; small: Attachment | null }
type Page = { items: Gif[]; next: string }

// How many squares stand in a row: two wide GIFs or three square ones.
const ROW = 3.5
const LARGE = 8 * 1024 * 1024
function rows(items: Gif[]) {
  const all: { items: [Gif, number][]; wide: number }[] = []
  for (const g of items) {
    const { width, height } = g.file
    const ratio = width && height ? width / height : 1
    const wide = Math.min(2.4, Math.max(0.6, ratio))
    const row = all.at(-1)
    if (row && Math.abs(row.wide + wide - ROW) < Math.abs(row.wide - ROW)) {
      row.items.push([g, wide])
      row.wide += wide
    } else all.push({ items: [[g, wide]], wide })
  }
  return all
}
const unique = (items: Gif[]) => [
  ...new Map(items.map((g) => [g.file.key, g])).values(),
]
// What everybody sends now is asked for once in a while, not every time.
let popular: { page: Page; time: number } | undefined
onLeave(() => (popular = undefined))

// The own GIFs, and below them the popular ones or those that were looked for.
export function Gifs({
  chat,
  send,
}: {
  chat: number
  send: (file: Attachment) => void
}) {
  const [query, setQuery] = useState("")
  const [mine, setMine] = useState<Gif[]>([])
  const [page, setPage] = useState<Page>({ items: [], next: "" })
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [menu, setMenu] = useState<{ at: Point; gif: Gif }>()
  const list = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const turn = useRef(0)
  const text = query.trim()
  // Saved and popular GIFs may share a file. Keep only requests for this list.
  const files = useMemo(() => new Map<string, Promise<unknown>>(), [text])
  const own = () =>
    quietly<Page>({ kind: "gifs" })
      .then((p) => setMine(p.items))
      .catch(() => {})
  useEffect(() => void own(), [])
  function ask(offset: string, old: Gif[]) {
    const now = ++turn.current
    setState("loading")
    quietly<Page>({ kind: "hunt", chat, query: text, offset })
      .then((p) => {
        const all = { items: unique([...old, ...p.items]), next: p.next }
        // The popular ones are the same in every chat.
        if (!text) popular = { page: all, time: Date.now() }
        if (now !== turn.current) return
        // A part that brings nothing new is the last one.
        if (all.items.length === old.length) all.next = ""
        setPage(all)
        setState("ready")
      })
      .catch(() => now === turn.current && setState("failed"))
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
    turn.current++
    if (!text && popular && Date.now() - popular.time < 600_000) {
      setPage(popular.page)
      setState("ready")
      return
    }
    setPage({ items: [], next: "" })
    setState("loading")
    const timer = setTimeout(() => ask("", []), text ? 400 : 0)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    if (state !== "ready" || !page.next) return
    return whenNear(end.current!, 600, () => ask(page.next, page.items))
  }, [state, page])
  useEffect(() => () => void turn.current++, [])
  const saved = (g: Gif) => mine.some((m) => m.file.key === g.file.key)
  const save = (g: Gif, on: boolean) =>
    void command({ kind: "saveGif", key: g.file.key, on })
      .then(own)
      .catch(() => {})
  const wall = (items: Gif[]) =>
    rows(items).map((r) => (
      <div
        className="gif-row"
        key={r.items[0][0].file.key}
        // The last row is not stretched to the whole width.
        style={{ aspectRatio: Math.max(r.wide, 2.6) }}
      >
        {r.items.map(([g, wide]) => (
          <Cell
            key={g.file.key}
            gif={g}
            files={files}
            wide={wide}
            send={() => send(g.file)}
            menu={(at) => setMenu({ at, gif: g })}
          />
        ))}
        {r.wide < 2.6 && <span style={{ flexGrow: 2.6 - r.wide }} />}
      </div>
    ))
  return (
    <div className="packs gifs">
      <div className="panel-search">
        <Icon name="search" size={18} />
        <input
          type="search"
          placeholder="Поиск GIF"
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="categories">
        {moods.map((e) => (
          <button
            key={e}
            type="button"
            aria-pressed={text === e}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => setQuery(text === e ? "" : e)}
          >
            {e}
          </button>
        ))}
      </div>
      <div className="panel-list" ref={list}>
        {!text && mine.length > 0 && (
          <section>
            <h4>Сохранённые</h4>
            {wall(mine)}
          </section>
        )}
        {page.items.length > 0 && (
          <section>
            {!text && <h4>Популярные</h4>}
            {wall(page.items)}
          </section>
        )}
        <div ref={end} />
        {state === "failed" ? (
          <p>
            <button
              type="button"
              className="link"
              onClick={() => ask(page.next, page.items)}
            >
              Не загрузилось. Повторить
            </button>
          </p>
        ) : state === "loading" ? (
          <p>Загрузка…</p>
        ) : (
          !page.items.length && <p>Ничего не нашлось</p>
        )}
      </div>
      {menu && (
        <Menu
          title="GIF"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "send",
              label: "Отправить",
              run: () => send(menu.gif.file),
            },
            saved(menu.gif)
              ? {
                  icon: "trash",
                  label: "Убрать из сохранённых",
                  danger: true,
                  run: () => save(menu.gif, false),
                }
              : {
                  icon: "gif",
                  label: "Сохранить GIF",
                  run: () => save(menu.gif, true),
                },
          ]}
        />
      )}
    </div>
  )
}

function Cell({
  gif: { file, small },
  files,
  wide,
  send,
  menu,
}: {
  gif: Gif
  files: Map<string, Promise<unknown>>
  wide: number
  send: () => void
  menu: (at: Point) => void
}) {
  // What is far from the window gives its decoder back, the file stays on the disk.
  const [ref, near] = useNear<HTMLButtonElement>("350px")
  // The light copy moves in the list. Without it a large GIF is only a picture.
  const shown =
    small?.kind === "gif" || (small && file.size > LARGE) ? small : file
  const [loaded, setLoaded] = useState<string>()
  const ready = shown.ready || loaded === shown.key
  const [broken, setBroken] = useState(false)
  const clip = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!near || ready) return
    let live = true
    // A row can leave and come back while the download is still running.
    let request = files.get(shown.key)
    if (!request) {
      request = fetchFile(shown.key)
      files.set(shown.key, request)
      request.catch(() => files.delete(shown.key))
    }
    request.then(
      () => live && setLoaded(shown.key),
      () => {},
    )
    return () => {
      live = false
    }
  }, [near, ready, shown.key, files])
  const moving = near && ready && !broken
  useEffect(() => {
    const video = clip.current
    if (!moving || !video) return
    // Only what is seen moves.
    const watcher = new IntersectionObserver(
      (all) => {
        if (all.at(-1)!.isIntersecting) void video.play().catch(() => {})
        else video.pause()
      },
      { root: scroller(video) },
    )
    watcher.observe(video)
    return () => watcher.disconnect()
  }, [moving])
  return (
    <button
      ref={ref}
      type="button"
      className="gif-cell"
      title="Отправить GIF"
      style={{
        flexGrow: wide,
        backgroundImage: file.mini
          ? `url("data:image/jpeg;base64,${file.mini}")`
          : undefined,
      }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={send}
      onContextMenu={(e) => {
        e.preventDefault()
        menu({ x: e.clientX, y: e.clientY })
      }}
    >
      {moving &&
        (shown.kind === "gif" ? (
          <Clip
            box={clip}
            src={source(shown.key)}
            loop
            muted
            onError={() => setBroken(true)}
          />
        ) : (
          <img src={source(shown.key)} alt="" />
        ))}
    </button>
  )
}
