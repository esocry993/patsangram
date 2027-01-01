import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { Icon } from "./icons"
import { command, explain, set, type Dialog, type Folder } from "./inbox"
import type { Entity } from "./format"
import { Menu } from "./Menu"
import { still } from "./motion"
import { get } from "./native"
import { Group, Switch } from "./Options"
import { usePerks } from "./perks"
import { Sheet, type Point } from "./Picker"
import { RichText } from "./RichText"
import { clean } from "./settings"
import { useSort } from "./sort"
import { plural } from "./when"

const list = (id: number) => ({ "@type": "chatListFolder", chat_folder_id: id })
// All chats have a place among the folders too, with the subscription it is not always the first.
export const ranged = (ids: number[], home = 0) =>
  ids.toSpliced(Math.min(home, ids.length), 0, 0)
// The same colours as those of the names.
export const paints = [
  "#e8636a",
  "#e08a3c",
  "#9d74e8",
  "#4fb04a",
  "#35adbd",
  "#4b97dd",
  "#dd6595",
]
export function Labels({ of }: { of: Folder[] }) {
  return (
    <span className="labels">
      {of.map((f) => (
        <small
          key={f.id}
          style={
            {
              "--paint": paints[f.color] ?? "var(--dim)",
            } as React.CSSProperties
          }
        >
          <Name of={f} />
        </small>
      ))}
    </span>
  )
}
export const Name = ({ of }: { of: Folder }) => <RichText value={of.name} />

// The folders over the list of chats. The line under the chosen one slides to the next.
export function Tabs({
  folders,
  at,
  go,
  edit,
  report,
}: {
  folders: Folder[]
  at: number
  go: (id: number) => void
  edit: (id: number) => void
  report: (text: string) => void
}) {
  const row = useRef<HTMLElement>(null)
  const line = useRef<HTMLElement>(null)
  const [menu, setMenu] = useState<{ id: number; at: Point }>()
  const { home } = usePerks()
  const all = useMemo(
    () =>
      ranged(
        folders.map((f) => f.id),
        home,
      ).map((id) => folders.find((f) => f.id === id) ?? { id: 0 as const }),
    [folders, home],
  )
  // What has only now come, after a search too, is at its place at once.
  const placed = useRef(false)
  useLayoutEffect(() => {
    const now = row.current?.querySelector<HTMLElement>("[aria-current]")
    if (!now || !line.current) return
    line.current.style.transition = placed.current ? "" : "none"
    line.current.style.width = now.offsetWidth - 20 + "px"
    line.current.style.translate = now.offsetLeft + 10 + "px"
    const box = row.current!
    box.scrollTo({
      left: now.offsetLeft - (box.clientWidth - now.offsetWidth) / 2,
      behavior: !placed.current || still() ? "instant" : "smooth",
    })
    placed.current = true
  }, [at, folders, home])
  const next = useRef(go)
  next.current = go
  useEffect(() => {
    // Ctrl with a number, as in Telegram.
    const keys = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || !/^Digit[1-9]$/.test(e.code)) return
      const to = all[Number(e.code.slice(5)) - 1]
      if (!to || document.querySelector("dialog[open]")) return
      e.preventDefault()
      next.current(to.id)
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [all])
  const picked = folders.find((f) => f.id === menu?.id)
  return (
    <nav
      className="folders"
      ref={row}
      aria-label="Папки"
      onWheel={(e) => {
        e.currentTarget.scrollLeft += e.deltaY || e.deltaX
      }}
    >
      {all.map((f) => (
        <button
          key={f.id}
          aria-current={at === f.id || undefined}
          onClick={() => go(f.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ id: f.id, at: { x: e.clientX, y: e.clientY } })
          }}
        >
          {"name" in f ? <Name of={f} /> : "Все"}
          {"name" in f && f.unread > 0 && (
            <em className={f.loud ? undefined : "quiet"}>
              {f.unread > 99 ? "99+" : f.unread}
            </em>
          )}
        </button>
      ))}
      <i ref={line} />
      {menu && (
        <Menu
          title="Папка"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "edit",
              label: picked ? "Изменить папку" : "Настроить папки",
              run: () => edit(menu.id),
            },
            {
              icon: "checks",
              label: "Прочитать все",
              run: () =>
                void set("readChatList", {
                  chat_list: picked
                    ? list(picked.id)
                    : { "@type": "chatListMain" },
                }).catch((e) => report(explain(e))),
            },
          ]}
        />
      )}
    </nav>
  )
}

