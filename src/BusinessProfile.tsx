import { useState, useEffect } from "react"
import {
  clock,
  span,
  toIntervals,
  toWeek,
  names,
  describe,
  overlap,
  openNow,
  type Day,
} from "./hours"
import { Icon } from "./icons"
import { ClockField } from "./Moment"
import { get } from "./native"
import { Group, Switch } from "./Options"
import { Sheet } from "./Picker"
import { command, explain, set } from "./inbox"
import { load, Stickers, type Sticker } from "./Stickers"
import { StickerArt } from "./StickerArt"
import { Form, changed, useData, type PageProps } from "./BusinessForm"
import type { BusinessInfo, Point } from "./businessData"
import { profile } from "./Profile"

function MapLink({ point }: { point: Point }) {
  const { latitude, longitude } = point
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return (
    <a
      className="wide business-map"
      href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      Открыть на карте
    </a>
  )
}
export function Place(page: PageProps) {
  const old = page.info.location
  const [on, toggle] = useState(!!old)
  const [address, write] = useState(old?.address ?? "")
  const [point, locate] = useState(old?.location ?? null)
  return (
    <Form
      page={page}
      dirty={
        on !== !!old ||
        (on && (address !== old?.address || point !== (old?.location ?? null)))
      }
      ready={!on || !!address.trim()}
      save={() =>
        set("setBusinessLocation", {
          location: on
            ? {
                "@type": "businessLocation",
                address: address.trim(),
                location: point,
              }
            : null,
        })
      }
    >
      <Group>
        <Switch label="Показывать адрес" on={on} set={toggle} />
      </Group>
      {on && (
        <>
          <label>
            Город, улица, дом
            <textarea
              rows={2}
              maxLength={96}
              value={address}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          {old?.location && (
            <Group>
              {point && <MapLink point={point} />}
              <button
                className="wide"
                onClick={() => locate(point ? null : old.location!)}
              >
                {point ? "Убрать точку" : "Вернуть точку"}
              </button>
            </Group>
          )}
        </>
      )}
    </Form>
  )
}
function Intervals({ day }: { day: Day }) {
  return day.length
    ? day.map((r, i) => <span key={i}>{describe([r])}</span>)
    : "Закрыто"
}
type Zone = { id: string; name: string; utc_time_offset: number }
const standard = () => span("09:00", "18:00")
function DayEditor({
  week,
  index,
  close,
  done,
}: {
  week: Day[]
  index: number
  close: () => void
  done: (value: Day) => void
}) {
  const [day, update] = useState(week[index])
  const invalid = overlap(week.map((d, i) => (i === index ? day : d)))
  const all = day.length === 1 && day[0].from === 0 && day[0].to === 1440
  return (
    <Sheet title={names[index]} busy={false} close={close}>
      <div className="stack">
        <Switch
          label="Открыто в этот день"
          on={!!day.length}
          set={(on) => update(on ? [standard()] : [])}
        />
        {!!day.length && (
          <>
            <Switch
              label="Круглосуточно"
              on={all}
              set={(on) => update([on ? span("00:00", "00:00") : standard()])}
            />
            {!all &&
              day.map((d, i) => (
                <div className="business-range" key={i}>
                  {(["from", "to"] as const).map((key) => (
                    <label key={key}>
                      {key === "from" ? "С" : "До"}
                      <ClockField
                        label={key === "from" ? "С" : "До"}
                        value={clock(d[key])}
                        change={(v) => {
                          if (v)
                            update(
                              day.map((r, k) =>
                                k !== i
                                  ? r
                                  : span(
                                      key === "from" ? v : clock(r.from),
                                      key === "to" ? v : clock(r.to),
                                    ),
                              ),
                            )
                        }}
                      />
                    </label>
                  ))}
                  <button
                    className="flat"
                    aria-label="Убрать промежуток"
                    onClick={() => update(day.filter((_, k) => k !== i))}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              ))}
            {!all && (
              <button
                className="wide"
                onClick={() => {
                  const last = Math.max(...day.map((d) => d.to))
                  const from = last <= 1320 ? last + 60 : 0
                  update([...day, { from, to: from + 60 }])
                }}
              >
                Добавить промежуток
              </button>
            )}
            {day.some((d) => d.to > 1440) && (
              <p className="note">
                После полуночи работа продолжается на следующий день.
              </p>
            )}
          </>
        )}
        {invalid && (
          <p role="alert">
            Промежутки пересекаются. Проверьте также соседние дни.
          </p>
        )}
        <div className="buttons">
          <button onClick={close}>Отмена</button>
          <button
            className="primary"
            disabled={invalid}
            onClick={() => done([...day].sort((a, b) => a.from - b.from))}
          >
            Готово
          </button>
        </div>
      </div>
    </Sheet>
  )
}
export function Hours(page: PageProps) {
  const saved = page.info.opening_hours
  const [on, toggle] = useState(!!saved)
  const [week, update] = useState(() =>
    saved
      ? toWeek(saved.opening_hours)
      : Array.from({ length: 7 }, (_, i) => (i < 5 ? [standard()] : [])),
  )
  const [index, open] = useState<number>()
  const [selected, pick] = useState(saved?.time_zone_id)
  const { data: zones, status } = useData(() =>
    get<{ time_zones: Zone[] }>("getTimeZones").then((r) => r.time_zones),
  )
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zone =
    selected ??
    zones?.find((z) => z.id === mine)?.id ??
    zones?.find(
      (z) => z.utc_time_offset === -new Date().getTimezoneOffset() * 60,
    )?.id ??
    mine
  return (
    <Form
      page={page}
      dirty={
        on !== !!saved ||
        (on &&
          (zone !== saved?.time_zone_id ||
            changed(week, toWeek(saved?.opening_hours ?? []))))
      }
      ready={!on || (week.some((d) => d.length) && !overlap(week))}
      save={() =>
        set("setBusinessOpeningHours", {
          opening_hours: on
            ? {
                "@type": "businessOpeningHours",
                time_zone_id: zone,
                opening_hours: toIntervals(week).map((r) => ({
                  "@type": "businessOpeningHoursInterval",
                  ...r,
                })),
              }
            : null,
        })
      }
    >
      <Group>
        <Switch label="Показывать часы работы" on={on} set={toggle} />
      </Group>
      {on && (
        <>
          <div className="part week">
            {week.map((day, i) => (
              <button key={i} className="row" onClick={() => open(i)}>
                <span>{names[i]}</span>
                <em>
                  <Intervals day={day} />
                </em>
                <Icon name="right" size={17} />
              </button>
            ))}
          </div>
          <label>
            Часовой пояс
            <select value={zone} onChange={(e) => pick(e.target.value)}>
              {!zones?.some((z) => z.id === zone) && <option>{zone}</option>}
              {zones?.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
          {status}
          {index !== undefined && (
            <DayEditor
              index={index}
              week={week}
              close={() => open(undefined)}
              done={(value) => {
                update(week.map((d, i) => (i === index ? value : d)))
                open(undefined)
              }}
            />
          )}
        </>
      )}
    </Form>
  )
}
function Welcome({
  title,
  message,
  file,
  send,
}: {
  title: string
  message: string
  file?: number
  send?: (file: number) => void
}) {
  const [src, show] = useState("")
  const [random, pick] = useState<number>()
  useEffect(() => {
    if (file || random) return
    let live = true
    get<Sticker[]>("getGreetingStickers")
      .then((list) => {
        if (live) pick(list[Math.floor(Math.random() * list.length)]?.file)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [file, random])
  const id = file || random
  useEffect(() => {
    let live = true
    show("")
    if (id)
      load(id)
        .then((url) => {
          if (live) show(url)
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  const art = src ? (
    <StickerArt src={src} alt="Стикер" once />
  ) : (
    <Icon name="smile" size={66} />
  )
  return (
    <div className="business-welcome">
      <b dir="auto">{title || "Сообщений пока нет"}</b>
      <span dir="auto">
        {message || "Отправьте стикер, чтобы начать общение"}
      </span>
      {send && id ? (
        <button aria-label="Отправить стикер" onClick={() => send(id)}>
          {art}
        </button>
      ) : (
        <div>{art}</div>
      )}
    </div>
  )
}
export function Start(page: PageProps) {
  const saved = page.info.start_page
  const [title, name] = useState(saved?.title ?? "")
  const [message, write] = useState(saved?.message ?? "")
  const [file, pick] = useState(saved?.sticker?.file)
  const [open, show] = useState(false)
  const [on, toggle] = useState(!!saved)
  return (
    <Form
      page={page}
      dirty={
        on !== !!saved ||
        (on &&
          (title !== saved?.title ||
            message !== saved?.message ||
            file !== saved?.sticker?.file))
      }
      ready={!on || !!(title.trim() || message.trim() || file)}
      save={() =>
        set("setBusinessStartPage", {
          start_page: on
            ? {
                "@type": "inputBusinessStartPage",
                title: title.trim(),
                message: message.trim(),
                sticker: file ? { "@type": "inputFileId", id: file } : null,
              }
            : null,
        })
      }
    >
      <Group>
        <Switch label="Своя начальная страница" on={on} set={toggle} />
      </Group>
      {on && (
        <>
          <Welcome title={title} message={message} file={file} />
          <label>
            Заголовок
            <input
              maxLength={32}
              value={title}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <label>
            Текст
            <textarea
              maxLength={70}
              rows={2}
              value={message}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <Group>
            <button className="wide" onClick={() => show(true)}>
              Выбрать стикер
            </button>
            <Switch
              label="Случайный стикер"
              on={!file}
              set={(v) => (v ? pick(undefined) : show(true))}
            />
          </Group>
          {open && (
            <Sheet
              title="Выбрать стикер"
              busy={false}
              close={() => show(false)}
              kind="business-stickers"
            >
              <Stickers
                send={(id) => {
                  pick(id)
                  show(false)
                }}
              />
            </Sheet>
          )}
        </>
      )}
    </Form>
  )
}
export function EmptyBusiness({
  id,
  write,
  report,
}: {
  id: number
  write: boolean
  report: (text: string) => void
}) {
  const [page, show] = useState<BusinessInfo["start_page"]>()
  const [busy, wait] = useState(false)
  useEffect(() => {
    let live = true
    profile(id)
      .then((card) => {
        if (live) show(card.business?.start_page)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  if (!page) return <div className="pill empty-chat">Сообщений пока нет</div>
  return (
    <Welcome
      {...page}
      file={page.sticker?.file}
      send={
        !write
          ? undefined
          : (file) => {
              if (busy) return
              wait(true)
              command({ kind: "sticker", chat: id, file })
                .catch((e) => report(explain(e)))
                .finally(() => wait(false))
            }
      }
    />
  )
}
export function BusinessFacts({ info }: { info: BusinessInfo }) {
  const [expanded, show] = useState(false)
  const [now, tick] = useState(() => new Date())
  const local = info.local_opening_hours
  const hours = local ?? info.opening_hours
  const location = info.location
  useEffect(() => {
    if (!hours) return
    const timer = setInterval(() => tick(new Date()), 30000)
    return () => clearInterval(timer)
  }, [hours])
  const open =
    hours &&
    openNow(hours.opening_hours, now, local ? undefined : hours.time_zone_id)
  return (
    <>
      {hours && (
        <button aria-expanded={expanded} onClick={() => show(!expanded)}>
          <b>Часы работы · {open ? "Открыто" : "Закрыто"}</b>
          <small>
            {local ? "По вашему времени" : hours.time_zone_id}{" "}
            {expanded ? "▴" : "▾"}
          </small>
          {expanded &&
            toWeek(hours.opening_hours).map((d, i) => (
              <span className="business-day" key={i}>
                {names[i]}
                <span>
                  <Intervals day={d} />
                </span>
              </span>
            ))}
        </button>
      )}
      {location?.location && <MapLink point={location.location} />}
    </>
  )
}
