import { useEffect, useState, type ReactNode } from "react"
import { clock, span, toIntervals, toWeek, type Interval } from "./hours"
import { Icon } from "./icons"
import { explain, set } from "./inbox"
import { get, quietly } from "./native"
import { Group, Switch } from "./Options"
import { Sheet } from "./Picker"
import type { Card } from "./Profile"
import { plural } from "./when"

type Recipients = {
  select_existing_chats: boolean
  select_new_chats: boolean
  select_contacts: boolean
  select_non_contacts: boolean
}
type Schedule = { "@type": string }
export type BusinessInfo = {
  location?: { address: string; location?: object | null } | null
  opening_hours?: { time_zone_id: string; opening_hours: Interval[] } | null
  greeting_message_settings?: {
    shortcut_id: number
    recipients: Recipients
    inactivity_days: number
  } | null
  away_message_settings?: {
    shortcut_id: number
    recipients: Recipients
    schedule: Schedule
    offline_only: boolean
  } | null
  start_page?: {
    title: string
    message: string
    sticker?: { sticker: { id: number } } | null
  } | null
}
type Reply = { id: number; name: string; text: string; count: number }
type Link = { link: string; title: string; view_count: number }
type Part =
  "hours" | "place" | "greeting" | "away" | "replies" | "links" | "start"

const text = (value: string) => ({
  "@type": "inputMessageText",
  text: { "@type": "formattedText", text: value.trim(), entities: [] },
  clear_draft: false,
})
const replies = () => quietly<Reply[]>({ kind: "replies" })
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms))
// The automatic messages are kept by Telegram as quick answers with special names.
async function keep(name: string, value: string) {
  const old = (await replies()).find((r) => r.name === name)
  if (old && old.count === 1 && old.text === value.trim()) return old.id
  if (old) await set("deleteQuickReplyShortcut", { shortcut_id: old.id })
  await set("addQuickReplyShortcutMessage", {
    shortcut_name: name,
    reply_to_message_id: 0,
    input_message_content: text(value),
  })
  // Until the server confirms it, the answer has a temporary big number.
  for (let i = 0; i < 20; i++) {
    const now = (await replies()).find((r) => r.name === name)
    if (now && now.id !== old?.id && now.id < 2_000_000_000) return now.id
    await pause(400)
  }
  throw "limit"
}

export function Business({
  card,
  reload,
}: {
  card?: Card
  reload: () => void
}) {
  const [open, setOpen] = useState<Part>()
  const [known, setKnown] = useState<Reply[]>([])
  const info = card?.business ?? {}
  const look = () =>
    void replies()
      .then(setKnown)
      .catch(() => {})
  useEffect(look, [])
  const said = (id?: number) => known.find((r) => r.id === id)?.text ?? ""
  const own = known.filter((r) => !["hello", "away"].includes(r.name))
  const days = info.opening_hours
    ? toWeek(info.opening_hours.opening_hours).filter(Boolean).length
    : 0
  const rows: [Part, string, string, string][] = [
    [
      "hours",
      "stories",
      "Часы работы",
      days ? plural(days, "день", "дня", "дней") : "Не указаны",
    ],
    ["place", "pinplace", "Адрес", info.location?.address || "Не указан"],
    [
      "greeting",
      "talk",
      "Приветствие",
      info.greeting_message_settings ? "Включено" : "Выключено",
    ],
    [
      "away",
      "clock",
      "Автоответ",
      info.away_message_settings ? "Включён" : "Выключен",
    ],
    ["replies", "reply", "Быстрые ответы", own.length ? `${own.length}` : ""],
    ["links", "link", "Ссылки на чат", ""],
    [
      "start",
      "smile",
      "Начальная страница",
      info.start_page?.title || "Обычная",
    ],
  ]
  const done = () => {
    setOpen(undefined)
    setTimeout(() => {
      reload()
      look()
    }, 500)
  }
  const props = { close: () => setOpen(undefined), done }
  return (
    <>
      <p className="note top">
        Это видят люди, которые открывают ваш профиль и пишут вам.
        {!card?.premium && " Менять можно только с Telegram Premium."}
      </p>
      <Group>
        {rows.map(([part, icon, title, value]) => (
          <button
            key={part}
            className="row"
            disabled={!card?.premium}
            onClick={() => setOpen(part)}
          >
            <Icon name={icon} size={24} />
            <span>{title}</span>
            <em dir="auto">{value}</em>
            <Icon name="right" size={17} />
          </button>
        ))}
      </Group>
      {open === "hours" && <Hours info={info} {...props} />}
      {open === "place" && <Place info={info} {...props} />}
      {open === "start" && <Start info={info} {...props} />}
      {open === "greeting" && (
        <Greeting
          info={info}
          said={said(info.greeting_message_settings?.shortcut_id)}
          {...props}
        />
      )}
      {open === "away" && (
        <Away
          info={info}
          said={said(info.away_message_settings?.shortcut_id)}
          {...props}
        />
      )}
      {open === "replies" && (
        <Replies list={own} reload={look} close={props.close} />
      )}
      {open === "links" && <Links close={props.close} />}
    </>
  )
}