type Draft = {
  name: { text: { text: string; entities: Entity[] } }
  included_chat_ids: number[]
  excluded_chat_ids: number[]
  pinned_chat_ids: number[]
  [flag: string]: unknown
}
const blank: Draft = {
  "@type": "chatFolder",
  name: { text: { text: "", entities: [] } },
  color_id: -1,
  is_shareable: false,
  pinned_chat_ids: [],
  included_chat_ids: [],
  excluded_chat_ids: [],
}
const takes = [
  ["include_contacts", "Контакты"],
  ["include_non_contacts", "Не из контактов"],
  ["include_groups", "Группы"],
  ["include_channels", "Каналы"],
  ["include_bots", "Боты"],
]
const leaves = [
  ["exclude_muted", "Без звука¦чаты"],
  ["exclude_read", "Прочитанные"],
  ["exclude_archived", "Из архива"],
]

export function Folders({
  folders,
  dialogs,
  first,
}: {
  folders: Folder[]
  dialogs: Dialog[]
  // The folder that is edited at once.
  first?: number
}) {
  const [open, setOpen] = useState<number | "new">()
  // A window opened together with the settings would come under them.
  useEffect(() => setOpen(first), [])
  const [offers, setOffers] = useState<
    { folder: Draft; description: string }[]
  >([])
  const [error, setError] = useState("")
  const { premium, home, labels } = usePerks()
  const ids = folders.map((f) => f.id)
  const sort = useSort(premium && ids.length ? ranged(ids, home) : ids, (ids) =>
    set("reorderChatFolders", {
      chat_folder_ids: ids.filter(Boolean),
      main_chat_list_position: Math.max(0, ids.indexOf(0)),
    }).catch((e) => {
      setError(explain(e))
      throw e
    }),
  )
  const load = () =>
    void get<{ chat_folders: typeof offers }>("getRecommendedChatFolders")
      .then((r) => setOffers(r.chat_folders))
      .catch(() => {})
  useEffect(load, [folders.length])
  return (
    <>
      <p className="note top">
        Папки общие для всех ваших устройств. Порядок меняется, если потянуть за
        полоски справа.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="part" ref={sort.list}>
        {sort.order.map((id) => {
          const f = folders.find((x) => x.id === id)
          if (!id)
            return (
              <div className="row folder-row" key={0} data-sort={0}>
                <button aria-disabled {...sort.keys(0)}>
                  <Icon name="chat" size={24} />
                  <span>Все чаты</span>
                </button>
                <i {...sort.grip(0)} title="Переместить">
                  <Icon name="menu" size={18} />
                </i>
              </div>
            )
          return (
            f && (
              <div className="row folder-row" key={id} data-sort={id}>
                <button onClick={() => setOpen(id)} {...sort.keys(id)}>
                  <Icon name="folder" size={24} />
                  <span>
                    <Name of={f} />
                  </span>
                  <em>{plural(f.chats.length, "чат", "чата", "чатов")}</em>
                </button>
                <i {...sort.grip(id)} title="Переместить">
                  <Icon name="menu" size={18} />
                </i>
              </div>
            )
          )
        })}
        <button className="row" onClick={() => setOpen("new")}>
          <Icon name="plus" size={24} />
          <span>Создать папку</span>
        </button>
      </div>
      {premium && ids.length > 0 && (
        <Group title="В списке чатов">
          <Switch
            label="Метки папок"
            note="Цветные названия папок под именем чата"
            on={labels}
            set={(on) =>
              void set("toggleChatFolderTags", { are_tags_enabled: on }).catch(
                (e) => setError(explain(e)),
              )
            }
          />
        </Group>
      )}
      {offers.length > 0 && (
        <Group title="Telegram предлагает">
          {offers.map(({ folder, description }) => (
            <button
              className="row plain"
              key={folder.name.text.text}
              onClick={() =>
                void set("createChatFolder", { folder: bare(folder) })
                  .then(load)
                  .catch((e) => setError(explain(e)))
              }
            >
              <span>
                {folder.name.text.text}
                <small>{description}</small>
              </span>
              <em className="link">Добавить</em>
            </button>
          ))}
        </Group>
      )}
      {open !== undefined && (open === "new" || open > 0) && (
        <FolderSheet
          key={open}
          id={open === "new" ? undefined : open}
          dialogs={dialogs}
          close={() => setOpen(undefined)}
        />
      )}
    </>
  )
}
// Without what TDLib adds to every answer.
function bare(folder: Draft) {
  const { "@extra": _, "@client_id": __, ...rest } = folder
  return rest
}

