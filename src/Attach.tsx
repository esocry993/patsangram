import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { invoke } from "./ipc"
import { Icon } from "./icons"
import type { Dialog, How } from "./inbox"
import { HowMenu } from "./Later"
import { useFarewell } from "./motion"
import { picture } from "./native"
import { phone } from "./phone"
import { PhotoEditor } from "./PhotoEditor"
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
    return {
      ...file,
      preview: canvas.toDataURL(
        // Safari does not write WebP and would give a whole PNG instead.
        phone ? "image/jpeg" : "image/webp",
        0.86,
      ),
    }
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
  edit,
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
  // The changed photo takes the place of the chosen one, whose file stays as it is.
  edit: (file: Upload, picture: Blob) => Promise<void>
  send: (how?: How) => void
  close: () => void
  children: ReactNode
}) {
  const [menu, setMenu] = useState<Point>()
  const [editing, setEditing] = useState<{ file: Upload; src: string }>()
  const [openError, setOpenError] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    return () => {
      request.current++
    }
  }, [files, busy, manner.raw, chat.id])
  const seen = files.some((f) => f.format !== "file")
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Those that were added last come into sight.
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [files.length])
  const one = files.length === 1 ? files[0] : undefined
  // The window has only a small copy, the whole photo is asked for again.
  const open = async (file: Upload) => {
    const mine = ++request.current
    setOpenError(false)
    const src = await invoke<string | null>("staged_photo", {
      chat: chat.id,
      token: file.token,
    }).catch(() => null)
    if (mine !== request.current) return
    if (src) setEditing({ file, src })
    else setOpenError(true)
  }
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
              <Seen
                file={f}
                single={!!one}
                open={f.format === "photo" && !busy ? () => open(f) : undefined}
              />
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
      {openError && <p role="alert">Не удалось открыть фото.</p>}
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
      {editing && (
        <Editing
          src={editing.src}
          ready={async (picture) => {
            await edit(editing.file, picture)
            setEditing(undefined)
          }}
          close={() => setEditing(undefined)}
        />
      )}
    </Sheet>
  )
}
// The editor of the photo window, over everything that is open here.
function Editing({
  src,
  ready,
  close,
}: {
  src: string
  ready: (picture: Blob) => Promise<void>
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useFarewell(ref)
  useEffect(() => ref.current?.showModal(), [])
  return createPortal(
    <dialog
      ref={ref}
      className="editing"
      aria-label="Редактирование фото"
      // The editor has its own way with Escape.
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
      }}
      onClose={(e) => {
        e.stopPropagation()
        close()
      }}
    >
      <PhotoEditor
        src={src}
        ready={{ label: "Готово", run: ready }}
        close={close}
      />
    </dialog>,
    document.body,
  )
}
function Seen({
  file,
  single,
  open,
}: {
  file: Upload
  single: boolean
  open?: () => void
}) {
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
  const image = (
    <img
      className={single ? "attached-photo" : "attached-tile"}
      src={file.preview!}
      alt={file.name}
      onError={() => setBroken(true)}
    />
  )
  if (!open) return image
  return (
    <button
      type="button"
      className="attached-edit"
      title="Редактировать"
      aria-label={"Редактировать " + file.name}
      onClick={open}
    >
      {image}
      <Icon name="brush" size={18} />
    </button>
  )
}
