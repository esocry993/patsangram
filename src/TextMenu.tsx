import { useEffect, useState } from "react"
import { Menu } from "./Menu"
import type { Point } from "./Picker"

type Field = HTMLInputElement | HTMLTextAreaElement
const field = (e: Element | null): Field | null =>
  (e?.closest(
    'input:not([type="range"], [type="checkbox"], [type="color"], [type="file"]), textarea',
  ) as Field | null) ?? null

// Copying and pasting where a component has no menu of its own.
export function TextMenu() {
  const [open, setOpen] = useState<{
    at: Point
    box: Field | null
    text: string
  }>()
  useEffect(() => {
    // Runs after the components, which prevent what they have handled.
    const show = (e: MouseEvent) => {
      if (e.defaultPrevented) return
      const box = field(e.target as Element)
      if (box?.closest(".editor")) return
      const text = box
        ? box.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0)
        : (window.getSelection()?.toString().trim() ?? "")
      if (!box && !text) return
      setOpen({ at: { x: e.clientX, y: e.clientY }, box, text })
    }
    document.addEventListener("contextmenu", show)
    return () => document.removeEventListener("contextmenu", show)
  }, [])
  if (!open) return null
  const { box, text } = open
  const put = (value: string) => {
    box?.focus()
    document.execCommand("insertText", false, value)
  }
  const copy = () => navigator.clipboard.writeText(text).catch(() => {})
  return (
    <Menu
      title="Текст"
      at={open.at}
      close={() => setOpen(undefined)}
      items={[
        !!box &&
          !!text && {
            icon: "cut",
            label: "Вырезать",
            run: () => void copy().then(() => put("")),
          },
        !!text && { icon: "copy", label: "Копировать", run: () => void copy() },
        !!box && {
          icon: "paste",
          label: "Вставить",
          run: () =>
            void navigator.clipboard
              .readText()
              .then(put)
              .catch(() => {}),
        },
        !!box?.value && {
          icon: "check",
          label: "Выделить всё",
          run: () => {
            box.focus()
            box.select()
          },
        },
      ]}
    />
  )
}
