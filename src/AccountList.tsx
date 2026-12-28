import { useState } from "react"
import { addAccount, switchTo, useAccounts, type Row } from "./roster"
import { Face } from "./Avatar"
import { Icon } from "./icons"
import { account } from "./ipc"
import { clean } from "./settings"

const states: Partial<Record<Row["step"], string>> = {
  starting: "Подключение…",
  ready: "Подключение…",
  failed: "Не открывается",
}
export const short = (n: number) =>
  n > 999 ? Math.floor(n / 1000) + "K" : String(n)

// The accounts in the main menu: one press, and another one is on the screen.
export function AccountList({ close }: { close: () => void }) {
  const { list } = useAccounts()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  function go(run: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    run()
      .then(close)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <div className="accounts" role="group" aria-label="Аккаунты">
      {list.map((a) => {
        const here = a.slot === account()
        const name = clean(a.name) || (states[a.step] ?? "Вход не закончен")
        return (
          <button
            className="row"
            key={a.slot}
            aria-current={here}
            onClick={() => (here ? close() : go(() => switchTo(a.slot)))}
          >
            <span className="account-face">
              <Face slot={a.slot} id={a.id} title={a.name} photo={a.photo} />
              {here && <Icon name="check" size={11} />}
            </span>
            <span dir="auto">{name}</span>
            {!here && a.unread > 0 && (
              <em className="count" aria-label={`Непрочитанных: ${a.unread}`}>
                {short(a.unread)}
              </em>
            )}
          </button>
        )
      })}
      <button className="row" onClick={() => go(addAccount)}>
        <span className="account-add">
          <Icon name="plus" size={18} />
        </span>
        <span>Добавить аккаунт</span>
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
