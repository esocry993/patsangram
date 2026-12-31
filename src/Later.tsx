import { useEffect, useState } from "react"
import { command, explain, type Dialog, type How, type Message } from "./inbox"
import { EffectPick } from "./Fx"
import { Aside } from "./Media"
import { Menu } from "./Menu"
import { ClockField, DayField } from "./Moment"
import { inspect } from "./native"
import { usePerks } from "./perks"
import { Sheet, type Point } from "./Picker"
import { useSettings } from "./settings"
import { Bubble } from "./Timeline"
import { wallpaper } from "./walls"
import { day, time } from "./when"

// Something of which blocks can be made: a heading, a list, a quote, a line, code, a table.
const marked =
  /^(#{1,6} \S|[-*•] \S|[1-9]\d*\. \S|> \S|---$|```)|^\|.*\|[ \t]*\n\|[ :|-]*--/m
// The other ways to send, by a right click on the button.
export function HowMenu({
  at,
  chat,
  text = "",
  send,
  rewrite,
  close,
}: {
  at: Point
  // The words can be put in another way first.
  rewrite?: () => void
  // Nobody comes online in a group or in the own notes.
  chat?: Dialog
  // What is written, when nothing goes together with it.
  text?: string
  send: (how: How) => void
  close: () => void
}) {
  const [when, setWhen] = useState(false)
  const [effects, setEffects] = useState(false)
  const { effects: known, premium } = usePerks()
  if (effects)
    return (
      <EffectPick at={at} pick={(effect) => send({ effect })} close={close} />
    )
  if (when)
    return (
      <When
        title={chat?.saved ? "Напомнить" : "Отправить позже"}
        done={(at, every) => {
          close()
          send({ at, ...(every && { every }) })
        }}
        again
        close={close}
      />
    )
  return (
    <Menu
      title="Как отправить"
      at={at}
      close={close}
      items={[
        !chat?.saved && {
          icon: "belloff",
          label: "Без звука¦отправить",
          run: () => send({ silent: true }),
        },
        chat?.kind === "user" &&
          !chat.saved &&
          known.length > 0 && {
            icon: "spark",
            label: "С эффектом…",
            stay: true,
            run: () => setEffects(true),
          },
        premium &&
          marked.test(text) && {
            icon: "notes",
            label: "Как статью¦отправить",
            run: () => send({ rich: true }),
          },
        rewrite && {
          icon: "translate",
          label: "Перевести или переписать…",
          run: rewrite,
        },
        {
          icon: "clock",
          label: chat?.saved ? "Напомнить…" : "Отправить позже…",
          stay: true,
          run: () => setWhen(true),
        },
        chat?.kind === "user" &&
          !chat.saved && {
            icon: "user",
            label: "Когда будет в сети",
            run: () => send({ at: -1 }),
          },
      ]}
    />
  )
}

const pad = (n: number) => String(n).padStart(2, "0")
const local = (d: Date) => ({
  day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  clock: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
})
// The usual moments, only those that are still to come.
export function moments(now = new Date()): [string, Date][] {
  const at = (days: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour)
  const all: [string, Date][] = [
    ["Через час", new Date(now.getTime() + 3600_000)],
    ["Сегодня в 19:00", at(0, 19)],
    ["Завтра в 9:00", at(1, 9)],
    ["Завтра в 19:00", at(1, 19)],
  ]
  return all.filter(([, d]) => d.getTime() > now.getTime() + 60_000)
}
// A message can go out again and again, with the subscription.
const periods: [number, string][] = [
  [0, "Не повторять"],
  [1, "Каждый день"],
  [7, "Каждую неделю"],
  [14, "Каждые две недели"],
  [30, "Каждый месяц"],
  [91, "Каждые три месяца"],
  [182, "Каждые полгода"],
  [365, "Каждый год"],
]
const named = (every: number) =>
  periods.find(([days]) => days * 86400 === every)?.[1].toLowerCase()
export function When({
  title,
  start,
  again,
  done,
  close,
}: {
  title: string
  start?: number
  // It is a new message, only that one can be repeated.
  again?: boolean
  done: (at: number, every: number) => void
  close: () => void
}) {
  const { premium } = usePerks()
  const [every, setEvery] = useState(0)
  const [value, setValue] = useState(() =>
    local(new Date(start ? start * 1000 : Date.now() + 3600_000)),
  )
  const at = Math.floor(
    new Date(value.day + "T" + value.clock).getTime() / 1000,
  )
  // Telegram keeps such messages for a year at most.
  const soon = !(at > Date.now() / 1000 + 10)
  const far = at > Date.now() / 1000 + 365 * 86400
  return (
    <Sheet title={title} busy={false} close={close} kind="light card when">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!soon && !far) done(at, every)
        }}
      >
        <div className="chips">
          {moments().map(([label, d]) => (
            <button
              type="button"
              key={label}
              onClick={() => setValue(local(d))}
              aria-pressed={
                local(d).day + local(d).clock === value.day + value.clock
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="moment">
          <DayField
            value={value.day}
            min={local(new Date()).day}
            change={(day) => setValue({ ...value, day })}
          />
          <ClockField
            value={value.clock}
            change={(clock) => setValue({ ...value, clock })}
          />
        </div>
        {again && premium && (
          <label className="option">
            <span>Повторять</span>
            <select
              value={every}
              onChange={(e) => setEvery(Number(e.target.value))}
            >
              {periods.map(([days, label]) => (
                <option key={days} value={days * 86400}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primary wide" disabled={soon || far}>
          {soon
            ? "Это время уже прошло"
            : far
              ? "Не дальше года"
              : `Отправить ${day(at).toLowerCase()} в ${time(at)}`}
        </button>
      </form>
    </Sheet>
  )
}

type Row = { at: number; every?: number; message: Message }
const nothing = () => {}
// What waits in one chat for its time.
export function Waiting({
  chat,
  report,
  close,
}: {
  chat: Dialog
  report: (text: string) => void
  close: () => void
}) {
  const s = useSettings()
  const [rows, setRows] = useState<Row[]>()
  const [failed, setFailed] = useState(false)
  const [menu, setMenu] = useState<{ row: Row; at: Point }>()
  const [move, setMove] = useState<Row>()
  const load = () =>
    inspect<Row[]>({ kind: "waiting", chat: chat.id })
      .then(setRows)
      .catch(() => setFailed(true))
  useEffect(() => void load(), [])
  // One that has been sent or deleted leaves the list at once.
  const act = (
    row: Row,
    action: { kind: "now" | "delete" } | { kind: "at"; at: number },
  ) =>
    void command({
      kind: "planned",
      chat: chat.id,
      id: row.message.id,
      action,
    })
      .then(() => {
        if (action.kind === "at") return load()
        const left = rows!.filter((r) => r !== row)
        setRows(left)
        if (!left.length) close()
      })
      .catch((e) => report(explain(e)))
  return (
    <Sheet
      title={chat.saved ? "Напоминания" : "Отложенные сообщения"}
      busy={false}
      close={close}
      kind="light peek waits"
    >
      <div className="peek-list" style={{ background: wallpaper(s) }}>
        {failed && <div className="pill">Не удалось загрузить</div>}
        {rows && !rows.length && <div className="pill">Здесь пусто</div>}
        <Aside value={true}>
          {rows?.map((r) => (
            <div className="entry waiting" key={r.message.id}>
              <div className="day">
                {r.at < 0
                  ? "Когда будет в сети"
                  : day(r.at) + " в " + time(r.at)}
                {!!r.every && ", " + named(r.every)}
              </div>
              <Bubble
                message={{ ...r.message, date: r.at > 0 ? r.at : 0 }}
                chat={chat}
                first
                last
                menu={(at) => setMenu({ row: r, at })}
                person={nothing}
                jump={nothing}
                call={nothing}
                reactions={false}
              />
            </div>
          ))}
        </Aside>
      </div>
      <p className="note">
        Правая кнопка мыши: отправить сейчас, другое время, удалить
      </p>
      {menu && (
        <Menu
          title="Отложенное сообщение"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "send",
              label: "Отправить сейчас",
              run: () => act(menu.row, { kind: "now" }),
            },
            {
              icon: "clock",
              label: "Другое время…",
              run: () => setMove(menu.row),
            },
            {
              icon: "trash",
              label: "Удалить",
              danger: true,
              run: () => act(menu.row, { kind: "delete" }),
            },
          ]}
        />
      )}
      {move && (
        <When
          title="Другое время"
          start={move.at > 0 ? move.at : undefined}
          done={(at) => {
            setMove(undefined)
            act(move, { kind: "at", at })
          }}
          close={() => setMove(undefined)}
        />
      )}
    </Sheet>
  )
}
