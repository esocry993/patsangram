import { useEffect, useState } from "react"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { explain, set } from "./inbox"
import { invoke } from "./ipc"
import { get, quietly } from "./native"
import { Group, Switch } from "./Options"
import { usePerks } from "./perks"
import { Sheet } from "./Picker"
import { base, compose, people, type Rule, type Who } from "./rules"
import { Tally } from "./Tally"
import { plural } from "./when"

type Rules = { rules: Rule[] }
const words: Record<Who, string> = {
  all: "Все",
  contacts: "Контакты",
  nobody: "Никто",
}
// The name of the setting, its title, whether Telegram allows to choose nobody.
const settings: [string, string, string, boolean][] = [
  ["ShowPhoneNumber", "Номер телефона", "Кто видит мой номер", true],
  ["ShowStatus", "Время захода", "Кто видит, когда я в сети", true],
  ["ShowProfilePhoto", "Фото профиля", "Кто видит мои фото", true],
  ["ShowBio", "О себе", "Кто видит раздел «О себе»", true],
  ["ShowBirthdate", "День рождения", "Кто видит мой день рождения", true],
  ["AutosaveGifts", "Подарки", "Чьи подарки сразу видны в профиле", true],
  [
    "ShowLinkInForwardedMessages",
    "Пересылка сообщений",
    "Кто видит ссылку на меня в пересланном",
    true,
  ],
  ["AllowCalls", "Звонки", "Кто может мне звонить", true],
  [
    "AllowPeerToPeerCalls",
    "Прямое соединение в звонках",
    "С кем соединяться напрямую, без серверов Telegram. Собеседник тогда может узнать мой IP-адрес",
    true,
  ],
  [
    "AllowPrivateVoiceAndVideoNoteMessages",
    "Голосовые и кружки",
    "Кто может присылать мне голосовые. Менять можно с Premium",
    true,
  ],
  [
    "AllowChatInvites",
    "Группы и каналы",
    "Кто может добавлять меня в группы",
    true,
  ],
  [
    "AllowFindingByPhoneNumber",
    "Поиск по номеру",
    "Кто найдёт меня по номеру телефона",
    false,
  ],
]

const summary = (rules: Rule[]) => {
  const [plus, minus] = [people(rules, true), people(rules, false)]
  const tail = [
    plus.length && "+" + plus.length,
    minus.length && "−" + minus.length,
  ].filter(Boolean)
  return words[base(rules)] + (tail.length ? ` (${tail.join(", ")})` : "")
}

