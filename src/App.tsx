import { phone } from "./phone"
import type { FormEvent } from "react"
import { screens, errors, useAuth } from "./auth"
import { Messenger } from "./Messenger"
import { Splash } from "./Splash"
import { NAME } from "./brand"

export function App() {
  const { view, submit } = useAuth()
  const { step, busy, error, network } = view
  const [title, description] = screens[step]
  if (step === "starting") return <Splash />
  if (step === "ready")
    return (
      <Messenger
        network={network}
        busy={busy}
        logout={() => void submit({ kind: "logout" })}
        authError={error ? errors[error] : undefined}
      />
    )
  const hasForm = ["setup", "phone", "code", "password"].includes(step)
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const data = new FormData(form)
    const value = String(data.get("value") ?? "")
    if (step === "setup")
      void submit({
        kind: step,
        id: Number(data.get("id")),
        hash: value.trim(),
      })
    if (step === "phone")
      void submit({ kind: step, value: value.replace(/[ ()-]/g, "") })
    if (step === "code" || step === "password")
      void submit({ kind: step, value })
    if (step !== "phone") form.reset()
  }
  return (
    <main className="login min-h-screen flex flex-col">
      <header className="flex items-center gap-3 p-6">
        <img src="/mark.svg" alt="" width="34" height="34" />
        <strong className="text-lg">{NAME}</strong>
        {step !== "setup" && step !== "closed" && step !== "failed" && (
          <small className="ml-auto">
            {
              {
                online: "В сети",
                connecting: "Подключение…",
                offline: "Ожидание сети",
              }[network]
            }
          </small>
        )}
      </header>
      <div className="flex-1 grid place-items-center px-5 py-8">
        <section key={step} className="w-full max-w-md">
          <div className="eyebrow">TELEGRAM API</div>
          <h1 className="text-2xl font-semibold mt-3 mb-2">{title}</h1>
          <p>{description}</p>
          {hasForm && (
            <form
              className="mt-7 grid gap-5"
              onSubmit={send}
              autoComplete="off"
            >
              {step === "setup" && (
                <>
                  <label>
                    API ID
                    <input
                      name="id"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="2147483647"
                      required
                      autoFocus
                    />
                  </label>
                  <label>
                    API hash
                    <input
                      name="value"
                      type="password"
                      pattern="[a-fA-F0-9]{32}"
                      required
                      autoComplete="new-password"
                      placeholder="32 символа"
                    />
                  </label>
                </>
              )}
              {step === "phone" && (
                <label>
                  Номер телефона
                  <input
                    name="value"
                    type="tel"
                    placeholder="+7 900 000 00 00"
                    required
                    autoFocus
                  />
                </label>
              )}
              {step === "code" && (
                <label>
                  Код Telegram
                  <input
                    name="value"
                    maxLength={128}
                    required
                    autoFocus
                    autoComplete="off"
                  />
                </label>
              )}
              {step === "password" && (
                <label>
                  Пароль
                  <input
                    name="value"
                    type="password"
                    required
                    autoComplete="new-password"
                    autoFocus
                  />
                </label>
              )}
              <button disabled={busy}>
                {busy
                  ? "Подождите…"
                  : step === "phone"
                    ? "Получить код"
                    : "Продолжить"}
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="mt-4">
              {errors[error] ?? "Не удалось выполнить операцию."}
            </p>
          )}
        </section>
      </div>
      <footer className="text-center p-6 text-sm">
        Неофициальный клиент Telegram · Сессия защищена{" "}
        {phone ? "связкой ключей iPhone" : "Windows DPAPI"}
      </footer>
    </main>
  )
}
