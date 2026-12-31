import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { Sheet, type Point } from "./Picker"
import { Icon } from "./icons"
import { Shape } from "./Shapes"

export type Item =
  | "line"
  | false
  | ""
  | undefined
  | {
      icon: string
      label: ReactNode
      // Needed when the label is not plain text.
      key?: number
      hint?: string
      on?: boolean
      danger?: boolean
      // The row leads to the next step in place of the menu.
      stay?: boolean
      run: () => void
    }
export function Menu({
  title,
  at,
  items,
  close,
  children,
}: {
  title: string
  at: Point
  items: Item[]
  close: () => void
  children?: ReactNode
}) {
  return (
    <Sheet title={title} at={at} close={close} busy={false}>
      <Rows items={items} close={close} />
      {children}
    </Sheet>
  )
}
export function Rows({ items, close }: { items: Item[]; close: () => void }) {
  return (
    <>
      {items.map((item, i) =>
        !item ? null : item === "line" ? (
          <hr key={i} />
        ) : (
          <button
            key={item.key ?? String(item.label)}
            className={"row" + (item.danger ? " danger" : "")}
            aria-pressed={item.on}
            onClick={() => {
              // Focus can return to the page only after the menu is gone.
              if (!item.stay) flushSync(close)
              item.run()
            }}
          >
            {["box", "pin"].includes(item.icon) ? (
              <Shape name={item.icon} size={20} />
            ) : (
              <Icon name={item.icon} size={20} />
            )}
            <span>{item.label}</span>
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        ),
      )}
    </>
  )
}
