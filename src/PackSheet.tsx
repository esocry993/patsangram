import { useEffect, useState } from "react"
import { command, explain } from "./inbox"
import { Menu } from "./Menu"
import { quietly } from "./native"
import { Sheet, type Point } from "./Picker"
import { useSettings } from "./settings"
import { Tile, type Sticker } from "./Stickers"
import { plural } from "./when"

type StickerSet = {
  id: string
  title: string
  stickers: Sticker[]
  installed: boolean
  custom: boolean
}
// The whole set of a sticker: send one, keep it, add the set or take it away.
export function PackSheet({
  from,
  send,
  report,
  close,
}: {
  // The number of the set, or the key of a sticker that is seen in the chat.
  from: { id: string } | { key: string }
  // Missing where the user may not write.
  send?: (file: number) => Promise<void>
  report: (text: string) => void
  close: () => void
}) {
  const [set, setSet] = useState<StickerSet>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [liked, setLiked] = useState<number[]>([])
  const [menu, setMenu] = useState<{ at: Point; sticker: Sticker }>()
  const [asked, setAsked] = useState<Sticker>()
  const { confirmSticker } = useSettings()
  useEffect(() => {
    let live = true
    quietly<StickerSet>({ kind: "set", ...from })
      .then((s) => live && setSet(s))
      .catch(() => live && setFailed(true))
    quietly<Sticker[]>({ kind: "favorites" })
      .then((s) => live && setLiked(s.map((x) => x.file)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const go = (s: Sticker) => {
    close()
    void send!(s.file).catch(() =>
      report("Не удалось отправить стикер. Проверьте права в чате."),
    )
  }
  const pick = (s: Sticker) => {
    if (!send || set?.custom) return
    if (confirmSticker) setAsked(s)
    else go(s)
  }
  async function keep(s: Sticker) {
    const on = !liked.includes(s.file)
    try {
      await command({ kind: "favorite", file: s.file, on })
      setLiked((old) =>
        on ? [s.file, ...old] : old.filter((x) => x !== s.file),
      )
      report(on ? "Стикер в избранном." : "Стикер убран из избранного.")
    } catch (e) {
      report(explain(e))
    }
  }
  async function install(on: boolean) {
    setBusy(true)
    try {
      await command({ kind: "pack", id: set!.id, on })
      setSet({ ...set!, installed: on })
    } catch (e) {
      report(explain(e))
    }
    setBusy(false)
  }
  if (asked)
    return (
      <Sheet
        title="Отправить стикер?"
        busy={false}
        kind="light"
        close={() => setAsked(undefined)}
      >
        <div className="buttons">
          <button onClick={() => setAsked(undefined)}>Отмена</button>
          <button className="primary" onClick={() => go(asked)}>
            Отправить
          </button>
        </div>
      </Sheet>
    )
  const count = set?.stickers.length ?? 0
  return (
    <Sheet
      title={set?.title ?? "Стикеры"}
      busy={false}
      kind="light pack-sheet"
      close={close}
    >
      {failed ? (
        <p>Не удалось загрузить набор</p>
      ) : !set ? (
        <p>Загрузка…</p>
      ) : (
        <>
          <div className={set.custom ? "packs-small" : undefined}>
            <div className="stickers">
              {set.stickers.map((s) => (
                <Tile
                  key={s.file}
                  sticker={s}
                  label={send && !set.custom ? "Отправить стикер" : ""}
                  pick={() => pick(s)}
                  menu={
                    set.custom ? undefined : (at) => setMenu({ at, sticker: s })
                  }
                />
              ))}
            </div>
          </div>
          {set.id && (
            <div className="buttons">
              {set.installed ? (
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => void install(false)}
                >
                  Убрать набор
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void install(true)}
                >
                  Добавить{" "}
                  {set.custom
                    ? plural(count, "эмодзи", "эмодзи", "эмодзи")
                    : plural(count, "стикер", "стикера", "стикеров")}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {menu && (
        <Menu
          title="Стикер"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            !!send && {
              icon: "forward",
              label: "Отправить",
              run: () => pick(menu.sticker),
            },
            {
              icon: "star",
              label: liked.includes(menu.sticker.file)
                ? "Убрать из избранного"
                : "В избранное",
              run: () => void keep(menu.sticker),
            },
          ]}
        />
      )}
    </Sheet>
  )
}
