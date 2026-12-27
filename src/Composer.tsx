import { useEffect, useRef, useState, type ReactNode } from "react"
import { invoke } from "@tauri-apps/api/core"
import {
  command,
  explain,
  type Dialog,
  type Keyboard,
  type Message,
} from "./inbox"
import { BotMenu, Keys } from "./BotKeys"
import { sameStyles, type Draft } from "./format"
import { Editor, type EditorHandle } from "./RichText"
import { EmojiPanel } from "./EmojiPanel"
import { Icon } from "./icons"
import { phone, pick } from "./phone"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { base64 } from "./native"
import { RecordButton, Recorder, type Recording } from "./Recorder"
import { change as setSettings, useSettings } from "./settings"
import { size } from "./when"

type Format = "photo" | "video" | "file"
export type Upload = {
  name: string
  size: number
  token: string
  format: Format
  // A photo as a data address, to look at it before sending.
  preview?: string | null
}
// Everything unfinished in one chat. It survives switching to another chat.
export type Work = {
  draft: Draft
  file?: Upload
  answer?: number
  editing?: { id: number; draft: Draft }
}
export const blank: Work = { draft: { text: "", entities: [] } }

// In place of the text field where the user cannot write.
export function Silent({
  chat,
  report,
}: {
  chat: Dialog
  report: (text: string) => void
}) {
  const act = (action: Parameters<typeof command>[0]) => () =>
    void command(action).catch((e) => report(explain(e)))
  const channel = chat.kind === "channel"
  if (chat.kind !== "user" && !chat.member)
    return (
      <button
        className="read-only"
        onClick={act({
          kind: "dialog",
          chat: chat.id,
          action: { kind: "join" },
        })}
      >
        {channel ? "Подписаться" : "Вступить в группу"}
      </button>
    )
  if (!channel)
    return (
      <div className="read-only">
        {chat.kind === "group"
          ? "Писать здесь могут только администраторы"
          : "Сюда нельзя написать"}
      </div>
    )
  return (
    <button
      className="read-only"
      onClick={act({
        kind: "dialog",
        chat: chat.id,
        action: { kind: "mute", seconds: chat.muted ? 0 : 2147483647 },
      })}
    >
      {chat.muted ? "Включить звук" : "Выключить звук"}
    </button>
  )
}

// What is about to be sent, with a caption, as in Telegram.
const sending: Record<Format, string> = {
  photo: "Отправить фото",
  video: "Отправить видео",
  file: "Отправить файл",
}
function Attached({
  file,
  issue,
  busy,
  blocked,
  send,
  close,
  children,
}: {
  file: Upload
  issue: string
  busy: boolean
  blocked: boolean
  send: () => void
  close: () => void
  children: ReactNode
}) {
  const [broken, setBroken] = useState(false)
  return (
    <Sheet
      title={sending[file.format]}
      busy={busy}
      close={close}
      kind="attached"
    >
      {file.preview && !broken ? (
        <img
          className="attached-photo"
          src={file.preview}
          alt={file.name}
          onError={() => setBroken(true)}
        />
      ) : (
        <div className="attached-file">
          <Icon name={file.format} size={34} />
          <span>
            <b dir="auto">{file.name}</b>
            <small>{size(file.size)}</small>
          </span>
        </div>
      )}
      <div className="caption">{children}</div>
      {issue && <p role="alert">{issue}</p>}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button className="primary" disabled={blocked} onClick={send}>
          Отправить
        </button>
      </div>
    </Sheet>
  )
}

