import { useState } from "react"
import { Group, Switch } from "./Options"
import { ChatPick } from "./Folders"
import { ClockField, DayField } from "./Moment"
import { set } from "./inbox"
import { get } from "./native"
import { Form, changed, useData, type PageProps } from "./BusinessForm"
import {
  everyone,
  add,
  confirmed,
  connected,
  edit,
  replies,
  type Reply,
  type Bot,
  type Recipients,
} from "./businessData"
const categories = {
  select_existing_chats: "Существующие чаты",
  select_new_chats: "Новые чаты",
  select_contacts: "Контакты",
  select_non_contacts: "Не из контактов",
}
const valid = (r: Recipients) =>
  r.exclude_selected ||
  r.chat_ids.length > 0 ||
  Object.keys(categories).some((k) => r[k as keyof typeof categories])
function Audience({
  page,
  r,
  update,
}: {
  page: PageProps
  r: Recipients
  update: (r: Recipients) => void
}) {
  const [pick, open] = useState<"chat_ids" | "excluded_chat_ids">()
  return (
    <>
      <label>
        Кому
        <select
          value={+r.exclude_selected}
          onChange={(e) =>
            update({ ...r, exclude_selected: !!Number(e.target.value) })
          }
        >
          <option value={1}>Все личные чаты, кроме…</option>
          <option value={0}>Только выбранные чаты</option>
        </select>
      </label>
      <Group title={r.exclude_selected ? "Исключить" : "Выбрать"}>
        {(Object.keys(categories) as (keyof typeof categories)[]).map((k) => (
          <Switch
            key={k}
            label={categories[k]}
            on={r[k]}
            set={(v) => update({ ...r, [k]: v })}
          />
        ))}
        <button className="wide" onClick={() => open("chat_ids")}>
          Отдельные чаты · {r.chat_ids.length}
        </button>
        {page.part === "bots" && (
          <button className="wide" onClick={() => open("excluded_chat_ids")}>
            Всегда исключать · {r.excluded_chat_ids.length}
          </button>
        )}
      </Group>
      {pick && (
        <ChatPick
          title="Личные чаты"
          dialogs={page.dialogs.filter((d) => d.kind === "user" && !d.saved)}
          chosen={r[pick]}
          close={() => open(undefined)}
          done={(ids) => {
            update({ ...r, [pick]: ids })
            open(undefined)
          }}
        />
      )}
    </>
  )
}
const always = "businessAwayMessageScheduleAlways",
  outside = "businessAwayMessageScheduleOutsideOfOpeningHours",
  custom = "businessAwayMessageScheduleCustom"
