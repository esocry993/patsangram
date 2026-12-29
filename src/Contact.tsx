import { useEffect, useState } from "react"
import { command, explain } from "./inbox"
import { profile, type Card } from "./Profile"
import { Sheet } from "./Picker"

export function Contact({
  user,
  back,
  report,
  close,
}: {
  user: number
  back?: () => void
  report: (text: string) => void
  close: () => void
}) {
  const [card, setCard] = useState<Card>()
  const [first, setFirst] = useState("")
  const [last, setLast] = useState("")
  const [phone, setPhone] = useState("")
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    profile(user)
      .then((c) => {
        setCard(c)
        setFirst(c.first ?? "")
        setLast(c.last ?? "")
        setPhone(c.phone ?? "")
      })
      .catch(() => setError("Профиль сейчас недоступен."))
  }, [user])
  async function run(action: Parameters<typeof command>[0], done: string) {
    setBusy(true)
    setError("")
    try {
      await command(action)
      report(done)
      close()
    } catch (e) {
      setError(explain(e))
      setBusy(false)
    }
  }
  return (
    <Sheet
      title={card?.contact ? "Изменить контакт" : "Новый контакт"}
      busy={busy}
      back={back}
      dismiss={close}
      close={back ?? close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void run(
            { kind: "contact", user, first, last, phone, share },
            "Контакт сохранён.",
          )
        }}
      >
        <label>
          Имя
          <input
            autoFocus
            maxLength={64}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </label>
        <label>
          Фамилия
          <input
            maxLength={64}
            value={last}
            onChange={(e) => setLast(e.target.value)}
          />
        </label>
        {!card?.phone && (
          <label>
            Телефон
            <input
              maxLength={32}
              inputMode="tel"
              placeholder="Необязательно"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        )}
        {card && !card.contact && (
          <label className="check">
            <input
              type="checkbox"
              checked={share}
              onChange={(e) => setShare(e.target.checked)}
            />
            Показать этому человеку мой номер
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          {card?.contact && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                void run({ kind: "uncontact", user }, "Контакт удалён.")
              }
            >
              Удалить контакт
            </button>
          )}
          <button className="primary" disabled={!card || !first.trim()}>
            Сохранить
          </button>
        </div>
      </form>
    </Sheet>
  )
}
