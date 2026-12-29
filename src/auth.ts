import { useEffect, useState } from "react"
import { invoke } from "./ipc.ts"
import { digits, group, split } from "./numbers.ts"

export type Step =
  | "starting"
  | "setup"
  | "phone"
  | "qr"
  | "email"
  | "emailCode"
  | "code"
  | "password"
  | "unregistered"
  | "ready"
  | "unsupported"
  | "closing"
  | "closed"
  | "failed"
export type Details = {
  link: string
  phone: string
  // How the code was sent, how it can be sent again, and in how many seconds.
  way: string
  next: string
  wait: number
  length: number
  clue: string
  hint: string
  recover: boolean
  mail: string
  // Where the computer is, once Telegram has told it.
  country: string
}
export const nothing: Details = {
  link: "",
  phone: "",
  way: "",
  next: "",
  wait: 0,
  length: 0,
  clue: "",
  hint: "",
  recover: false,
  mail: "",
  country: "",
}
export type View = {
  revision: number
  step: Step
  busy: boolean
  error: string | null
  // How many seconds Telegram asks to wait.
  pause: number
  network: "connecting" | "offline" | "online"
  details: Details
}
export type Action =
  | { kind: "setup"; id: number; hash: string }
  | {
      kind: "phone" | "email" | "emailCode" | "code" | "password"
      value: string
    }
  | { kind: "renew"; code: string; value: string; hint: string }
  | { kind: "qr" | "resend" | "recover" | "restart" | "logout" }

export const errors: Record<string, string> = {
  invalid: "Проверьте, всё ли введено верно.",
  storage:
    "Не удалось открыть или сохранить защищённые данные в этом профиле Windows.",
  api: "Telegram не принял ключи этой сборки. Установите свежую версию программы.",
  phone: "Такого номера нет. Проверьте код страны и цифры.",
  banned: "Telegram заблокировал этот номер.",
  code: "Код неверный. Проверьте цифры.",
  expired: "Код устарел. Запросите новый.",
  password: "Неверный пароль.",
  email: "Эта почта не подходит.",
  limit: "Слишком много попыток. Подождите и попробуйте снова.",
  network: "Telegram сейчас не отвечает. Попробуйте чуть позже.",
  rejected: "Telegram не принял запрос. Проверьте данные или попробуйте позже.",
  ended: "Сеанс завершён с другого устройства. Войдите ещё раз.",
  dll: "Не удалось загрузить tdjson.dll. Скорее всего, нет Microsoft Visual C++ (x64). Установите его с aka.ms/vs/17/release/vc_redist.x64.exe и запустите программу снова.",
  checksum: "Контрольная сумма tdjson.dll не совпадает.",
  ipc: "Нет связи с приложением. Перезапустите программу.",
}
export const explained = (view: View) =>
  !view.error
    ? ""
    : view.error === "limit" && view.pause
      ? `Слишком много попыток. Попробуйте через ${lasting(view.pause)}.`
      : (errors[view.error] ?? "Не получилось. Попробуйте ещё раз.")
export function lasting(seconds: number) {
  if (seconds < 60) return seconds + " с"
  if (seconds < 3600) return Math.ceil(seconds / 60) + " мин"
  return Math.ceil(seconds / 3600) + " ч"
}

// Where to look for the code.
export function sent(d: Details) {
  const to = d.phone ? " на " + grouped(d.phone) : ""
  switch (d.way) {
    case "app":
      return "Код пришёл в Telegram на другом вашем устройстве."
    case "sms":
      return `Код отправлен в SMS${to}.`
    case "word":
      return `Введите слово из SMS${to}${d.clue && `. Оно начинается на «${d.clue}»`}.`
    case "phrase":
      return `Введите фразу из SMS${to}${d.clue && `. Она начинается с «${d.clue}»`}.`
    case "call":
      return `Telegram позвонит${to} и продиктует код.`
    case "missed":
      return `Вам позвонят${to}${d.clue && ` с номера на ${d.clue}`}. Отвечать не нужно: код — последние цифры этого номера${d.length ? ` (${d.length})` : ""}.`
    case "fragment":
      return "Код ждёт вас на fragment.com."
    default:
      return `Код отправлен${to}.`
  }
}
export const again = (next: string) =>
  next === "sms"
    ? "Отправить код в SMS"
    : next === "call" || next === "missed"
      ? "Получить код звонком"
      : next === "fragment"
        ? "Отправить код на fragment.com"
        : "Отправить код ещё раз"
// "+7 900 000 00 00"
export function grouped(number: string) {
  const all = digits(number)
  const { code, rest } = split(all) ?? { code: all, rest: "" }
  return "+" + (rest ? code + " " + group(rest, code) : code)
}

export function useAuth() {
  const [view, setView] = useState<View>({
    step: "starting",
    revision: 0,
    busy: false,
    error: null,
    pause: 0,
    network: "connecting",
    details: nothing,
  })
  useEffect(() => {
    let active = true
    async function observe() {
      let after: number | null = null
      while (active) {
        const next: View = await invoke("snapshot", { after })
        if (!active) return
        setView({ ...next, details: next.details ?? nothing })
        after = next.revision
      }
    }
    observe().catch(() => {
      if (active)
        setView((v) => ({ ...v, step: "failed", error: "ipc", busy: false }))
    })
    return () => {
      active = false
    }
  }, [])
  async function submit(action: Action) {
    setView((v) => ({ ...v, busy: true, error: null }))
    try {
      await invoke("submit", { action })
    } catch {
      setView((v) => ({ ...v, busy: false, error: "ipc" }))
    }
  }
  return { view, submit }
}
