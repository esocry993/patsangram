import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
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
import { setPanel as holdRoom } from "./keys"
import { Icon } from "./icons"
import { phone, pick } from "./phone"
import type { Attachment } from "./Media"
import { Menu } from "./Menu"
import { Sheet, type Point } from "./Picker"
import { forgetChosen, handOver, LARGEST, untouched } from "./give"
import { base64, quietly } from "./native"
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
  useLayoutEffect(() => holdRoom(panel), [panel])
  useLayoutEffect(() => () => holdRoom(false), [])
  // The panel goes when the keyboard has covered it.
  const covered = useRef(0)
  const uncover = () => {
    clearTimeout(covered.current)
    covered.current = window.setTimeout(() => setPanel(false), 380)
  }
  useEffect(() => () => clearTimeout(covered.current), [])
  const [recording, setRecording] = useState<{ held?: Point }>()
  const [over, setOver] = useState(false)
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
  const limit = files.length || (edited && !edited.plain) ? 1024 : 4096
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
      : (!files.length && !text.trim()) || lost)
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
  function discard(one?: Upload) {
    const left = one ? files.filter((f) => f !== one) : []
    forgetChosen(one ? [one] : files)
    patch({ files: left, ...(left.length ? {} : { manner: undefined }) })
    command({ kind: "discard", chat: chat.id, token: one?.token }).catch(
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
          answer: work.answer,
          quote: work.quote,
          attachments: manner?.raw
            ? await untouched(files, chat.id)
            : files.map((f) => f.token),
          ...manner,
          plain: !!work.plain,
          how,
        })
        if (keyboard?.force && work.answer === keyboard.id)
          command({ kind: "unkey", chat: chat.id }).catch(() => {})
        change(() => blank)
        forgetChosen(files)
        if (files.length)
          command({ kind: "discard", chat: chat.id }).catch(() => {})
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
      focus()
    }
  }
  async function extra(data: Recording | Special) {
    setIssue("")
    await command({ ...data, chat: chat.id, answer: work.answer })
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
  async function choose(format: Format) {
    if (phone) {
      const kinds = {
        photo: "image/jpeg,image/png,video/mp4,video/quicktime",
        video: "video/*",
        file: "",
      }
      return take(await pick(kinds[format], true), format)
    }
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
      focus()
    }
  }
  // New files stand after those that are here already.
  async function put(picked: Upload[]) {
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
    const data = await base64(picture)
    const made = await invoke<Upload>("paste_file", {
      chat: chat.id,
      name: file.name.replace(/\.\w+$/, "") + ".jpg",
      data,
    })
    const drop = (token: string) =>
      command({ kind: "discard", chat: chat.id, token }).catch(() => {})
    // Telegram takes no photo that is a thin strip.
    if (made.format !== "photo") {
      void drop(made.token)
      throw Error("photo")
    }
    made.preview = "data:image/jpeg;base64," + data
    const light = await lighten(made, files.length > 1)
    change((old) => ({
      ...old,
      files: old.files?.map((f) => (f.token === file.token ? light : f)),
    }))
    void drop(file.token)
  }
  // Pictures from the clipboard or files dropped on the chat.
  async function take(all: File[], format?: Format) {
    if (!all.length || picking || editing) return
    setPicking(true)
    setIssue("")
    for (const given of all.slice(0, 50))
      if (!(await bring(given, format === "file"))) break
    setPicking(false)
    focus()
  }
  async function bring(given: File, plain: boolean) {
    try {
      if (given.size > LARGEST) throw Error("size")
      const slow = given.size > 24 * 1024 * 1024
      // The phone makes a smaller one of it, see film.rs.
      const film = phone && !plain && given.type.startsWith("video/")
      const picked = await handOver(given, chat.id, plain, (part) => {
        if (film && part === 1) setIssue("Готовим видео…")
        else if (slow) setIssue(`Готовим файл… ${Math.round(part * 100)} %`)
      })
      if (slow || film) setIssue("")
      await put([picked])
      return true
    } catch (e) {
      setIssue(
        given.size > LARGEST
          ? "Telegram не примет файл больше 2 ГБ."
          : e === "video"
            ? "Не удалось подготовить видео. Не сворачивайте программу и попробуйте ещё раз или отправьте его как файл."
            : "Не удалось прикрепить файл.",
      )
    }
  }
  const latest = useRef(take)
  latest.current = take
  useEffect(() => {
    const chosen = (e: ClipboardEvent) => {
      // More pictures may be added while the window with the first ones is open.
      if (document.querySelector("dialog[open]:not(.attached)")) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      void latest.current(files)
    }
    // Files are accepted over the whole conversation.
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files")
    const enter = (e: DragEvent) => files(e) && setOver(true)
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false)
    const drop = (e: DragEvent) => {
      setOver(false)
      if (files(e)) void latest.current([...e.dataTransfer!.files])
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
  const empty = !editing && !files.length && !text.trim()
  useDraft(chat, work, change)
  const link = useLink(editing || files.length ? "" : text)
  const shown = link && work.plain !== link.url ? link : undefined
  // What is answered or edited lies inside the same rounded field.
  const context = (editing || work.answer) && (
    <div className="context-line">
      <Icon name={editing ? "edit" : "reply"} />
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
    <div className="composer">
      {!editing && !recording && !files.length && (
        <Suggest
          chat={chat}
          bot={bot}
          text={text}
          caret={caret}
          keys={keysOf}
          choose={(row) =>
            editor.current?.complete(row.from, row.text, row.entity)
          }
        />
      )}
      {over && (
        <div className="drop-hint">Отпустите, чтобы прикрепить файл</div>
      )}
      {issue && !files.length && (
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
      {files.length > 0 && !editing && (
        <Attached
          files={files}
          chat={chat}
          manner={manner}
          change={(manner) => patch({ manner })}
          issue={issue}
          busy={busy}
          close={() => discard()}
          remove={discard}
          edit={edit}
          add={() =>
            void choose(
              files.every((f) => f.format === "file") ? "file" : "photo",
            )
          }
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
            {behind}
            <div className="line-field">
              <Editor
                handle={editor}
                touched={() => phone && panel && uncover()}
                keys={keysOf}
                moved={setCaret}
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
              onContextMenu={(e) => {
                e.preventDefault()
                if (!blocked && !editing)
                  setMenu({ x: e.clientX, y: e.clientY })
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
          send={(how) => void send(how)}
          close={() => setMenu(undefined)}
        />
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
  useEffect(() => {
    const untouched = same(mine, known.current) || (!mine.text && !mine.answer)
    known.current = theirs
    if (untouched && !same(mine, theirs))
      change((old) => ({
        ...old,
        draft: { text: theirs.text, entities: theirs.entities },
        answer: theirs.answer || undefined,
      }))
  }, [chat.draft])
  const save = useRef(() => {})
  save.current = () => {
    if (same(mine, known.current)) return
    known.current = mine
    command({
      kind: "draft",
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
  // A phone stops the program soon after it is left, the text must not wait for the timer.
  useEffect(() => {
    const left = () => document.hidden && save.current()
    document.addEventListener("visibilitychange", left)
    return () => document.removeEventListener("visibilitychange", left)
  }, [])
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
