import { openLink, phone } from "./phone"
import { useEffect, useState } from "react"
import { Channel, invoke } from "@tauri-apps/api/core"
import { version } from "../package.json"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { notes } from "./notes"
import { Sheet } from "./Picker"
import { size } from "./when"

type Release = {
  version: string
  notes: string
  size: number
  // The address on github.com, given to AltStore on the phone.
  path: string
}
const HOURS = 6 * 3600_000

// A small button below the chats. It appears when a new version is on GitHub, or when one
// that has been built here waits in its folder.
export function Update({ report }: { report: (text: string) => void }) {
  const [ready, setReady] = useState(false)
  const [release, setRelease] = useState<Release>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (ready || phone) return
    const look = () =>
      void invoke<boolean>("update_ready")
        .then((yes) => setReady(yes === true))
        .catch(() => {})
    look()
    const timer = setInterval(look, 10_000)
    window.addEventListener("focus", look)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", look)
    }
  }, [ready])
  useEffect(() => {
    const ask = () =>
      void invoke<Release | null>("release")
        .then((r) => r?.version && setRelease(r))
        .catch(() => {})
    // Not at once: the chats come first.
    const first = setTimeout(ask, 8000)
    const timer = setInterval(ask, HOURS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])
  const install = () => {
    setBusy(true)
    invoke("update").catch(() => {
      setBusy(false)
      report(
        "Не удалось обновиться. Выйдите через значок у часов и откройте программу снова.",
      )
    })
  }
  if (!ready && !release) return null
  return (
    <>
      <button
        className="update"
        disabled={busy}
        onClick={() => (release && !ready ? setOpen(true) : install())}
      >
        <Icon name="save" size={20} />
        {busy ? "Обновляем…" : "Обновить"}
      </button>
      {open && release && (
        <News
          release={release}
          install={install}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

// The version that runs, and a question whether there is a newer one.
export function Version() {
  const [state, setState] = useState<"" | "asking" | "last" | "failed">("")
  const [release, setRelease] = useState<Release>()
  const [open, setOpen] = useState(false)
  const ask = () => {
    setState("asking")
    invoke<Release | null>("release")
      .then((r) => {
        setRelease(r?.version ? r : undefined)
        setOpen(!!r?.version)
        setState(r?.version ? "" : "last")
      })
      .catch(() => setState("failed"))
  }
  return (
    <div className="about">
      <img src="/mark.svg" alt="" />
      <b>{NAME}</b>
      <small>Версия {version}</small>
      <button
        className="about-ask"
        disabled={state === "asking"}
        onClick={() => (release ? setOpen(true) : ask())}
      >
        {release
          ? "Обновить до " + release.version
          : state === "asking"
            ? "Проверяем…"
            : "Проверить обновления"}
      </button>
      <small role="status">
        {state === "last"
          ? "Стоит последняя версия"
          : state === "failed"
            ? "Не удалось проверить. Нужен интернет."
            : ""}
      </small>
      {open && release && (
        <News
          release={release}
          install={() => void invoke("update").catch(() => setOpen(false))}
          close={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function News({
  release,
  install,
  close,
}: {
  release: Release
  install: () => void
  close: () => void
}) {
  const [part, setPart] = useState<number>()
  const [error, setError] = useState("")
  const lines = notes(release.notes)
  const start = () => {
    setError("")
    setPart(0)
    const progress = new Channel<number>()
    progress.onmessage = setPart
    invoke("fetch_release", { progress })
      .then(install)
      .catch((e) => {
        setPart(undefined)
        setError(
          e === "folder"
            ? "Папка программы закрыта для записи. Скачайте новый установщик на GitHub."
            : e === "sum"
              ? "Файл скачался с ошибкой, он удалён. Попробуйте ещё раз."
              : "Не удалось скачать. Проверьте интернет и попробуйте ещё раз.",
        )
      })
  }
  return (
    <Sheet
      title="Новая версия"
      kind="light news"
      close={close}
      busy={part !== undefined}
    >
      <div className="news-head">
        <img src="/mark.svg" alt="" />
        <b>{release.version}</b>
        <small>{size(release.size)}</small>
      </div>
      <div className="news-list">
        {lines.length ? (
          lines.map((l, i) =>
            l.kind === "head" ? (
              <h3 key={i}>{l.text}</h3>
            ) : (
              <p key={i} className={l.kind}>
                {l.text}
              </p>
            ),
          )
        ) : (
          <p>Небольшие исправления.</p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {phone ? (
        <Stores release={release} />
      ) : (
        <button
          className="primary wide news-go"
          disabled={part !== undefined}
          style={{ "--part": (part ?? 0) / 100 } as React.CSSProperties}
          onClick={start}
        >
          <span>
            {part === undefined ? "Обновить" : `Скачиваем… ${part} %`}
          </span>
        </button>
      )}
    </Sheet>
  )
}

// iOS lets only a store install programs, so the file is handed over to one.
function Stores({ release }: { release: Release }) {
  const [error, setError] = useState("")
  const file = "https://github.com" + release.path
  const go = (address: string) =>
    openLink(address).catch(() => setError("Не удалось открыть."))
  const store = (name: string) =>
    void go(`${name}://install?url=${encodeURIComponent(file)}`)
  return (
    <div className="stores">
      <button className="primary wide" onClick={() => store("altstore")}>
        Открыть в AltStore
      </button>
      <button className="wide" onClick={() => store("sidestore")}>
        Открыть в SideStore
      </button>
      <button
        className="link"
        onClick={() =>
          void go(file.replace("/download/", "/tag/").replace(/\/[^/]*$/, ""))
        }
      >
        Страница на GitHub
      </button>
      <small>
        AltStore скачает файл и спросит, ставить ли его поверх этой версии. Чаты
        и вход останутся.
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
