import { whenNear } from "./near"
import { useEffect, useMemo, useRef, useState } from "react"
import { command, explain } from "./inbox"
import { Deck } from "./Deck"
import { saveAs, soundOf, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { quietly } from "./native"
import type { Point } from "./Picker"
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
          const next = old.slice()
          for (const a of p.items) {
            if (have.has(a.key)) continue
            have.add(a.key)
            next.push(a)
          }
          return next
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
    return whenNear(end.current!, 400, () => more(next))
  }, [state, next])
  return (
    <Deck
      list={useMemo(() => items.map((a) => soundOf(a)), [items])}
      context={(i, at) => setMenu({ at, file: items[i] })}
    >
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
    </Deck>
  )
}
