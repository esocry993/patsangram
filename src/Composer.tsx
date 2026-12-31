import { useEffect, useMemo, useRef, useState } from "react"
import { account, invoke } from "./ipc"
import {
  Attached,
  lighten,
  type Format,
  type Manner,
  type Upload,
} from "./Attach"
import {
  command,
  explain,
  same,
  type Dialog,
  type How,
  type Keyboard,
  type Link,
  type Message,
  type Quote,
} from "./inbox"
import { HowMenu, Waiting } from "./Later"
import { BotMenu, Keys } from "./BotKeys"
import { sameStyles, type Draft } from "./format"
import { Editor, type EditorHandle } from "./RichText"
import { EmojiPanel } from "./EmojiPanel"
import { Icon } from "./icons"
import { Glimpse, type Attachment } from "./Media"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { quietly } from "./native"
import { usePerks } from "./perks"
import { Rewrite } from "./Rewrite"
import { DropArea, MOST } from "./Drop"
import { prepare, stage, preview, reaches, drop as dropFile } from "./paste"
import { useQuoted } from "./quoted"
import { RecordButton, Recorder, type Recording } from "./Recorder"
import { change as setSettings, useSettings } from "./settings"
import { Suggest } from "./Suggest"
export type { Upload } from "./Attach"

