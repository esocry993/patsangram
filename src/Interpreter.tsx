import { useRef, useState, useSyncExternalStore } from "react"
import { Icon } from "./icons"
import type { Dialog, Message } from "./inbox"
import { Menu } from "./Menu"
import { useFarewell } from "./motion"
import { usePerks } from "./perks"
import type { Point } from "./Picker"
import { change, useSettings } from "./settings"
import { tongue } from "./tongue"
import { foreign, isRead, nameOf, original, readAll, target, tongues } from "./translate"

// Which language most of the last messages are written in, when it is not the own one.
export function speaks(messages: Message[]) {
  const counts = new Map<string, number>()
  let all = 0
  for (const m of messages.slice(-40)) {
    if (m.out || m.service || !(m.plain || m.caption)) continue
    const from = tongue(original(m))
    if (!from) continue
    all++
    if (foreign(m)) counts.set(from, (counts.get(from) ?? 0) + 1)
  }
  const [code, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0]
  return n >= 2 && n > all * 0.5 ? code : ""
}
export function useInterpreter(chat: Dialog | undefined, messages: Message[]) {
  const { premium } = usePerks()
  const s = useSettings()
  if (!chat || !premium || chat.saved || !s.offerTranslation) return ""
  if (s.untranslated.includes(String(chat.id))) return ""
  const from = speaks(messages)
  return isRead(chat.id) ? from || "on" : from
}
export function Interpreter({ chat, from }: { chat: Dialog; from: string }) {
  const bar = useRef<HTMLDivElement>(null)
  useFarewell(bar)
  const { translated, understood, untranslated } = useSettings()
  const on = translated.includes(String(chat.id))
  const [menu, setMenu] = useState<Point>()
  const [choose, setChoose] = useState(false)
  const at = useRef<Point>({ x: 0, y: 0 })
  return (
    <div className="pinned interpreter" ref={bar}>
      <button className="pin-main" onClick={() => readAll(chat.id, !on)}>
        <Icon name="translate" size={21} />
        <span className="pin-text" key={String(on)}>
          <b>{on ? "Показать оригинал" : `Перевести на ${into(target())}`}</b>
        </span>
      </button>
      <button
        className="flat"
        title="Настройки перевода"
        aria-label="Настройки перевода"
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          at.current = { x: box.right - 250, y: box.bottom + 4 }
          setMenu(at.current)
        }}
      >
        <Icon name="dots3" size={21} />
      </button>
      {menu && (
        <Menu
          title="Перевод чата"
          at={menu}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: "translate",
              label: "Переводить на другой язык",
              run: () => setChoose(true),
            },
            from !== "on" && {
              icon: "check",
              label: `Не переводить: ${nameOf(from)}`,
              run: () => {
                readAll(chat.id, false)
                change({ understood: [...understood, from] })
              },
            },
            {
              icon: "close",
              label: "Не предлагать в этом чате",
              run: () => {
                readAll(chat.id, false)
                change({ untranslated: [...untranslated, String(chat.id)].slice(-300) })
              },
            },
          ]}
        />
      )}
      {choose && (
        <Menu
          title="Язык перевода"
          at={at.current}
          close={() => setChoose(false)}
          items={tongues.map((code) => ({
            icon: code === target() ? "check" : "blank",
            label: nameOf(code),
            run: () => {
              change({ translateTo: code })
              readAll(chat.id, true)
            },
          }))}
        />
      )}
    </div>
  )
}
// «на русский», not «на Русский».
export const into = (code: string) => nameOf(code)