type Props = { info: BusinessInfo; close: () => void; done: () => void }
// A window with one setting, its button waits for Telegram.
function Box({
  title,
  ready,
  save,
  off,
  close,
  done,
  children,
}: {
  title: string
  ready: boolean
  save: () => Promise<unknown>
  // Turns the setting off when it is on.
  off?: () => Promise<unknown>
  close: () => void
  done: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const run = (action: () => Promise<unknown>) => {
    setBusy(true)
    setError("")
    action()
      .then(done)
      .catch((e) => {
        setError(explain(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={title} busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) run(save)
        }}
      >
        {children}
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          {off && (
            <button type="button" className="danger" onClick={() => run(off)}>
              Выключить
            </button>
          )}
          <button type="button" onClick={close}>
            Отмена
          </button>
          <button className="primary" disabled={!ready || busy}>
            Сохранить
          </button>
        </div>
      </form>
    </Sheet>
  )
}

const names = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
]
type Zone = { id: string; name: string; utc_time_offset: number }
function Hours({ info, close, done }: Props) {
  const saved = info.opening_hours
  const [week, setWeek] = useState(() => toWeek(saved?.opening_hours ?? []))
  const [zones, setZones] = useState<Zone[]>([])
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [zone, setZone] = useState(saved?.time_zone_id ?? mine)
  useEffect(() => {
    get<{ time_zones: Zone[] }>("getTimeZones")
      .then((r) => {
        setZones(r.time_zones)
        // Some places share a zone under another name.
        if (!r.time_zones.some((z) => z.id === zone)) {
          const shift = -new Date().getTimezoneOffset() * 60
          const same = r.time_zones.find((z) => z.utc_time_offset === shift)
          if (same) setZone(same.id)
        }
      })
      .catch(() => {})
  }, [])
  const change = (i: number, day: (typeof week)[number]) =>
    setWeek((old) => old.map((d, k) => (k === i ? day : d)))
  return (
    <Box
      title="Часы работы"
      ready={week.some(Boolean)}
      save={() =>
        set("setBusinessOpeningHours", {
          opening_hours: {
            "@type": "businessOpeningHours",
            time_zone_id: zone,
            opening_hours: toIntervals(week).map((i) => ({
              "@type": "businessOpeningHoursInterval",
              ...i,
            })),
          },
        })
      }
      off={
        saved
          ? () => set("setBusinessOpeningHours", { opening_hours: null })
          : undefined
      }
      close={close}
      done={done}
    >
      <div className="week">
        {week.map((d, i) => (
          <div key={i}>
            <Switch
              label={names[i]}
              on={!!d}
              set={(on) => change(i, on ? { from: 540, to: 1080 } : null)}
            />
            {d && (
              <span>
                <input
                  type="time"
                  aria-label={names[i] + ", с"}
                  value={clock(d.from)}
                  onChange={(e) =>
                    e.target.value &&
                    change(i, span(e.target.value, clock(d.to)))
                  }
                />
                до
                <input
                  type="time"
                  aria-label={names[i] + ", до"}
                  value={clock(d.to)}
                  onChange={(e) =>
                    e.target.value &&
                    change(i, span(clock(d.from), e.target.value))
                  }
                />
              </span>
            )}
          </div>
        ))}
      </div>
      {zones.length > 0 && (
        <label>
          Часовой пояс
          <select value={zone} onChange={(e) => setZone(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Box>
  )
}
function Place({ info, close, done }: Props) {
  const saved = info.location?.address ?? ""
  const [address, setAddress] = useState(saved)
  return (
    <Box
      title="Адрес"
      ready={!!address.trim()}
      save={() =>
        set("setBusinessLocation", {
          location: {
            "@type": "businessLocation",
            // The point on the map that was set on a phone stays.
            location: info.location?.location ?? null,
            address: address.trim(),
          },
        })
      }
      off={
        saved ? () => set("setBusinessLocation", { location: null }) : undefined
      }
      close={close}
      done={done}
    >
      <label>
        Город, улица, дом
        <textarea
          autoFocus
          rows={2}
          maxLength={96}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </label>
    </Box>
  )
}
function Start({ info, close, done }: Props) {
  const [title, setTitle] = useState(info.start_page?.title ?? "")
  const [message, setMessage] = useState(info.start_page?.message ?? "")
  const sticker = info.start_page?.sticker?.sticker.id
  return (
    <Box
      title="Начальная страница"
      ready={!!title.trim()}
      save={() =>
        set("setBusinessStartPage", {
          start_page: {
            "@type": "inputBusinessStartPage",
            title: title.trim(),
            message: message.trim(),
            sticker: sticker ? { "@type": "inputFileId", id: sticker } : null,
          },
        })
      }
      off={
        info.start_page
          ? () => set("setBusinessStartPage", { start_page: null })
          : undefined
      }
      close={close}
      done={done}
    >
      <p className="note">Это видно в пустом чате до первого сообщения.</p>
      <label>
        Заголовок
        <input
          autoFocus
          maxLength={32}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        Текст
        <textarea
          rows={3}
          maxLength={70}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
    </Box>
  )
}

const everyone: Recipients = {
  select_existing_chats: true,
  select_new_chats: true,
  select_contacts: true,
  select_non_contacts: true,
}
const strangers: Recipients = {
  select_existing_chats: false,
  select_new_chats: false,
  select_contacts: false,
  select_non_contacts: true,
}
const recipients = (all: boolean) => ({
  "@type": "businessRecipients",
  chat_ids: [],
  excluded_chat_ids: [],
  exclude_selected: false,
  ...(all ? everyone : strangers),
})
function Audience({ all, set }: { all: boolean; set: (all: boolean) => void }) {
  return (
    <label>
      Кому
      <select
        value={all ? "all" : "new"}
        onChange={(e) => set(e.target.value === "all")}
      >
        <option value="all">Всем</option>
        <option value="new">Только не из контактов</option>
      </select>
    </label>
  )
}
function Greeting({ info, said, close, done }: Props & { said: string }) {
  const saved = info.greeting_message_settings
  const [value, setValue] = useState(said || "Привет! Скоро отвечу.")
  const [all, setAll] = useState(saved?.recipients.select_contacts ?? false)
  const [days, setDays] = useState(saved?.inactivity_days ?? 7)
  return (
    <Box
      title="Приветствие"
      ready={!!value.trim()}
      save={async () =>
        set("setBusinessGreetingMessageSettings", {
          greeting_message_settings: {
            "@type": "businessGreetingMessageSettings",
            shortcut_id: await keep("hello", value),
            recipients: recipients(all),
            inactivity_days: days,
          },
        })
      }
      off={
        saved
          ? () =>
              set("setBusinessGreetingMessageSettings", {
                greeting_message_settings: null,
              })
          : undefined
      }
      close={close}
      done={done}
    >
      <p className="note">
        Telegram сам отправит это тому, кто пишет впервые или после перерыва.
      </p>
      <label>
        Сообщение
        <textarea
          autoFocus
          rows={3}
          maxLength={1000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <Audience all={all} set={setAll} />
      <label>
        Снова после перерыва
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 14, 21, 28].map((n) => (
            <option key={n} value={n}>
              {plural(n, "день", "дня", "дней")}
            </option>
          ))}
        </select>
      </label>
    </Box>
  )
}
const always = "businessAwayMessageScheduleAlways"
const outside = "businessAwayMessageScheduleOutsideOfOpeningHours"
function Away({ info, said, close, done }: Props & { said: string }) {
  const saved = info.away_message_settings
  const [value, setValue] = useState(said || "Сейчас меня нет, отвечу позже.")
  const [all, setAll] = useState(saved?.recipients.select_contacts ?? false)
  const [when, setWhen] = useState(saved?.schedule["@type"] ?? always)
  const [offline, setOffline] = useState(saved?.offline_only ?? true)
  return (
    <Box
      title="Автоответ"
      ready={!!value.trim()}
      save={async () =>
        set("setBusinessAwayMessageSettings", {
          away_message_settings: {
            "@type": "businessAwayMessageSettings",
            shortcut_id: await keep("away", value),
            recipients: recipients(all),
            // A period that was set elsewhere is kept as it is.
            schedule:
              when === saved?.schedule["@type"]
                ? saved.schedule
                : { "@type": when },
            offline_only: offline,
          },
        })
      }
      off={
        saved
          ? () =>
              set("setBusinessAwayMessageSettings", {
                away_message_settings: null,
              })
          : undefined
      }
      close={close}
      done={done}
    >
      <label>
        Сообщение
        <textarea
          autoFocus
          rows={3}
          maxLength={1000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <Audience all={all} set={setAll} />
      <label>
        Когда
        <select value={when} onChange={(e) => setWhen(e.target.value)}>
          <option value={always}>Всегда</option>
          {(info.opening_hours || when === outside) && (
            <option value={outside}>Вне часов работы</option>
          )}
          {![always, outside].includes(when) && (
            <option value={when}>В заданные дни</option>
          )}
        </select>
      </label>
      <Switch label="Только когда я не в сети" on={offline} set={setOffline} />
    </Box>
  )
}

function Replies({
  list,
  reload,
  close,
}: {
  list: Reply[]
  reload: () => void
  close: () => void
}) {
  const [name, setName] = useState("")
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const run = (action: Promise<unknown>) => {
    setBusy(true)
    setError("")
    action
      .then(() => pause(500))
      .then(() => {
        setName("")
        setValue("")
        reload()
      })
      .catch((e) => setError(explain(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet title="Быстрые ответы" busy={busy} close={close} kind="light card">
      <p className="note">
        Готовые сообщения. В официальных приложениях их вставляют через «/».
      </p>
      {list.map((r) => (
        <div className="reply-line" key={r.id}>
          <span>
            <b>/{r.name}</b>
            <small dir="auto">{r.text}</small>
          </span>
          <button
            className="flat"
            aria-label={"Убрать " + r.name}
            onClick={() =>
              run(set("deleteQuickReplyShortcut", { shortcut_id: r.id }))
            }
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run(
            set("addQuickReplyShortcutMessage", {
              shortcut_name: name,
              reply_to_message_id: 0,
              input_message_content: text(value),
            }),
          )
        }}
      >
        <label>
          Короткое имя
          <input
            maxLength={32}
            value={name}
            onChange={(e) =>
              setName(e.target.value.replace(/[^\p{L}\p{N}_]/gu, ""))
            }
          />
        </label>
        <label>
          Сообщение
          <textarea
            rows={2}
            maxLength={1000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button className="primary" disabled={!name || !value.trim()}>
            Добавить
          </button>
        </div>
      </form>
    </Sheet>
  )
}

function Links({ close }: { close: () => void }) {
  const [list, setList] = useState<Link[]>()
  const [title, setTitle] = useState("")
  const [value, setValue] = useState("")
  const [note, setNote] = useState("")
  const load = () =>
    void get<{ links: Link[] }>("getBusinessChatLinks")
      .then((r) => setList(r.links))
      .catch(() => setNote("Не удалось получить ссылки."))
  useEffect(load, [])
  return (
    <Sheet title="Ссылки на чат" busy={false} close={close} kind="light card">
      <p className="note">
        По такой ссылке у человека откроется чат с вами и уже набранным текстом.
      </p>
      {list?.map((l) => (
        <div className="reply-line" key={l.link}>
          <button
            title="Скопировать"
            onClick={() =>
              void navigator.clipboard
                .writeText(l.link)
                .then(() => setNote("Ссылка скопирована."))
            }
          >
            <b dir="auto">{l.title || l.link.replace("https://", "")}</b>
            <small>
              {plural(l.view_count, "переход", "перехода", "переходов")}
            </small>
          </button>
          <button
            className="flat"
            aria-label="Удалить ссылку"
            onClick={() =>
              void set("deleteBusinessChatLink", { link: l.link })
                .then(load)
                .catch((e) => setNote(explain(e)))
            }
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void set("createBusinessChatLink", {
            link_info: {
              "@type": "inputBusinessChatLink",
              title: title.trim(),
              text: text(value).text,
            },
          })
            .then(() => {
              setTitle("")
              setValue("")
              load()
            })
            .catch((x) => setNote(explain(x)))
        }}
      >
        <label>
          Название, видно только вам
          <input
            maxLength={32}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Набранный текст
          <input
            maxLength={1000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {note && <p role="status">{note}</p>}
        <div className="buttons">
          <button className="primary">Создать ссылку</button>
        </div>
      </form>
    </Sheet>
  )
}
