import { useEffect, useState, type ReactNode } from "react"
import { showGallery, type Shot } from "./gallery"
import { command, explain, set } from "./inbox"
import { quietly } from "./native"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { Shared, type Item } from "./Shared"

export type Album = { id: number; name: string }

// The stories of the last day. Telegram is told about each one that is seen, see Viewer.tsx.
export type Live = { items: Item[]; read: number }
export const live = (chat: number) => quietly<Live>({ kind: "live", chat })
export function showLive(chat: number, title: string, { items, read }: Live) {
  const shots: Shot[] = items
    .filter((m) => m.file)
    .map((m) => ({
      file: m.file!,
      title,
      date: m.date,
      caption: m.caption,
      story: { chat, id: m.id, erase: m.erase, views: m.views },
    }))
  // It goes on after the last one that was seen.
  const next = shots.findIndex((s) => s.story!.id > read)
  return showGallery(shots, Math.max(0, next))
}

export const openOwn = (me: number) =>
  void live(me)
    .then((l) => showLive(me, "Вы", l))
    .catch(() => {})
// The ring that says of a story, around any picture of its author.
export function Ring({
  live: [all, seen],
  me,
  children,
}: {
  live: [number, number]
  me: number
  children: ReactNode
}) {
  if (!all) return children
  return (
    <span
      className="live-ring"
      data-seen={seen >= all || undefined}
      title="Моя история"
      onClick={(e) => {
        e.stopPropagation()
        openOwn(me)
      }}
    >
      {children}
    </span>
  )
}

// The stories that a profile shows to everybody, with their albums.
export function Stories({
  chat,
  own,
  title,
  report,
}: {
  chat: number
  own: boolean
  title: string
  report: (text: string) => void
}) {
  const [albums, setAlbums] = useState<Album[]>([])
  const [album, setAlbum] = useState(0)
  const [naming, setNaming] = useState(false)
  const [menu, setMenu] = useState<{ at: Point; album: Album }>()
  const load = () =>
    quietly<Album[]>({ kind: "albums", chat })
      .then((list) => {
        setAlbums(list)
        return list
      })
      .catch(() => [])
  useEffect(() => void load(), [chat])
  return (
    <div className="part stories">
      {(own || albums.length > 0) && (
        <nav className="albums" data-none={!albums.length || undefined}>
          {albums.length > 0 && (
            <button aria-pressed={!album} onClick={() => setAlbum(0)}>
              Все истории
            </button>
          )}
          {albums.map((a) => (
            <button
              key={a.id}
              aria-pressed={album === a.id}
              onClick={() => setAlbum(a.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                if (own)
                  setMenu({ at: { x: e.clientX, y: e.clientY }, album: a })
              }}
            >
              {a.name}
            </button>
          ))}
          {own && (
            <button onClick={() => setNaming(true)}>+ Добавить альбом</button>
          )}
        </nav>
      )}
      <Shared
        key={album}
        id={chat}
        kind="stories"
        title={title}
        page={{ album, albums, own }}
        jump={() => {}}
        report={report}
      />
      {naming && (
        <NewAlbum
          chat={chat}
          close={() => setNaming(false)}
          done={() =>
            // Telegram has given it a number of its own.
            setTimeout(
              () =>
                void load().then((list) => {
                  const fresh = list.find(
                    (a) => !albums.some((b) => b.id === a.id),
                  )
                  if (fresh) setAlbum(fresh.id)
                }),
              300,
            )
          }
        />
      )}
      {menu && (
        <Menu
          title="Альбом"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "trash",
              label: "Удалить альбом",
              danger: true,
              run: () =>
                void set("deleteStoryAlbum", {
                  chat_id: chat,
                  story_album_id: menu.album.id,
                })
                  .then(() => {
                    setAlbum(0)
                    setAlbums((l) => l.filter((a) => a !== menu.album))
                  })
                  .catch((e) => report(explain(e))),
            },
          ]}
        />
      )}
    </div>
  )
}

function NewAlbum({
  chat,
  close,
  done,
}: {
  chat: number
  close: () => void
  done: () => void
}) {
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <Sheet title="Новый альбом" busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          setBusy(true)
          command({
            kind: "set",
            name: "createStoryAlbum",
            args: {
              story_poster_chat_id: chat,
              name: name.trim(),
              story_ids: [],
            },
          })
            .then(() => {
              done()
              close()
            })
            .catch((x) => {
              setError(explain(x))
              setBusy(false)
            })
        }}
      >
        <label>
          Название, до 12 букв
          <input
            autoFocus
            maxLength={12}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={!name.trim() || busy}>
            Создать
          </button>
        </div>
      </form>
    </Sheet>
  )
}
