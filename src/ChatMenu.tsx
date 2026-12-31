import { useState } from "react"
import { Name, place } from "./Folders"
import {
  command,
  explain,
  type Dialog,
  type DialogAction,
  type Folder,
} from "./inbox"
import { Menu, type Item } from "./Menu"
import { Sheet, type Point } from "./Picker"

export type Ask = "clear" | "delete" | "leave" | "block" | "uncontact"
const hour = 3600
const pauses: [string, number][] = [
  ["На час", hour],
  ["На 8 часов", 8 * hour],
  ["На 2 дня", 48 * hour],
  ["Навсегда", 2147483647],
]

// The menu of a chat in the list.
export function ChatMenu({
  chat,
  at,
  folder,
  folders,
  open,
  profile,
  call,
  contact,
  gift,
  wall,
  report,
  close,
}: {
  chat: Dialog
  at: Point
  // The folder in whose list it was pressed, 0 in the main one.
  folder: number
  folders: Folder[]
  open: () => void
  profile: () => void
  call: (video: boolean) => void
  contact: () => void
  gift: () => void
  wall: () => void
  report: (text: string) => void
  close: () => void
}) {
  const [mode, setMode] = useState<"menu" | "mute" | "folders" | Ask>("menu")
  const act = (action: DialogAction) =>
    void command({ kind: "dialog", chat: chat.id, action }).catch((e) =>
      report(explain(e)),
    )
  const user = chat.kind === "user" && !chat.saved
  const person = user && chat.peer !== 777000
  if (mode === "mute")
    return (
      <Menu
        title="Без звука"
        at={at}
        close={close}
        items={pauses.map(([label, seconds]) => ({
          icon: "mute",
          label,
          run: () => act({ kind: "mute", seconds }),
        }))}
      />
    )
  if (mode === "folders")
    return (
      <Menu
        title="В папку"
        at={at}
        close={close}
        items={folders.map((f) => ({
          icon: f.chats.includes(chat.id) ? "check" : "folder",
          key: f.id,
          label: <Name of={f} />,
          on: f.chats.includes(chat.id),
          run: () =>
            void place(chat.id, f.id, !f.chats.includes(chat.id)).catch((e) =>
              report(explain(e)),
            ),
        }))}
      />
    )
  if (mode !== "menu")
    return <Confirm chat={chat} ask={mode} report={report} close={close} />
  const unread = chat.unread > 0 || chat.marked
  // These rows open the next step, so the menu itself must stay.
  const pinned = folder
    ? !!folders.find((f) => f.id === folder)?.pinned.includes(chat.id)
    : chat.pinned
  const step = (to: "mute" | "folders" | Ask) => ({
    stay: true,
    run: () => setMode(to),
  })
  const items: Item[] = [
    { icon: "chat", label: "Открыть", run: open },
    !chat.saved && {
      icon: "box",
      label: chat.archived ? "Вернуть из архива" : "В архив",
      run: () => act({ kind: "archive", on: !chat.archived }),
    },
    {
      icon: "pin",
      label: pinned ? "Открепить" : "Закрепить",
      run: () => act({ kind: "pin", on: !pinned, folder: folder || undefined }),
    },
    !chat.saved && {
      icon: chat.kind === "user" ? "user" : "info",
      label:
        chat.kind === "user"
          ? "Профиль"
          : chat.kind === "group"
            ? "О группе"
            : "О канале",
      run: profile,
    },
    !chat.saved &&
      (chat.muted
        ? {
            icon: "volume",
            label: "Включить звук",
            run: () => act({ kind: "mute", seconds: 0 }),
          }
        : { icon: "mute", label: "Без звука", ...step("mute") }),
    {
      icon: unread ? "checks" : "chat",
      label: unread ? "Прочитано¦отметить" : "Пометить непрочитанным",
      run: () => act({ kind: "read", on: unread }),
    },
    folders.length > 0 && {
      icon: "folder",
      label: "В папку",
      ...step("folders"),
    },
    person && "line",
    person && { icon: "phone", label: "Позвонить", run: () => call(false) },
    person && { icon: "video", label: "Видеозвонок", run: () => call(true) },
    person && {
      icon: chat.contact ? "edit" : "user",
      label: chat.contact ? "Изменить контакт" : "Добавить в контакты",
      run: contact,
    },
    person && { icon: "gift", label: "Отправить подарок", run: gift },
    user && { icon: "photo", label: "Обои чата", run: wall },
    "line",
    person && {
      icon: "block",
      label: chat.blocked ? "Разблокировать" : "Заблокировать",
      danger: !chat.blocked,
      ...step("block"),
    },
    chat.kind !== "channel" && {
      icon: "broom",
      label: "Очистить историю",
      ...step("clear"),
    },
    !chat.saved &&
      (chat.kind === "user"
        ? {
            icon: "trash",
            label: "Удалить чат",
            danger: true,
            ...step("delete"),
          }
        : {
            icon: "logout",
            label:
              chat.kind === "group" ? "Выйти из группы" : "Выйти из канала",
            danger: true,
            ...step("leave"),
          }),
  ]
  return <Menu title="Чат" at={at} items={items} close={close} />
}

