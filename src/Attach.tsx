import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { invoke } from "./ipc"
import { Emoji } from "./EmojiPanel"
import { Icon } from "./icons"
import type { Dialog, How } from "./inbox"
import { HowMenu } from "./Later"
import { useFarewell, withdraw } from "./motion"
import type { Pending } from "./paste"
import { picture } from "./native"
import { PhotoEditor } from "./PhotoEditor"
import { Sheet, type Point } from "./Picker"
import { plural, size } from "./when"

export type Format = "photo" | "video" | "file"
export type Upload = {
  name: string
  size: number
  token: string
  // The same row before and after the file is ready.
  row?: string
  format: Format
  // A photo as an address of a picture, to look at it before sending.
  preview?: string | null
  pending?: Pending
  checking?: boolean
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

// The colour tells the kind of a file sooner than its name does.
const kinds: [RegExp, string][] = [
  [/^(zip|7z|rar|tar|gz|xz|iso|cab)$/, "#d9962f"],
  [/^(pdf|ppt|pptx|key)$/, "#dd5a4c"],
  [/^(xls|xlsx|csv|ods|numbers)$/, "#2f9e62"],
  [/^(mp3|m4a|flac|wav|ogg|aac)$/, "#c2569f"],
  [/^(mp4|mov|mkv|avi|webm)$/, "#7a63d8"],
  [/^(exe|msi|apk|ipa|dll|bat|sh)$/, "#64748b"],
]
export function FileMark({ file }: { file: Upload }) {
  const end = /\.([a-z0-9]{1,4})$/i.exec(file.name)?.[1] ?? ""
  const color = kinds.find(([some]) => some.test(end.toLowerCase()))?.[1]
  return (
    <span
      className="file-mark"
      style={color ? ({ "--kind": color } as React.CSSProperties) : undefined}
      aria-hidden
    >
      {end ? <i data-size={end.length}>{end}</i> : null}
      {!end && <Icon name="file" size={24} />}
    </span>
  )
}

// The end of a long name stays in sight, it tells what the file is.
function FileName({ name }: { name: string }) {
  const end = name.length > 22 ? name.length - 9 : name.length
  return (
    <b className="file-name" dir="auto" title={name}>
      <span>{name.slice(0, end)}</span>
      {name.slice(end)}
    </b>
  )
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
  checking,
  full,
  back,
  add,
  insert,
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
  // Some of the new files may be here already, they are compared.
  checking: boolean
  // There is no place for one more.
  full: boolean
  // To the caption: what had the focus is gone.
  back: () => void
  add: () => void
  // An emoji for the caption.
  insert: (emoji: string, id?: string) => void
  remove: (file: Upload) => void
  // The changed photo takes the place of the chosen one, whose file stays as it is.
  edit: (file: Upload, picture: Blob) => Promise<void>
  send: (how?: How) => void
  close: () => void
  children: ReactNode
}) {
  const [menu, setMenu] = useState<Point>()
  const [smile, setSmile] = useState<Point>()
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
  // Without the last one there is nothing to send, and the window closes.
  const cross = (f: Upload) => (
    <button
      type="button"
      className="tile-close"
      aria-label={"Убрать " + f.name}
      title="Убрать"
      disabled={busy}
      onClick={(e) => {
        const tile = e.currentTarget.closest<HTMLElement>(".attached-list > *")
        withdraw(tile, () => remove(f))
        back()
      }}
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
            <figure
              key={f.row ?? f.token}
              aria-busy={f.pending ? true : undefined}
            >
              <Seen
                file={f}
                single={!!one}
                open={
                  f.format === "photo" && !f.pending && !busy
                    ? () => open(f)
                    : undefined
                }
              />
              {cross(f)}
            </figure>
          ) : (
            <div
              className="attached-file"
              key={f.row ?? f.token}
              aria-busy={f.pending ? true : undefined}
            >
              <FileMark file={f} />
              <span>
                <FileName name={f.name} />
                <small>{size(f.size)}</small>
              </span>
              {cross(f)}
            </div>
          ),
        )}
      </div>
      {(seen || !one) && (
        <div className="chips">
          {seen && (
            <button
              type="button"
              disabled={busy}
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
              disabled={busy}
              aria-pressed={!!manner.apart}
              onClick={() => change({ ...manner, apart: !manner.apart })}
            >
              По отдельности
            </button>
          )}
        </div>
      )}
      <div className="caption">
        {children}
        <button
          type="button"
          className="flat"
          aria-label="Эмодзи"
          title="Эмодзи"
          disabled={busy}
          // The place in the words stays where it is.
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const up = box.y > window.innerHeight / 2
            setSmile({ x: box.right - 400, y: up ? box.y - 6 : box.bottom + 6 })
          }}
        >
          <Icon name="smile" size={23} />
        </button>
      </div>
      {issue && <p role="alert">{issue}</p>}
      {openError && <p role="alert">Не удалось открыть фото.</p>}
      <div className="buttons">
        <button
          type="button"
          className="attached-add"
          disabled={busy || full}
          title={full ? "Больше за один раз не отправить" : undefined}
          onClick={add}
        >
          <Icon name="plus" size={18} />
          Добавить
        </button>
        <button disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          className="primary"
          disabled={blocked}
          aria-busy={checking || undefined}
          title={checking ? "Проверяю, нет ли повторов" : undefined}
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
      {smile && (
        <Sheet
          title="Эмодзи"
          busy={false}
          at={smile}
          kind="light emoji-sheet"
          close={() => {
            setSmile(undefined)
            // After the window under this one has the keys again.
            setTimeout(back)
          }}
        >
          <Emoji insert={insert} />
        </Sheet>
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
        <FileMark file={file} />
        <span>
          <FileName name={file.name} />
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