function FolderSheet({
  id,
  dialogs,
  close,
}: {
  id?: number
  dialogs: Dialog[]
  close: () => void
}) {
  const [draft, setDraft] = useState<Draft | undefined>(id ? undefined : blank)
  const [pick, setPick] = useState<"included_chat_ids" | "excluded_chat_ids">()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [sure, setSure] = useState(false)
  const { premium } = usePerks()
  useEffect(() => {
    if (id)
      get<Draft>("getChatFolder", { chat_folder_id: id })
        .then(setDraft)
        .catch((e) => setError(explain(e)))
  }, [id])
  const put = (more: Partial<Draft>) =>
    setDraft((old) => old && { ...old, ...more })
  const run = (name: string, args: object) => {
    setBusy(true)
    setError("")
    set(name, args)
      .then(close)
      .catch((e) => {
        setBusy(false)
        setError(explain(e))
      })
  }
  const text = draft?.name.text.text ?? ""
  const inside = draft
    ? [...draft.pinned_chat_ids, ...draft.included_chat_ids]
    : []
  const some = !!draft && (inside.length > 0 || takes.some(([k]) => draft[k]))
  const names = (ids: number[]) =>
    ids.length ? plural(ids.length, "чат", "чата", "чатов") : "Нет"
  return (
    <Sheet
      title={id ? "Папка" : "Новая папка"}
      busy={busy}
      close={close}
      kind="card folder-sheet"
    >
      {!draft && !error && <p>Загрузка…</p>}
      {draft && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const folder = bare(draft)
            run(
              id ? "editChatFolder" : "createChatFolder",
              id ? { chat_folder_id: id, folder } : { folder },
            )
          }}
        >
          <input
            autoFocus={!id}
            maxLength={12}
            placeholder="Название, до 12 букв"
            aria-label="Название папки"
            value={text}
            onChange={(e) =>
              put({
                name: {
                  ...draft.name,
                  // Premium emoji keep their places only while the text is the same.
                  text: {
                    ...draft.name.text,
                    text: e.target.value,
                    entities: [],
                  },
                },
              })
            }
          />
          {premium && (
            <Group title="Цвет метки">
              <div className="paints" role="radiogroup" aria-label="Цвет метки">
                {[-1, ...paints.keys()].map((n) => (
                  <button
                    type="button"
                    role="radio"
                    key={n}
                    aria-checked={(draft.color_id ?? -1) === n}
                    aria-label={n < 0 ? "Без цвета" : "Цвет " + (n + 1)}
                    style={n < 0 ? undefined : { background: paints[n] }}
                    onClick={() => put({ color_id: n })}
                  >
                    {n < 0 && <Icon name="close" size={14} />}
                  </button>
                ))}
              </div>
            </Group>
          )}
          <Group title="Что в папке">
            <button
              type="button"
              className="row plain"
              onClick={() => setPick("included_chat_ids")}
            >
              <span>Чаты</span>
              <em>{names(inside)}</em>
              <Icon name="right" size={17} />
            </button>
            {takes.map(([key, label]) => (
              <Switch
                key={key}
                label={label}
                on={!!draft[key]}
                set={(on) => put({ [key]: on })}
              />
            ))}
          </Group>
          <Group title="Кроме">
            <button
              type="button"
              className="row plain"
              onClick={() => setPick("excluded_chat_ids")}
            >
              <span>Чаты</span>
              <em>{names(draft.excluded_chat_ids)}</em>
              <Icon name="right" size={17} />
            </button>
            {leaves.map(([key, label]) => (
              <Switch
                key={key}
                label={label}
                on={!!draft[key]}
                set={(on) => put({ [key]: on })}
              />
            ))}
          </Group>
          {error && <p role="alert">{error}</p>}
          <div className="buttons">
            {id && (
              <button
                type="button"
                className="danger first"
                onClick={() =>
                  sure
                    ? run("deleteChatFolder", {
                        chat_folder_id: id,
                        leave_chat_ids: [],
                      })
                    : setSure(true)
                }
              >
                {sure ? "Точно удалить?" : "Удалить папку"}
              </button>
            )}
            <button type="button" onClick={close}>
              Отмена
            </button>
            <button className="primary" disabled={!text.trim() || !some}>
              {id ? "Сохранить" : "Создать"}
            </button>
          </div>
        </form>
      )}
      {error && !draft && <p role="alert">{error}</p>}
      {draft && pick && (
        <ChatPick
          title={pick === "included_chat_ids" ? "Чаты в папке" : "Кроме чатов"}
          dialogs={dialogs}
          chosen={pick === "included_chat_ids" ? inside : draft[pick]}
          close={() => setPick(undefined)}
          done={(ids) => {
            if (pick === "excluded_chat_ids") put({ excluded_chat_ids: ids })
            else
              put({
                pinned_chat_ids: draft.pinned_chat_ids.filter((i) =>
                  ids.includes(i),
                ),
                included_chat_ids: ids.filter(
                  (i) => !draft.pinned_chat_ids.includes(i),
                ),
              })
            setPick(undefined)
          }}
        />
      )}
    </Sheet>
  )
}

