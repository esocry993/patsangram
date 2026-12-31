import { useEffect, useState } from "react"
import {
  Boost,
  Manage,
  StoryArchive,
  StoryMaker,
  tools,
  type Tools,
} from "./Channel"
import { Confirm, type Ask } from "./ChatMenu"
import { Export } from "./Export"
import { command, explain, set, type Dialog } from "./inbox"
import { Members } from "./Members"
import { Menu, type Item } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { PollMaker } from "./Polls"
import { TodoMaker } from "./Todo"
import { usePerks } from "./perks"
import { ChannelStats } from "./Stats"

type Mode =
  | "menu"
  | "manage"
  | "members"
  | "timer"
  | "stats"
  | "story"
  | "stories"
  | "boost"
  | "poll"
  | "export"
  | "todo"
  | "guard"
  | Ask
const FOREVER = 2147483647
// Everything about the open chat, behind the dots at its head.
export function HeadMenu({
  chat,
  at,
  info,
  call,
  contact,
  gift,
  wall,
  kept,
  profile,
  report,
  close,
}: {
  chat: Dialog
  at: Point
  info: () => void
  call: () => void
  contact: () => void
  gift: () => void
  wall: () => void
  // Deleted messages of this chat.
  kept: () => void
  // The profile of a member.
  profile: (id: number) => void
  report: (text: string) => void
  close: () => void
}) {
  const [mode, setMode] = useState<Mode>("menu")
  // Show the stable first rows immediately. No action requiring rights
  // appears until they have arrived for this chat.
  const [rights, setRights] = useState<Partial<Tools>>()
  useEffect(() => {
    let live = true
    tools(chat.id)
      .then((t) => live && setRights(t))
      .catch(() => live && setRights({}))
    return () => {
      live = false
    }
  }, [chat.id])
  const may = rights ?? {}
  const { premium } = usePerks()
  const props = { chat, report, close }
  switch (mode) {
    case "manage":
      return <Manage {...props} person={profile} />
    case "members":
      return (
        <Sheet title="Участники" busy={false} close={close} kind="light manage">
          <Members
            chat={chat}
            may={may as Tools}
            report={report}
            person={profile}
          />
        </Sheet>
      )
    case "timer":
      return <Timer now={may.ttl ?? 0} at={at} {...props} />
    case "stats":
      return <ChannelStats {...props} />
    case "story":
      return <StoryMaker {...props} />
    case "stories":
      return <StoryArchive {...props} />
    case "boost":
      return <Boost {...props} />
    case "poll":
      return <PollMaker chat={chat} close={close} />
    case "todo":
      return <TodoMaker chat={chat.id} close={close} />
    case "guard":
      return <Guard {...props} />
    case "export":
      return <Export chat={chat} close={close} />
    case "menu":
      break
    default:
      return (
        <Confirm
          chat={chat}
          ask={mode}
          everywhere={chat.kind !== "user" && may.revoke}
          report={report}
          close={close}
        />
      )
  }
  const user = chat.kind === "user" && !chat.saved
  const person = user && chat.peer !== 777000
  const channel = chat.kind === "channel"
  const step = (to: Mode) => ({ stay: true, run: () => setMode(to) })
  const visit = (id: number) =>
    void command({ kind: "visit", chat: id }).catch(() =>
      report("Этот чат сейчас недоступен."),
    )
  const items: Item[] = [
    !chat.saved && {
      icon: chat.muted ? "volume" : "mute",
      label: chat.muted ? "Включить звук" : "Выключить звук",
      run: () =>
        void command({
          kind: "dialog",
          chat: chat.id,
          action: { kind: "mute", seconds: chat.muted ? 0 : FOREVER },
        }).catch((e) => report(explain(e))),
    },
    !chat.saved && {
      icon: "info",
      label: user
        ? "Профиль"
        : channel
          ? "Информация о канале"
          : "Информация о группе",
      run: info,
    },
    (may.info || may.restrict || may.invite) && {
      icon: "gear",
      label: channel ? "Управление каналом" : "Управление группой",
      ...step("manage"),
    },
    chat.kind !== "user" &&
      !channel &&
      !(may.info || may.restrict || may.invite) && {
        icon: "users",
        label: "Участники",
        ...step("members"),
      },
    may.story && { icon: "story", label: "Новая история", ...step("story") },
    may.stories && {
      icon: "stories",
      label: "Архив историй",
      ...step("stories"),
    },
    may.boost && {
      icon: "rocket",
      label: channel ? "Забустить канал" : "Забустить группу",
      ...step("boost"),
    },
    may.poll && { icon: "poll", label: "Создать опрос", ...step("poll") },
    premium &&
      !channel &&
      chat.write && {
        icon: "checkbox",
        label: "Новый список дел",
        ...step("todo"),
      },
    user && { icon: "photo", label: "Обои чата", run: wall },
    !!may.discussion && {
      icon: "talk",
      label: channel ? "Группа обсуждения" : "Канал этой группы",
      run: () => visit(may.discussion!),
    },
    !!may.direct && {
      icon: "chats",
      label: "Сообщения каналу",
      run: () => visit(may.direct!),
    },
    may.export && {
      icon: "save",
      label: "Экспорт истории",
      ...step("export"),
    },
    "line",
    person && { icon: "video", label: "Видеозвонок", run: call },
    person && {
      icon: chat.contact ? "edit" : "user",
      label: chat.contact ? "Изменить контакт" : "Добавить в контакты",
      run: contact,
    },
    person && { icon: "gift", label: "Подарить подарок", run: gift },
    (person || (chat.kind !== "user" && may.info)) && {
      icon: "clock",
      label: "Автоудаление…",
      ...step("timer"),
    },
    person &&
      premium && {
        icon: "lock",
        label: chat.protected
          ? "Разрешить копирование"
          : "Запретить копирование",
        ...step("guard"),
      },
    may.stats && {
      icon: "stats",
      label: "Статистика",
      ...step("stats"),
    },
    { icon: "history", label: "Удалённые сообщения", run: kept },
    "line",
    person && {
      icon: "block",
      label: chat.blocked ? "Разблокировать" : "Заблокировать",
      danger: !chat.blocked,
      ...step("block"),
    },
    may.clear && {
      icon: "broom",
      label: "Очистить историю",
      ...step("clear"),
    },
    user && {
      icon: "trash",
      label: "Удалить чат",
      danger: true,
      ...step("delete"),
    },
    chat.kind !== "user" &&
      chat.member && {
        icon: "logout",
        label: channel ? "Выйти из канала" : "Выйти из группы",
        danger: true,
        ...step("leave"),
      },
  ]
  return (
    <Menu
      title="Действия с чатом"
      at={at}
      items={rights ? items : items.slice(0, 2)}
      close={close}
    >
      {!rights && (
        <small className="row" role="status">
          Загрузка…
        </small>
      )}
    </Menu>
  )
}

