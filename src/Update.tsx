import { useEffect, useRef, useState, type ReactNode } from "react"
import { Channel, invoke } from "@tauri-apps/api/core"
import { version } from "../package.json"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { chapters, notes, type Line } from "./notes"
import { Sheet } from "./Picker"
import { size } from "./when"

type Release = { version: string; notes: string; size: number }
const HOURS = 6 * 3600_000

// The version that was here the last time. After an update its news are told once, on a new
// computer there is nothing to compare with. The first window that asks decides, so the
// screen of entering asks too.
const SEEN = "potsangram.version"
let renewed: boolean | undefined
export function isRenewed() {
  if (renewed !== undefined) return renewed
  try {
    const before = localStorage.getItem(SEEN)
    const used = Object.keys(localStorage).some((k) =>
      k.startsWith("potsangram."),
    )
    localStorage.setItem(SEEN, version)
    renewed = before ? before !== version : used
  } catch {
    renewed = false
  }
  return renewed
}
const log = () => import("../CHANGELOG.md?raw").then((m) => chapters(m.default))
const SHOWN = 5000

// Below, for five seconds after the first start of a new version.
export function Fresh() {
  const [points, setPoints] = useState<string[]>()
  const [going, setGoing] = useState(false)
  const [all, setAll] = useState(false)
  const held = useRef(false)
  useEffect(() => {
    if (isRenewed())
      void log()
        .then((list) =>
          setPoints(
            list
              .find((c) => c.version === version)
              ?.lines.filter((l) => l.kind === "point")
              .map((l) => l.text),
          ),
        )
        .catch(() => {})
  }, [])
  useEffect(() => {
    if (!points) return
    // The time goes only while it can be read: from the first move of the mouse or a key.
    // The page is told that it is seen and has the focus even when the window was started
    // behind others or minimized.
    let left = SHOWN
    let here = false
    const come = () => (here = true)
    const signs = ["pointermove", "pointerdown", "keydown"]
    signs.forEach((s) => window.addEventListener(s, come))
    const timer = setInterval(() => {
      if (!here || held.current || document.hidden || !document.hasFocus())
        return
      left -= 100
      if (left <= 0) setGoing(true)
    }, 100)
    return () => {
      clearInterval(timer)
      signs.forEach((s) => window.removeEventListener(s, come))
    }
  }, [points])
  useEffect(() => {
    if (!going) return
    const timer = setTimeout(() => {
      renewed = false
      setPoints(undefined)
    }, 260)
    return () => clearTimeout(timer)
  }, [going])
  if (all) return <Changes close={() => setAll(false)} />
  if (!points?.length) return null
  return (
    <section
      className="fresh-news"
      aria-label="Что нового"
      data-going={going || undefined}
      onPointerEnter={() => (held.current = true)}
      onPointerLeave={() => (held.current = false)}
    >
      <header>
        <img src="/mini.svg" alt="" />
        <span>
          <b>Что нового</b>
          <small>
            {NAME} {version}
          </small>
        </span>
        <button
          className="flat"
          aria-label="Закрыть"
          onClick={() => setGoing(true)}
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      <ul>
        {points.slice(0, 3).map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <button
        className="link"
        onClick={() => {
          renewed = false
          setPoints(undefined)
          setAll(true)
        }}
      >
        Показать всё{points.length > 3 && ` (${points.length})`}
      </button>
    </section>
  )
}

// What has changed in every version, also from the settings.
export function Changes({ close }: { close: () => void }) {
  const [list, setList] = useState<{ version: string; lines: Line[] }[]>([])
  useEffect(() => void log().then(setList).catch(close), [])
  return (
    <Sheet title="Что нового" kind="light news" close={close} busy={false}>
      <div className="news-list all">
        {list.map((c) => (
          <Lines
            key={c.version}
            lines={[{ kind: "head", text: c.version }, ...c.lines]}
          />
        ))}
      </div>
    </Sheet>
  )
}
const Lines = ({ lines }: { lines: Line[] }): ReactNode =>
  lines.map((l, i) =>
    l.kind === "head" ? (
      <h3 key={i}>{l.text}</h3>
    ) : (
      <p key={i} className={l.kind}>
        {l.text}
      </p>
    ),
  )

// A small button below the chats. It appears when a new version is on GitHub, or when one
// that has been built here waits in its folder.
export function Update({ report }: { report: (text: string) => void }) {
  const [ready, setReady] = useState(false)
  const [release, setRelease] = useState<Release>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (ready) return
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
        {lines.length ? <Lines lines={lines} /> : <p>Небольшие исправления.</p>}
      </div>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary wide news-go"
        disabled={part !== undefined}
        style={{ "--part": (part ?? 0) / 100 } as React.CSSProperties}
        onClick={start}
      >
        <span>{part === undefined ? "Обновить" : `Скачиваем… ${part} %`}</span>
      </button>
    </Sheet>
  )
}