type Door = {
  allow_new_chats_from_unknown_users: boolean
  incoming_paid_message_star_count: number
}
type Shelf = {
  archive_and_mute_new_chats_from_unknown_users: boolean
  keep_unmuted_chats_archived: boolean
  keep_chats_from_folders_archived: boolean
}
// Who may write first, and which chats go to the archive or stay there by themselves.
function Strangers({
  change,
}: {
  change: (name: string, args: object) => Promise<unknown>
}) {
  const { door: may, toll, hush } = usePerks()
  const [door, setDoor] = useState<Door>()
  const [shelf, setShelf] = useState<Shelf>()
  useEffect(() => {
    void get<Door>("getNewChatPrivacySettings")
      .then(setDoor)
      .catch(() => {})
    void get<Shelf>("getArchiveChatListSettings")
      .then(setShelf)
      .catch(() => {})
  }, [])
  const price = door?.incoming_paid_message_star_count ?? 0
  const prices = [10, 50, 100, 500, 1000].filter((n) => n <= toll)
  const now = !door
    ? "all"
    : price
      ? String(price)
      : door.allow_new_chats_from_unknown_users
        ? "all"
        : "own"
  const keep = (patch: Partial<Shelf>) => {
    const next = { ...shelf!, ...patch }
    void change("setArchiveChatListSettings", {
      settings: { "@type": "archiveChatListSettings", ...next },
    })
      .then(() => setShelf(next))
      .catch(() => {})
  }
  return (
    <Group title="Новые чаты и архив">
      {(may || price > 0) && (
        <label className="option">
          <span>
            Кто может написать мне первым
            <small>Контакты и люди с Premium могут всегда</small>
          </span>
          <select
            disabled={!door}
            value={now}
            onChange={(e) => {
              const to = e.target.value
              const next = {
                allow_new_chats_from_unknown_users: to !== "own",
                incoming_paid_message_star_count: Number(to) || 0,
              }
              void change("setNewChatPrivacySettings", {
                settings: { "@type": "newChatPrivacySettings", ...next },
              })
                .then(() => setDoor(next))
                .catch(() => {})
            }}
          >
            <option value="all">Все</option>
            <option value="own">Только они</option>
            {(price && !prices.includes(price)
              ? [price, ...prices]
              : prices
            ).map((n) => (
              <option key={n} value={n}>
                Остальные за {plural(n, "звезду", "звезды", "звёзд")}
              </option>
            ))}
          </select>
        </label>
      )}
      {hush && (
        <Switch
          label="Незнакомых сразу в архив"
          note="Новые чаты не от контактов приходят без звука"
          on={shelf?.archive_and_mute_new_chats_from_unknown_users ?? false}
          disabled={!shelf}
          set={(on) =>
            keep({ archive_and_mute_new_chats_from_unknown_users: on })
          }
        />
      )}
      <Switch
        label="Не доставать из архива чаты со звуком"
        on={shelf?.keep_unmuted_chats_archived ?? false}
        disabled={!shelf}
        set={(on) => keep({ keep_unmuted_chats_archived: on })}
      />
      <Switch
        label="Не доставать из архива чаты из папок"
        on={shelf?.keep_chats_from_folders_archived ?? false}
        disabled={!shelf || shelf.keep_unmuted_chats_archived}
        set={(on) => keep({ keep_chats_from_folders_archived: on })}
      />
    </Group>
  )
}
export function Privacy({
  person,
  listed,
}: {
  // Opens the profile of a blocked person.
  person: (id: number) => void
  // Comes back from such a profile to the list.
  listed?: boolean
}) {
  const [all, setAll] = useState<Record<string, Rule[]>>({})
  const [open, setOpen] = useState<string>()
  // A window opened together with the one below it would lie under it.
  useEffect(() => {
    if (listed) setOpen("blocked")
  }, [])
  const [blocked, setBlocked] = useState<number>()
  const [read, setRead] = useState<boolean>()
  const [days, setDays] = useState<number>()
  const [error, setError] = useState("")
  const load = (name: string) =>
    get<Rules>("getUserPrivacySettingRules", {
      setting: { "@type": "userPrivacySetting" + name },
    })
      .then(({ rules }) => setAll((old) => ({ ...old, [name]: rules })))
      .catch(() => {})
  const count = () =>
    void get<{ total_count: number }>("getBlockedMessageSenders", {
      block_list: { "@type": "blockListMain" },
      offset: 0,
      limit: 1,
    })
      .then((r) => setBlocked(r.total_count))
      .catch(() => {})
  useEffect(() => {
    settings.forEach(([name]) => void load(name))
    count()
    void get<{ show_read_date: boolean }>("getReadDatePrivacySettings")
      .then((r) => setRead(r.show_read_date))
      .catch(() => {})
    void get<{ days: number }>("getAccountTtl")
      .then((r) => setDays(r.days))
      .catch(() => {})
  }, [])
  // The same switch stands in the menu near the clock.
  const [ghost, setGhost] = useState<boolean>()
  const hide = (on: boolean | null) =>
    invoke<boolean>("ghost", { on })
      .then((now) => {
        setGhost(now)
        if (on !== null) void load("ShowStatus")
      })
      .catch(() => {
        if (on !== null)
          setError("Не удалось переключить невидимку. Попробуйте ещё раз.")
      })
  useEffect(() => {
    const again = () => {
      void hide(null)
      void load("ShowStatus")
    }
    void hide(null)
    window.addEventListener("ghost", again)
    return () => window.removeEventListener("ghost", again)
  }, [])
  const change = (name: string, args: object) =>
    set(name, args).catch((e) => {
      setError(explain(e))
      throw e
    })
  const terms = [30, 90, 180, 365, 548, 730]
  const picked = settings.find(([name]) => name === open)
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <Group>
        <Switch
          label="Невидимка"
          note="Никто не увидит, что вы в сети. Кому вы напишете, тому Telegram ненадолго покажет. Чужое время захода без Premium тоже скроется"
          on={ghost ?? false}
          disabled={ghost === undefined}
          set={(on) => void hide(on)}
        />
      </Group>
      <Group>
        <button className="row" onClick={() => setOpen("blocked")}>
          <Icon name="hand" size={24} />
          <span>Заблокированные</span>
          <em>{blocked ?? ""}</em>
          <Icon name="right" size={17} />
        </button>
      </Group>
      <Group title="Кому доступно">
        {settings.map(([name, title]) => (
          <button
            key={name}
            className="row plain"
            disabled={!all[name]}
            onClick={() => setOpen(name)}
          >
            <span>{title}</span>
            <em>{all[name] ? summary(all[name]) : "…"}</em>
            <Icon name="right" size={17} />
          </button>
        ))}
      </Group>
      <Strangers change={change} />
      <Group title="Ещё">
        <Switch
          label="Показывать время прочтения"
          note="Если выключить, вы тоже не увидите чужое. С Premium увидите"
          on={read ?? true}
          disabled={read === undefined}
          set={(on) =>
            void change("setReadDatePrivacySettings", {
              settings: {
                "@type": "readDatePrivacySettings",
                show_read_date: on,
              },
            })
              .then(() => setRead(on))
              .catch(() => {})
          }
        />
        <label className="option">
          <span>
            Удалить аккаунт, если я не захожу
            <small>Правило самого Telegram, оно есть у каждого</small>
          </span>
          <select
            disabled={days === undefined}
            value={days ?? 548}
            onChange={(e) => {
              const next = Number(e.target.value)
              void change("setAccountTtl", {
                ttl: { "@type": "accountTtl", days: next },
              })
                .then(() => setDays(next))
                .catch(() => {})
            }}
          >
            {(days && !terms.includes(days) ? [days, ...terms] : terms).map(
              (n) => (
                <option key={n} value={n}>
                  {plural(Math.round(n / 30.4), "месяц", "месяца", "месяцев")}
                </option>
              ),
            )}
          </select>
        </label>
      </Group>
      <Tally />
      {open === "blocked" && (
        <Blocked
          person={person}
          close={() => {
            setOpen(undefined)
            count()
          }}
        />
      )}
      {picked && all[picked[0]] && (
        <Choice
          setting={picked}
          rules={all[picked[0]]}
          close={() => setOpen(undefined)}
          done={() => {
            void load(picked[0])
            if (picked[0] === "ShowStatus") void hide(null)
          }}
        />
      )}
    </>
  )
}

