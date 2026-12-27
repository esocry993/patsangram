import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { page, pageName } from "./history"
import type { Message } from "./inbox"
import { inspect } from "./native"
import { Switch } from "./Options"
import { Sheet } from "./Picker"
import { plural } from "./when"

const PAGE = 1000
const LIMIT = 50 * 1024 * 1024
const wait = (ms: number) => new Promise((f) => setTimeout(f, ms))

export function Export({
  chat,
  close,
}: {
  chat: { id: number; title: string }
  close: () => void
}) {
  const [files, setFiles] = useState(true)
  const [state, setState] = useState<"ask" | "run" | "done" | "failed">("ask")
  const [count, setCount] = useState(0)
  const [path, setPath] = useState("")
  const stop = useRef(false)
  useEffect(
    () => () => {
      stop.current = true
    },
    [],
  )
  async function run() {
    const started = await invoke<{ token: string; path: string } | null>(
      "export_start",
      { name: chat.title },
    )
    if (!started) return
    const { token } = started
    setPath(started.path)
    setState("run")
    const all: Message[] = []
    const saved = new Map<number, string>()
    let from = 0
    let mistakes = 0
    while (!stop.current) {
      let part: { messages: Message[]; next: number }
      try {
        part = await inspect({ kind: "peek", chat: chat.id, from })
        mistakes = 0
      } catch {
        // Telegram asks to slow down on long histories.
        if (++mistakes > 6) break
        await wait(mistakes * 2000)
        continue
      }
      // It goes from the newest part to the oldest one.
      all.unshift(...part.messages)
      setCount(all.length)
      if (files)
        for (const m of part.messages) {
          const a = m.attachment
          if (stop.current) break
          if (
            !a ||
            a.size > LIMIT ||
            ["tgs", "clip", "sticker"].includes(a.kind)
          )
            continue
          try {
            await inspect({ kind: "fetch", key: a.key })
            const name = await invoke<string>("export_file", {
              token,
              key: a.key,
              id: m.id,
            })
            saved.set(m.id, name)
          } catch {}
        }
      if (!part.next || !part.messages.length) break
      from = part.next
    }
    const pages = Math.max(1, Math.ceil(all.length / PAGE))
    for (let i = 0; i < pages; i++)
      await invoke("export_text", {
        token,
        name: pageName(i),
        text: page(
          chat.title,
          all.slice(i * PAGE, (i + 1) * PAGE),
          saved,
          i,
          pages,
        ),
      })
    setState("done")
  }
  return (
    <Sheet
      title="Экспорт истории"
      busy={false}
      close={() => (state === "run" ? (stop.current = true) : close())}
    >
      {state === "ask" && (
        <>
          <p>
            Сообщения сохранятся в папку как страница, которую открывает любой
            браузер.
          </p>
          <Switch
            label="Фото, голосовые и файлы"
            note="До 50 МБ каждый, скачиваются из Telegram"
            on={files}
            set={setFiles}
          />
          <div className="buttons">
            <button onClick={close}>Отмена</button>
            <button
              className="primary"
              onClick={() => void run().catch(() => setState("failed"))}
            >
              Выбрать папку
            </button>
          </div>
        </>
      )}
      {state === "run" && (
        <>
          <p role="status">
            Сохранено {plural(count, "сообщение", "сообщения", "сообщений")}…
          </p>
          <div className="buttons">
            <button onClick={() => (stop.current = true)}>
              Остановить и сохранить
            </button>
          </div>
        </>
      )}
      {state === "done" && (
        <>
          <p>
            Готово, {plural(count, "сообщение", "сообщения", "сообщений")}.
            Откройте файл messages.html в папке:
          </p>
          <p className="path">{path}</p>
          <div className="buttons">
            <button className="primary" onClick={close}>
              Закрыть
            </button>
          </div>
        </>
      )}
      {state === "failed" && (
        <p role="alert">Не удалось записать файлы. Выберите другую папку.</p>
      )}
    </Sheet>
  )
}
