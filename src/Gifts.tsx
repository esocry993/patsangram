import { whenNear } from "./near"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Backdrop, type Paint } from "./Backdrop"
import {
  count,
  GiftCard,
  pressed,
  type Facts,
  type Pressed,
  type Someone,
} from "./GiftCard"
import { command, explain, set, type Message } from "./inbox"
import { Icon } from "./icons"
import { Media } from "./Media"
import { Menu } from "./Menu"
import { quietly } from "./native"
import { Sheet, type Point } from "./Picker"
import { RichText } from "./RichText"
import { Stars, TopUp } from "./Stars"
import { load, useNear, type Sticker } from "./Stickers"
import { StickerArt } from "./StickerArt"
import { StarIcon } from "./Shapes"
import { day, plural } from "./when"

type Gift = {
  id: string
  stars: number
  sticker: Sticker
  premium: boolean
  birthday: boolean
  // Telegram itself still sells it.
  direct: boolean
  // How many of them their owners sell, and the lowest price.
  resale: number
  floor: number
  title: string
  total: number
  left: number
}
// Gifts that have already moved in front of the user, by the file of the picture.
const seen = new Set<string>()
export function Art({
  file,
  still,
  mark,
}: {
  file: number
  still?: boolean
  // Moves only when it is seen for the first time under this name.
  mark?: string
}) {
  const [quiet] = useState(() => !!mark && seen.has(mark))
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
      {near && src && (
        <StickerArt
          src={src}
          alt=""
          still={still || quiet || (!!mark && seen.has(mark))}
          once={!!mark}
          played={mark ? () => seen.add(mark) : undefined}
        />
      )}
    </span>
  )
}
const stars = (n: number) => <Stars n={n} />

// 40000 is "40K", as Telegram writes it on a gift.
const rough = (n: number) => {
  const short = (by: number, mark: string) =>
    (Math.floor((n / by) * 10) / 10).toLocaleString("ru") + mark
  return n >= 1e6 ? short(1e6, "M") : n >= 1e3 ? short(1e3, "K") : String(n)
}
// The band across the corner of a gift that Telegram made only so many of.
const Ribbon = ({ text, gone }: { text: string; gone?: boolean }) => (
  <span className="only-so-many" data-gone={gone || undefined}>
    <i>{text}</i>
  </span>
)
const limited = (facts: Facts | null) =>
  facts && !facts.name && facts.total > 0 ? (
    <Ribbon text={"1 из " + rough(facts.total)} />
  ) : null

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
      {limited(g.facts)}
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
        <span dir="auto">{g.title}</span>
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
          pressed={open}
          person={person}
          close={() => setOpen(undefined)}
        />
      )}
    </div>
  )
}

// A unique gift that its owner sells.
type Resold = {
  name: string
  title: string
  number: number
  stars: number
  sticker: Sticker
  model: string
  backdrop: string
  symbol: string
  paint: Paint | null
}
type Choice = { gift: Gift } | { resold: Resold }