function Choice({
  setting: [name, title, note, none],
  rules,
  close,
  done,
}: {
  setting: [string, string, string, boolean]
  rules: Rule[]
  close: () => void
  done: () => void
}) {
  const [who, setWho] = useState(base(rules))
  const [always, setAlways] = useState(people(rules, true))
  const [never, setNever] = useState(people(rules, false))
  const [pick, setPick] = useState<"always" | "never">()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const options = (["all", "contacts", "nobody"] as const).filter(
    (w) => w !== "nobody" || none,
  )
  return (
    <Sheet title={title} busy={busy} close={close}>
      <p className="note">{note}</p>
      <div className="choices" role="radiogroup" aria-label={title}>
        {options.map((w) => (
          <label key={w}>
            <input
              type="radio"
              name={name}
              checked={who === w}
              onChange={() => setWho(w)}
            />
            {words[w]}
          </label>
        ))}
      </div>
      {none && (
        <div className="exceptions">
          {who !== "all" && (
            <button onClick={() => setPick("always")}>
              <span>Всегда разрешать</span>
              <em>{always.length || "Добавить"}</em>
            </button>
          )}
          {who !== "nobody" && (
            <button onClick={() => setPick("never")}>
              <span>Никогда не разрешать</span>
              <em>{never.length || "Добавить"}</em>
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          onClick={() => {
            setBusy(true)
            set("setUserPrivacySettingRules", {
              setting: { "@type": "userPrivacySetting" + name },
              rules: {
                "@type": "userPrivacySettingRules",
                rules: compose(
                  rules,
                  who,
                  who === "all" ? [] : always,
                  who === "nobody" ? [] : never,
                ),
              },
            })
              .then(() => {
                done()
                close()
              })
              .catch((e) => {
                setError(explain(e))
                setBusy(false)
              })
          }}
        >
          Сохранить
        </button>
      </div>
      {pick && (
        <Several
          title={pick === "always" ? "Всегда разрешать" : "Никогда"}
          chosen={pick === "always" ? always : never}
          close={() => setPick(undefined)}
          done={pick === "always" ? setAlways : setNever}
        />
      )}
    </Sheet>
  )
}

export type Named = {
  id: number
  title: string
  avatar: number
  username?: string
}
// Several people from the contacts, and those who were chosen before.
export function Several({
  title,
  chosen,
  close,
  done,
}: {
  title: string
  chosen: number[]
  close: () => void
  done: (ids: number[]) => void
}) {
  const [list, setList] = useState<Named[]>()
  const [ids, setIds] = useState(chosen)
  const [query, setQuery] = useState("")
  useEffect(() => {
    Promise.all([
      quietly<Named[]>({ kind: "names", ids: chosen }),
      quietly<Named[]>({ kind: "contacts" }),
    ])
      .then(([a, b]) =>
        setList([...a, ...b.filter((p) => !chosen.includes(p.id))]),
      )
      .catch(() => setList([]))
  }, [])
  return (
    <Sheet title={title} busy={false} close={close} kind="light card">
      <input
        type="search"
        placeholder="Поиск"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="people">
        {!list && <p>Загрузка…</p>}
        {list
          ?.filter((p) =>
            p.title.toLowerCase().includes(query.trim().toLowerCase()),
          )
          .map((p) => (
            <button
              key={p.id}
              aria-pressed={ids.includes(p.id)}
              onClick={() =>
                setIds((old) =>
                  old.includes(p.id)
                    ? old.filter((x) => x !== p.id)
                    : [...old, p.id],
                )
              }
            >
              <Avatar chat={p} />
              <span>
                <span dir="auto">{p.title}</span>
                {p.username && <small>@{p.username}</small>}
              </span>
              {ids.includes(p.id) && <Icon name="check" size={20} />}
            </button>
          ))}
      </div>
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          onClick={() => {
            done(ids)
            close()
          }}
        >
          Готово
        </button>
      </div>
    </Sheet>
  )
}

type Sender = { "@type": string; user_id?: number; chat_id?: number }
function Blocked({
  person,
  close,
}: {
  person: (id: number) => void
  close: () => void
}) {
  const [list, setList] = useState<Named[]>()
  const [total, setTotal] = useState(0)
  const [seen, setSeen] = useState(0)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  function more(offset: number) {
    setBusy(true)
    get<{ total_count: number; senders: Sender[] }>(
      "getBlockedMessageSenders",
      { block_list: { "@type": "blockListMain" }, offset, limit: 100 },
    )
      .then(async (r) => {
        const ids = r.senders.map((s) => s.user_id ?? s.chat_id ?? 0)
        const named = await quietly<Named[]>({ kind: "names", ids })
        setTotal(r.total_count)
        setSeen(offset + r.senders.length)
        setList((old = []) => [...old, ...named])
      })
      .catch(() => setError("Не удалось получить список."))
      .finally(() => setBusy(false))
  }
  useEffect(() => more(0), [])
  // Everybody after this one has moved up by a place, the next page begins earlier.
  function free(p: Named) {
    setBusy(true)
    void set("setMessageSenderBlockList", {
      sender_id:
        p.id > 0
          ? { "@type": "messageSenderUser", user_id: p.id }
          : { "@type": "messageSenderChat", chat_id: p.id },
      block_list: null,
    })
      .then(() => {
        setList((old) => old?.filter((x) => x !== p))
        setSeen((n) => n - 1)
        setTotal((n) => n - 1)
      })
      .catch((e) => setError(explain(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet title="Заблокированные" busy={false} close={close} kind="light card">
      {error && <p role="alert">{error}</p>}
      {!list && !error && <p>Загрузка…</p>}
      {list && !list.length && <p>Вы никого не заблокировали</p>}
      <div className="people">
        {list?.map((p) => (
          <div className="person-line" key={p.id}>
            <button onClick={() => person(p.id)}>
              <Avatar chat={p} />
              <span>
                <span dir="auto">{p.title || "Без имени"}</span>
                {p.username && <small>@{p.username}</small>}
              </span>
            </button>
            <button className="link" disabled={busy} onClick={() => free(p)}>
              Разблокировать
            </button>
          </div>
        ))}
        {list && seen < total && (
          <button disabled={busy} onClick={() => more(seen)}>
            Показать ещё
          </button>
        )}
      </div>
    </Sheet>
  )
}