export function Confirm({
  chat,
  ask,
  everywhere = false,
  report,
  close,
}: {
  chat: Pick<Dialog, "id" | "title" | "kind" | "peer" | "saved" | "blocked">
  ask: Ask
  // The history of an own channel can only be erased for everyone.
  everywhere?: boolean
  report: (text: string) => void
  close: () => void
}) {
  const [both, setBoth] = useState(false)
  const both_ =
    chat.kind === "user" && !chat.saved && (ask === "clear" || ask === "delete")
  const text = {
    clear: "Очистить историю",
    delete: "Удалить чат",
    leave: chat.kind === "group" ? "Выйти из группы" : "Выйти из канала",
    block: chat.blocked ? "Разблокировать" : "Заблокировать",
    uncontact: "Удалить из контактов",
  }[ask]
  return (
    <Sheet title={text + "?"} busy={false} close={close} kind="light">
      <p dir="auto">
        {ask === "block"
          ? chat.blocked
            ? `${chat.title} снова сможет писать и звонить.`
            : `${chat.title} не сможет писать и звонить вам.`
          : ask === "uncontact"
            ? `Имя, которое вы дали, пропадёт. Переписка с «${chat.title}» останется.`
            : ask === "leave"
              ? chat.title
              : everywhere
                ? `Все сообщения в «${chat.title}» пропадут у всех, вернуть их нельзя.`
                : `Сообщения с «${chat.title}» пропадут, вместе с сохранёнными на этом компьютере.`}
      </p>
      {both_ && (
        <label className="check">
          <input
            type="checkbox"
            checked={both}
            onChange={(e) => setBoth(e.target.checked)}
          />
          Удалить и у собеседника
        </label>
      )}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className={ask === "block" && chat.blocked ? "primary" : "danger"}
          onClick={() => {
            close()
            command(
              ask === "block"
                ? { kind: "block", user: chat.peer, on: !chat.blocked }
                : ask === "uncontact"
                  ? { kind: "uncontact", user: chat.peer }
                  : {
                      kind: "dialog",
                      chat: chat.id,
                      action:
                        ask === "leave"
                          ? { kind: "leave" }
                          : { kind: ask, revoke: both || everywhere },
                    },
            )
              // A small group stays in the list after its member has gone. There is nothing in
              // it any more, and a large one leaves the list by itself.
              .then(() =>
                ask === "leave" && chat.kind === "group"
                  ? command({
                      kind: "dialog",
                      chat: chat.id,
                      action: { kind: "delete", revoke: false },
                    }).catch(() => {})
                  : undefined,
              )
              .catch((e) => report(explain(e)))
          }}
        >
          {text}
        </button>
      </div>
    </Sheet>
  )
}