// Choosing and sending a gift. Nothing is paid before the last button.
export function SendGift({
  user,
  title,
  balance,
  report,
  close,
}: {
  user: number
  title: string
  balance: number
  report: (text: string) => void
  close: () => void
}) {
  const [gifts, setGifts] = useState<Gift[]>()
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<"all" | "market">("all")
  const [market, setMarket] = useState<Gift>()
  const [fresh, setFresh] = useState(0)
  const [chosen, choose] = useState<Choice>()
  const [text, setText] = useState("")
  const [hide, setHide] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [top, setTop] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  // Where every list was left: all gifts and the sales of one of them.
  const left = useRef([0, 0])
  const level = chosen ? 2 : market ? 1 : 0
  useEffect(() => {
    quietly<Gift[]>({ kind: "gifts" })
      .then(setGifts)
      .catch(() => setFailed(true))
  }, [])
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = left.current[level] ?? 0
  }, [level])
  function enter(next: () => void) {
    left.current[level] = body.current?.scrollTop ?? 0
    left.current[level + 1] = 0
    setError("")
    next()
  }
  function back() {
    setError("")
    if (chosen) choose(undefined)
    else setMarket(undefined)
  }
  async function send(choice: Choice) {
    setBusy(true)
    setError("")
    try {
      await command(
        "gift" in choice
          ? {
              kind: "gift",
              user,
              gift: choice.gift.id,
              stars: choice.gift.stars,
              text,
              private: hide,
            }
          : {
              kind: "resold",
              user,
              name: choice.resold.name,
              stars: choice.resold.stars,
              text,
              private: hide,
            },
      )
      report("Подарок отправлен.")
      close()
    } catch (e) {
      setError(explain(e))
      setBusy(false)
      if ("resold" in choice && (e === "price" || e === "sold")) {
        choose(undefined)
        setFresh((n) => n + 1)
      }
    }
  }
  const unique = chosen && "resold" in chosen ? chosen.resold : undefined
  const item = unique ?? (chosen && "gift" in chosen ? chosen.gift : undefined)
  const shown = gifts?.filter((g) => tab === "all" || g.resale > 0)
  return (
    <Sheet
      title={
        unique
          ? `${unique.title} #${unique.number}`
          : chosen
            ? "Подарок"
            : market
              ? market.title || "Маркет"
              : `Подарок: ${title}`
      }
      busy={busy}
      body={body}
      close={() => (level ? back() : close())}
      kind={"light card gifting" + (level ? " inner" : "")}
    >
      {level > 0 && (
        <button className="flat step-back" aria-label="Назад" onClick={back}>
          <Icon name="back" />
        </button>
      )}
      <div className="balance">
        <span>Ваш баланс</span>
        {stars(balance)}
        <button className="link" onClick={() => setTop(true)}>
          Пополнить
        </button>
      </div>
      {chosen && item && (
        <div className="gift-view">
          <div className={"gift-stage" + (unique ? " unique" : "")}>
            {unique?.paint && (
              <Backdrop paint={unique.paint} unit={65} middle={100} />
            )}
            <Art file={item.sticker.file} />
          </div>
          {"gift" in chosen && chosen.gift.total > 0 && (
            <small className="gift-left">
              Осталось {chosen.gift.left.toLocaleString("ru")} из{" "}
              {chosen.gift.total.toLocaleString("ru")}
            </small>
          )}
          {unique && (
            <dl className="traits">
              {[
                ["Модель", unique.model],
                ["Фон", unique.backdrop],
                ["Узор", unique.symbol],
              ].map(
                ([name, value]) =>
                  value && (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
          )}
          <textarea
            placeholder="Пожелание (необязательно)"
            maxLength={255}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={hide}
              onChange={(e) => setHide(e.target.checked)}
            />
            Скрыть имя и текст от всех, кроме получателя
          </label>
          {error && <p role="alert">{error}</p>}
          {balance < item.stars ? (
            <button className="primary wide" onClick={() => setTop(true)}>
              Не хватает {(item.stars - balance).toLocaleString("ru")}{" "}
              <StarIcon size={18} /> Пополнить
            </button>
          ) : (
            <button
              className="primary wide"
              disabled={busy}
              onClick={() => void send(chosen)}
            >
              Подарить за {item.stars.toLocaleString("ru")}{" "}
              <StarIcon size={18} />
            </button>
          )}
        </div>
      )}
      {/* The list stays as it was while one of its gifts is looked at. */}
      {market && (
        <Market
          key={market.id + "/" + fresh}
          gift={market}
          hidden={!!chosen}
          error={error}
          pick={(resold) => enter(() => choose({ resold }))}
        />
      )}
      {level === 0 &&
        (failed ? (
          <p role="alert">Telegram не отдал список подарков.</p>
        ) : !shown ? (
          <p>Загрузка…</p>
        ) : (
          <>
            {gifts!.some((g) => g.resale > 0) && (
              <div className="tabs">
                {(["all", "market"] as const).map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => setTab(t)}
                  >
                    {t === "all" ? "Все" : "Маркет"}
                  </button>
                ))}
              </div>
            )}
            <div className="gifts">
              {shown.map((g) => {
                // Sold out by Telegram, but owners may still sell theirs.
                const resale = g.resale > 0 && (tab === "market" || !g.direct)
                return (
                  <button
                    key={g.id}
                    disabled={!g.direct && !resale}
                    title={
                      g.direct && g.total > 0
                        ? `Осталось ${g.left.toLocaleString("ru")} из ${g.total.toLocaleString("ru")}`
                        : undefined
                    }
                    onClick={() =>
                      enter(() => (resale ? setMarket(g) : choose({ gift: g })))
                    }
                  >
                    {resale ? (
                      <em>
                        {tab === "market"
                          ? g.resale.toLocaleString("ru") + " шт."
                          : "на маркете"}
                      </em>
                    ) : (
                      g.total > 0 && (
                        <Ribbon
                          text={g.direct ? "Limited" : "раскуплен"}
                          gone={!g.direct}
                        />
                      )
                    )}
                    <Art file={g.sticker.file} still />
                    {resale ? (
                      <span className="floor">от {stars(g.floor)}</span>
                    ) : (
                      stars(g.stars)
                    )}
                  </button>
                )
              })}
            </div>
          </>
        ))}
      {top && (
        <TopUp
          balance={balance}
          need={item?.stars}
          close={() => setTop(false)}
        />
      )}
    </Sheet>
  )
}

