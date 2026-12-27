import { invoke } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"

export const screens = {
  starting: ["Запуск", "Проверяем библиотеку TDLib и локальную сессию."],
  setup: [
    "Подключение к Telegram",
    "Создайте приложение в разделе API development tools на my.telegram.org и введите его данные.",
  ],
  phone: [
    "Вход по телефону",
    "Введите номер вашего аккаунта Telegram с кодом страны.",
  ],
  code: [
    "Код подтверждения",
    "Введите код, отправленный Telegram. Проверьте в том числе другие устройства.",
  ],
  password: [
    "Облачный пароль",
    "Для аккаунта включена двухэтапная аутентификация.",
  ],
  ready: ["Диалоги", ""],
  closing: ["Завершаем сеанс", "Дождитесь ответа Telegram."],
  closed: ["Сеанс завершён", "Для нового входа перезапустите программу."],
  unsupported: [
    "Нужен другой способ входа",
    "Telegram запросил дополнительный шаг, который эта сборка пока не поддерживает.",
  ],
  failed: [
    "Ошибка запуска",
    "Проверьте файлы приложения и перезапустите программу.",
  ],
} as const

type View = {
  revision: number
  step: keyof typeof screens
  busy: boolean
  error: string | null
  network: "connecting" | "offline" | "online"
}
type Action =
  | { kind: "setup"; id: number; hash: string }
  | { kind: "phone" | "code" | "password"; value: string }
  | { kind: "logout" }

export const errors: Record<string, string> = {
  invalid: "Проверьте формат данных.",
  storage:
    "Не удалось открыть или сохранить защищённые данные в этом профиле Windows.",
  api: "Проверьте API ID и API hash приложения.",
  phone: "Telegram отклонил номер телефона.",
  code: "Код неверен или истёк.",
  password: "Неверный облачный пароль.",
  limit: "Слишком много попыток. Подождите перед повторным входом.",
  network: "Сервис временно недоступен. Повторите позже.",
  rejected: "Telegram отклонил запрос. Проверьте данные или повторите позже.",
  dll: "Не удалось загрузить tdjson.dll.",
  checksum: "Контрольная сумма tdjson.dll не совпадает.",
  ipc: "Нет связи с приложением. Перезапустите программу.",
}

export function useAuth() {
  const [view, setView] = useState<View>({
    step: "starting",
    revision: 0,
    busy: false,
    error: null,
    network: "connecting",
  })
  useEffect(() => {
    let active = true
    async function observe() {
      let after: number | null = null
      while (active) {
        const next: View = await invoke("snapshot", { after })
        if (!active) return
        setView(next)
        if (next.step === "failed" || next.step === "closed") return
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
