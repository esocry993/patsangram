import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { explain, type Dialog } from "./inbox"
import { Sheet } from "./Picker"
import { Shape } from "./Shapes"
import type { BusinessInfo } from "./businessData"

export const businessTitles = {
  place: "Адрес",
  hours: "Часы работы",
  replies: "Быстрые ответы",
  greeting: "Приветствие",
  away: "Автоответ",
  links: "Ссылки на чат",
  start: "Начальная страница",
  bots: "Чат-боты",
}
export type BusinessPart = keyof typeof businessTitles
export const features: Record<BusinessPart, [string, string, string]> = {
  place: ["pinplace", "#e86932", "Покажите, где вас найти"],
  hours: ["clock", "#e84c4b", "Расскажите, когда вы открыты"],
  replies: ["reply", "#8c5cdd", "Отправляйте готовые ответы через «/»"],
  greeting: ["talk", "#3689ec", "Встречайте новых клиентов"],
  away: ["clock", "#18a59a", "Отвечайте, пока вас нет"],
  links: ["link", "#397fe0", "Открывайте чат с готовым текстом"],
  start: ["smile", "#d34e9a", "Оформите чат до первого сообщения"],
  bots: ["device", "#7759dc", "Поручите боту отвечать на сообщения"],
}
export type Leave = (next: () => void) => void
export type PageProps = {
  part: BusinessPart
  info: BusinessInfo
  dialogs: Dialog[]
  username: string
  guard: RefObject<Leave | null>
  back: () => void
  reload: () => void
}
export const changed = (a: unknown, b: unknown) =>
  JSON.stringify(a) !== JSON.stringify(b)
export function useData<T>(load: () => Promise<T>, key?: unknown) {
  const [data, setData] = useState<T>()
  const [failed, fail] = useState(false)
  const [version, update] = useState(0)
  useEffect(() => {
    let live = true
    fail(false)
    load()
      .then((r) => {
        if (live) setData(r)
      })
      .catch(() => {
        if (live) fail(true)
      })
    return () => {
      live = false
    }
  }, [version, key])
  const refresh = () => update((v) => v + 1)
  const status = failed ? (
    <p role="alert">
      Не удалось загрузить данные. <button onClick={refresh}>Повторить</button>
    </p>
  ) : data === undefined ? (
    <p className="note">Загрузка…</p>
  ) : null
  return { data, status, refresh }
}
export function Form({
  page,
  dirty,
  ready = true,
  save,
  remove,
  question = "Удалить?",
  children,
  after,
  label = "Сохранить",
}: {
  page: PageProps
  dirty: boolean
  ready?: boolean
  save: () => Promise<unknown>
  remove?: () => Promise<unknown>
  question?: string
  children: ReactNode
  after?: () => void
  label?: string
}) {
  const { guard, back, reload } = page
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [leaving, leave] = useState<() => void>()
  const [confirm, ask] = useState(false)
  const alert = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    guard.current = (next) => {
      if (!busy) {
        if (dirty) leave(() => next)
        else next()
      }
    }
    return () => {
      guard.current = null
    }
  })
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "nearest" })
  }, [error])
  async function run(action: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError("")
    leave(undefined)
    ask(false)
    try {
      await action()
      reload()
      ;(leaving ?? after ?? back)()
    } catch (e) {
      setError(e instanceof Error ? e.message : explain(e))
      setBusy(false)
    }
  }
  return (
    <>
      <fieldset disabled={busy} className="business-fields stack">
        {children}
        {error && (
          <p ref={alert} role="alert">
            {error}
          </p>
        )}
        {remove && (
          <button className="danger" onClick={() => ask(true)}>
            {page.part === "bots" ? "Отключить бота" : "Удалить"}
          </button>
        )}
        {dirty && (
          <div className="buttons">
            <button
              className="primary"
              disabled={!ready}
              onClick={() => void run(save)}
            >
              {label}
            </button>
          </div>
        )}
      </fieldset>
      {leaving && (
        <Sheet
          title="Сохранить изменения?"
          busy={false}
          close={() => leave(undefined)}
        >
          <div className="buttons">
            <button className="danger" onClick={leaving}>
              Не сохранять
            </button>
            <button
              className="primary"
              disabled={!ready}
              onClick={() => void run(save)}
            >
              Сохранить
            </button>
          </div>
        </Sheet>
      )}
      {confirm && remove && (
        <Sheet title={question} busy={false} close={() => ask(false)}>
          <div className="buttons">
            <button onClick={() => ask(false)}>Отмена</button>
            <button className="danger" onClick={() => void run(remove)}>
              {page.part === "bots" ? "Отключить" : "Удалить"}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}
export function Feature({ part }: { part: BusinessPart }) {
  const [icon, color, note] = features[part]
  return (
    <div className="premium-head business-intro">
      <i style={{ background: color }}>
        <Shape name={icon} size={32} />
      </i>
      <p>{note}</p>
    </div>
  )
}
