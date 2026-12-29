import { useEffect, useRef, useState, type ReactNode } from "react"
import { explain, set } from "./inbox"
import { Sheet } from "./Picker"
import { clean } from "./settings"

// What Telegram tells about a member of a group or a channel.
export type Rank = {
  role?: string
  // The own title of an administrator, or the tag of a member.
  tag?: string
  // Whether this account may take the member out, see Dialogs::may_remove.
  kick?: boolean
}
export const sender = (id: number) =>
  id > 0
    ? { "@type": "messageSenderUser", user_id: id }
    : { "@type": "messageSenderChat", chat_id: id }

const usual: Record<string, string> = { owner: "владелец", admin: "админ" }
// One line of a list: the person, the title in its own colour, and above the title, while the
// cursor is here, the way to take this person out. Nothing moves the lines around.
export function Crewman({
  who,
  press,
  kick,
  children,
}: {
  who: Rank & { title: string }
  press: (e: React.MouseEvent) => void
  kick: () => void
  children: ReactNode
}) {
  const title = who.tag || usual[who.role ?? ""]
  return (
    <div className="crewman" data-kick={who.kick ? "" : undefined}>
      <button
        type="button"
        onClick={press}
        onContextMenu={(e) => {
          e.preventDefault()
          press(e)
        }}
      >
        {children}
        {(title || who.kick) && (
          <span className="rank">
            {title && (
              <em
                className="role"
                data-role={who.role}
                dir="auto"
                title={title}
              >
                {title}
              </em>
            )}
          </span>
        )}
      </button>
      {who.kick && (
        <button
          type="button"
          className="kick"
          aria-label={"Удалить: " + who.title}
          onClick={kick}
        >
          Удалить
        </button>
      )}
    </div>
  )
}

export function Kick({
  chat,
  who,
  done,
  report,
  close,
}: {
  chat: { id: number; kind: string; title: string }
  who: Rank & { id: number; title: string }
  done: () => void
  report: (text: string) => void
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const channel = chat.kind === "channel"
  return (
    <Sheet
      title={`Удалить из ${channel ? "канала" : "группы"}?`}
      busy={busy}
      close={close}
      kind="light"
    >
      <p dir="auto" className="whole">
        {clean(who.title) || "Без имени"} больше не будет в «{chat.title}».
        {who.role === "admin" && " Права администратора тоже пропадут."}
      </p>
      <div className="buttons">
        <button type="button" disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            set("setChatMemberStatus", {
              chat_id: chat.id,
              member_id: sender(who.id),
              status: { "@type": "chatMemberStatusLeft" },
            })
              .then(done)
              .catch((e) => report(explain(e)))
              .finally(close)
          }}
        >
          Удалить
        </button>
      </div>
    </Sheet>
  )
}

// Telegram tells only bots about new titles and rights, so a list that is on the screen is
// asked for again from time to time, and when the user comes back to the window.
export function useFresh(load: () => void, on: boolean) {
  const now = useRef(load)
  now.current = load
  useEffect(() => {
    if (!on) return
    const again = () => document.visibilityState === "visible" && now.current()
    const timer = setInterval(again, 30_000)
    window.addEventListener("focus", again)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", again)
    }
  }, [on])
}
