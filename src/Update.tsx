import { useEffect, useRef, useState, type ReactNode } from "react"
import { Channel, invoke } from "@tauri-apps/api/core"
import { Notice, useNotice } from "./Tally"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { lang } from "./lang"
import { chapters, told, type Line } from "./notes"
import { Sheet } from "./Picker"
import { called, version } from "./version"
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
const log = () =>
  (lang === "ru"
    ? import("../CHANGELOG.md?raw")
    : import(`../words/news/${lang}.md?raw`)
  ).then((m) => chapters(m.default))
const SHOWN = 5000

// Below, for five seconds after the first start of a new version.
export function Fresh() {
  const notice = useNotice()
  const [points, setPoints] = useState<string[]>()
  const [dismissed, dismiss] = useState(false)
  const [going, setGoing] = useState(false)
  const [all, setAll] = useState(false)
  const held = useRef(false)
  useEffect(() => {
    if (notice) {
      dismiss(false)
      setGoing(false)
    }
    if (isRenewed() || notice)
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
  }, [notice])
  useEffect(() => {
    if (dismissed || (!points && !notice)) return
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
  }, [points, notice, dismissed])
  useEffect(() => {
    if (!going) return
    const timer = setTimeout(() => {
      renewed = false
      dismiss(true)
      setPoints(undefined)
    }, 260)
    return () => clearTimeout(timer)
  }, [going])
  if (all) return <Changes close={() => setAll(false)} />
  if (dismissed || (!points?.length && !notice)) return null
  const items = points ?? []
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
      {notice && <Notice />}
      <ul>
        {items.slice(0, notice ? 2 : 3).map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <button
        className="link"
        onClick={() => {
          renewed = false
          setPoints(undefined)
          dismiss(true)
          setAll(true)
        }}
      >
        Показать всё{items.length > (notice ? 2 : 3) && ` (${items.length})`}
      </button>
    </section>
  )
}

// What has changed: in this version, or in all that were before it, with their days.
function UpdateNotice() {
  return useNotice() ? <Notice /> : null
}
export function Changes({ all, close }: { all?: boolean; close: () => void }) {
  const [list, setList] = useState<ReturnType<typeof chapters>>([])
  useEffect(
    () =>
      void log()
        .then((l) =>
          setList(l.filter((c) => (c.version === version) !== !!all)),
        )
        .catch(close),
    [],
  )
  return (
    <Sheet
      title={all ? "История изменений" : "Что нового"}
      kind="light news"
      close={close}
      busy={false}
    >
      <div className="news-list all">
        {!all && <UpdateNotice />}
        {list.map((c) => (
          // A small update is told a step lower than the large one it belongs to.
          <section key={c.version} data-small={c.small || undefined}>
            <h3>
              {c.version} <small>{c.date}</small>
            </h3>
            <Lines lines={c.lines} />
          </section>
        ))}
      </div>
    </Sheet>
  )
}
const Lines = ({ lines }: { lines: Line[] }): ReactNode =>
  lines.map((l, i) =>
    l.kind === "head" ? (
      <h4 key={i}>{l.text}</h4>
    ) : (
      <p key={i} className={l.kind}>
        {l.text}
      </p>
    ),
  )

// A look for a new version by hand. The answer stands in the row itself.
export function Check() {
  const [said, setSaid] = useState("")
  const [release, setRelease] = useState<Release>()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const ask = () => {
    if (release) return setOpen(true)
    setSaid("Проверяем…")
    invoke<Release | null>("release", { again: true })
      .then((found) => {
        setRelease(found ?? undefined)
        setSaid(
          found
            ? "Доступна " + called(found.version)
            : "Установлена последняя версия",
        )
        setOpen(!!found)
      })
      .catch((e) =>
        setSaid(
          e === "own"
            ? "Эта сборка обновляется из своей папки"
            : "Не удалось проверить. Попробуйте ещё раз.",
        ),
      )
  }
  return (
    <>
      <button className="row" disabled={said === "Проверяем…"} onClick={ask}>
        <Icon name="save" size={24} />
        <span>Проверить обновления</span>
        <em role="status">{said}</em>
      </button>
      {error && <p role="alert">{error}</p>}
      {open && release && (
        <News
          release={release}
          install={() =>
            invoke("update").catch(() => {
              setOpen(false)
              setError(TRY)
            })
          }
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}
const TRY =
  "Не удалось обновиться. Выйдите через значок у часов и откройте программу снова."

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
      report(TRY)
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
  const lines = told(release.notes, lang)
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
        <b>{called(release.version)}</b>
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
