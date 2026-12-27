import { useEffect, useState } from "react"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { explain, set } from "./inbox"
import { get, quietly } from "./native"
import { Sheet } from "./Picker"
import type { Card } from "./Profile"

type Place = { id: number; title: string; avatar: number }
// The channel that everybody sees in the own profile.
export function ChannelBox({
  card,
  close,
  done,
}: {
  card: Card
  close: () => void
  done: () => void
}) {
  const [list, setList] = useState<Place[]>()
  const [error, setError] = useState("")
  useEffect(() => {
    get<{ chat_ids: number[] }>("getSuitablePersonalChats")
      .then(({ chat_ids }) =>
        quietly<Place[]>({ kind: "names", ids: chat_ids }),
      )
      .then(setList)
      .catch(() => setError("Не удалось получить список каналов."))
  }, [])
  const choose = (id: number) =>
    void set("setPersonalChat", { chat_id: id })
      .then(() => {
        done()
        close()
      })
      .catch((e) => setError(explain(e)))
  return (
    <Sheet title="Канал в профиле" busy={false} close={close} kind="light card">
      {error && <p role="alert">{error}</p>}
      {!list && !error && <p>Загрузка…</p>}
      {list && !list.length && (
        <p>Подходит только свой публичный канал, у которого есть ссылка.</p>
      )}
      <div className="people">
        {list?.map((d) => (
          <button key={d.id} onClick={() => choose(d.id)}>
            <Avatar chat={d} />
            <span>{d.title}</span>
            {card.personal?.id === d.id && <Icon name="check" size={20} />}
          </button>
        ))}
      </div>
      {card.personal && (
        <button className="wide danger" onClick={() => choose(0)}>
          Убрать канал из профиля
        </button>
      )}
    </Sheet>
  )
}
