// The four tabs of the iPhone version and the bar under them. On the computer the same
// things are in the menu on the left.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Calls } from "./Calls"
import { Contacts } from "./Contacts"
import { Icon } from "./icons"
import { useAccounts } from "./roster"
import { account } from "./ipc"
import { short } from "./AccountList"
import { Inline, type Point } from "./Picker"
import { Shape } from "./Shapes"
import { Glide, springs } from "./spring"
import { still } from "./motion"
import { tap } from "./phone"
import { tidy } from "./Storage"

export type Tab = "contacts" | "calls" | "chats" | "settings"
const tabs: [Tab, string, string][] = [
  ["contacts", "user", "Контакты"],
  ["calls", "phone", "Звонки"],
  ["chats", "chats", "Чаты"],
  ["settings", "gear", "Настройки"],
]

export function Home({
  tab,
  go,
  unread,
  write,
  call,
  person,
  accounts,
  chats,
  settings,
}: {
  tab: Tab
  go: (tab: Tab) => void
  unread: number
  write: (user: number) => void
  call: (user: number, video: boolean) => void
  person: (id: number) => void
  // A long press on the settings shows the accounts.
  accounts: (at: Point) => void
  chats: ReactNode
  settings: ReactNode
}) {
  // What has been looked at stays as it was left, the rest is not made at all.
  const [seen, setSeen] = useState<Tab[]>(["chats"])
  if (!seen.includes(tab)) setSeen([...seen, tab])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = setTimeout(tidy, 40_000)
    return () => clearTimeout(timer)
  }, [])
  const inside: Record<Tab, () => ReactNode> = {
    chats: () => chats,
    contacts: () => <Contacts pick={write} close={() => {}} />,
    calls: () => <Calls call={call} person={person} />,
    settings: () => settings,
  }
  return (
    <div className="base" ref={box}>
      {tabs.map(
        ([name]) =>
          (seen.includes(name) || name === tab) && (
            <div
              key={name}
              className="tab"
              data-tab={name}
              data-shown={name === tab || undefined}
              inert={name !== tab}
            >
              <Inline.Provider value={name !== "chats"}>
                {inside[name]()}
              </Inline.Provider>
            </div>
          ),
      )}
      <Dock
        tab={tab}
        unread={unread}
        accounts={accounts}
        go={(next) => {
          if (next !== tab) return go(next)
          // The same tab once more leads to its top.
          box.current
            ?.querySelector(
              `[data-tab=${tab}] :is([data-virtuoso-scroller], .sheet-body)`,
            )
            ?.scrollTo({ top: 0, behavior: still() ? "auto" : "smooth" })
        }}
      />
    </div>
  )
}

function Dock({
  tab,
  unread,
  go,
  accounts,
}: {
  tab: Tab
  unread: number
  go: (tab: Tab) => void
  accounts: (at: Point) => void
}) {
  const at = tabs.findIndex(([name]) => name === tab)
  const mark = useRef<HTMLElement>(null)
  const glide = useRef<Glide>(undefined)
  useEffect(() => {
    const node = mark.current!
    glide.current ??= new Glide(
      [{ node, key: "transform", at: (v) => `translateX(${v * 100}%)` }],
      at,
    )
    if (still()) glide.current.put(at)
    else glide.current.go(at, springs.menu)
  }, [at])
  // Something new has come to an account that is not shown.
  const elsewhere = useAccounts().list.reduce(
    (n, a) => n + (a.slot === account() ? 0 : a.unread),
    0,
  )
  return (
    <nav className="dock" aria-label="Разделы" role="tablist">
      <i className="dock-mark" ref={mark} />
      {tabs.map(([name, icon, label]) => {
        const news = name === "chats" ? unread : 0
        return (
          <button
            key={name}
            role="tab"
            aria-selected={name === tab}
            aria-label={news ? `${label}, непрочитанных: ${news}` : label}
            onClick={() => {
              tap()
              go(name)
            }}
            onContextMenu={(e) => {
              if (name !== "settings") return
              const box = e.currentTarget.getBoundingClientRect()
              accounts({ x: box.right - 250, y: box.top - 10 })
            }}
          >
            <span className="dock-sign">
              {name === tab ? (
                <Shape name={icon} size={27} />
              ) : (
                <Icon name={icon} size={27} />
              )}
              {news > 0 && <em className="count">{short(news)}</em>}
              {name === "settings" && elsewhere > 0 && (
                <i className="dot" aria-label="Новое в другом аккаунте" />
              )}
            </span>
            {label}
          </button>
        )
      })}
    </nav>
  )
}