// Several chats of the list at once.
export function ChatPick({
  title,
  dialogs,
  chosen,
  action = "Готово",
  close,
  done,
}: {
  title: string
  dialogs: Dialog[]
  chosen: number[]
  action?: string
  close: () => void
  done: (ids: number[]) => void
}) {
  const [ids, setIds] = useState(chosen)
  const [query, setQuery] = useState("")
  // The chosen ones stand first, but do not run away from under the mouse.
  const rows = useMemo(
    () =>
      dialogs.toSorted(
        (a, b) => Number(chosen.includes(b.id)) - Number(chosen.includes(a.id)),
      ),
    [dialogs],
  )
  const text = query.trim().toLowerCase()
  return (
    <Sheet title={title} busy={false} close={close} kind="chat-pick">
      <input
        type="search"
        placeholder="Поиск"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="people">
        {rows
          .filter((d) => d.title.toLowerCase().includes(text))
          .slice(0, 300)
          .map((d) => (
            <label key={d.id}>
              <Avatar chat={d} />
              <span dir="auto" className="with-badge">
                <span>{clean(d.title) || "Без имени"}</span>
                <Badge who={d} still />
              </span>
              <input
                type="checkbox"
                checked={ids.includes(d.id)}
                onChange={(e) =>
                  setIds(
                    e.target.checked
                      ? [...ids, d.id]
                      : ids.filter((i) => i !== d.id),
                  )
                }
              />
            </label>
          ))}
      </div>
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button className="primary" onClick={() => done(ids)}>
          {action}
          {ids.length > 0 && " · " + ids.length}
        </button>
      </div>
    </Sheet>
  )
}

// Puts one chat into a folder or takes it out.
export async function place(chat: number, folder: number, on: boolean) {
  if (on)
    return set("addChatToList", { chat_id: chat, chat_list: list(folder) })
  const old = await get<Draft>("getChatFolder", { chat_folder_id: folder })
  const without = (ids: number[]) => ids.filter((i) => i !== chat)
  return set("editChatFolder", {
    chat_folder_id: folder,
    folder: {
      ...bare(old),
      pinned_chat_ids: without(old.pinned_chat_ids),
      included_chat_ids: without(old.included_chat_ids),
      excluded_chat_ids: [...without(old.excluded_chat_ids), chat],
    },
  })
}
export const more = (id: number) =>
  void command({ kind: "folder", id }).catch(() => {})
