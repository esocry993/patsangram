import { whenNear } from "./near"
import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import type { Album } from "./Stories"
import { showGallery } from "./gallery"
import { Icon } from "./icons"
import { command, explain, set } from "./inbox"
import { saveAs, soundOf, source, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { copyImage, quietly } from "./native"
import type { Point } from "./Picker"
import { Ring, Track, Voice } from "./player"
import { useNear } from "./Stickers"
import { day, length, size, status, type Presence } from "./when"

export type Kind =
  "photos" | "videos" | "files" | "links" | "voice" | "music" | "gifs"
export type Item = {
  id: number
  date: number
  out: boolean
  sender: string
  locked?: boolean
  file: Attachment | null
  thumb: string | null
  text: string
  caption?: string | null
  links: { url: string; title: string }[]
  // Only of a story: whether a profile shows it, its albums, and what may be done with it.
  kept?: boolean
  album?: boolean
  albums?: number[]
  toggle?: boolean
  erase?: boolean
  views?: number
}
export type Page = { items: Item[]; total: number; next: number }
export const fetchFile = (key: string) => quietly({ kind: "fetch", key })
const halt = (key: string) =>
  void command({ kind: "cancel", key }).catch(() => {})

// A picture that is loaded when it comes near the screen.
export function Thumb({ file, mini }: { file: string; mini?: string }) {
  const [ref, near] = useNear<HTMLSpanElement>()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!near || ready) return
    let live = true
    fetchFile(file)
      .then(() => live && setReady(true))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near, file])
  return (
    <span
      ref={ref}
      className="thumb"
      style={
        mini
          ? { backgroundImage: `url("data:image/jpeg;base64,${mini}")` }
          : undefined
      }
    >
      {ready && <img src={source(file)} alt="" />}
    </span>
  )
}