const orders = [
  ["price", "Сначала дешёвые"],
  ["date", "Сначала новые"],
  ["number", "По номеру"],
] as const
// Unique gifts of one kind that people sell.
function Market({
  gift,
  hidden,
  error,
  pick,
}: {
  gift: Gift
  hidden: boolean
  error: string
  pick: (g: Resold) => void
}) {
  const [query, setQuery] = useState("")
  const [order, setOrder] = useState<(typeof orders)[number][0]>("price")
  const [items, setItems] = useState<Resold[]>([])
  const [next, setNext] = useState("")
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const end = useRef<HTMLDivElement>(null)
  // Only the answer to the latest question is shown.
  const turn = useRef(0)
  function more(offset: string) {
    const mine = ++turn.current
    setState("loading")
    quietly<{ items: Resold[]; next: string } | { error: string }>({
      kind: "market",
      gift: gift.id,
      query,
      order,
      offset,
    })
      .then((p) => {
        if (mine !== turn.current) return
        if ("error" in p) return setState("failed")
        setItems((old) => {
          // A gift can move to the next page while the list is being read.
          const seen = new Set(offset ? old.map((g) => g.name) : [])
          return (offset ? old : []).concat(
            p.items.filter((g) => !seen.has(g.name)),
          )
        })
        setNext(p.next)
        setState("ready")
      })
      .catch(() => mine === turn.current && setState("failed"))
  }
  const latest = useRef(more)
  latest.current = more
  const first = useRef(true)
  useEffect(() => {
    // The next page belongs to the previous question.
    setNext("")
    setState("loading")
    const timer = setTimeout(() => latest.current(""), first.current ? 0 : 300)
    first.current = false
    return () => {
      clearTimeout(timer)
      turn.current++
    }
  }, [query, order])
  useEffect(() => {
    if (state !== "ready" || !next || hidden) return
    return whenNear(end.current!, 300, () => latest.current(next))
  }, [state, next, hidden, items])
  return (
    <div className="market" hidden={hidden}>
      <div className="market-find">
        <input
          type="search"
          placeholder="Модель, фон или узор"
          maxLength={64}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Порядок"
          value={order}
          onChange={(e) => setOrder(e.target.value as typeof order)}
        >
          {orders.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="gifts">
        {items.map((g) => (
          <button
            key={g.name}
            className="unique"
            title={[g.model, g.backdrop, g.symbol].filter(Boolean).join(" · ")}
            onClick={() => pick(g)}
          >
            {g.paint && <Backdrop paint={g.paint} unit={36} middle={56} />}
            <em>#{g.number}</em>
            <Art file={g.sticker.file} still />
            {stars(g.stars)}
          </button>
        ))}
      </div>
      <div ref={end} />
      {state === "loading" ? (
        <p>Загрузка…</p>
      ) : state === "failed" ? (
        <p>
          <button className="link" onClick={() => more(next)}>
            Не загрузилось. Повторить
          </button>
        </p>
      ) : (
        !items.length && !next && <p>Ничего не продаётся</p>
      )}
    </div>
  )
}

type Received = {
  // Only of an own gift: its number, and whether the others do not see it.
  id: string | null
  hidden: boolean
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
  const [opened, setOpened] = useState<{ index: number; at: Pressed }>()
  const [menu, setMenu] = useState<{ index: number; at: Point }>()
  const [list, setList] = useState<Received[]>([])
  const [next, setNext] = useState("")
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  function more(offset: string) {
    setState("loading")
    quietly<{ items: Received[]; next: string }>({
      kind: "received",
      id,
      offset,
    })
      .then((p) => {
        setList((old) => old.concat(p.items))
        setNext(p.next)
        // The others are asked for under the pointer.
        for (const g of p.items.filter((g) => g.facts.name).slice(0, 12))
          count(g.facts.name).catch(() => {})
        setState("ready")
      })
      .catch(() => setState("failed"))
  }
  useEffect(() => more(""), [id])
  function toggle(index: number) {
    const { id, hidden } = list[index]
    const put = (hidden: boolean) =>
      setList((old) => old.map((g) => (g.id === id ? { ...g, hidden } : g)))
    put(!hidden)
    set("toggleGiftIsSaved", { received_gift_id: id, is_saved: hidden }).catch(
      (e) => {
        put(hidden)
        report(explain(e))
      },
    )
  }
  const open = opened && list[opened.index]
  return (
    <>
      <div className="gifts">
        {list.map((g, i) => (
          <button
            key={i}
            title={[g.title, g.from && "От: " + g.from.name, day(g.date)]
              .filter(Boolean)
              .join("\n")}
            className={g.paint ? "unique" : undefined}
            data-hidden={g.hidden || undefined}
            onPointerEnter={() => void count(g.facts.name).catch(() => {})}
            onClick={(e) =>
              setOpened({ index: i, at: pressed(e.currentTarget) })
            }
            onContextMenu={(e) => {
              e.preventDefault()
              if (g.id)
                setMenu({ index: i, at: { x: e.clientX, y: e.clientY } })
            }}
          >
            {g.paint && <Backdrop paint={g.paint} unit={36} middle={56} />}
            {!g.paint && g.from && (
              <Avatar
                chat={{
                  id: g.from.id,
                  title: g.from.name,
                  avatar: g.from.avatar ?? 0,
                }}
              />
            )}
            {limited(g.facts)}
            <Art file={g.sticker.file} mark={`${id}/${i}/${g.sticker.file}`} />
            {g.hidden && (
              <span className="gift-veil" title="Видите только вы">
                <Icon name="hidden" size={20} />
              </span>
            )}
            {g.title ? <small>{g.title}</small> : stars(g.stars)}
          </button>
        ))}
      </div>
      {state === "loading" && <p>Загрузка…</p>}
      {state === "failed" && <p role="alert">Не удалось загрузить подарки.</p>}
      {state === "ready" && next && (
        <button className="wide" onClick={() => more(next)}>
          Показать ещё
        </button>
      )}
      {state === "ready" && !list.length && <p>Подарков нет</p>}
      {menu && (
        <Menu
          title="Подарок"
          at={menu.at}
          close={() => setMenu(undefined)}
          items={[
            {
              icon: list[menu.index].hidden ? "eye" : "hidden",
              label: list[menu.index].hidden
                ? id > 0
                  ? "Показать в профиле"
                  : "Показать на странице"
                : id > 0
                  ? "Скрыть из профиля"
                  : "Скрыть со страницы",
              run: () => toggle(menu.index),
            },
          ]}
        />
      )}
      {open && (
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
          place={
            open.id
              ? {
                  hidden: open.hidden,
                  channel: id < 0,
                  toggle: () => toggle(opened.index),
                }
              : undefined
          }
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
