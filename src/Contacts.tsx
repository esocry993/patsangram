import { useEffect, useState, type ReactNode } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { quietly } from "./native"
import { Sheet } from "./Picker"
import { status } from "./when"

export type Person = {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  username: string
  status: NonNullable<Parameters<typeof status>[0]>
}
export function Contacts({
  title = "Контакты",
  pick,
  close,
  children,
}: {
  title?: string
  pick: (id: number, person: Person) => void
  close: () => void
  // What else can be begun here, above the people.
  children?: ReactNode
}) {
  const [list, setList] = useState<Person[]>()
  const [query, setQuery] = useState("")
  useEffect(() => {
    quietly<Person[]>({ kind: "contacts" })
      .then(setList)
      .catch(() => setList([]))
  }, [])
  const shown = list?.filter((p) =>
    p.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Sheet title={title} busy={false} close={close} kind="light card">
      <input
        type="search"
        placeholder="Поиск"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!query && children}
      <div className="people">
        {!shown ? (
          <p>Загрузка…</p>
        ) : !shown.length ? (
          <p>Никого нет</p>
        ) : (
          shown.map((p) => (
            <button key={p.id} onClick={() => pick(p.id, p)}>
              <Avatar chat={p} />
              <span>
                <span className="with-badge">
                  {p.title}
                  <Badge who={p} still size={16} />
                </span>
                <small className={p.status.kind}>
                  {p.username && <span>@{p.username} · </span>}
                  {status(p.status)}
                </small>
              </span>
            </button>
          ))
        )}
      </div>
    </Sheet>
  )
}