const spans: [string, number][] = [
  ["Выключено", 0],
  ["Через день", 86400],
  ["Через неделю", 7 * 86400],
  ["Через месяц", 31 * 86400],
]
// New messages of the chat go away by themselves, for both sides.
function Timer({
  chat,
  now,
  at,
  report,
  close,
}: {
  chat: Dialog
  now: number
  at: Point
  report: (text: string) => void
  close: () => void
}) {
  return (
    <Menu
      title="Автоудаление"
      at={at}
      close={close}
      items={spans.map(([label, time]) => ({
        icon: time === now ? "check" : "clock",
        label,
        on: time === now,
        run: () =>
          void set("setChatMessageAutoDeleteTime", {
            chat_id: chat.id,
            message_auto_delete_time: time,
          })
            .then(() =>
              report(
                time
                  ? "Новые сообщения будут пропадать у всех. Копии таких сообщений программа не хранит."
                  : "Автоудаление выключено.",
              ),
            )
            .catch((e) => report(explain(e))),
      }))}
    />
  )
}

// With the subscription a private chat can be closed for copying, for both sides at once.
function Guard({
  chat,
  report,
  close,
}: {
  chat: Dialog
  report: (text: string) => void
  close: () => void
}) {
  const on = !chat.protected
  return (
    <Sheet
      title={on ? "Запретить копирование?" : "Разрешить копирование?"}
      busy={false}
      close={close}
      kind="light"
    >
      <p>
        {on
          ? "Сообщения этого чата нельзя будет пересылать, копировать и сохранять ни вам, ни собеседнику. Telegram напишет об этом в чат."
          : "Сообщения снова можно будет пересылать, копировать и сохранять. Telegram напишет об этом в чат."}
      </p>
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          onClick={() => {
            close()
            set("toggleChatHasProtectedContent", {
              chat_id: chat.id,
              has_protected_content: on,
            }).catch((e) => report(explain(e)))
          }}
        >
          {on ? "Запретить" : "Разрешить"}
        </button>
      </div>
    </Sheet>
  )
}
