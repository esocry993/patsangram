import { useEffect, useRef, useState, type ReactNode } from "react"
import { Icon } from "./icons"
import type { Dialog, How } from "./inbox"
import { HowMenu } from "./Later"
import { picture } from "./native"
import { Sheet, type Point } from "./Picker"
import { plural, size } from "./when"

export type Format = "photo" | "video" | "file"
export type Upload = {
  name: string
  size: number
  token: string
  format: Format
  // A photo as an address of a picture, to look at it before sending.
  preview?: string | null
}
export type Manner = { raw?: boolean; apart?: boolean }

// The whole photo is not needed to look at it, and several of them would take a lot of
// memory. A small copy is drawn instead.
export async function lighten(file: Upload, many: boolean): Promise<Upload> {
  if (!file.preview || file.preview.length < 700_000) return file
  try {
    const whole = await picture(file.preview)
    const { naturalWidth: w, naturalHeight: h } = whole
    const scale = Math.min(1, (many ? 480 : 1100) / Math.max(w, h))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    canvas.getContext("2d")!.drawImage(whole, 0, 0, canvas.width, canvas.height)
    return { ...file, preview: canvas.toDataURL("image/webp", 0.86) }
  } catch {
    return file
  }
}

const title = (files: Upload[]) => {
  const n = files.length
  if (files.every((f) => f.format === "photo"))
    return n > 1 ? `Отправить ${n} фото` : "Отправить фото"
  if (files.every((f) => f.format === "video"))
    return n > 1 ? `Отправить ${n} видео` : "Отправить видео"
  return n > 1
    ? "Отправить " + plural(n, "файл", "файла", "файлов")
    : "Отправить файл"
}
// What is about to be sent, with a caption, as in Telegram.
export function Attached({
  files,
  chat,
  manner,
  change,
  issue,
  busy,
  blocked,
  add,
  remove,
  send,
  close,
  children,
}: {
  files: Upload[]
  chat: Dialog
  manner: Manner
  change: (next: Manner) => void
  issue: string
  busy: boolean
  blocked: boolean
  add: () => void
  remove: (file: Upload) => void
  send: (how?: How) => void
  close: () => void
  children: ReactNode
}) {
  const [menu, setMenu] = useState<Point>()
  const seen = files.some((f) => f.format !== "file")
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Those that were added last come into sight.
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [files.length])
  const one = files.length === 1 ? files[0] : undefined
  const cross = (f: Upload) =>
    !one && (
      <button
        type="button"
        className="tile-close"
        aria-label={"Убрать " + f.name}
        disabled={busy}
        onClick={() => remove(f)}
      >
        <Icon name="close" size={15} />
      </button>
    )
  return (
    <Sheet title={title(files)} busy={busy} close={close} kind="attached">
      <div
        className={
          "attached-list" + (one ? " single" : "") + (manner.raw ? " raw" : "")
        }
        ref={list}
      >
        {files.map((f) =>
          f.preview && !manner.raw ? (
            <figure key={f.token}>
              <Seen file={f} single={!!one} />
              {cross(f)}
            </figure>
          ) : (
            <div className="attached-file" key={f.token}>
              <Icon name={manner.raw ? "file" : f.format} size={34} />
              <span>
                <b dir="auto">{f.name}</b>
                <small>{size(f.size)}</small>
              </span>
              {cross(f)}
            </div>
          ),
        )}
      </div>
      <div className="chips">
        <button type="button" disabled={busy} onClick={add}>
          <Icon name="clip" size={17} /> Ещё
        </button>
        {seen && (
          <button
            type="button"
            aria-pressed={!!manner.raw}
            title="Файлом, в исходном качестве"
            onClick={() => change({ ...manner, raw: !manner.raw })}
          >
            Без сжатия
          </button>
        )}
        {!one && (
          <button
            type="button"
            aria-pressed={!!manner.apart}
            onClick={() => change({ ...manner, apart: !manner.apart })}
          >
            По отдельности
          </button>
        )}
      </div>
      <div className="caption">{children}</div>
      {issue && <p role="alert">{issue}</p>}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          disabled={blocked}
          onClick={() => send()}
          onContextMenu={(e) => {
            e.preventDefault()
            if (!blocked) setMenu({ x: e.clientX, y: e.clientY })
          }}
        >
          Отправить
        </button>
      </div>
      {menu && (
        <HowMenu
          at={menu}
          chat={chat}
          send={send}
          close={() => setMenu(undefined)}
        />
      )}
    </Sheet>
  )
}
function Seen({ file, single }: { file: Upload; single: boolean }) {
  const [broken, setBroken] = useState(false)
  if (broken)
    return (
      <div className="attached-file">
        <Icon name={file.format} size={34} />
        <span>
          <b dir="auto">{file.name}</b>
          <small>{size(file.size)}</small>
        </span>
      </div>
    )
  return (
    <img
      className={single ? "attached-photo" : "attached-tile"}
      src={file.preview!}
      alt={file.name}
      onError={() => setBroken(true)}
    />
  )
}
