import { useEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
import { Group, Switch } from "./Options"

type Status = { enabled: boolean; pending: boolean; failed: boolean }
const ask = (enabled: boolean | null = null, shown = false) =>
  invoke<Status | null>("tally", { enabled, shown })

// The saved version of the app is not proof that the notice was visible.
// A launch hidden in the tray, a quick exit or a new host must offer it again.
export function useNotice() {
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const check = () =>
      void ask()
        .then((s) => setPending(!!s?.pending))
        .catch(() => {})
    check()
    window.addEventListener("tally-change", check)
    return () => window.removeEventListener("tally-change", check)
  }, [])
  return pending
}

export function Notice() {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const el = ref.current!
    let seen = false
    // WebView2 can report focus even behind another window. Wait for input
    // and the actual text to be fully on screen, past the opening animation.
    const check = () => {
      if (seen || document.hidden || !document.hasFocus()) return
      if (el.closest("[data-going], .leaving")) return
      const box = el.getBoundingClientRect()
      if (box.top < 0 || box.bottom > innerHeight || !box.height) return
      if (!el.checkVisibility({ opacityProperty: true })) return
      if (
        !el.contains(
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ),
        )
      )
        return
      seen = true
      void ask(null, true).catch(() => {})
    }
    let painted = false
    let active = false
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        painted = true
        if (active) check()
      })
    })
    const input = () => {
      active = true
      if (painted) check()
    }
    const events = ["pointermove", "pointerdown", "keydown", "wheel"]
    events.forEach((name) => window.addEventListener(name, input, true))
    return () => {
      cancelAnimationFrame(frame)
      events.forEach((name) => window.removeEventListener(name, input, true))
    }
  }, [])
  return (
    <p ref={ref} className="tally-notice">
      Раз в сутки отправляем случайный номер установки и версию программы.
      Переписку и данные Telegram не отправляем. Отключить можно в настройках
      конфиденциальности.
    </p>
  )
}

export function Tally() {
  const [status, setStatus] = useState<Status | null>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void ask()
      .then(setStatus)
      .catch(() => {})
  }, [])
  if (!status) return null
  const change = (enabled: boolean) => {
    if (busy) return
    setBusy(true)
    void ask(enabled)
      .then((now) => {
        setStatus(now)
        setFailed(false)
        window.dispatchEvent(new Event("tally-change"))
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }
  return (
    <>
      <Group title="Статистика">
        <Switch
          label="Отправлять анонимную статистику"
          note="Автор увидит, сколько людей пользуется программой и какими версиями"
          on={status.enabled}
          disabled={busy}
          set={change}
        />
      </Group>
      {(failed || status.failed) && (
        <p role="alert">Не удалось сохранить настройку. Попробуйте ещё раз.</p>
      )}
      <p className="note">
        Раз в сутки отправляем случайный номер установки и версию программы.
        Сервер отмечает день. Программа и сервер статистики не записывают
        IP-адрес. Сообщения, имена, контакты, номер телефона и данные аккаунта
        Telegram не отправляются. Если выключить, номер установки сотрётся с
        компьютера.
      </p>
    </>
  )
}
