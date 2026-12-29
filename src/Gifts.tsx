import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { Avatar } from "./Avatar"
import { Backdrop, type Paint } from "./Backdrop"
import {
  count,
  expose,
  GiftCard,
  named,
  Part,
  pressed,
  showing,
  useSale,
  type End,
  type Facts,
  type Own,
  type Pressed,
  type Someone,
} from "./GiftCard"
import type { Message } from "./inbox"
import { Icon } from "./icons"
import { Media } from "./Media"
import { Menu } from "./Menu"
import { still as calmly } from "./motion"
import { quietly } from "./native"
import type { Point } from "./Picker"
import { RichText } from "./RichText"
import { Stars } from "./Stars"
import { load, useNear, type Sticker } from "./Stickers"
import { GiftMotion } from "./StickerArt"
import { StarIcon } from "./Shapes"
import { day, plural } from "./when"

export function Art({ file, veil }: { file: number; veil?: string }) {
  const [ref, near] = useNear<HTMLSpanElement>("80px")
  const [src, setSrc] = useState("")
  useEffect(() => {
    if (!near || src) return
    let live = true
    load(file)
      .then((s) => live && setSrc(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [near])
  return (
    <span className="gift-art" ref={ref}>
      {near && src && <GiftMotion src={src} />}
      {veil && (
        <span className="gift-veil" title={veil}>
          <Icon name="hidden" size={16} />
        </span>
      )}
    </span>
  )
}
// 40000 is "40K", as Telegram writes it on a gift.
const rough = (n: number) => {
  const short = (by: number, mark: string) =>
    (Math.floor((n / by) * 10) / 10).toLocaleString("ru") + mark
  return n >= 1e6 ? short(1e6, "M") : n >= 1e3 ? short(1e3, "K") : String(n)
}
// The band across the corner of a gift: how many of them there are, or the number of a
// unique one in the colour of its own background.
export const Ribbon = ({
  text,
  gone,
  paint,
}: {
  text: string
  gone?: boolean
  paint?: Paint | null
}) => (
  <span
    className="only-so-many"
    data-gone={gone || undefined}
    data-own={!!paint || undefined}
    style={paint ? ({ "--band": paint.edge } as CSSProperties) : undefined}
  >
    <i>{text}</i>
  </span>
)
const corner = (
  title: string | null,
  paint: Paint | null,
  facts: Facts | null,
) => {
  const { number } = named(title)
  if (number) return <Ribbon text={"#" + number} paint={paint} />
  return facts && !facts.name && facts.total > 0 ? (
    <Ribbon text={"1 из " + rough(facts.total)} />
  ) : null
}

// A gift in the chat.
export function Present({
  message: m,
  chat,
  personal,
  person,
}: {
  message: Message
  chat: number
  personal: boolean
  person: (id: number) => void
}) {
  const g = m.gift!
  const [open, setOpen] = useState<Pressed>()
  // What was done here is seen at once, Telegram may tell about it later.
  const [changed, setChanged] = useState<Own>()
  const [ended, setEnded] = useState<End>()
  useEffect(() => setChanged(undefined), [g.own?.hidden])
  const own = ended ? undefined : (changed ?? g.own)
  const end = ended ?? (g.converted ? "sell" : g.dropped ? "drop" : undefined)
  const from = g.from || (m.out ? "" : m.sender)
  const time = g.months
    ? plural(g.months, "месяц", "месяца", "месяцев")
    : g.days
      ? plural(g.days, "день", "дня", "дней")
      : ""
  return (
    <div
      className={"present" + (g.facts ? " known" : "")}
      style={g.paint ? { color: g.paint.ink } : undefined}
      onPointerEnter={() => void count(g.facts?.name).catch(() => {})}
      onClick={(e) => {
        // Links and names in the wish work by themselves.
        const own = (e.target as Element).closest("button, a, dialog")
        if (g.facts && !own) setOpen(pressed(e.currentTarget))
      }}
    >
      {g.paint && <Backdrop paint={g.paint} unit={62} middle={80} />}
      {corner(g.title, g.paint, g.facts)}
      {m.attachment && !m.attachment.lost ? (
        <Media
          key={m.attachment.key}
          chat={chat}
          id={m.id}
          file={m.attachment}
          once
        />
      ) : (
        <span className="present-icon">
          {g.kind === "stars" ? (
            <StarIcon size={96} />
          ) : (
            <Icon name="gift" size={64} />
          )}
        </span>
      )}
      <b dir="auto">
        {/* In a private chat it is clear who gave it to whom. */}
        {personal
          ? m.out
            ? "Ваш подарок"
            : "Вам подарок"
          : from
            ? `Подарок от ${from}`
            : "Подарок"}
      </b>
      {g.kind === "premium" ? (
        <span>Telegram Premium{time && ` на ${time}`}</span>
      ) : g.title ? (
        <span dir="auto">{named(g.title).name}</span>
      ) : (
        g.stars > 0 && <Stars n={g.stars} />
      )}
      {g.note && (
        <div className="present-note">
          <RichText
            person={person}
            value={{ text: g.note, entities: g.entities }}
          />
        </div>
      )}
      {g.refunded && <small>Возвращён</small>}
      {end && <small>{end === "sell" ? "Обменян на звёзды" : "Удалён"}</small>}
      {open && g.facts && (
        <GiftCard
          title={g.title || null}
          art={
            m.attachment &&
            !m.attachment.lost && (
              <Media chat={chat} id={m.id} file={m.attachment} once />
            )
          }
          paint={g.paint}
          stars={g.kind === "gift" ? g.stars : 0}
          date={m.date}
          from={g.giver}
          owner={g.owner}
          text={g.note}
          refunded={g.refunded}
          facts={g.facts}
          own={own}
          channel={!personal}
          change={setChanged}
          gone={setEnded}
          pressed={open}
          person={person}
          close={() => setOpen(undefined)}
        />
      )}
    </div>
  )
}

type Received = {
  // Only of an own gift.
  own: Own | null
  sticker: Sticker
  date: number
  from: Someone
  text: string
  stars: number
  title: string | null
  paint: Paint | null
  private: boolean
  refunded: boolean
  facts: Facts
}
const keyOf = (g: Received, i: number) => g.own?.id ?? String(i)
export function ReceivedGifts({
  id,
  name,
  avatar,
  person,
  report,
}: {
  id: number
  name: string
  avatar: number
  person: (id: number) => void
  report: (text: string) => void
}) {
  const [opened, setOpened] = useState<{ key: string; at: Pressed }>()
  const [menu, setMenu] = useState<{ key: string; at: Point }>()
  const [asking, setAsking] = useState<{ key: string; end: End }>()
  const [list, setList] = useState<Received[]>([])
  const [total, setTotal] = useState(0)
  const [next, setNext] = useState("")
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const grid = useRef<HTMLDivElement>(null)
  // Where the gifts stood before one of them went away.
  const stood = useRef<Map<Element, DOMRect>>(undefined)
  const channel = id < 0
  // The place of the one that has gone, for the keyboard.
  const left = useRef(-1)
  const find = (key?: string) => list.find((g, i) => keyOf(g, i) === key)
  function more(offset: string) {
    setState("loading")
    quietly<{ items: Received[]; next: string; total: number }>({
      kind: "received",
      id,
      offset,
    })
      .then((p) => {
        setList((old) => old.concat(p.items))
        setTotal(p.total)
        setNext(p.next)
        // The others are asked for under the pointer.
        for (const g of p.items.filter((g) => g.facts.name).slice(0, 12))
          count(g.facts.name).catch(() => {})
        setState("ready")
      })
      .catch(() => setState("failed"))
  }
  useEffect(() => more(""), [id])
  const change = (own: Own) =>
    setList((old) => old.map((g) => (g.own?.id === own.id ? { ...g, own } : g)))
  // The gift shrinks in its place, then the others close the gap.
  function gone(key: string, end: End) {
    const sell = find(key)?.own?.sell ?? 0
    report(
      end === "sell"
        ? `Подарок обменян: +${plural(sell, "звезда", "звезды", "звёзд")}.`
        : "Подарок удалён.",
    )
    const tiles = [...(grid.current?.children ?? [])] as HTMLElement[]
    const tile = tiles.find((t) => t.dataset.key === key)
    const remove = () => {
      left.current = tile ? tiles.indexOf(tile) : -1
      stood.current = new Map(tiles.map((t) => [t, t.getBoundingClientRect()]))
      setList((old) => old.filter((g) => g.own?.id !== key))
      setTotal((n) => n - 1)
    }
    if (!tile || calmly()) return remove()
    tile.animate(
      { opacity: 0, transform: "scale(0.72)" },
      {
        duration: 220,
        easing: "cubic-bezier(0.4, 0, 0.6, 1)",
        fill: "forwards",
      },
    ).onfinish = remove
  }
  useLayoutEffect(() => {
    const at = left.current
    left.current = -1
    const all = grid.current!.children
    if (at >= 0 && document.activeElement === document.body)
      (all[Math.min(at, all.length - 1)] as HTMLElement | undefined)?.focus({
        preventScroll: true,
      })
    const old = stood.current
    stood.current = undefined
    if (!old || calmly()) return
    for (const tile of grid.current!.children) {
      const was = old.get(tile)
      const now = tile.getBoundingClientRect()
      const [x, y] = [(was?.x ?? now.x) - now.x, (was?.y ?? now.y) - now.y]
      if (x || y)
        tile.animate(
          [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
          { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
        )
    }
  }, [list])
  const open = find(opened?.key)
  const chosen = find(menu?.key)?.own
  const price = useSale(chosen)
  const going = find(asking?.key)?.own
  const secret = list.filter((g) => g.own?.hidden).length
  return (
    <>
      {total > 0 && (
        <p className="gifts-count">
          {plural(total, "подарок", "подарка", "подарков")}
          {secret > 0 &&
            !next &&
            ` · ${plural(secret, "скрыт", "скрыты", "скрыто")}`}
        </p>
      )}
      <div className="gifts mine" ref={grid}>
        {list.map((g, i) => {
          const key = keyOf(g, i)
          const { name } = named(g.title)
          return (
            <button
              key={key}
              data-key={key}
              title={[g.title, g.from && "От: " + g.from.name, day(g.date)]
                .filter(Boolean)
                .join("\n")}
              className={g.paint ? "unique" : undefined}
              data-hidden={g.own?.hidden || undefined}
              onPointerEnter={() => void count(g.facts.name).catch(() => {})}
              onClick={(e) => setOpened({ key, at: pressed(e.currentTarget) })}
              onContextMenu={(e) => {
                e.preventDefault()
                if (g.own) setMenu({ key, at: { x: e.clientX, y: e.clientY } })
              }}
            >
              {g.paint && <Backdrop paint={g.paint} unit={42} middle={58} />}
              {!g.paint && g.from && (
                <Avatar
                  chat={{
                    id: g.from.id,
                    title: g.from.name,
                    avatar: g.from.avatar ?? 0,
                  }}
                />
              )}
              {corner(g.title, g.paint, g.facts)}
              <Art
                file={g.sticker.file}
                veil={
                  g.own?.hidden
                    ? channel
                      ? "Видят только администраторы"
                      : "Видите только вы"
                    : undefined
                }
              />
              <span className="gift-line">
                {name ? (
                  <small dir="auto">{name}</small>
                ) : (
                  g.stars > 0 && (
                    <span className="price">
                      <Stars n={g.stars} size={13} />
                    </span>
                  )
                )}
              </span>
            </button>
          )
        })}
      </div>
      {state === "loading" && <p>Загрузка…</p>}
      {state === "failed" && <p role="alert">Не удалось загрузить подарки.</p>}
      {state === "ready" && next && (
        <button className="wide" onClick={() => more(next)}>
          Показать ещё
        </button>
      )}
      {state === "ready" && !list.length && <p>Подарков нет</p>}
      {menu && chosen && (
        <Menu
          title="Подарок"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: chosen.hidden ? "eye" : "hidden",
              label: showing(chosen.hidden, channel),
              run: () => void expose(chosen, change).catch(report),
            },
            price > 0 && {
              icon: "outline-star",
              label: `Обменять на ${plural(price, "звезду", "звезды", "звёзд")}`,
              run: () => setAsking({ key: menu.key, end: "sell" }),
            },
            chosen.drop && "line",
            chosen.drop && {
              icon: "trash",
              label: "Удалить подарок",
              danger: true,
              run: () => setAsking({ key: menu.key, end: "drop" }),
            },
          ]}
        />
      )}
      {asking && going && (
        <Part
          own={going}
          end={asking.end}
          channel={channel}
          close={() => setAsking(undefined)}
          done={() => {
            setAsking(undefined)
            gone(asking.key, asking.end)
          }}
        />
      )}
      {open && opened && (
        <GiftCard
          title={open.title}
          art={<Art file={open.sticker.file} />}
          paint={open.paint}
          stars={open.stars}
          date={open.date}
          from={open.from}
          owner={{ id, name, avatar }}
          hidden={open.private}
          text={open.text}
          refunded={open.refunded}
          facts={open.facts}
          own={open.own}
          channel={channel}
          change={change}
          gone={(end) => gone(opened.key, end)}
          pressed={opened.at}
          person={(who) => {
            setOpened(undefined)
            // The profile of the owner is under this window.
            if (who !== id) person(who)
          }}
          close={() => setOpened(undefined)}
        />
      )}
    </>
  )
}
