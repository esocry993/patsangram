import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { command, explain, type Dialog } from "./inbox"
import { Shot } from "./LinkCard"
import type { Attachment } from "./Media"
import { inspect, WORD } from "./native"
import { PackSheet } from "./PackSheet"
import { Sheet } from "./Picker"
import { clean } from "./settings"
import { plural } from "./when"

type Invite = {
  kind: "invite"
  link: string
  title: string
  text: string
  members: number
  channel: boolean
  // Administrators decide who comes in.
  request: boolean
  paid: boolean
  photo: Attachment | null
  people: { id: number; title: string; avatar: number }[]
}
type BusinessDraft = {
  kind: "business"
  chat: number
  draft: string
  entities?: import("./format").Entity[]
}
type Found =
  | BusinessDraft
  | { kind: "chat"; chat: number; draft?: string }
  | { kind: "user"; user: number; draft?: string }
  | { kind: "message"; chat: number; id: number }
  | { kind: "pack"; id: string }
  | { kind: "room"; link: string }
  | { kind: "none" | "other" | "web" }
  | Invite

const own =
  /^(https?:\/\/)?([\w-]+\.)?(t\.me|telegram\.me|telegram\.dog)(\/|$)/i
// Links of Telegram are opened here and not in the browser.
export function Follow({
  chat,
  dialogs,
  person,
  search,
  room,
  business,
  report,
}: {
  business: (link: BusinessDraft) => void
  chat?: Dialog
  dialogs: Dialog[]
  person: (id: number) => void
  // A call of several people.
  room: (link: string) => void
  search: (text: string) => void
  report: (text: string) => void
}) {
  const [invite, setInvite] = useState<Invite>()
  const [pack, setPack] = useState<string>()
  async function follow(url: string) {
    let found: Found
    try {
      found = await inspect<Found>({ kind: "follow", url })
    } catch {
      return report("Не удалось открыть ссылку. Проверьте соединение.")
    }
    const fail = (e: unknown) => report(explain(e))
    if (found.kind === "business") now.current.business(found)
    else if (found.kind === "invite") setInvite(found)
    else if (found.kind === "pack") setPack(found.id)
    else if (found.kind === "room") room(found.link)
    else if (found.kind === "user") person(found.user)
    else if (found.kind === "message") {
      if (dialogs.some((d) => "chat" in found && d.id === found.chat))
        command({ kind: "jump", chat: found.chat, id: found.id }).catch(fail)
      else
        command({ kind: "visit", chat: found.chat })
          .then(async () => {
            if (found.kind === "message" && found.id)
              await command({ kind: "jump", chat: found.chat, id: found.id })
          })
          .catch(fail)
    } else if (found.kind === "chat") {
      // A person has a profile, a group or a channel is opened at once.
      if (found.chat > 0) person(found.chat)
      else command({ kind: "visit", chat: found.chat }).catch(fail)
    } else if (found.kind === "none")
      report("По этой ссылке ничего нет или она устарела.")
    else window.open(url, "_blank", "noopener,noreferrer")
  }
  const now = useRef({ follow, chat, search, report, business })
  now.current = { follow, chat, search, report, business }
  useEffect(() => {
    const pressed = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]")
      if (!a || a.hasAttribute("download") || !own.test(a.href)) return
      // The page has its own way to this chat.
      if (e.defaultPrevented) return
      e.preventDefault()
      void now.current.follow(a.href)
    }
    const word = (e: Event) => {
      const { follow, chat, search, report } = now.current
      const text = (e as CustomEvent<string>).detail
      if (text[0] === "@") void follow("https://t.me/" + text.slice(1))
      else if (text[0] === "/") {
        if (chat?.write)
          command({ kind: "send", chat: chat.id, text, entities: [] }).catch(
            (e) => report(explain(e)),
          )
      } else search(text)
    }
    document.addEventListener("click", pressed)
    window.addEventListener(WORD, word)
    return () => {
      document.removeEventListener("click", pressed)
      window.removeEventListener(WORD, word)
    }
  }, [])
  return (
    <>
      {invite && (
        <Enter
          invite={invite}
          report={report}
          close={() => setInvite(undefined)}
        />
      )}
      {pack && (
        <PackSheet
          key={pack}
          from={{ id: pack }}
          send={
            chat?.write
              ? (file) => command({ kind: "sticker", chat: chat.id, file })
              : undefined
          }
          report={report}
          close={() => setPack(undefined)}
        />
      )}
    </>
  )
}
function Enter({
  invite: i,
  report,
  close,
}: {
  invite: Invite
  report: (text: string) => void
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Sheet
      title={i.channel ? "Канал" : "Группа"}
      busy={busy}
      close={close}
      kind="light card enter"
    >
      {i.photo ? (
        <Shot file={i.photo} />
      ) : (
        <Avatar chat={{ id: 0, title: i.title, avatar: 0 }} />
      )}
      <h3 dir="auto">{clean(i.title)}</h3>
      <small>
        {i.channel
          ? plural(i.members, "подписчик", "подписчика", "подписчиков")
          : plural(i.members, "участник", "участника", "участников")}
      </small>
      {i.text && <p dir="auto">{i.text}</p>}
      {i.people.length > 0 && (
        <div className="enter-people">
          {i.people.slice(0, 5).map((p) => (
            <span key={p.id}>
              <Avatar chat={p} />
              <small>{clean(p.title)}</small>
            </span>
          ))}
        </div>
      )}
      {i.paid ? (
        <p className="note">Вход платный, его можно оформить в Telegram.</p>
      ) : (
        <button
          className="primary wide"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            command({ kind: "join", link: i.link })
              .catch((e) => report(explain(e)))
              .finally(close)
          }}
        >
          {i.request
            ? "Подать заявку"
            : i.channel
              ? "Подписаться"
              : "Вступить в группу"}
        </button>
      )}
    </Sheet>
  )
}
