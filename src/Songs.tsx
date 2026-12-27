import { useEffect, useRef, useState } from "react"
import { command, explain } from "./inbox"
import { saveAs, source, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { quietly } from "./native"
import type { Point } from "./Picker"
import { Track } from "./player"
import { fetchFile } from "./Shared"

type Page = { items: Attachment[]; total: number; next: number }
// The music of a profile, as its owner has arranged it.
export function Songs({
  id,
  own,
  report,
  changed,
}: {
  id: number
  own: boolean
  report: (text: string) => void
  changed: () => void
}) {
  const [items, setItems] = useState<Attachment[]>([])
  const [next, setNext] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [menu, setMenu] = useState<{ at: Point; file: Attachment }>()
  const end = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  function more(from: number) {
    setState("loading")
    quietly<Page>({ kind: "songs", id, from })
      .then((p) => {
        if (!alive.current) return
        setItems((old) => {
          const have = new Set(old.map((a) => a.key))
          return old.concat(p.items.filter((a) => !have.has(a.key)))
        })
        setNext(p.next < p.total ? p.next : 0)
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
    const watcher = new IntersectionObserver(
      ([e]) => e.isIntersecting && more(next),
      { rootMargin: "400px" },
    )
    watcher.observe(end.current!)
    return () => watcher.disconnect()
  }, [state, next])
  return (
    <div className="shared songs">
      {items.map((a) => (
        <div
          key={a.key}
          className="line voice-line"
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ at: { x: e.clientX, y: e.clientY }, file: a })
          }}
        >
          <Song file={a} />
        </div>
      ))}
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
        !items.length && <p>Здесь ничего нет</p>
      )}
      {menu && (
        <Menu
          title="Трек"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "save",
              label: "Сохранить как…",
              run: () =>
                void fetchFile(menu.file.key)
                  .then(() => saveAs(menu.file.key))
                  .catch(() => report("Не удалось сохранить файл.")),
            },
            own && {
              icon: "trash",
              label: "Убрать из профиля",
              danger: true,
              run: () =>
                void command({ kind: "song", key: menu.file.key, on: false })
                  .then(() => {
                    setItems((old) => old.filter((a) => a !== menu.file))
                    changed()
                  })
                  .catch((e) => report(explain(e))),
            },
          ]}
        />
      )}
    </div>
  )
}

export function Song({ file: a }: { file: Attachment }) {
  const [ready, setReady] = useState(a.ready)
  const [busy, setBusy] = useState(false)
  return (
    <Track
      id={a.key}
      src={source(a.key)}
      duration={a.duration}
      busy={busy ? 30 : undefined}
      start={
        ready
          ? undefined
          : () => {
              setBusy(true)
              fetchFile(a.key)
                .then(() => setReady(true))
                .catch(() => {})
                .finally(() => setBusy(false))
            }
      }
      stop={() => void command({ kind: "cancel", key: a.key }).catch(() => {})}
      name={a.name}
      song={a.song}
      mini={a.mini}
      bytes={a.size}
    />
  )
}
