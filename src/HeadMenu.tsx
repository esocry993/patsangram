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
import { command, explain, type Dialog } from "./inbox"
import { Menu, type Item } from "./Menu"
import type { Point } from "./Picker"
import { PollMaker } from "./Polls"
import { ChannelStats } from "./Stats"

type Mode =
  | "menu"
  | "manage"
  | "stats"
  | "story"
  | "stories"
  | "boost"
  | "poll"
  | "export"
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
  report: (text: string) => void
  close: () => void
}) {
  const [mode, setMode] = useState<Mode>("menu")
  // The menu appears complete, so that its rows do not jump under the pointer.
  const [may, setMay] = useState<Partial<Tools>>()
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => live && setMay((t) => t ?? {}), 600)
    tools(chat.id)
      .then((t) => live && setMay(t))
      .catch(() => live && setMay({}))
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])
  if (!may) return null
  const props = { chat, report, close }
  switch (mode) {
    case "manage":
      return <Manage {...props} />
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
      icon: "info",
      label: user
        ? "Профиль"
        : channel
          ? "Информация о канале"
          : "Информация о группе",
      run: info,
    },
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
    may.info && {
      icon: "gear",
      label: channel ? "Настройки канала" : "Настройки группы",
      ...step("manage"),
    },
    may.stats && {
      icon: "stats",
      label: "Статистика",
      ...step("stats"),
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
    person && { icon: "video", label: "Видеозвонок", run: call },
    person && {
      icon: chat.contact ? "edit" : "user",
      label: chat.contact ? "Изменить контакт" : "Добавить в контакты",
      run: contact,
    },
    person && { icon: "gift", label: "Подарить подарок", run: gift },
    user && { icon: "photo", label: "Обои чата", run: wall },
    { icon: "history", label: "Удалённые сообщения", run: kept },
    may.export && {
      icon: "save",
      label: "Экспорт истории",
      ...step("export"),
    },
    "line",
    may.clear && {
      icon: "broom",
      label: "Очистить историю",
      ...step("clear"),
    },
    person && {
      icon: "block",
      label: chat.blocked ? "Разблокировать" : "Заблокировать",
      danger: !chat.blocked,
      ...step("block"),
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
  return <Menu title="Действия с чатом" at={at} items={items} close={close} />
}