// The two fields together, whichever was filled first.
function moment(day: string, clock: string) {
  if (!day && !clock) return 0
  const today = date(Date.now() / 1000).slice(0, 10)
  return Date.parse((day || today) + "T" + (clock || "00:00")) / 1000 || 0
}
function date(seconds: number) {
  if (!seconds) return ""
  const d = new Date(seconds * 1000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}
export function Automatic(page: PageProps) {
  const { data, status } = useData(replies)
  if (!data) return status
  const away = page.part === "away"
  const saved = away
    ? page.info.away_message_settings
    : page.info.greeting_message_settings
  const old = data.find((r) =>
    saved ? r.id === saved.shortcut_id : r.name === (away ? "away" : "hello"),
  )
  return <AutoEditor page={page} old={old} />
}
function AutoEditor({ page, old }: { page: PageProps; old?: Reply }) {
  const away = page.part === "away"
  const a = page.info.away_message_settings,
    g = page.info.greeting_message_settings
  const saved = away ? a : g
  const initial = {
    on: !!saved,
    text: old?.text ?? "",
    r: saved?.recipients ?? everyone,
    days: g?.inactivity_days ?? 7,
    when: a?.schedule["@type"] ?? always,
    from: a?.schedule.start_date ?? 0,
    to: a?.schedule.end_date ?? 0,
    offline: a?.offline_only ?? true,
  }
  const [v, update] = useState(initial)
  const patch = (p: Partial<typeof v>) => update({ ...v, ...p })
  const locked = (!!old && !old.first?.editable) || (!!saved && !old)
  const name = away ? "away" : "hello"
  const [current, remember] = useState(old)
  async function save() {
    let id = saved?.shortcut_id ?? current?.id
    if (v.on) {
      if (!id) {
        const existing = (await replies()).find((r) => r.name === name)
        if (!existing) await add(name, v.text)
        const now = await confirmed(name)
        if (now.text !== v.text)
          throw Error("Ответ изменился. Откройте настройки заново.")
        id = now.id
        remember(now)
      } else if (current && v.text !== current.text) {
        await edit(id, current.first, v.text)
        remember({ ...current, text: v.text })
      }
      if (saved && !changed({ ...v, text: initial.text }, initial)) return
    }
    const base = {
      shortcut_id: id,
      recipients: { "@type": "businessRecipients", ...v.r },
    }
    if (away)
      await set("setBusinessAwayMessageSettings", {
        away_message_settings: v.on
          ? {
              "@type": "businessAwayMessageSettings",
              ...base,
              offline_only: v.offline,
              schedule:
                v.when === custom
                  ? { "@type": custom, start_date: v.from, end_date: v.to }
                  : { "@type": v.when },
            }
          : null,
      })
    else
      await set("setBusinessGreetingMessageSettings", {
        greeting_message_settings: v.on
          ? {
              "@type": "businessGreetingMessageSettings",
              ...base,
              inactivity_days: v.days,
            }
          : null,
      })
  }
  return (
    <Form
      page={page}
      dirty={
        v.on !== initial.on ||
        (v.on && (changed(v, initial) || v.text !== (current?.text ?? "")))
      }
      ready={
        !v.on ||
        ((locked || !!v.text.trim()) &&
          valid(v.r) &&
          (!away || v.when !== custom || (v.from > 0 && v.to > v.from)))
      }
      save={save}
    >
      <Group>
        <Switch
          label={away ? "Отправлять автоответ" : "Отправлять приветствие"}
          on={v.on}
          set={(on) => patch({ on })}
        />
      </Group>
      {v.on && (
        <>
          <label>
            Сообщение
            <textarea
              rows={3}
              maxLength={4096}
              readOnly={locked}
              value={v.text}
              onChange={(e) => patch({ text: e.target.value })}
            />
          </label>
          {(locked || (old?.count ?? 0) > 1) && (
            <p className="note">
              Остальные сообщения и вложения останутся без изменений.
            </p>
          )}
          {away ? (
            <>
              <label>
                Когда
                <select
                  value={v.when}
                  onChange={(e) => patch({ when: e.target.value })}
                >
                  <option value={always}>Всегда</option>
                  {(page.info.opening_hours || v.when === outside) && (
                    <option value={outside}>Вне часов работы</option>
                  )}
                  <option value={custom}>Свои даты</option>
                </select>
              </label>
              {v.when === custom &&
                (["from", "to"] as const).map((k) => (
                  <label key={k}>
                    {k === "from" ? "С" : "По"}
                    <span className="moment">
                      <DayField
                        value={date(v[k]).slice(0, 10)}
                        change={(day) =>
                          patch({
                            [k]: moment(day, date(v[k]).slice(11, 16)),
                          })
                        }
                      />
                      <ClockField
                        value={date(v[k]).slice(11, 16)}
                        change={(clock) =>
                          patch({
                            [k]: moment(date(v[k]).slice(0, 10), clock),
                          })
                        }
                      />
                    </span>
                  </label>
                ))}
              <Switch
                label="Только когда я не в сети"
                on={v.offline}
                set={(offline) => patch({ offline })}
              />
            </>
          ) : (
            <label>
              Снова после перерыва
              <select
                value={v.days}
                onChange={(e) => patch({ days: Number(e.target.value) })}
              >
                {[7, 14, 21, 28].map((n) => (
                  <option value={n} key={n}>
                    {n} {n === 21 ? "день" : "дней"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Audience page={page} r={v.r} update={(r) => patch({ r })} />
        </>
      )}
    </Form>
  )
}
// The last ones cost money, there is a warning over them.
const rights: [string, Record<string, string>, boolean?][] = [
  [
    "Сообщения",
    {
      can_read_messages: "Отмечать прочитанными",
      can_reply: "Отвечать",
      can_delete_sent_messages: "Удалять свои сообщения",
      can_delete_all_messages: "Удалять любые сообщения",
    },
  ],
  [
    "Профиль",
    {
      can_edit_name: "Менять имя",
      can_edit_bio: "Менять описание",
      can_edit_profile_photo: "Менять фото",
      can_edit_username: "Менять имя пользователя",
      can_manage_stories: "Управлять историями",
    },
  ],
  [
    "Подарки и звёзды",
    {
      can_view_gifts_and_stars: "Видеть подарки и баланс",
      can_sell_gifts: "Продавать подарки",
      can_change_gift_settings: "Менять настройки подарков",
      can_transfer_and_upgrade_gifts: "Передавать и улучшать подарки",
      can_transfer_stars: "Переводить звёзды",
    },
    true,
  ],
]
type User = { id: number; name: string; username: string; allowed: boolean }
export function Bots(page: PageProps) {
  const { data, status } = useData(connected)
  return data ? <BotEditor page={page} old={data} /> : status
}
function BotEditor({ page, old }: { page: PageProps; old: Bot }) {
  const id = old.bot_user_id
  const { data } = useData(() =>
    id ? get<User>("businessBot", { id }) : Promise.resolve(null),
  )
  const [query, write] = useState("")
  const [user, choose] = useState<User>()
  const [error, fail] = useState("")
  const [busy, wait] = useState(false)
  const [r, update] = useState(old.recipients ?? everyone)
  const basic = { can_read_messages: true, can_reply: true }
  const [permissions, grant] = useState<Record<string, boolean>>(
    old.rights ?? basic,
  )
  const bot = user?.id ?? id
  return (
    <Form
      page={page}
      dirty={
        !!bot &&
        (bot !== id ||
          changed(r, old.recipients) ||
          changed(permissions, old.rights))
      }
      ready={!!bot && valid(r) && !busy}
      label={id ? "Сохранить" : "Подключить"}
      save={() =>
        set("setBusinessConnectedBot", {
          bot: {
            "@type": "businessConnectedBot",
            bot_user_id: bot,
            recipients: { "@type": "businessRecipients", ...r },
            rights: { "@type": "businessBotRights", ...permissions },
          },
        })
      }
      remove={
        id
          ? () => set("deleteBusinessConnectedBot", { bot_user_id: id })
          : undefined
      }
      question="Отключить бота?"
    >
      {!id && (
        <>
          <label>
            Имя бота
            <input
              disabled={busy}
              placeholder="@username"
              value={query}
              onChange={(e) => {
                choose(undefined)
                grant(basic)
                update(everyone)
                fail("")
                write(e.target.value)
              }}
            />
          </label>
          <button
            className="wide"
            disabled={busy || !query.trim()}
            onClick={async () => {
              wait(true)
              fail("")
              try {
                const found = await get<User>("businessBot", {
                  username: query.trim().replace(/^@/, ""),
                })
                if (found.allowed) choose(found)
                else fail("Бот не поддерживает Telegram Бизнес.")
              } catch {
                fail("Не удалось найти бота.")
              } finally {
                wait(false)
              }
            }}
          >
            Найти бота
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!!bot && (
        <>
          <b>
            {(user ?? data)?.name}{" "}
            {(user ?? data)?.username ? "@" + (user ?? data)?.username : bot}
          </b>
          <Audience page={page} r={r} update={update} />
          {rights.map(([group, items, costly]) => (
            <Group key={group} title={group}>
              {costly && (
                <p className="note">
                  Осторожно! Бот сможет распоряжаться вашими подарками и
                  звёздами. Передачи необратимы.
                </p>
              )}
              {Object.entries(items).map(([k, title]) => (
                <Switch
                  key={k}
                  label={title}
                  on={!!permissions[k]}
                  set={(v) => grant({ ...permissions, [k]: v })}
                />
              ))}
            </Group>
          ))}
        </>
      )}
    </Form>
  )
}
