import { useState } from "react"
import {
  addAccount,
  arrange,
  dropAccount,
  leaveAccount,
  switchTo,
  useAccounts,
  type Row,
} from "./roster"
import { Face } from "./Avatar"
import { Icon } from "./icons"
import { account } from "./ipc"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { clean } from "./settings"
import { useSort } from "./sort"

const states: Partial<Record<Row["step"], string>> = {
  starting: "Подключение…",
  ready: "Подключение…",
  failed: "Не открывается",
}
export const short = (n: number) =>
  n > 999 ? Math.floor(n / 1000) + "K" : String(n)
const called = (a: Row) =>
  clean(a.name) || (states[a.step] ?? "Вход не закончен")
// Nobody has entered there yet, so there is nobody to log out.
const empty = (a: Row) => !["starting", "ready", "closing"].includes(a.step)

// The accounts in the main menu: one press, and another one is on the screen. They stand in
// the order that the user has given them, the first one is shown when the program starts.
export function AccountList({ close }: { close: () => void }) {
  const { list } = useAccounts()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ slot: number; at: Point }>()
  const [leaving, setLeaving] = useState<number>()
  const sort = useSort(
    list.map((a) => a.slot),
    (order) => {
      setError("")
      return arrange(order).catch((e: unknown) => {
        setError(String(e))
        throw e
      })
    },
  )
  function go(run: () => Promise<unknown>, then?: () => void) {
    if (busy) return
    setBusy(true)
    setError("")
    run()
      .then(then)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false))
  }
  const chosen = list.find((a) => a.slot === menu?.slot)
  return (
    <div
      className="accounts"
      role="group"
      aria-label="Аккаунты"
      ref={sort.list}
    >
      {sort.order.map((slot) => {
        const a = list.find((a) => a.slot === slot)
        if (!a) return null
        const here = a.slot === account()
        return (
          <button
            className="row"
            key={a.slot}
            data-sort={a.slot}
            aria-current={here}
            onClick={() => (here ? close() : go(() => switchTo(a.slot), close))}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ slot, at: { x: e.clientX, y: e.clientY } })
            }}
            {...sort.grip(slot)}
            {...sort.keys(slot)}
          >
            <span className="account-face">
              <Face slot={a.slot} id={a.id} title={a.name} photo={a.photo} />
              {here && <Icon name="check" size={11} />}
            </span>
            <span dir="auto">{called(a)}</span>
            {!here && a.unread > 0 && (
              <em className="count" aria-label={`Непрочитанных: ${a.unread}`}>
                {short(a.unread)}
              </em>
            )}
          </button>
        )
      })}
      <button className="row" onClick={() => go(addAccount, close)}>
        <span className="account-add">
          <Icon name="plus" size={18} />
        </span>
        <span>Добавить аккаунт</span>
      </button>
      {error && <p role="alert">{error}</p>}
      {menu && chosen && (
        <Menu
          title={called(chosen)}
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            empty(chosen)
              ? {
                  icon: "trash",
                  label: "Убрать из списка",
                  danger: true,
                  run: () => go(() => dropAccount(chosen.slot)),
                }
              : {
                  icon: "logout",
                  label: "Выйти из аккаунта",
                  danger: true,
                  run: () => setLeaving(chosen.slot),
                },
          ]}
        />
      )}
      {leaving !== undefined && (
        <Leave slot={leaving} close={() => setLeaving(undefined)} />
      )}
    </div>
  )
}

// The only way out of an account, wherever it was asked for. The others stay as they are.
export function Leave({ slot, close }: { slot: number; close: () => void }) {
  const { list } = useAccounts()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const a = list.find((a) => a.slot === slot)
  if (!a) return null
  return (
    <Sheet
      title="Выйти из аккаунта?"
      busy={busy}
      close={close}
      kind="light leaving"
    >
      <div className="leaving-who">
        <Face slot={a.slot} id={a.id} title={a.name} photo={a.photo} />
        <b dir="auto">{called(a)}</b>
      </div>
      <p>
        Чаты никуда не денутся, сохранённые удалённые сообщения останутся на
        этом компьютере. Чтобы вернуться, войдите снова.
      </p>
      {list.length > 1 && (
        <p className="leaving-note">Другие аккаунты продолжат работать.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          className="danger"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setError("")
            leaveAccount(slot)
              .then(close)
              .catch((e: unknown) => {
                setError(String(e))
                setBusy(false)
              })
          }}
        >
          {busy ? "Выходим…" : "Выйти"}
        </button>
      </div>
    </Sheet>
  )
}
// The last line of the own profile and of the own page in the settings.
export function LeaveRow() {
  const [sure, setSure] = useState(false)
  return (
    <div className="part">
      <button className="row danger" onClick={() => setSure(true)}>
        <Icon name="logout" size={24} />
        <span>Выйти из аккаунта</span>
      </button>
      {sure && <Leave slot={account()} close={() => setSure(false)} />}
    </div>
  )
}
