import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Crewman, Kick, sender, useFresh, type Rank } from "./Crew"
import { Icon } from "./icons"
import { explain, set } from "./inbox"
import { Menu } from "./Menu"
import { get, quietly } from "./native"
import { PeoplePick } from "./NewChat"
import { Group, Switch } from "./Options"
import { Sheet, type Point } from "./Picker"
import type { Tools } from "./Channel"
import { clean } from "./settings"
import { full, moment, plural, status, type Presence } from "./when"

type Flags = Record<string, boolean>
type Member = Rank & {
  id: number
  title: string
  avatar: number
  emoji: string
  premium: boolean
  username: string
  status: Presence
  role: "owner" | "admin" | "member" | "restricted" | "banned"
  tag: string
  by: string
  editable: boolean | null
  rights: Flags | null
  permissions: Flags | null
  until: number
}
type List = "Recent" | "Administrators" | "Restricted" | "Banned"
type Props = {
  chat: { id: number; kind: string; title: string }
  may: Tools
  report: (text: string) => void
}

// Everybody who is here: search, rights, removing.
export function Members({
  chat,
  may,
  report,
  person,
}: Props & { person?: (id: number) => void }) {
  const channel = chat.kind === "channel"
  const big = !!may.group
  const [list, setList] = useState<List>("Recent")
  const [query, setQuery] = useState("")
  const [rows, setRows] = useState<Member[]>()
  const [total, setTotal] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [menu, setMenu] = useState<{ who: Member; at: Point }>()
  const [edit, setEdit] = useState<{
    who: Member
    as: "admin" | "restricted"
  }>()
  const [add, setAdd] = useState(false)
  const [out, setOut] = useState<Member>()
  const serial = useRef(0)
  function load(offset = 0) {
    const now = ++serial.current
    setState("loading")
    quietly<{ total: number; rows: Member[] }>({
      kind: "members",
      chat: chat.id,
      list,
      query: query.trim(),
      offset,
    })
      .then((r) => {
        if (now !== serial.current) return
        setRows((old) => {
          if (!offset || !old) return r.rows
          const known = new Set(old.map((m) => m.id))
          return old.concat(r.rows.filter((m) => !known.has(m.id)))
        })
        // An empty page is the end, whatever the counter says.
        setTotal(r.rows.length ? r.total : 0)
        setState("ready")
      })
      .catch(() => now === serial.current && setState("failed"))
  }
  useEffect(() => {
    const timer = setTimeout(load, query ? 250 : 0)
    return () => clearTimeout(timer)
  }, [list, query])
  // A long list that is read far below its beginning stays as it is.
  useFresh(load, state === "ready" && !!rows && rows.length <= 100)
  const change = (what: Promise<unknown>, done?: string) =>
    void what
      .then(() => {
        if (done) report(done)
        setTimeout(load, 500)
      })
      .catch((e) => {
        report(explain(e))
        setTimeout(load, 500)
      })
  // A small group takes people one by one. Who does not want it does not stop the others.
  async function bring(ids: number[], past: boolean) {
    if (big || channel)
      return set("addChatMembers", { chat_id: chat.id, user_ids: ids })
    let wrong: unknown
    for (const id of ids)
      await set("addChatMember", {
        chat_id: chat.id,
        user_id: id,
        forward_limit: past ? 100 : 0,
      }).catch((e) => (wrong = e))
    if (wrong) throw wrong
  }
  const state_ = (who: Member, to: object) =>
    set("setChatMemberStatus", {
      chat_id: chat.id,
      member_id: sender(who.id),
      status: to,
    })
  const line = (m: Member) =>
    m.role === "banned"
      ? m.until
        ? "До " + full(m.until)
        : "Навсегда"
      : m.role === "restricted"
        ? "Ограничения " + (m.until ? "до " + full(m.until) : "навсегда")
        : m.role === "admin" && m.by && list === "Administrators"
          ? "Назначил: " + m.by
          : m.id < 0
            ? "Канал"
            : status(m.status)
  return (
    <div className="members">
      {(big || may.restrict) && (
        <div className="look-tabs">
          {(
            [
              ["Recent", channel ? "Подписчики" : "Участники"],
              ["Administrators", "Админы"],
              ...(may.restrict && big
                ? [
                    ...(channel ? [] : [["Restricted", "Ограничены"]]),
                    ["Banned", "Чёрный список"],
                  ]
                : []),
            ] as [List, string][]
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={list === key}
              onClick={() => {
                // Nothing asks for the same list again, it would stay empty.
                if (key === list) return
                setRows(undefined)
                setList(key)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <input
        type="search"
        placeholder="Поиск"
        aria-label="Поиск участника"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <div
        className="people"
        onScroll={(e) => {
          const b = e.currentTarget
          if (
            state === "ready" &&
            rows &&
            rows.length < total &&
            b.scrollHeight - b.scrollTop - b.clientHeight < 300
          )
            load(rows.length)
        }}
      >
        {may.invite && list === "Recent" && !query && (
          <button type="button" onClick={() => setAdd(true)}>
            <span className="round-plus">
              <Icon name="plus" size={26} />
            </span>
            <span>
              {channel ? "Добавить подписчиков" : "Добавить участников"}
            </span>
          </button>
        )}
        {rows?.map((m) => (
          <Crewman
            key={m.id}
            who={m}
            press={(e) =>
              setMenu({ who: m, at: { x: e.clientX, y: e.clientY } })
            }
            kick={() => setOut(m)}
          >
            <Avatar chat={m} online={m.status?.kind === "online"} />
            <span>
              <span className="with-badge">
                <span dir="auto">{clean(m.title) || "Без имени"}</span>
                <Badge who={m} still size={16} />
              </span>
              <small>{line(m)}</small>
            </span>
          </Crewman>
        ))}
        {state === "loading" && !rows && <small>Загрузка…</small>}
        {state === "failed" && (
          <small>
            {channel && !may.info
              ? "Список видят только администраторы."
              : "Telegram не показал список."}
          </small>
        )}
        {state === "ready" && !rows?.length && <small>Здесь никого нет</small>}
      </div>
      {menu && (
        <Menu
          title="Участник"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            !!person && {
              icon: "user",
              label: "Профиль",
              run: () => person(menu.who.id),
            },
            may.promote &&
              menu.who.id > 0 &&
              ["member", "admin"].includes(menu.who.role) &&
              menu.who.editable !== false && {
                icon: "star",
                label:
                  menu.who.role === "admin"
                    ? "Права администратора…"
                    : "Сделать администратором…",
                run: () => setEdit({ who: menu.who, as: "admin" }),
              },
            may.restrict &&
              big &&
              !channel &&
              ["member", "restricted"].includes(menu.who.role) && {
                icon: "lock",
                label: "Ограничить…",
                run: () => setEdit({ who: menu.who, as: "restricted" }),
              },
            may.restrict &&
              menu.who.role === "banned" && {
                icon: "undo",
                label: "Убрать из чёрного списка",
                run: () =>
                  change(state_(menu.who, { "@type": "chatMemberStatusLeft" })),
              },
            may.restrict &&
              ["member", "restricted"].includes(menu.who.role) && {
                icon: "logout",
                label: "Удалить из " + (channel ? "канала" : "группы"),
                danger: true,
                run: () =>
                  change(
                    state_(menu.who, { "@type": "chatMemberStatusLeft" }),
                    "Больше не участник: " + menu.who.title,
                  ),
              },
            may.restrict &&
              big &&
              ["member", "restricted"].includes(menu.who.role) && {
                icon: "block",
                label: "В чёрный список",
                danger: true,
                run: () =>
                  change(
                    set("banChatMember", {
                      chat_id: chat.id,
                      member_id: sender(menu.who.id),
                      banned_until_date: 0,
                      revoke_messages: false,
                    }),
                    "В чёрном списке: " + menu.who.title,
                  ),
              },
          ]}
        />
      )}
      {out && (
        <Kick
          chat={chat}
          who={out}
          done={() => {
            setRows((old) => old?.filter((m) => m.id !== out.id))
            report("Больше не участник: " + out.title)
            setTimeout(load, 700)
          }}
          report={report}
          close={() => setOut(undefined)}
        />
      )}
      {edit?.as === "admin" && (
        <Admin
          who={edit.who}
          channel={channel}
          close={() => setEdit(undefined)}
          save={async (rights, tag) => {
            await state_(
              edit.who,
              rights
                ? {
                    "@type": "chatMemberStatusAdministrator",
                    can_be_edited: true,
                    rights: { "@type": "chatAdministratorRights", ...rights },
                  }
                : { "@type": "chatMemberStatusMember", member_until_date: 0 },
            )
            if (rights && !channel && tag !== edit.who.tag)
              await set("setChatMemberTag", {
                chat_id: chat.id,
                user_id: edit.who.id,
                tag,
              })
            setTimeout(load, 500)
          }}
        />
      )}
      {edit?.as === "restricted" && (
        <Restrict
          who={edit.who}
          start={edit.who.permissions ?? may.permissions ?? {}}
          close={() => setEdit(undefined)}
          save={async (permissions, until) => {
            await state_(
              edit.who,
              permissions
                ? {
                    "@type": "chatMemberStatusRestricted",
                    is_member: true,
                    restricted_until_date: until,
                    permissions: { "@type": "chatPermissions", ...permissions },
                  }
                : { "@type": "chatMemberStatusMember", member_until_date: 0 },
            )
            setTimeout(load, 500)
          }}
        />
      )}
      {add && (
        <PeoplePick
          title={channel ? "Добавить подписчиков" : "Добавить участников"}
          without={rows?.map((m) => m.id)}
          action={(n) => "Добавить" + (n ? " · " + n : "")}
          past={!big && !channel}
          close={() => setAdd(false)}
          done={(ids, past) => {
            setAdd(false)
            if (ids.length) change(bring(ids, past))
          }}
        />
      )}
    </div>
  )
}

const group: [string, string][] = [
  ["can_change_info", "Менять название и фото"],
  ["can_delete_messages", "Удалять чужие сообщения"],
  ["can_restrict_members", "Блокировать участников"],
  ["can_invite_users", "Приглашать по ссылке"],
  ["can_pin_messages", "Закреплять сообщения"],
  ["can_manage_video_chats", "Вести видеочаты"],
  ["can_promote_members", "Назначать администраторов"],
  ["is_anonymous", "Писать от имени группы"],
]
const channels: [string, string][] = [
  ["can_change_info", "Менять название и фото"],
  ["can_post_messages", "Публиковать посты"],
  ["can_edit_messages", "Менять чужие посты"],
  ["can_delete_messages", "Удалять чужие посты"],
  ["can_post_stories", "Публиковать истории"],
  ["can_edit_stories", "Менять чужие истории"],
  ["can_delete_stories", "Удалять чужие истории"],
  ["can_invite_users", "Приглашать подписчиков"],
  ["can_promote_members", "Назначать администраторов"],
]
function Admin({
  who,
  channel,
  save,
  close,
}: {
  who: Member
  channel: boolean
  save: (rights: Flags | undefined, tag: string) => Promise<void>
  close: () => void
}) {
  const names = channel ? channels : group
  const [rights, setRights] = useState<Flags>(() =>
    who.rights
      ? { ...who.rights }
      : {
          can_manage_chat: true,
          // The usual set: everything but naming others and hiding.
          ...Object.fromEntries(
            names.map(([k]) => [
              k,
              !["can_promote_members", "is_anonymous"].includes(k),
            ]),
          ),
        },
  )
  const [tag, setTag] = useState(who.tag)
  const { busy, error, run } = useSaving(close)
  return (
    <Sheet
      title="Администратор"
      busy={busy}
      close={close}
      kind="card folder-sheet"
    >
      <Who who={who} />
      <div className="part">
        {names.map(([key, label]) => (
          <Switch
            key={key}
            label={label}
            on={!!rights[key]}
            set={(on) => setRights({ ...rights, [key]: on })}
          />
        ))}
      </div>
      {!channel && (
        <input
          maxLength={16}
          placeholder="Подпись у имени: админ"
          aria-label="Подпись у имени"
          value={tag}
          onChange={(e) => setTag(e.target.value)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        {who.role === "admin" && (
          <button
            type="button"
            className="danger first"
            onClick={() => run(save(undefined, ""))}
          >
            Забрать права
          </button>
        )}
        <button type="button" onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          className="primary"
          onClick={() =>
            run(save({ ...rights, can_manage_chat: true }, tag.trim()))
          }
        >
          Сохранить
        </button>
      </div>
    </Sheet>
  )
}
const Who = ({ who }: { who: Member }) => (
  <div className="person-line">
    <Avatar chat={who} />
    <span className="with-badge">
      <b dir="auto">{clean(who.title)}</b>
      <Badge who={who} still size={17} />
    </span>
  </div>
)
function useSaving(close: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return {
    busy,
    error,
    run: (what: Promise<unknown>) => {
      setBusy(true)
      setError("")
      what.then(close).catch((e) => {
        setBusy(false)
        setError(explain(e))
      })
    },
  }
}

// One switch may stand for several flags of Telegram.
const allowed: [string[], string][] = [
  [["can_send_basic_messages"], "Писать сообщения"],
  [["can_send_photos"], "Отправлять фото"],
  [["can_send_videos", "can_send_video_notes"], "Отправлять видео и кружки"],
  [["can_send_voice_notes"], "Отправлять голосовые"],
  [["can_send_audios"], "Отправлять музыку"],
  [["can_send_documents"], "Отправлять файлы"],
  [["can_send_other_messages"], "Стикеры и GIF"],
  [["can_send_polls"], "Создавать опросы"],
  [["can_add_link_previews"], "Предпросмотр ссылок"],
  [["can_react_to_messages"], "Ставить реакции"],
  [["can_invite_users"], "Добавлять участников"],
  [["can_pin_messages"], "Закреплять сообщения"],
  [["can_change_info"], "Менять название и фото"],
]
function Flags({
  value,
  set: put,
}: {
  value: Flags
  set: (next: Flags) => void
}) {
  return (
    <>
      {allowed.map(([keys, label]) => (
        <Switch
          key={label}
          label={label}
          on={keys.every((k) => value[k])}
          set={(on) =>
            put({ ...value, ...Object.fromEntries(keys.map((k) => [k, on])) })
          }
        />
      ))}
    </>
  )
}
const terms: [string, number][] = [
  ["Навсегда", 0],
  ["На час", 3600],
  ["На день", 86400],
  ["На неделю", 7 * 86400],
  ["На месяц", 30 * 86400],
]
function Restrict({
  who,
  start,
  save,
  close,
}: {
  who: Member
  start: Flags
  save: (permissions: Flags | undefined, until: number) => Promise<void>
  close: () => void
}) {
  const [flags, setFlags] = useState<Flags>(start)
  const [term, setTerm] = useState(0)
  const { busy, error, run } = useSaving(close)
  return (
    <Sheet
      title="Что можно участнику"
      busy={busy}
      close={close}
      kind="card folder-sheet"
    >
      <Who who={who} />
      <div className="part">
        <Flags value={flags} set={setFlags} />
      </div>
      <label className="option">
        <span>Срок</span>
        <select value={term} onChange={(e) => setTerm(Number(e.target.value))}>
          {terms.map(([label, n]) => (
            <option key={n} value={n}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        {who.role === "restricted" && (
          <button
            type="button"
            className="first"
            onClick={() => run(save(undefined, 0))}
          >
            Снять всё
          </button>
        )}
        <button type="button" onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          className="primary"
          onClick={() =>
            run(save(flags, term && Math.floor(Date.now() / 1000) + term))
          }
        >
          Сохранить
        </button>
      </div>
    </Sheet>
  )
}

const delays: [string, number][] = [
  ["Выключен", 0],
  ["10 секунд", 10],
  ["30 секунд", 30],
  ["1 минута", 60],
  ["5 минут", 300],
  ["15 минут", 900],
  ["1 час", 3600],
]
// What everybody in a group may do. Every change is saved at once.
export function Permissions({ chat, may, report }: Props) {
  const [flags, setFlags] = useState<Flags>(may.permissions ?? {})
  const [slow, setSlow] = useState(may.slow)
  const [old, setOld] = useState(may.old)
  const save = (what: Promise<unknown>, back: () => void) =>
    void what.catch((e) => {
      back()
      report(explain(e))
    })
  return (
    <>
      <Group title="Все участники могут">
        <Flags
          value={flags}
          set={(next) => {
            const before = flags
            setFlags(next)
            save(
              set("setChatPermissions", {
                chat_id: chat.id,
                permissions: { "@type": "chatPermissions", ...next },
              }),
              () => setFlags(before),
            )
          }}
        />
      </Group>
      {!!may.group && (
        <Group title="Порядок">
          <label className="option">
            <span>
              Медленный режим
              <small>Сколько ждать до следующего сообщения</small>
            </span>
            <select
              value={slow}
              onChange={(e) => {
                const next = Number(e.target.value)
                const before = slow
                setSlow(next)
                save(
                  set("setChatSlowModeDelay", {
                    chat_id: chat.id,
                    slow_mode_delay: next,
                  }),
                  () => setSlow(before),
                )
              }}
            >
              {delays.map(([label, n]) => (
                <option key={n} value={n}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Switch
            label="История для новых участников"
            note="Видно, что писали раньше"
            on={old}
            set={(on) => {
              setOld(on)
              save(
                set("toggleSupergroupIsAllHistoryAvailable", {
                  supergroup_id: may.group,
                  is_all_history_available: on,
                }),
                () => setOld(!on),
              )
            }}
          />
        </Group>
      )}
    </>
  )
}

type Invite = {
  invite_link: string
  name: string
  expiration_date: number
  member_limit: number
  member_count: number
  pending_join_request_count: number
  creates_join_request: boolean
  is_primary: boolean
}
// The links by which people come in, and those who ask to be let in.
export function Invites({ chat, may, report }: Props) {
  const [links, setLinks] = useState<Invite[]>()
  const [asking, setAsking] = useState<
    { id: number; bio: string; date: number }[]
  >([])
  const [people, setPeople] = useState<Record<number, Member>>({})
  const [make, setMake] = useState(false)
  const [failed, setFailed] = useState(false)
  const load = () => {
    void get<{ invite_links: Invite[] }>("getChatInviteLinks", {
      chat_id: chat.id,
      creator_user_id: may.me,
      is_revoked: false,
      offset_date: 0,
      offset_invite_link: "",
      limit: 100,
    })
      .then((r) => setLinks(r.invite_links))
      .catch(() => setFailed(true))
    void get<{ requests: { user_id: number; bio: string; date: number }[] }>(
      "getChatJoinRequests",
      { chat_id: chat.id, invite_link: "", query: "", limit: 100 },
    )
      .then(async (r) => {
        const ids = r.requests.map((x) => x.user_id)
        const names = ids.length
          ? await quietly<Member[]>({ kind: "names", ids })
          : []
        setPeople(Object.fromEntries(names.map((n) => [n.id, n])))
        setAsking(r.requests.map((x) => ({ ...x, id: x.user_id })))
      })
      .catch(() => {})
  }
  useEffect(load, [])
  const copy = (l: Invite) =>
    void navigator.clipboard
      .writeText(l.invite_link)
      .then(() => report("Ссылка скопирована."))
  const act = (what: Promise<unknown>) =>
    void what.then(() => setTimeout(load, 400)).catch((e) => report(explain(e)))
  const note = (l: Invite) =>
    [
      l.is_primary && "основная",
      l.member_count > 0 && plural(l.member_count, "вошёл", "вошли", "вошли"),
      l.member_limit > 0 && "до " + l.member_limit,
      l.expiration_date > 0 && "до " + moment(l.expiration_date),
      l.creates_join_request && "по заявке",
    ]
      .filter(Boolean)
      .join(", ")
  return (
    <>
      {asking.length > 0 && (
        <Group title="Просятся войти">
          {asking.map((a) => (
            <div className="reply-line" key={a.id}>
              <span className="asking">
                <Avatar
                  chat={people[a.id] ?? { id: a.id, title: "?", avatar: 0 }}
                />
                <span>
                  <b dir="auto">{clean(people[a.id]?.title ?? "")}</b>
                  <small dir="auto">{a.bio || moment(a.date)}</small>
                </span>
              </span>
              {[true, false].map((approve) => (
                <button
                  type="button"
                  className={approve ? "primary" : "flat"}
                  key={String(approve)}
                  title={approve ? undefined : "Отклонить"}
                  aria-label={approve ? "Принять" : "Отклонить"}
                  onClick={() => {
                    setAsking(asking.filter((x) => x.id !== a.id))
                    act(
                      set("processChatJoinRequest", {
                        chat_id: chat.id,
                        user_id: a.id,
                        approve,
                      }),
                    )
                  }}
                >
                  {approve ? "Принять" : <Icon name="close" size={20} />}
                </button>
              ))}
            </div>
          ))}
        </Group>
      )}
      <Group title="Ссылки-приглашения">
        {links?.map((l) => (
          <div className="reply-line" key={l.invite_link}>
            <button type="button" title="Скопировать" onClick={() => copy(l)}>
              <b>{l.name || l.invite_link.replace("https://", "")}</b>
              <small>{note(l) || "ещё никто не вошёл"}</small>
            </button>
            <button
              type="button"
              className="flat"
              title={l.is_primary ? "Заменить новой" : "Отозвать"}
              aria-label={l.is_primary ? "Заменить новой" : "Отозвать"}
              onClick={() =>
                act(
                  l.is_primary
                    ? set("replacePrimaryChatInviteLink", { chat_id: chat.id })
                    : set("revokeChatInviteLink", {
                        chat_id: chat.id,
                        invite_link: l.invite_link,
                      }),
                )
              }
            >
              <Icon name={l.is_primary ? "undo" : "trash"} size={20} />
            </button>
          </div>
        ))}
        {!links && (
          <small className="note">
            {failed ? "Telegram не показал ссылки." : "Загрузка…"}
          </small>
        )}
        <button type="button" className="row" onClick={() => setMake(true)}>
          <Icon name="plus" size={24} />
          <span>Новая ссылка</span>
        </button>
      </Group>
      {make && (
        <NewLink
          close={() => setMake(false)}
          save={async (args) => {
            await set("createChatInviteLink", { chat_id: chat.id, ...args })
            setTimeout(load, 400)
          }}
        />
      )}
    </>
  )
}
function NewLink({
  save,
  close,
}: {
  save: (args: object) => Promise<void>
  close: () => void
}) {
  const [name, setName] = useState("")
  const [term, setTerm] = useState(0)
  const [limit, setLimit] = useState(0)
  const [ask, setAsk] = useState(false)
  const { busy, error, run } = useSaving(close)
  return (
    <Sheet
      title="Новая ссылка"
      busy={busy}
      close={close}
      kind="card folder-sheet"
    >
      <input
        autoFocus
        maxLength={32}
        placeholder="Название, видят только админы"
        aria-label="Название ссылки"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="part">
        <label className="option">
          <span>Срок</span>
          <select
            value={term}
            onChange={(e) => setTerm(Number(e.target.value))}
          >
            {terms.map(([label, n]) => (
              <option key={n} value={n}>
                {n ? label : "Без срока"}
              </option>
            ))}
          </select>
        </label>
        <label className="option">
          <span>Сколько человек</span>
          <select
            value={limit}
            disabled={ask}
            onChange={(e) => setLimit(Number(e.target.value))}
          >
            {[0, 1, 10, 100, 1000].map((n) => (
              <option key={n} value={n}>
                {n || "Без ограничений"}
              </option>
            ))}
          </select>
        </label>
        <Switch
          label="Вход по заявке"
          note="Каждого пускает администратор"
          on={ask}
          set={setAsk}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button type="button" onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          className="primary"
          onClick={() =>
            run(
              save({
                name: name.trim(),
                expiration_date: term && Math.floor(Date.now() / 1000) + term,
                // Telegram does not count those who are let in one by one.
                member_limit: ask ? 0 : limit,
                creates_join_request: ask,
              }),
            )
          }
        >
          Создать
        </button>
      </div>
    </Sheet>
  )
}

type Event = {
  id: string
  date: number
  who: string
  from: number
  what: string
  text: string
}
// What the administrators and the members did in the last two days.
export function Events({ chat }: { chat: { id: number } }) {
  const [rows, setRows] = useState<Event[]>()
  const [end, setEnd] = useState(false)
  const [failed, setFailed] = useState(false)
  const load = (from = "0") =>
    void quietly<Event[]>({ kind: "events", chat: chat.id, from })
      .then((more) => {
        setRows((old = []) => old.concat(more))
        setEnd(more.length < 20)
      })
      .catch(() => setFailed(true))
  useEffect(load, [])
  return (
    <div className="part events">
      {rows?.map((e) => (
        <article key={e.id}>
          <small>
            <b dir="auto">{clean(e.who)}</b> · {moment(e.date)}
          </small>
          <span>{e.what}</span>
          {e.text && <p dir="auto">{e.text}</p>}
        </article>
      ))}
      {failed && <small className="note">Telegram не показал действия.</small>}
      {!rows && !failed && <small className="note">Загрузка…</small>}
      {rows && !rows.length && (
        <small className="note">За последние двое суток ничего не было</small>
      )}
      {rows && rows.length > 0 && !end && (
        <button
          type="button"
          className="row"
          onClick={() => load(rows.at(-1)!.id)}
        >
          Показать ещё
        </button>
      )}
    </div>
  )
}
