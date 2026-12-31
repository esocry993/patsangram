import { useEffect, useState } from "react"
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
import { account, invokeFor } from "./ipc"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { clean } from "./settings"
import { useSort } from "./sort"

const states: Partial<Record<Row["step"], string>> = {
  starting: "Подключение…",
  ready: "Подключение…",
  failed: "Не открывается",
}
export const short = (n: number) => (n > 99 ? "99+" : String(n))
const called = (a: Row) =>
  clean(a.name) || (states[a.step] ?? "Вход не закончен")
// Nobody has entered there yet, so there is nobody to log out.
const empty = (a: Row) => !["starting", "ready", "closing"].includes(a.step)

// What the menu of an account needs: whether its notifications are on, and its number.
type About = { on?: boolean; phone?: string }
function useAbout(list: Row[]) {
  const [about, setAbout] = useState<Record<number, About>>({})
  const add = (slot: number, more: About) =>
    setAbout((old) => ({ ...old, [slot]: { ...old[slot], ...more } }))
  const inside = list.filter((a) => a.id)
  const alerts = (slot: number, enabled: boolean | null) =>
    invokeFor<boolean>(slot, "alerts", { enabled }).then((on) =>
      add(slot, { on }),
    )
  useEffect(() => {
    // They are also turned on and off in the settings and in the menu near the clock.
    const again = () =>
      inside.forEach((a) => void alerts(a.slot, null).catch(() => {}))
    again()
    for (const a of inside)
      invokeFor<{ phone: string }>(a.slot, "inspect", {
        request: { kind: "profile", id: a.id },
      })
        .then(({ phone }) => add(a.slot, { phone }))
        .catch(() => {})
    window.addEventListener("alerts", again)
    return () => window.removeEventListener("alerts", again)
  }, [inside.map((a) => a.slot + ":" + a.id).join()])
  return { about, alerts }
}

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
  const { about, alerts } = useAbout(list)
  const known: About = (chosen && about[chosen.slot]) ?? {}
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
            known.on !== undefined && {
              icon: known.on ? "bell-off" : "bell",
              label: known.on
                ? "Выключить уведомления"
                : "Включить уведомления",
              run: () =>
                go(async () => {
                  await alerts(chosen.slot, !known.on)
                  window.dispatchEvent(new Event("alerts"))
                }),
            },
            known.phone && {
              icon: "copy",
              label: "Скопировать номер",
              run: () =>
                go(() =>
                  navigator.clipboard.writeText("+" + known.phone).catch(() => {
                    throw "Не удалось скопировать."
                  }),
                ),
            },
            chosen.slot !== account() && {
              icon: "user",
              label: empty(chosen) ? "Продолжить вход" : "Перейти в аккаунт",
              run: () => go(() => switchTo(chosen.slot), close),
            },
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
      kind="light logout"
    >
      <div className="logout-who">
        <Face slot={a.slot} id={a.id} title={a.name} photo={a.photo} />
        <b dir="auto">{called(a)}</b>
      </div>
      <p>
        Чаты никуда не денутся, сохранённые удалённые сообщения останутся на
        этом компьютере. Чтобы вернуться, войдите снова.
      </p>
      {list.length > 1 && (
        <p className="logout-note">Другие аккаунты продолжат работать.</p>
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
