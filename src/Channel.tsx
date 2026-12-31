import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Appearance } from "./Appearance"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { command, explain, set } from "./inbox"
import { Events, Invites, Members, Permissions } from "./Members"
import { Menu } from "./Menu"
import { get, inspect, quietly } from "./native"
import { Group, Slider, Switch } from "./Options"
import { usePerks } from "./perks"
import { choosePicture, Crop, storyPicture } from "./PicturePick"
import { Sheet, type Point } from "./Picker"
import { Several } from "./Privacy"
import { Shared } from "./Shared"
import { CustomEmoji } from "./StickerArt"
import { plural } from "./when"

// What the user may do with a chat, see manage.rs.
export type Tools = {
  me: number
  info: boolean
  // What may be done with the members.
  restrict: boolean
  invite: boolean
  promote: boolean
  permissions: Record<string, boolean> | null
  slow: number
  // New members see what was written before them.
  old: boolean
  // After how many seconds messages go away by themselves.
  ttl: number
  story: boolean
  stories: boolean
  owner: boolean
  boost: boolean
  poll: boolean
  export: boolean
  protected: boolean
  sign: boolean
  stats: boolean
  clear: boolean
  revoke: boolean
  group: number | null
  discussion: number
  direct: number
  // Which reactions may be put, and all that there are.
  reactions: {
    all: boolean
    emoji: string[]
    custom: string[]
    limit: number
    known: string[] | null
  }
  // The sets that a group gives to its members.
  stickers: string
  symbols: string
  title: string
  avatar: number
  username: string
  about: string
  link: string
  admins: number
  members: number
}
export const tools = (chat: number) => inspect<Tools>({ kind: "tools", chat })

type Props = {
  chat: { id: number; kind: string; title: string }
  report: (text: string) => void
  close: () => void
}
type Page =
  "look" | "reactions" | "members" | "permissions" | "links" | "events"