export function Shared({
  id,
  kind,
  title,
  page,
  selection,
  note,
  jump,
  report,
}: {
  id: number
  // Old stories of a channel look like photos and videos too.
  kind: Kind | "stories"
  // The stories that everybody sees, all of them or one album.
  page?: { album: number; albums: Album[]; own: boolean }
  selection?: {
    picked: Item[]
    select: (items: Item[]) => void
    removed: Set<number>
  }
  // Said above an archive of stories.
  note?: string
  title: string
  jump: (message: number) => void
  report: (text: string) => void
}) {
  const [items, setItems] = useState<Item[]>([])
  const [next, setNext] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [menu, setMenu] = useState<{ at: Point; item: Item }>()
  const [busy, setBusy] = useState("")
  const end = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  function more(from: number) {
    setState("loading")
    quietly<Page>(
      kind === "stories"
        ? { kind, chat: id, from, page: !!page, album: page?.album ?? 0 }
        : { kind: "shared", id, filter: kind, from },
    )
      .then((p) => {
        if (!alive.current) return
        setItems((old) => old.concat(p.items))
        setNext(p.items.length ? p.next : 0)
        setState("ready")
      })
      .catch(() => alive.current && setState("failed"))
  }
  useEffect(() => {
    alive.current = true
    more(0)
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    if (state !== "ready" || !next) return
    return whenNear(end.current!, 400, () => more(next))
  }, [state, next])
  const grid = ["photos", "videos", "gifs", "stories"].includes(kind)
  const shown = items.filter((m) =>
    kind === "links" ? m.links.length : m.file && !selection?.removed.has(m.id),
  )
  const anchor = useRef<number | undefined>(undefined)
  const selected = new Set(selection?.picked.map((m) => m.id))
  function choose(item: Item, range = false) {
    if (!selection) return
    const from = range ? shown.findIndex((m) => m.id === anchor.current) : -1
    const to = shown.indexOf(item)
    const ids = new Set(selected)
    if (from >= 0) {
      for (const m of shown.slice(Math.min(from, to), Math.max(from, to) + 1))
        ids.add(m.id)
    } else if (ids.has(item.id)) ids.delete(item.id)
    else ids.add(item.id)
    if (ids.size > 100) return report("Можно выбрать до 100 фотографий.")
    anchor.current = item.id
    selection.select(shown.filter((m) => ids.has(m.id)))
  }
  function view(item: Item) {
    const shots = shown
      .filter((m) => m.file && m.file.kind !== "voice")
      .map((m) => ({
        file: m.file!,
        title: m.out ? "Вы" : m.sender,
        date: m.date,
        id: m.id,
        caption: m.caption,
        story: kind === "stories" ? { chat: id, id: m.id } : undefined,
      }))
    const at = shots.findIndex((s) => s.file.key === item.file!.key)
    // Old stories are not messages, they have no neighbours to ask for.
    const chat = kind === "photos" || kind === "videos" ? id : 0
    showGallery(shots, at, chat).catch(() => report("Не удалось открыть окно."))
  }
  const halted = useRef("")
  async function save(file: Attachment) {
    // The second press on the same file stops it.
    if (busy === file.key) {
      halted.current = file.key
      return halt(file.key)
    }
    halted.current = ""
    setBusy(file.key)
    try {
      await fetchFile(file.key)
      await saveAs(file.key)
    } catch {
      if (halted.current !== file.key) report("Не удалось сохранить файл.")
    } finally {
      if (alive.current) setBusy("")
    }
  }
  const drop = (item: Item) => setItems((old) => old.filter((x) => x !== item))
  // A change of the own stories.
  const tell = (name: string, args: object) =>
    set(name, args)
      .then(() => true)
      .catch((e) => {
        report(explain(e))
        return false
      })
  const context = (item: Item) => ({
    onDragStart:
      item.locked || item.file?.locked
        ? (e: React.DragEvent) => e.preventDefault()
        : undefined,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      setMenu({ at: { x: e.clientX, y: e.clientY }, item })
    },
  })
  // Months separate the pictures, as in Telegram.
  const month = (t: number) => {
    const date = new Date(t * 1000)
    const name = date.toLocaleDateString("ru", { month: "long" })
    return name[0].toUpperCase() + name.slice(1) + " " + date.getFullYear()
  }
  // Stories stand close together, without months.
  const stories = kind === "stories"
  const months = stories ? [""] : [...new Set(shown.map((m) => month(m.date)))]
  return (
    <div className={"shared" + (stories && !page ? " story-wall" : "")}>
      {note && <p className="note">{note}</p>}
      {months.map((name) => {
        const part = stories
          ? shown
          : shown.filter((m) => month(m.date) === name)
        return (
          <section key={name}>
            {name && <h4>{name}</h4>}
            {grid ? (
              <div className="shots">
                {part.map((m) => (
                  <button
                    key={m.id}
                    aria-label={`${title}, ${day(m.date)}`}
                    role={selected.size ? "checkbox" : undefined}
                    aria-checked={
                      selected.size ? selected.has(m.id) : undefined
                    }
                    onClick={(e) =>
                      selected.size ? choose(m, e.shiftKey) : view(m)
                    }
                    {...context(m)}
                  >
                    <Thumb file={m.thumb ?? m.file!.key} mini={m.file!.mini} />
                    {selected.size > 0 && <i className="tick" />}
                    {m.file!.duration > 0 && (
                      <span className="length">
                        {stories && <Icon name="play" size={12} />}
                        {(stories && m.file!.duration < 600 ? "0" : "") +
                          length(m.file!.duration)}
                      </span>
                    )}
                    {stories && !page && !m.kept && (
                      <span className="unseen" title="Видите только вы">
                        <Icon name="hidden" size={18} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              part.map((m) =>
                kind === "links" ? (
                  m.links.map((l) => (
                    <a
                      key={m.id + l.url}
                      className="line"
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      {...context(m)}
                    >
                      <span className="round-button">
                        <Icon name="link" />
                      </span>
                      <span>
                        <b dir="auto">{l.title || new URL(l.url).hostname}</b>
                        <small>{l.url}</small>
                      </span>
                    </a>
                  ))
                ) : kind === "files" ? (
                  <button
                    key={m.id}
                    className="line"
                    aria-disabled={m.file?.locked}
                    onClick={() => !m.file?.locked && void save(m.file!)}
                    {...context(m)}
                  >
                    <span className="round-button">
                      {busy === m.file!.key ? (
                        <Ring value={30} />
                      ) : (
                        <Icon name="file" />
                      )}
                    </span>
                    <span>
                      <b dir="auto">{m.file!.name}</b>
                      <small>
                        {size(m.file!.size)} · {day(m.date)}
                      </small>
                    </span>
                  </button>
                ) : m.file!.kind === "round" ? (
                  <button
                    key={m.id}
                    className="line"
                    onClick={() => view(m)}
                    {...context(m)}
                  >
                    <span className="round-button">
                      <Icon name="play" />
                    </span>
                    <span>
                      <b dir="auto">{m.out ? "Вы" : m.sender}</b>
                      <small>
                        Кружок, {length(m.file!.duration)} · {day(m.date)}
                      </small>
                    </span>
                  </button>
                ) : (
                  <div key={m.id} className="line voice-line" {...context(m)}>
                    {kind === "music" ? (
                      <Track
                        sound={soundOf(m.file!, id, m)}
                        queue={() => shown.map((m) => soundOf(m.file!, id, m))}
                        bytes={m.file!.size}
                        stop={() => halt(m.file!.key)}
                      />
                    ) : (
                      <Voice
                        sound={soundOf(m.file!, id, m)}
                        waveform={m.file!.waveform}
                        heard={m.file!.heard !== false}
                        stop={() => halt(m.file!.key)}
                      />
                    )}
                    <small>
                      {kind === "music"
                        ? ""
                        : (m.out ? "Вы" : m.sender) + " · "}
                      {day(m.date)}
                    </small>
                  </div>
                ),
              )
            )}
          </section>
        )
      })}
      <div ref={end} />
      {state === "loading" ? (
        <p>Загрузка…</p>
      ) : state === "failed" ? (
        <p>
          <button className="link" onClick={() => more(next)}>
            Не загрузилось. Повторить
          </button>
        </p>
      ) : (
        !shown.length &&
        !next && (
          <p>
            {!page
              ? "Здесь ничего нет"
              : page.album
                ? "В альбоме пока пусто"
                : page.own
                  ? "Здесь будут ваши истории"
                  : "Историй пока нет"}
          </p>
        )
      )}
      {menu && (
        <Menu
          title="Вложение"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            kind !== "stories" && {
              icon: "chat",
              label: "Показать в чате",
              run: () => jump(menu.item.id),
            },
            !!selection && {
              icon: "checkbox",
              label: selected.has(menu.item.id) ? "Снять выбор" : "Выбрать",
              run: () => choose(menu.item),
            },
            kind === "stories" &&
              !!menu.item.toggle && {
                icon: "eye",
                label: menu.item.kept
                  ? "Убрать из профиля"
                  : "Показать в профиле",
                run: () =>
                  tell("toggleStoryIsPostedToChatPage", {
                    story_poster_chat_id: id,
                    is_posted_to_chat_page: !menu.item.kept,
                    story_id: menu.item.id,
                  }).then((ok) => {
                    if (!ok) return
                    if (page) drop(menu.item)
                    else
                      setItems((old) =>
                        old.map((m) =>
                          m === menu.item ? { ...m, kept: !m.kept } : m,
                        ),
                      )
                  }),
              },
            ...(page?.own && !page.album ? page.albums : [])
              .filter((a) => !menu.item.albums?.includes(a.id))
              .map((a) => ({
                icon: "stories",
                label: `В альбом «${a.name}»`,
                run: () =>
                  void tell("addStoryAlbumStories", {
                    chat_id: id,
                    story_album_id: a.id,
                    story_ids: [menu.item.id],
                  }).then((ok) => ok && report("История в альбоме.")),
              })),
            !!page?.own &&
              page.album > 0 && {
                icon: "close",
                label: "Убрать из альбома",
                run: () =>
                  void tell("removeStoryAlbumStories", {
                    chat_id: id,
                    story_album_id: page.album,
                    story_ids: [menu.item.id],
                  }).then((ok) => ok && drop(menu.item)),
              },
            kind === "stories" &&
              menu.item.erase !== false && {
                icon: "trash",
                label: "Удалить историю",
                danger: true,
                run: () =>
                  void set("deleteStory", {
                    story_poster_chat_id: id,
                    story_id: menu.item.id,
                  })
                    .then(() =>
                      setItems((old) => old?.filter((x) => x !== menu.item)),
                    )
                    .catch((e) => report(explain(e))),
              },
            menu.item.file?.kind === "photo" &&
              !menu.item.file.locked && {
                icon: "copy",
                label: "Копировать изображение",
                run: () =>
                  void fetchFile(menu.item.file!.key)
                    .then(() => copyImage(source(menu.item.file!.key)))
                    .catch(() => report("Не удалось скопировать.")),
              },
            kind === "links" &&
              !menu.item.locked && {
                icon: "copy",
                label: "Копировать ссылку",
                run: () =>
                  void navigator.clipboard
                    .writeText(menu.item.links[0].url)
                    .catch(() => {}),
              },
            !!menu.item.file &&
              !menu.item.file.locked && {
                icon: "save",
                label: "Сохранить как…",
                run: () => void save(menu.item.file!),
              },
          ]}
        />
      )}
    </div>
  )
}

type Group = { id: number; title: string; avatar: number; status: Presence }
export function Common({
  id,
  open,
}: {
  id: number
  open: (id: number) => void
}) {
  const [list, setList] = useState<Group[]>()
  useEffect(() => {
    quietly<Group[]>({ kind: "common", id })
      .then(setList)
      .catch(() => setList([]))
  }, [id])
  return (
    <div className="people">
      {!list ? (
        <p>Загрузка…</p>
      ) : (
        list.map((g) => (
          <button key={g.id} onClick={() => open(g.id)}>
            <Avatar chat={g} />
            <span>
              {g.title}
              <small>{status(g.status)}</small>
            </span>
          </button>
        ))
      )}
    </div>
  )
}
