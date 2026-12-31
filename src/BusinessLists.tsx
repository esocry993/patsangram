import { useState } from "react"
import { Group } from "./Options"
import { Icon } from "./icons"
import { set } from "./inbox"
import { plural } from "./when"
import { Form, changed, useData, type PageProps } from "./BusinessForm"
import {
  add,
  edit,
  formatted,
  links,
  messages,
  regular,
  replies,
  type Link,
  type Reply,
  type Message,
} from "./businessData"

export function Replies(page: PageProps) {
  const { data, status, refresh } = useData(replies)
  const [active, open] = useState<Reply | null>()
  if (active !== undefined)
    return (
      <ReplyEditor
        page={page}
        list={data ?? []}
        old={active}
        done={() => {
          open(undefined)
          refresh()
        }}
      />
    )
  return (
    <>
      {status}
      <Group>
        {data?.filter(regular).map((r) => (
          <button className="row plain" key={r.id} onClick={() => open(r)}>
            <span>
              /{r.name}
              <small>{r.text}</small>
            </span>
            <em>{plural(r.count, "сообщение", "сообщения", "сообщений")}</em>
          </button>
        ))}
        <button className="wide" onClick={() => open(null)}>
          Создать ответ
        </button>
      </Group>
    </>
  )
}
function ReplyEditor({
  page,
  list,
  old,
  done,
}: {
  page: PageProps
  list: Reply[]
  old: Reply | null
  done: () => void
}) {
  const { data, status } = useData(async () => (old ? messages(old.id) : []))
  const [name, write] = useState(old?.name ?? "")
  const [draft, update] = useState<Message[]>()
  const rows = draft ?? data ?? []
  const [value, type] = useState("")
  const [added, markAdded] = useState(false)
  const [savedName, renamed] = useState(old?.name ?? "")
  const [savedRows, record] = useState<Message[]>()
  const previous = savedRows ?? data ?? []
  const taken =
    !!name &&
    (/^(hello|away)$/i.test(name) ||
      list.some(
        (r) => r.id !== old?.id && r.name.toLowerCase() === name.toLowerCase(),
      ))
  const dirty = name !== savedName || changed(rows, previous) || !!value.trim()
  async function save() {
    if (old && name !== savedName) {
      await set("setQuickReplyShortcutName", { shortcut_id: old.id, name })
      renamed(name)
    }
    for (const m of rows) {
      const original = previous.find((o) => o.id === m.id)
      if (old && original && original.text !== m.text) {
        await edit(old.id, original, m.text)
        record((current) =>
          (current ?? previous).map((o) => (o.id === m.id ? m : o)),
        )
      }
    }
    if (value.trim()) {
      await add(name, value)
      markAdded(true)
      type("")
    }
    const removed = previous
      .filter((m) => !rows.some((r) => r.id === m.id))
      .map((m) => m.id)
    if (old && removed?.length)
      await set("deleteQuickReplyShortcutMessages", {
        shortcut_id: old.id,
        message_ids: removed,
      })
  }
  return (
    <Form
      page={page}
      dirty={dirty}
      ready={
        !!data &&
        !!name &&
        !taken &&
        !!(rows.length || value.trim() || added) &&
        rows.every((m) => !m.editable || !!m.text.trim())
      }
      save={save}
      after={done}
      question="Удалить быстрый ответ?"
      remove={
        old
          ? () => set("deleteQuickReplyShortcut", { shortcut_id: old.id })
          : undefined
      }
    >
      {status}
      <label>
        Короткое имя
        <input
          maxLength={32}
          value={name}
          onChange={(e) =>
            write(e.target.value.replace(/[^\p{L}\p{N}_]/gu, ""))
          }
        />
      </label>
      {taken && <p role="alert">Это имя уже используется. Выберите другое.</p>}
      {rows.map((m, i) => (
        <div className="reply-line" key={m.id}>
          {m.editable ? (
            <textarea
              aria-label={"Сообщение " + (i + 1)}
              rows={2}
              maxLength={4096}
              value={m.text}
              onChange={(e) =>
                update(
                  rows.map((r) =>
                    r === m ? { ...m, text: e.target.value } : r,
                  ),
                )
              }
            />
          ) : (
            <span>{m.text}</span>
          )}
          <button
            className="flat"
            aria-label="Убрать сообщение"
            onClick={() => update(rows.filter((r) => r !== m))}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      <label>
        {old ? "Добавить сообщение" : "Сообщение"}
        <textarea
          rows={2}
          maxLength={4096}
          value={value}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <button
        className="wide"
        onClick={() => (dirty ? page.guard.current?.(done) : done())}
      >
        К списку ответов
      </button>
    </Form>
  )
}
function Copy({ url }: { url: string }) {
  const [note, show] = useState("")
  return (
    <button
      className="wide business-copy"
      title={url}
      onClick={() =>
        navigator.clipboard
          .writeText(url)
          .then(() => show("Скопировано"))
          .catch(() => show("Не удалось скопировать"))
      }
    >
      {note || "Скопировать " + url.replace(/^https?:\/\//, "")}
    </button>
  )
}
export function Links(page: PageProps) {
  const { data, status, refresh } = useData(links)
  const [active, open] = useState<Link | null>()
  if (active !== undefined)
    return (
      <LinkEditor
        page={page}
        old={active}
        done={() => {
          open(undefined)
          refresh()
        }}
      />
    )
  return (
    <>
      {status}
      <Group>
        {data?.map((l) => (
          <button key={l.link} className="row plain" onClick={() => open(l)}>
            <span>
              {l.title || l.link}
              <small>{l.text?.text}</small>
            </span>
            <em>{plural(l.view_count, "переход", "перехода", "переходов")}</em>
          </button>
        ))}
        <button className="wide" onClick={() => open(null)}>
          Создать ссылку
        </button>
      </Group>
      {page.username && (
        <Group title="Простая ссылка">
          <Copy url={"https://t.me/" + page.username} />
        </Group>
      )}
    </>
  )
}
function LinkEditor({
  page,
  old,
  done,
}: {
  page: PageProps
  old: Link | null
  done: () => void
}) {
  const [title, name] = useState(old?.title ?? "")
  const [value, type] = useState(old?.text?.text ?? "")
  const dirty =
    title !== (old?.title ?? "") || value !== (old?.text?.text ?? "")
  return (
    <Form
      page={page}
      dirty={dirty}
      after={done}
      save={() =>
        set(old ? "editBusinessChatLink" : "createBusinessChatLink", {
          link: old?.link,
          link_info: {
            "@type": "inputBusinessChatLink",
            title: title.trim(),
            text: formatted(value, old?.text),
          },
        })
      }
      remove={
        old
          ? () => set("deleteBusinessChatLink", { link: old.link })
          : undefined
      }
      question="Удалить ссылку?"
    >
      <label>
        Название, видно только вам
        <input
          maxLength={32}
          value={title}
          onChange={(e) => name(e.target.value)}
        />
      </label>
      <label>
        Набранный текст
        <textarea
          rows={3}
          maxLength={4096}
          value={value}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      {old && <Copy url={old.link} />}
      <button
        className="wide"
        onClick={() => (dirty ? page.guard.current?.(done) : done())}
      >
        К списку ссылок
      </button>
    </Form>
  )
}