export function Composer({
  chat,
  work,
  change,
  messages,
  sent,
  gift,
  bot,
  keyboard,
  report,
}: {
  chat: Dialog
  work: Work
  change: (patch: (old: Work) => Work) => void
  messages: Message[]
  sent: () => void
  // Set when one of the two has turned the gift button on.
  gift?: () => void
  // The other side is a bot, it may have commands and a keyboard.
  bot: boolean
  keyboard: Keyboard | null
  report: (text: string) => void
}) {
  const s = useSettings()
  const editor = useRef<EditorHandle>(null)
  const caption = useRef<EditorHandle>(null)
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [issue, setIssue] = useState("")
  const [attach, setAttach] = useState<Point>()
  const [panel, setPanel] = useState(false)
  const [recording, setRecording] = useState<{ held?: Point }>()
  const [over, setOver] = useState(false)
  const [sticker, setSticker] = useState<number>()
  // The keyboard that was folded by hand.
  const [folded, setFolded] = useState(0)
  const { file, editing } = work
  const answer = messages.find((m) => m.id === work.answer)
  const edited = messages.find((m) => m.id === editing?.id)
  const draft = editing?.draft ?? work.draft
  const text = draft.text
  const limit = file || (edited && !edited.plain) ? 1024 : 4096
  const original: Draft | undefined = edited && {
    text: edited.caption ?? edited.text,
    entities: edited.entities ?? [],
  }
  const lost = !!work.answer && !answer
  const blocked =
    busy ||
    picking ||
    text.length > limit ||
    (editing
      ? !original ||
        (edited!.plain && !text.trim()) ||
        (original.text === text &&
          sameStyles(original.entities, draft.entities))
      : (!file && !text.trim()) || lost)
  const patch = (next: Partial<Work>) => change((old) => ({ ...old, ...next }))
  const write = (next: Draft) =>
    change((old) =>
      old.editing
        ? { ...old, editing: { ...old.editing, draft: next } }
        : { ...old, draft: next },
    )
  // On the phone the keyboard comes only when it is asked for.
  const focus = () => {
    if (!phone || "keys" in document.documentElement.dataset)
      editor.current?.focus()
  }
  useEffect(() => {
    if (!phone || work.answer || editing) editor.current?.focus()
  }, [work.answer, editing?.id])
  // A bot may ask for an answer to its message.
  useEffect(() => {
    if (keyboard?.force && messages.some((m) => m.id === keyboard.id))
      patch({ answer: keyboard.id })
  }, [keyboard?.id, keyboard?.force])
  // The caption takes the focus when the window with the file is there.
  // Then it goes back to the message line, so that the next words can be written at once.
  const had = useRef(false)
  useEffect(() => {
    if (!file && !had.current) return
    had.current = !!file
    const next = file ? caption : editor
    const timer = setTimeout(() => next.current?.focus())
    return () => clearTimeout(timer)
  }, [file?.token])
  // Letters that are typed past every field go into the message, as in Telegram.
  useEffect(() => {
    const typed = (e: KeyboardEvent) => {
      if ([...e.key].length !== 1 || e.key === " ") return
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const at = document.activeElement
      if (at?.closest("input, textarea, select, [contenteditable]")) return
      if (!document.querySelector("dialog[open]")) editor.current?.focus()
    }
    window.addEventListener("keydown", typed)
    return () => window.removeEventListener("keydown", typed)
  }, [])
  function discard() {
    patch({ file: undefined })
    if (file) command({ kind: "discard", chat: chat.id }).catch(() => {})
  }
  function leave() {
    if (editing) patch({ editing: undefined })
    else if (work.answer) patch({ answer: undefined })
    else return false
    return true
  }
  async function send() {
    if (blocked) return
    setBusy(true)
    setIssue("")
    try {
      if (editing) {
        await command({
          kind: "act",
          chat: chat.id,
          id: editing.id,
          action: { kind: "edit", ...draft },
        })
        patch({ editing: undefined })
      } else {
        await command({
          kind: "send",
          chat: chat.id,
          ...draft,
          answer: answer?.id,
          attachment: file?.token,
        })
        if (keyboard?.force && answer?.id === keyboard.id)
          command({ kind: "unkey", chat: chat.id }).catch(() => {})
        change(() => blank)
        if (file) command({ kind: "discard", chat: chat.id }).catch(() => {})
        sent()
      }
    } catch (e) {
      setIssue(
        editing
          ? "Telegram не принял правку. Проверьте права и соединение."
          : e === "file"
            ? "Файл изменился. Выберите его заново."
            : e === "topic"
              ? "Это общий чат канала. Ответьте на сообщение человека, чтобы написать именно ему."
              : e === "limit"
                ? "Лимит Telegram. Попробуйте позже."
                : "Не удалось отправить. Проверьте соединение и права в чате.",
      )
    } finally {
      setBusy(false)
      focus()
    }
  }
  async function extra(data: Recording | { kind: "sticker"; file: number }) {
    setIssue("")
    await command({ ...data, chat: chat.id, answer: answer?.id })
    patch({ answer: undefined })
    sent()
  }
  const sendSticker = (id: number) =>
    void extra({ kind: "sticker", file: id }).catch(() =>
      setIssue("Не удалось отправить стикер. Проверьте права в чате."),
    )
  async function choose(format: Format) {
    if (phone) {
      const kinds = {
        photo: "image/jpeg,image/png",
        video: "video/*",
        file: "",
      }
      return take(await pick(kinds[format]), format)
    }
    setPicking(true)
    setIssue("")
    try {
      const picked = await invoke<Upload | null>("choose_file", {
        format,
        chat: chat.id,
      })
      if (picked) patch({ file: picked })
    } catch (e) {
      setIssue(
        e === "photo"
          ? "Выберите JPG или PNG до 10 МБ или отправьте как файл."
          : e === "video"
            ? "Нужен MP4 с H.264. Другие форматы можно отправить как файл."
            : "Не удалось открыть файл.",
      )
    } finally {
      setPicking(false)
      focus()
    }
  }
  // A picture from the clipboard or a file dropped on the chat.
  async function take(given: File | undefined, format?: Format) {
    if (!given || picking || editing) return
    setPicking(true)
    setIssue("")
    try {
      if (given.size > 50 * 1024 * 1024) throw Error("size")
      const data = await base64(given)
      const picked = await invoke<Upload>("paste_file", {
        chat: chat.id,
        name: given.name || "image.png",
        data,
        plain: format === "file",
      })
      if (picked.format === "photo")
        picked.preview = `data:${given.type || "image/png"};base64,${data}`
      patch({ file: picked })
    } catch {
      setIssue(
        given.size > 50 * 1024 * 1024
          ? phone
            ? "Файл должен быть не больше 50 МБ."
            : "Файлы больше 50 МБ прикрепляйте скрепкой."
          : "Не удалось прикрепить файл.",
      )
    } finally {
      setPicking(false)
      focus()
    }
  }
  const latest = useRef(take)
  latest.current = take
  useEffect(() => {
    const chosen = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return
      const image = [...(e.clipboardData?.files ?? [])][0]
      if (!image) return
      e.preventDefault()
      void latest.current(image)
    }
    // Files are accepted over the whole conversation.
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files")
    const enter = (e: DragEvent) => files(e) && setOver(true)
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false)
    const drop = (e: DragEvent) => {
      setOver(false)
      if (files(e)) void latest.current(e.dataTransfer!.files[0])
    }
    window.addEventListener("paste", chosen)
    window.addEventListener("dragenter", enter)
    window.addEventListener("dragleave", leave)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("paste", chosen)
      window.removeEventListener("dragenter", enter)
      window.removeEventListener("dragleave", leave)
      window.removeEventListener("drop", drop)
    }
  }, [])
  const empty = !editing && !file && !text.trim()
  // What is answered or edited lies inside the same rounded field.
  const context = (editing || work.answer) && (
    <div className="context-line">
      <Icon name={editing ? "edit" : "reply"} />
      <span>
        <b>
          {editing
            ? "Редактирование"
            : "Ответ" + (answer && !answer.out ? " · " + answer.sender : "")}
        </b>
        <small dir="auto">
          {(editing ? edited : answer)?.text ?? "Сообщение больше недоступно"}
        </small>
      </span>
      <button
        className="flat"
        aria-label={editing ? "Отменить правку" : "Отменить ответ"}
        disabled={busy}
        onClick={leave}
      >
        <Icon name="close" size={20} />
      </button>
    </div>
  )
  const keys = keyboard && keyboard.rows.length > 0 ? keyboard : undefined
  return (
    <div className="composer">
      {over && (
        <div className="drop-hint">Отпустите, чтобы прикрепить файл</div>
      )}
      {issue && !file && (
        <p role="alert">
          {issue}
          <button
            className="flat"
            aria-label="Скрыть"
            onClick={() => setIssue("")}
          >
            <Icon name="close" size={16} />
          </button>
        </p>
      )}
      {file && !editing && (
        <Attached
          file={file}
          issue={issue}
          busy={busy}
          close={discard}
          blocked={blocked}
          send={() => void send()}
        >
          <Editor
            handle={caption}
            label="Подпись"
            value={draft}
            change={write}
            limit={limit}
            disabled={busy}
            send={() => void send()}
            ctrlEnter={s.ctrlEnter || phone}
          />
          {text.length > limit - 100 && (
            <small className="caption-left">{limit - text.length}</small>
          )}
        </Attached>
      )}
      {recording ? (
        <Recorder
          mode={s.round ? "round" : "voice"}
          held={recording.held}
          confirm={s.confirmVoice}
          context={context}
          cancel={() => setRecording(undefined)}
          send={async (data) => {
            await extra(data)
            setRecording(undefined)
          }}
        />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          {bot && <BotMenu chat={chat} sent={sent} report={report} />}
          <button
            type="button"
            className="flat round"
            disabled={picking || busy || !!editing}
            title="Прикрепить"
            aria-label="Прикрепить"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setAttach({ x: box.left, y: box.top - 6 })
            }}
          >
            <Icon name="clip" size={25} />
          </button>
          <div className="line-pill">
            {context}
            <div className="line-field">
              <Editor
                handle={editor}
                touched={() => phone && setPanel(false)}
                hint={keys && folded !== keys.id ? keys.hint : undefined}
                value={draft}
                change={write}
                limit={limit}
                disabled={busy}
                send={() => void send()}
                ctrlEnter={s.ctrlEnter || phone}
                escape={
                  editing || work.answer || panel
                    ? () => (panel ? setPanel(false) : void leave())
                    : undefined
                }
                previous={() => {
                  const mine = messages.findLast(
                    (m) =>
                      m.out &&
                      !m.deleted &&
                      m.state === "sent" &&
                      (m.plain || m.caption),
                  )
                  if (mine && !file)
                    patch({
                      editing: {
                        id: mine.id,
                        draft: {
                          text: mine.caption ?? mine.text,
                          entities: mine.entities ?? [],
                        },
                      },
                    })
                }}
              />
              {gift && empty && (
                <button
                  type="button"
                  className="flat"
                  aria-label="Отправить подарок"
                  title="Отправить подарок"
                  onClick={gift}
                >
                  <Icon name="gift" size={24} />
                </button>
              )}
              {keys && (
                <button
                  type="button"
                  className="flat"
                  aria-label="Кнопки бота"
                  title="Кнопки бота"
                  aria-expanded={folded !== keys.id}
                  onClick={() => setFolded(folded === keys.id ? 0 : keys.id)}
                >
                  <Icon name="keys" size={25} />
                </button>
              )}
              <button
                type="button"
                className="flat"
                aria-label="Эмодзи и стикеры"
                title="Эмодзи и стикеры"
                aria-expanded={panel}
                disabled={busy}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  // Emoji take the place of the keyboard.
                  if (phone)
                    (document.activeElement as HTMLElement | null)?.blur()
                  setPanel(!panel)
                }}
              >
                <Icon name="smile" size={25} />
              </button>
            </div>
          </div>
          {empty ? (
            <RecordButton
              round={s.round}
              disabled={busy || picking || lost}
              change={() => setSettings({ round: !s.round })}
              start={(held) => {
                setPanel(false)
                setRecording({ held })
              }}
            />
          ) : (
            <button
              className="flat round send"
              disabled={blocked}
              aria-label={editing ? "Сохранить" : "Отправить"}
              title={editing ? "Сохранить" : "Отправить"}
            >
              <Icon
                key={String(!!editing)}
                name={editing ? "check" : "send"}
                size={26}
              />
            </button>
          )}
        </form>
      )}
      {keys && folded !== keys.id && !recording && (
        <Keys chat={chat} keyboard={keys} sent={sent} report={report} />
      )}
      {text.length > limit - 100 && (
        <small className="counter">
          {text.length} / {limit}
        </small>
      )}
      {panel && (
        <EmojiPanel
          close={() => setPanel(false)}
          insert={(emoji, id) => editor.current?.insert(emoji, id)}
          sticker={(id) => {
            if (s.confirmSticker) return setSticker(id)
            setPanel(false)
            sendSticker(id)
          }}
        />
      )}
      {sticker !== undefined && (
        <Sheet
          title="Отправить стикер?"
          busy={false}
          kind="light"
          close={() => setSticker(undefined)}
        >
          <div className="buttons">
            <button onClick={() => setSticker(undefined)}>Отмена</button>
            <button
              className="primary"
              onClick={() => {
                setSticker(undefined)
                setPanel(false)
                sendSticker(sticker)
              }}
            >
              Отправить
            </button>
          </div>
        </Sheet>
      )}
      {attach && (
        <Menu
          title="Прикрепить"
          at={attach}
          close={() => setAttach(undefined)}
          items={[
            { icon: "photo", label: "Фото", run: () => void choose("photo") },
            { icon: "video", label: "Видео", run: () => void choose("video") },
            { icon: "file", label: "Файл", run: () => void choose("file") },
          ]}
        />
      )}
    </div>
  )
}