type Special = { kind: "sticker"; file: number } | { kind: "gif"; key: string }
// Everything unfinished in one chat. It survives switching to another chat.
export type Work = {
  draft: Draft
  files?: Upload[]
  manner?: Manner
  answer?: number
  // The part of the answered message, when only that is meant.
  quote?: Quote
  // The link that goes without a preview.
  plain?: string
  editing?: { id: number; draft: Draft }
}
const TOO_MANY = `За один раз отправляется до ${MOST} файлов, остальные не вошли.`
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
        {chat.thread
          ? "Вы не можете комментировать эту публикацию"
          : chat.kind === "group"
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
  // How many files are being carried over the window.
  const [carried, setOver] = useState(0)
  const over = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  // A sticker or a GIF that waits for a word of the user.
  const [asked, setAsked] = useState<Special>()
  // The keyboard that was folded by hand.
  const [folded, setFolded] = useState(0)
  const { files = [], editing, manner = {} } = work
  const answer = useQuoted(chat.id, work.answer ?? 0, messages)
  const [menu, setMenu] = useState<Point>()
  const [waiting, setWaiting] = useState(false)
  const [caret, setCaret] = useState(0)
  const keysOf = useRef<((e: React.KeyboardEvent) => boolean) | undefined>(
    undefined,
  )
  const edited = messages.find((m) => m.id === editing?.id)
  const draft = editing?.draft ?? work.draft
  const text = draft.text
  const { caption: under } = usePerks()
  const limit = files.length || (edited && !edited.plain) ? under : 4096
  const [rewriting, setRewriting] = useState(false)
  const original: Draft | undefined = edited && {
    text: edited.caption ?? edited.text,
    entities: edited.entities ?? [],
  }
  const lost = answer === null
  const blocked =
    busy ||
    picking ||
    text.length > limit ||
    (editing
      ? !original ||
        (edited!.plain && !text.trim()) ||
        (original.text === text &&
          sameStyles(original.entities, draft.entities))
      : (!files.length && !text.trim()) ||
        lost ||
        // It is not known yet how many of them there will be.
        files.some((f) => f.checking))
  const patch = (next: Partial<Work>) => change((old) => ({ ...old, ...next }))
  const write = (next: Draft) =>
    change((old) =>
      old.editing
        ? { ...old, editing: { ...old.editing, draft: next } }
        : { ...old, draft: next },
    )
  useEffect(() => editor.current?.focus(), [work.answer, editing?.id])
  // A bot may ask for an answer to its message.
  useEffect(() => {
    if (keyboard?.force && messages.some((m) => m.id === keyboard.id))
      patch({ answer: keyboard.id })
  }, [keyboard?.id, keyboard?.force])
  // The caption takes the focus when the window with the file is there.
  // Then it goes back to the message line, so that the next words can be written at once.
  const had = useRef(false)
  useEffect(() => {
    if (!files.length && !had.current) return
    had.current = files.length > 0
    const next = files.length ? caption : editor
    const timer = setTimeout(() => next.current?.focus())
    return () => clearTimeout(timer)
  }, [files.length > 0])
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
  const visible = useMemo(() => files.filter((f) => !f.checking), [files])
  // Two paste events can arrive before React renders the first one.
  const incoming = useRef(files)
  incoming.current = files
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // Work survives a chat or account change. Pick up unfinished tiles on return.
  useEffect(() => {
    let here = true
    for (const f of files) {
      if (!f.pending) continue
      void f.pending.ready.then((result) => {
        if (!here) return
        if (result === null) setIssue("Не удалось прикрепить файл.")
        change((old) => {
          const left = old.files?.flatMap((item) =>
            item.token !== f.token ? [item] : result ? [result] : [],
          )
          return {
            ...old,
            files: left,
            ...(left?.length ? {} : { manner: undefined }),
          }
        })
      })
    }
    return () => {
      here = false
    }
  }, [files])
  function discard(one?: Upload) {
    if (busy) return
    for (const file of one ? [one] : files) file.pending?.cancel()
    const left = one ? files.filter((f) => f.token !== one.token) : []
    patch({ files: left, ...(left.length ? {} : { manner: undefined }) })
    // Files in another topic or the group itself share the chat id.
    for (const file of one ? [one] : files)
      if (!file.pending)
        command({ kind: "discard", chat: chat.id, token: file.token }).catch(
          () => {},
        )
  }
  function leave() {
    if (editing) patch({ editing: undefined })
    else if (work.answer) patch({ answer: undefined, quote: undefined })
    else return false
    return true
  }
  async function send(how?: How) {
    // What was pasted a moment ago may not be on the screen yet.
    if (blocked || incoming.current.some((f) => f.checking)) return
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
        const selected = incoming.current
        const ready = selected.length
          ? await Promise.all(
              selected.map((file) => file.pending?.ready ?? file),
            )
          : []
        if (!mounted.current) return
        if (ready.includes(null)) {
          setIssue("Не удалось прикрепить файл.")
          return
        }
        const attachments = ready.flatMap((f) => (f ? [f.token] : []))
        if (selected.length && !attachments.length) return
        await command({
          kind: "send",
          thread: chat.thread,
          chat: chat.id,
          ...draft,
          answer: work.answer,
          quote: work.quote,
          attachments,
          ...manner,
          plain: !!work.plain,
          how,
        })
        if (keyboard?.force && work.answer === keyboard.id)
          command({ kind: "unkey", chat: chat.id }).catch(() => {})
        change(() => blank)
        for (const token of attachments)
          command({ kind: "discard", chat: chat.id, token }).catch(() => {})
        // What waits for its time does not appear in the chat.
        if (how?.at) report("Сообщение ждёт своего времени.")
        else sent()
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
      editor.current?.focus()
    }
  }
  async function extra(data: Recording | Special) {
    setIssue("")
    await command({
      ...data,
      chat: chat.id,
      thread: chat.thread,
      answer: work.answer,
    })
    patch({ answer: undefined, quote: undefined })
    sent()
  }
  const sendSpecial = (what: Special) => {
    setAsked(undefined)
    setPanel(false)
    void extra(what).catch(() =>
      setIssue(
        `Не удалось отправить ${what.kind === "gif" ? "GIF" : "стикер"}. Проверьте права в чате.`,
      ),
    )
  }
  const offer = s.confirmSticker ? setAsked : sendSpecial
  async function choose(format: Format | "any") {
    setPicking(true)
    setIssue("")
    try {
      const picked = await invoke<Upload[]>("choose_file", {
        format,
        chat: chat.id,
      })
      await put(picked)
    } catch (e) {
      setIssue(
        e === "photo"
          ? "Фото бывают JPG или PNG до 10 МБ. Другое отправьте как файл."
          : e === "video"
            ? "Нужен MP4 с H.264. Другие форматы можно отправить как файл."
            : "Не удалось открыть файл.",
      )
    } finally {
      setPicking(false)
      editor.current?.focus()
    }
  }
  // New files stand after those that are here already.
  async function put(chosen: Upload[]) {
    const picked = chosen.slice(0, Math.max(0, MOST - files.length))
    const extra = chosen.slice(picked.length)
    for (const f of extra) dropFile(account(), chat.id, f.token)
    if (extra.length) setIssue(TOO_MANY)
    if (!picked.length) return
    const many = picked.length + files.length > 1
    const light = await Promise.all(picked.map((f) => lighten(f, many)))
    change((old) => ({
      ...old,
      editing: undefined,
      files: [...(old.files ?? []), ...light],
    }))
  }
  // A photo that was drawn on is a new file of the program, the chosen one is not touched.
  async function edit(file: Upload, picture: Blob) {
    const slot = account()
    const made = await stage(
      chat.id,
      file.name.replace(/\.\w+$/, "") + ".jpg",
      picture,
      slot,
    )
    // Telegram takes no photo that is a thin strip.
    if (made.format !== "photo") {
      dropFile(slot, chat.id, made.token)
      throw Error("photo")
    }
    made.row = file.row ?? file.token
    made.preview = await preview(picture, files.length > 1)
    if (!mounted.current) {
      dropFile(slot, chat.id, made.token)
      return
    }
    change((old) => ({
      ...old,
      files: old.files?.map((f) => (f.token === file.token ? made : f)),
    }))
    dropFile(slot, chat.id, file.token)
  }
  // Ctrl+V pressed twice in a hurry, or held, is one paste even when the first is ready.
  const pasted = useRef<{ at: number; files: File[] }>({ at: 0, files: [] })
  // Pictures from the clipboard or files dropped on the chat.
  function take(all: File[], paste = false) {
    if (!all.length || picking || editing || busy) return
    const current = incoming.current
    // A second Ctrl+V can arrive after just the first file of a batch has finished.
    const batches = new Set(
      current.flatMap((f) => (f.pending ? [f.pending.batch] : [])),
    )
    const now = performance.now()
    const hurry =
      paste && current.length && now - pasted.current.at < 700
        ? pasted.current.files
        : []
    const previous = paste
      ? [...new Set([...hurry, ...[...batches].flatMap((batch) => [...batch])])]
      : []
    const batch = new Set<File>()
    const added: Upload[] = []
    const show = (token: string, preview?: string) =>
      change((old) => ({
        ...old,
        files: old.files?.map((f) =>
          f.token === token ? { ...f, checking: false, preview } : f,
        ),
      }))
    // By its path a file of any size is taken, by its bytes only a small one.
    const light = all.filter((f) => reaches() || f.size <= 50 * 1024 * 1024)
    const heavy = all.filter((f) => !light.includes(f)).map((f) => f.name)
    const room = Math.max(0, MOST - current.length)
    const notes: string[] = []
    if (heavy.length)
      notes.push(
        `Больше 50 МБ: ${heavy.slice(0, 3).join(", ")}${heavy.length > 3 ? ` и ещё ${heavy.length - 3}` : ""}. Такие прикрепляйте ${current.length || light.length ? "кнопкой «Добавить»" : "скрепкой"}.`,
      )
    if (light.length > room) notes.push(TOO_MANY)
    setIssue(notes.join(" "))
    if (paste)
      pasted.current = { at: now, files: [...hurry, ...light.slice(0, room)] }
    for (const given of light.slice(0, room))
      added.push(
        prepare(
          chat.id,
          given,
          current.length + all.length > 1,
          batch,
          previous,
          show,
        ),
      )
    if (!added.length) return
    incoming.current = [...current, ...added]
    change((old) => ({ ...old, files: [...(old.files ?? []), ...added] }))
  }
  const latest = useRef(take)
  latest.current = take
  const closed = useRef(false)
  closed.current = picking || busy || !!editing || !!recording
  useEffect(() => {
    const chosen = (e: ClipboardEvent) => {
      // More pictures may be added while the window with the first ones is open.
      if (document.querySelector("dialog[open]:not(.attached)")) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      latest.current(files, true)
    }
    // Files are accepted over the whole conversation.
    // Not while something else is open or being done: then a drop would be lost.
    const files = (e: DragEvent) =>
      !!e.dataTransfer?.types.includes("Files") &&
      !closed.current &&
      !document.querySelector("dialog[open]:not(.attached)")
    // Over the list of chats they would go to a chat that nobody meant.
    const inside = (e: DragEvent) => {
      const box = root.current?.closest(".conversation")
      const r = box?.getBoundingClientRect()
      const [x, y] = [e.clientX, e.clientY]
      return !!r && x >= r.left && x < r.right && y >= r.top && y < r.bottom
    }
    // Windows tells about what is carried several times in a second, even when it stands.
    // When it falls silent, somebody has taken it away without a word.
    let silent = 0
    const show = (n: number) => {
      clearTimeout(silent)
      if (n) silent = window.setTimeout(() => show(0), 1500)
      if (over.current === n) return
      over.current = n
      setOver(n)
    }
    const move = (e: DragEvent) => {
      if (!files(e)) return
      const here = inside(e)
      const room = incoming.current.length < MOST
      e.preventDefault()
      e.dataTransfer!.dropEffect = here && room ? "copy" : "none"
      show(here ? e.dataTransfer!.items.length || 1 : 0)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && show(0)
    const drop = (e: DragEvent) => {
      show(0)
      if (!files(e) || !inside(e)) return
      latest.current([...e.dataTransfer!.files])
      // The folder they came from stays in front of the window with the files.
      void invoke("summon", { here: true }).catch(() => {})
    }
    // While something is carried there are neither keys nor a pointer. When they come, it
    // is over, even if nobody has told so. Escape belongs to it and to nothing below.
    const key = (e: KeyboardEvent) => {
      if (!over.current) return
      show(0)
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const point = () => over.current && show(0)
    const end = new AbortController()
    const { signal } = end
    window.addEventListener("paste", chosen, { signal })
    window.addEventListener("dragenter", move, { signal })
    window.addEventListener("dragover", move, { signal })
    window.addEventListener("dragleave", leave, { signal })
    window.addEventListener("drop", drop, { signal })
    window.addEventListener("pointermove", point, { signal })
    window.addEventListener("keydown", key, { signal, capture: true })
    return () => {
      clearTimeout(silent)
      end.abort()
    }
  }, [])
  const empty = !editing && !files.length && !text.trim()
  useDraft(chat, work, change)
  const link = useLink(editing || files.length ? "" : text)
  const shown = link && work.plain !== link.url ? link : undefined
  // What is answered or edited lies inside the same rounded field.
  const context = (editing || work.answer) && (
    <div className="context-line">
      <Icon name={editing ? "edit" : "reply"} />
      <Glimpse of={editing ? edited : answer} />
      <span>
        <b>
          {editing
            ? "Редактирование"
            : (work.quote ? "Ответ на цитату" : "Ответ") +
              (answer && !answer.out ? " · " + answer.sender : "")}
        </b>
        <small dir="auto">
          {editing
            ? (edited?.text ?? "Сообщение больше недоступно")
            : (work.quote?.text ??
              (answer
                ? answer.text
                : lost
                  ? "Сообщение больше недоступно"
                  : "…"))}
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
  const behind = shown && !editing && (
    <div className="context-line">
      <Icon name="link" />
      <span>
        <b dir="auto">{shown.site || shown.title || "Ссылка"}</b>
        <small dir="auto">
          {shown.site ? shown.title || shown.text : shown.text}
        </small>
      </span>
      <button
        type="button"
        className="flat"
        aria-label="Без предпросмотра ссылки"
        title="Без предпросмотра ссылки"
        onClick={() => patch({ plain: shown.url })}
      >
        <Icon name="close" size={20} />
      </button>
    </div>
  )
  const keys = keyboard && keyboard.rows.length > 0 ? keyboard : undefined
  return (
    <div className="composer" ref={root}>
      {!editing && !recording && !files.length && (
        <Suggest
          chat={chat}
          bot={bot}
          text={text}
          caret={caret}
          keys={keysOf}
          choose={(row) => {
            if (!row.shortcut)
              return editor.current?.complete(row.from, row.text, row.entity)
            if (busy) return
            setBusy(true)
            setIssue("")
            command({
              kind: "set",
              name: "sendQuickReplyShortcutMessages",
              args: {
                chat_id: chat.id,
                shortcut_id: row.shortcut,
                sending_id: 0,
              },
            })
              .then(() => {
                change((old) => (old.draft.text === text ? blank : old))
                sent()
              })
              .catch((e) => setIssue(explain(e)))
              .finally(() => {
                setBusy(false)
                editor.current?.focus()
              })
          }}
        />
      )}
      <DropArea count={carried} held={files.length} />
      {issue && !visible.length && (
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
      {visible.length > 0 && !editing && (
        <Attached
          files={visible}
          checking={visible.length < files.length}
          full={files.length >= MOST}
          back={() => caption.current?.focus()}
          chat={chat}
          manner={manner}
          change={(manner) => patch({ manner })}
          issue={issue}
          busy={busy}
          close={() => discard()}
          remove={discard}
          edit={edit}
          add={() => void choose("any")}
          insert={(emoji, id) => caption.current?.insert(emoji, id)}
          blocked={blocked}
          send={(how) => void send(how)}
        >
          <Editor
            handle={caption}
            label="Подпись"
            value={draft}
            change={write}
            limit={limit}
            disabled={busy}
            send={() => void send()}
            ctrlEnter={s.ctrlEnter}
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
            {behind}
            <div className="line-field">
              <Editor
                handle={editor}
                keys={keysOf}
                moved={setCaret}
                hint={keys && folded !== keys.id ? keys.hint : undefined}
                value={draft}
                change={write}
                limit={limit}
                disabled={busy}
                send={() => void send()}
                ctrlEnter={s.ctrlEnter}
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
                      !m.rich &&
                      (m.plain || m.caption),
                  )
                  if (mine && !files.length)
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
              {chat.scheduled && !text && (
                <button
                  type="button"
                  className="flat"
                  aria-label="Отложенные сообщения"
                  title="Отложенные сообщения"
                  onClick={() => setWaiting(true)}
                >
                  <Icon name="later" size={24} />
                </button>
              )}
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
                onClick={() => setPanel(!panel)}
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
              onContextMenu={(e) => {
                e.preventDefault()
                if (!blocked && !editing)
                  setMenu({
                    x: e.clientX,
                    // Above the button, it stays seen.
                    y: e.currentTarget.getBoundingClientRect().top - 6,
                  })
              }}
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
          chat={chat.id}
          sticker={(file) => offer({ kind: "sticker", file })}
          gif={(file: Attachment) => offer({ kind: "gif", key: file.key })}
        />
      )}
      {menu && (
        <HowMenu
          at={menu}
          chat={chat}
          text={visible.length ? "" : text}
          send={(how) => void send(how)}
          rewrite={text.trim() ? () => setRewriting(true) : undefined}
          close={() => setMenu(undefined)}
        />
      )}
      {rewriting && (
        <Rewrite draft={draft} take={write} close={() => setRewriting(false)} />
      )}
      {waiting && (
        <Waiting chat={chat} report={report} close={() => setWaiting(false)} />
      )}
      {asked && (
        <Sheet
          title={asked.kind === "gif" ? "Отправить GIF?" : "Отправить стикер?"}
          busy={false}
          kind="light"
          close={() => setAsked(undefined)}
        >
          <div className="buttons">
            <button onClick={() => setAsked(undefined)}>Отмена</button>
            <button className="primary" onClick={() => sendSpecial(asked)}>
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
            {
              icon: "photo",
              label: "Фото и видео",
              run: () => void choose("photo"),
            },
            { icon: "file", label: "Файлы", run: () => void choose("file") },
          ]}
        />
      )}
    </div>
  )
}

// The unfinished message goes to the other devices of the user, and comes from them.
function useDraft(
  chat: Dialog,
  work: Work,
  change: (patch: (old: Work) => Work) => void,
) {
  const mine = { ...work.draft, answer: work.answer ?? 0 }
  const theirs = {
    text: chat.draft?.text ?? "",
    entities: chat.draft?.entities ?? [],
    answer: chat.draft?.answer ?? 0,
  }
  // What Telegram knows about it for sure.
  const known = useRef(theirs)
  // What was saved and has not come back yet. The echoes come late and one by one, and none
  // of them may bring back words that are changed or sent by now.
  const told = useRef<{ draft: typeof mine; at: number }[]>([])
  useEffect(() => {
    const now = Date.now()
    told.current = told.current.filter((t) => now - t.at < 20000)
    const place = told.current.findIndex((t) => same(t.draft, theirs))
    if (place >= 0) {
      told.current.splice(0, place + 1)
      if (!told.current.length) known.current = theirs
      return
    }
    const untouched = same(mine, known.current) || (!mine.text && !mine.answer)
    known.current = theirs
    if (untouched && !same(mine, theirs))
      change((old) => ({
        ...old,
        draft: { text: theirs.text, entities: theirs.entities },
        answer: theirs.answer || undefined,
      }))
    // The thread draft is the one from getMessageThread, read once on entry.
    // A later change of the group must not bring back words already sent.
  }, [chat.thread ?? chat.draft])
  const save = useRef(() => {})
  save.current = () => {
    if (same(mine, known.current)) return
    known.current = mine
    told.current.push({ draft: mine, at: Date.now() })
    command({
      kind: "draft",
      thread: chat.thread,
      chat: chat.id,
      text: mine.text,
      entities: mine.entities,
      answer: mine.answer || undefined,
    }).catch(() => {})
  }
  useEffect(() => {
    const timer = setTimeout(() => save.current(), 1500)
    return () => clearTimeout(timer)
  }, [work.draft, work.answer])
  useEffect(() => () => save.current(), [])
}

const address =
  /(https?:\/\/|www\.)[^\s]+|(^|\s)[\p{L}\d-]+(\.[\p{L}\d-]+)*\.(com|ru|org|net|me|io|dev|app|рф|tv|gg|ai|co)(\/\S*)?(?=\s|$)/iu
// What the first link of the text will show under the message.
function useLink(text: string) {
  const first = address.exec(text)?.[0].trim()
  const [link, setLink] = useState<Link>()
  useEffect(() => {
    if (!first) return setLink(undefined)
    let live = true
    const timer = setTimeout(
      () =>
        quietly<Link | null>({ kind: "preload", text: first })
          .then((l) => live && setLink(l ?? undefined))
          .catch(() => live && setLink(undefined)),
      500,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [first])
  return first ? link : undefined
}