const pages: Record<Page, string> = {
  look: "Оформление",
  reactions: "Реакции",
  members: "Участники",
  permissions: "Разрешения",
  links: "Приглашения",
  events: "Недавние действия",
}
export function Manage({
  chat,
  report,
  person,
  back,
  close,
}: Props & { person?: (id: number) => void; back?: () => void }) {
  const [page, setPage] = useState<Page>()
  const body = useRef<HTMLDivElement>(null)
  const top = useRef(0)
  useLayoutEffect(() => {
    if (!page && body.current) body.current.scrollTop = top.current
  }, [page])
  const [data, setData] = useState<Tools>()
  const [title, setTitle] = useState("")
  const [about, setAbout] = useState("")
  const [name, setName] = useState("")
  const [sign, setSign] = useState(false)
  const [closed, setClosed] = useState(false)
  const [source, setSource] = useState("")
  const [menu, setMenu] = useState<Point>()
  const [taken, setTaken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const channel = chat.kind === "channel"
  const load = () =>
    void tools(chat.id)
      .then((t) => {
        setData(t)
        setTitle(t.title)
        setAbout(t.about)
        setName(t.username)
        setSign(t.sign)
        setClosed(t.protected)
      })
      .catch(() => setError("Telegram не прислал настройки."))
  useEffect(load, [])
  useEffect(() => {
    setTaken("")
    if (!name || name === data?.username) return
    let live = true
    const timer = setTimeout(() => {
      quietly<string>({ kind: "username", name })
        .then((r) => live && setTaken(r === "ok" || r === "limit" ? "" : r))
        .catch(() => {})
    }, 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [name])
  async function save() {
    if (!data) return
    setBusy(true)
    setError("")
    const at = { chat_id: chat.id }
    try {
      if (title.trim() !== data.title)
        await set("setChatTitle", { ...at, title: title.trim() })
      if (about.trim() !== data.about)
        await set("setChatDescription", { ...at, description: about.trim() })
      if (name !== data.username)
        await set("setSupergroupUsername", {
          supergroup_id: data.group,
          username: name,
        })
      if (sign !== data.sign)
        await set("toggleSupergroupSignMessages", {
          supergroup_id: data.group,
          sign_messages: sign,
          show_message_sender: false,
        })
      if (closed !== data.protected)
        await set("toggleChatHasProtectedContent", {
          ...at,
          has_protected_content: closed,
        })
      report("Сохранено.")
      close()
    } catch (e) {
      setError(explain(e))
      setBusy(false)
    }
  }
  if (source)
    return (
      <Sheet title="Фото" busy={busy} close={() => setSource("")}>
        {error && <p role="alert">{error}</p>}
        <Crop
          src={source}
          busy={busy}
          cancel={() => setSource("")}
          save={(image) => {
            setBusy(true)
            command({ kind: "chatPhoto", chat: chat.id, image })
              .then(() => {
                setSource("")
                setTimeout(load, 600)
              })
              .catch((e) => setError(explain(e)))
              .finally(() => setBusy(false))
          }}
        />
      </Sheet>
    )
  const choose = () => void choosePicture().then((src) => src && setSource(src))
  const name_ = (p: Page) =>
    p === "members" && channel ? "Подписчики" : pages[p]
  if (page && data)
    return (
      <Sheet
        key={page}
        title={name_(page)}
        busy={false}
        close={back ?? close}
        dismiss={close}
        // What is chosen but not sent yet is not lost with a press outside.
        kind={
          (page === "look" || page === "reactions" ? "" : "light ") +
          "manage inner"
        }
      >
        <button
          className="flat step-back"
          aria-label="Назад к управлению"
          onClick={() => setPage(undefined)}
        >
          <Icon name="back" />
        </button>
        {page === "look" ? (
          <Appearance chat={chat} report={report} />
        ) : page === "reactions" ? (
          <Allowed
            chat={chat}
            now={data.reactions}
            done={(reactions) => {
              setData({ ...data, reactions })
              setPage(undefined)
              report("Сохранено.")
            }}
          />
        ) : page === "members" ? (
          <Members chat={chat} may={data} report={report} person={person} />
        ) : page === "permissions" ? (
          <Permissions chat={chat} may={data} report={report} />
        ) : page === "links" ? (
          <Invites chat={chat} may={data} report={report} />
        ) : (
          <Events chat={chat} />
        )}
      </Sheet>
    )
  const way = (p: Page, icon: string, count?: number) => (
    <button
      type="button"
      className="row"
      onClick={() => {
        top.current = body.current?.scrollTop ?? 0
        setPage(p)
      }}
    >
      <Icon name={icon} size={24} />
      <span>{name_(p)}</span>
      {!!count && <em>{count.toLocaleString("ru")}</em>}
      <Icon name="right" size={17} />
    </button>
  )
  const sections = data && (
    <div className="part">
      {way("members", "users", data.members)}
      {!channel && data.restrict && way("permissions", "lock")}
      {data.invite && way("links", "link")}
      {data.group && way("events", "history")}
      {data.info && !!data.group && way("look", "palette")}
      {data.info && way("reactions", "heart")}
    </div>
  )
  const changed =
    !!data &&
    (title.trim() !== data.title ||
      about.trim() !== data.about ||
      name !== data.username ||
      sign !== data.sign ||
      closed !== data.protected)
  return (
    <Sheet
      title={channel ? "Управление каналом" : "Управление группой"}
      busy={busy}
      close={back ?? close}
      back={back}
      dismiss={close}
      kind="manage"
      body={body}
    >
      {!data && !error && <p>Загрузка…</p>}
      {data?.info && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="manage-head">
            <button
              type="button"
              aria-label="Сменить фото"
              title="Сменить фото"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                if (data.avatar) setMenu({ x: box.left, y: box.bottom + 6 })
                else choose()
              }}
            >
              <Avatar
                chat={{ id: chat.id, title: data.title, avatar: data.avatar }}
              />
            </button>
            <label>
              Название
              <input
                maxLength={128}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          </div>
          <label>
            Описание
            <textarea
              rows={3}
              maxLength={255}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
            />
          </label>
          {data.owner && data.group && (
            <label>
              Публичная ссылка t.me/{name || "…"}
              <input
                maxLength={32}
                spellCheck={false}
                placeholder={
                  channel
                    ? "Пусто, если канал закрытый"
                    : "Пусто, если группа закрытая"
                }
                value={name}
                onChange={(e) =>
                  setName(e.target.value.replace(/[^A-Za-z0-9_]/g, ""))
                }
              />
              {taken && (
                <small className="bad">Эта ссылка занята или не подходит</small>
              )}
            </label>
          )}
          {sections}
          {(channel || data.owner) && (
            <div className="part">
              {channel && (
                <Switch label="Подписывать авторов" on={sign} set={setSign} />
              )}
              {data.owner && (
                <Switch
                  label="Запретить копирование"
                  note="Нельзя пересылать и сохранять"
                  on={closed}
                  set={setClosed}
                />
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {/* Always in sight, but only when there is something to keep. */}
          {changed && (
            <div className="buttons manage-save">
              <button type="button" onClick={close}>
                Отмена
              </button>
              <button
                className="primary"
                disabled={!title.trim() || !!taken || busy}
              >
                Сохранить
              </button>
            </div>
          )}
        </form>
      )}
      {!data?.info && sections}
      {!data && error && <p role="alert">{error}</p>}
      {menu && (
        <Menu
          title="Фото"
          at={menu}
          close={() => setMenu(undefined)}
          items={[
            { icon: "photo", label: "Выбрать фото", run: choose },
            {
              icon: "trash",
              label: "Убрать фото",
              danger: true,
              run: () =>
                void command({ kind: "chatPhoto", chat: chat.id, image: null })
                  .then(() => setTimeout(load, 600))
                  .catch((e) => setError(explain(e))),
            },
          ]}
        />
      )}
    </Sheet>
  )
}

// Which reactions may be put under the messages.
function Allowed({
  chat,
  now,
  done,
}: {
  chat: Props["chat"]
  now: Tools["reactions"]
  done: (next: Tools["reactions"]) => void
}) {
  const [next, setNext] = useState(now)
  const original = now.all
    ? "all"
    : now.emoji.length + now.custom.length
      ? "some"
      : "none"
  const [mode, setMode] = useState<"all" | "some" | "none">(original)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Explicit emoji reactions must still be active when the list is sent.
  const known = now.known ?? now.emoji
  const active = next.emoji.filter((emoji) => known.includes(emoji))
  const chosen = new Set(active)
  const empty = mode === "some" && !chosen.size && !next.custom.length
  async function save() {
    const max_reaction_count = next.limit
    setBusy(true)
    setError("")
    try {
      await set("setChatAvailableReactions", {
        chat_id: chat.id,
        available_reactions:
          mode === "all"
            ? { "@type": "chatAvailableReactionsAll", max_reaction_count }
            : {
                "@type": "chatAvailableReactionsSome",
                max_reaction_count,
                reactions:
                  mode === "none"
                    ? []
                    : [
                        ...active.map((emoji) => ({
                          "@type": "reactionTypeEmoji",
                          emoji,
                        })),
                        ...next.custom.map((custom_emoji_id) => ({
                          "@type": "reactionTypeCustomEmoji",
                          custom_emoji_id,
                        })),
                      ],
              },
      })
      const some = mode === "some"
      done({
        ...next,
        all: mode === "all",
        emoji: some ? active : [],
        custom: some ? next.custom : [],
      })
    } catch (e) {
      setNext(now)
      setMode(original)
      setError(explain(e))
      setBusy(false)
    }
  }
  return (
    <>
      <div className="look-tabs">
        {(
          [
            ["all", "Все"],
            ["some", "Некоторые"],
            ["none", "Выключены"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "some" && (
        <div className="allowed" role="group" aria-label="Разрешённые реакции">
          {known.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={chosen.has(emoji)}
              onClick={() =>
                setNext({
                  ...next,
                  emoji: chosen.has(emoji)
                    ? next.emoji.filter((x) => x !== emoji)
                    : [...next.emoji, emoji],
                })
              }
            >
              {emoji}
            </button>
          ))}
          {next.custom.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed
              title="Убрать"
              onClick={() =>
                setNext({
                  ...next,
                  custom: next.custom.filter((x) => x !== id),
                })
              }
            >
              <CustomEmoji id={id} alt="" still />
            </button>
          ))}
        </div>
      )}
      {mode !== "none" && (
        <Group>
          <Slider
            label="Разных под сообщением"
            value={next.limit}
            min={1}
            max={11}
            unit=""
            set={(limit) => setNext({ ...next, limit })}
          />
        </Group>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button
          className="primary"
          disabled={busy || empty}
          onClick={() => void save()}
        >
          Сохранить
        </button>
      </div>
    </>
  )
}

const refusals: Record<string, string> = {
  PremiumNeeded: "Для историй нужен Telegram Premium.",
  BoostNeeded: "Каналу не хватает бустов, чтобы публиковать истории.",
  ActiveStoryLimitExceeded: "Слишком много активных историй.",
  WeeklyLimitExceeded: "На этой неделе историй уже достаточно.",
  MonthlyLimitExceeded: "В этом месяце историй уже достаточно.",
  LiveStoryIsActive: "Сейчас идёт трансляция.",
}
type Audience = "all" | "contacts" | "close" | "chosen"
const audiences: Record<Audience, string> = {
  all: "Кроме",
  contacts: "Кроме",
  close: "Список друзей",
  chosen: "Кто увидит",
}
export function StoryMaker({ chat, report, close }: Props) {
  const [shot, setShot] = useState<{ src: string; image: string }>()
  const [caption, setCaption] = useState("")
  const [hours, setHours] = useState(24)
  const { premium, tale } = usePerks()
  const [keep, setKeep] = useState(false)
  // Own stories can be shown to a part of the people, those of a channel are for all.
  const own = chat.id > 0
  const [who, setWho] = useState<Audience>("all")
  // Who will not see it, who is chosen, and the close friends, the same as on the phone.
  const [except, setExcept] = useState<number[]>([])
  const [chosen, setChosen] = useState<number[]>([])
  const [close_, setClose] = useState<number[]>()
  const [pick, setPick] = useState(false)
  const people = { all: except, contacts: except, close: close_, chosen }[who]
  useEffect(() => {
    if (own)
      get<{ user_ids: number[] }>("getCloseFriends")
        .then((r) => setClose(r.user_ids))
        .catch(() => {})
  }, [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [allowed, setAllowed] = useState<boolean>()
  useEffect(() => {
    get<{ "@type": string }>("canPostStory", { chat_id: chat.id })
      .then((r) => {
        const why = refusals[r["@type"].replace("canPostStoryResult", "")]
        setAllowed(!why)
        if (why) setError(why)
      })
      // The check can be out of reach, the answer to the story itself decides.
      .catch(() => setAllowed(true))
  }, [])
  const choose = () =>
    void choosePicture()
      .then((src) => (src ? storyPicture(src) : null))
      .then((made) => made && setShot(made))
      .catch(() => setError("Эту картинку открыть не удалось."))
  return (
    <Sheet title="Новая история" busy={busy} close={close}>
      {shot ? (
        <button className="story-shot" title="Выбрать другую" onClick={choose}>
          <img src={shot.src} alt="История" />
        </button>
      ) : (
        <button className="story-shot" disabled={!allowed} onClick={choose}>
          <Icon name="photo" size={40} />
          Выбрать фото
        </button>
      )}
      <div className="stack">
        <label>
          Подпись
          <textarea
            rows={2}
            maxLength={tale}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>
        {/* Without the subscription Telegram takes only a day. */}
        {premium && (
          <label>
            Сколько показывать
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              {[6, 12, 24, 48].map((h) => (
                <option key={h} value={h}>
                  {plural(h, "час", "часа", "часов")}
                </option>
              ))}
            </select>
          </label>
        )}
        {own && (
          <label>
            Кто увидит
            <select
              value={who}
              onChange={(e) => setWho(e.target.value as typeof who)}
            >
              <option value="all">Все</option>
              <option value="contacts">Контакты</option>
              <option value="close">Близкие друзья</option>
              <option value="chosen">Выбранные люди</option>
            </select>
          </label>
        )}
        {own && (
          <div className="exceptions">
            <button disabled={!people} onClick={() => setPick(true)}>
              <span>{audiences[who]}</span>
              <em>
                {people?.length
                  ? plural(people.length, "человек", "человека", "человек")
                  : who === "chosen" || who === "close"
                    ? "Выбрать"
                    : "Добавить"}
              </em>
            </button>
          </div>
        )}
        <Switch
          label={own ? "Оставить в профиле" : "Оставить на странице"}
          on={keep}
          set={setKeep}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          disabled={
            !shot ||
            !allowed ||
            (own && !people?.length && (who === "chosen" || who === "close"))
          }
          onClick={() => {
            setBusy(true)
            command({
              kind: "story",
              chat: chat.id,
              ...(own && { who, people: who === "close" ? [] : people }),
              image: shot!.image,
              caption,
              hours,
              keep,
            })
              .then(() => {
                report("История отправлена.")
                close()
              })
              .catch((e) => {
                setError(explain(e))
                setBusy(false)
              })
          }}
        >
          Опубликовать
        </button>
      </div>
      {pick && people && (
        <Several
          title={audiences[who]}
          chosen={people}
          close={() => setPick(false)}
          done={(ids) => {
            if (who === "chosen") return setChosen(ids)
            if (who !== "close") return setExcept(ids)
            void set("setCloseFriends", { user_ids: ids })
              .then(() => setClose(ids))
              .catch((e) => setError(explain(e)))
          }}
        />
      )}
    </Sheet>
  )
}

export function StoryArchive({ chat, report, close }: Props) {
  return (
    <Sheet
      title={chat.id > 0 ? "Мои истории" : "Архив историй"}
      busy={false}
      close={close}
      kind="light card profile"
    >
      <Shared
        id={chat.id}
        kind="stories"
        title="История"
        note="Архив видят только администраторы, пока история не показана в профиле."
        jump={() => {}}
        report={report}
      />
    </Sheet>
  )
}

type Boosts = {
  boost_url: string
  applied_slot_ids: number[]
  level: number
  boost_count: number
  current_level_boost_count: number
  next_level_boost_count: number
}
type Slot = {
  slot_id: number
  currently_boosted_chat_id: number
  cooldown_until_date: number
}
export function Boost({ chat, report, close }: Props) {
  const [data, setData] = useState<Boosts>()
  const [slots, setSlots] = useState<Slot[]>()
  const [error, setError] = useState("")
  const alive = useRef(true)
  const load = () => {
    get<Boosts>("getChatBoostStatus", { chat_id: chat.id })
      .then((b) => alive.current && setData(b))
      .catch(() => alive.current && setError("Telegram не прислал бусты."))
    get<{ slots: Slot[] }>("getAvailableChatBoostSlots")
      .then((r) => alive.current && setSlots(r.slots))
      .catch(() => alive.current && setSlots([]))
  }
  useEffect(() => {
    load()
    return () => {
      alive.current = false
    }
  }, [])
  const now = Date.now() / 1000
  const ready = (s: Slot) => s.cooldown_until_date <= now
  const free =
    slots?.find((s) => !s.currently_boosted_chat_id && ready(s)) ??
    slots?.find((s) => s.currently_boosted_chat_id !== chat.id && ready(s))
  const moved = !!free?.currently_boosted_chat_id
  const done = data
    ? data.next_level_boost_count > data.current_level_boost_count
      ? (data.boost_count - data.current_level_boost_count) /
        (data.next_level_boost_count - data.current_level_boost_count)
      : 1
    : 0
  return (
    <Sheet title="Бусты" busy={false} close={close} kind="light">
      {!data && !error && <p>Загрузка…</p>}
      {data && (
        <div className="boost">
          <Icon name="rocket" size={46} />
          <b>Уровень {data.level}</b>
          <div className="boost-line">
            <i style={{ width: `${Math.round(done * 100)}%` }} />
          </div>
          <small>
            {plural(data.boost_count, "буст", "буста", "бустов")}
            {data.next_level_boost_count > data.boost_count &&
              `, до следующего уровня ${data.next_level_boost_count - data.boost_count}`}
          </small>
          {data.applied_slot_ids.length > 0 && (
            <small>
              Ваших: {data.applied_slot_ids.length.toLocaleString("ru")}
            </small>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {slots && !slots.length && (
        <p className="note">Бусты дают вместе с Telegram Premium.</p>
      )}
      {moved && (
        <p className="note">
          Свободных бустов нет. Один перейдёт сюда с другого канала.
        </p>
      )}
      <div className="buttons">
        {data && (
          <button
            onClick={() =>
              void navigator.clipboard
                .writeText(data.boost_url)
                .then(() => report("Ссылка скопирована."))
            }
          >
            Скопировать ссылку
          </button>
        )}
        <button
          className="primary"
          disabled={!free}
          onClick={() =>
            void set("boostChat", {
              chat_id: chat.id,
              slot_ids: [free!.slot_id],
            })
              .then(() => setTimeout(load, 400))
              .catch((e) => setError(explain(e)))
          }
        >
          Забустить
        </button>
      </div>
    </Sheet>
  )
}
