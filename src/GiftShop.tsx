import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react"
import { Avatar } from "./Avatar"
import { Backdrop, type Paint } from "./Backdrop"
import { Ribbon } from "./Gifts"
import { command, explain } from "./inbox"
import { turn } from "./GiftCard"
import { Icon } from "./icons"
import { onLeave } from "./ipc"
import { still } from "./motion"
import { quietly } from "./native"
import { whenNear } from "./near"
import { Switch } from "./Options"
import { Sheet } from "./Picker"
import { useGiftHover } from "./giftHover"
import { StarIcon } from "./Shapes"
import { Sparks } from "./Star3D"
import { Stars, TopUp } from "./Stars"
import { firstFrame, StickerArt } from "./StickerArt"
import { load, useNear, type Sticker } from "./Stickers"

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

// A long price is written smaller, not shorter.
const tight = (n: number) =>
  n >= 1e9 ? { fontSize: 9.5 } : n >= 1e6 ? { fontSize: 11.5 } : undefined
// The first picture of every gift is drawn once: a list that is scrolled back has nothing
// to draw. It has the size of the chosen gift, so that this one is sharp on its way too.
const FIGURE = 172
const sharp = () => Math.min(2, Math.max(1, devicePixelRatio || 1))
const posters = new Map<number, HTMLCanvasElement>()
const drawing = new Map<number, Promise<HTMLCanvasElement>>()
onLeave(() => {
  posters.clear()
  drawing.clear()
})
function poster(file: number) {
  let work = drawing.get(file)
  if (!work) {
    work = load(file).then((src) =>
      firstFrame(src, Math.round(FIGURE * sharp())),
    )
    work.then(
      (picture) => {
        posters.set(file, picture)
        if (posters.size <= 240) return
        const oldest = posters.keys().next().value!
        posters.delete(oldest)
        drawing.delete(oldest)
      },
      () => drawing.delete(file),
    )
    drawing.set(file, work)
  }
  return work
}
// A gift that stands, and moves while it is `live`.
function Figure({
  file,
  side,
  enabled = true,
}: {
  file: number
  side: number
  enabled?: boolean
}) {
  const [ref, near] = useNear<HTMLSpanElement>("400px", true)
  const { live, played } = useGiftHover(ref, enabled)
  const paper = useRef<HTMLCanvasElement>(null)
  const [src, setSrc] = useState("")
  const [moves, setMoves] = useState(false)
  useLayoutEffect(() => {
    const ready = posters.get(file)
    if (!near && !ready) return
    let on = true
    const put = (picture: HTMLCanvasElement) => {
      const canvas = paper.current
      if (!on || !canvas) return
      canvas.width = canvas.height = Math.round(side * sharp())
      const g = canvas.getContext("2d")!
      g.imageSmoothingQuality = "high"
      g.drawImage(picture, 0, 0, canvas.width, canvas.height)
      ref.current!.dataset.there = ready ? "at once" : ""
    }
    if (ready) put(ready)
    else
      poster(file)
        .then(put)
        .catch(() => {})
    return () => {
      on = false
    }
  }, [near, file])
  useLayoutEffect(() => {
    if (!live) return
    let on = true
    setMoves(false)
    load(file)
      .then((s) => on && setSrc(s))
      .catch(() => {})
    return () => {
      on = false
    }
  }, [live, file])
  return (
    <span
      className="figure"
      ref={ref}
      data-moves={(live && moves) || undefined}
      style={{ width: side, height: side }}
    >
      <canvas ref={paper} />
      {live && src && (
        <StickerArt
          src={src}
          alt=""
          once
          full
          front
          ready={() => setMoves(true)}
          played={played}
        />
      )}
    </span>
  )
}
// One gift in a list. It moves once when the cursor comes to it.
function Card({
  file,
  paint,
  mark,
  price,
  from,
  hint,
  order,
  disabled,
  pick,
}: {
  file: number
  paint?: Paint | null
  mark?: ReactNode
  price: number
  // The lowest of many prices.
  from?: boolean
  hint?: string
  order: number
  disabled?: boolean
  pick: (card: HTMLElement) => void
}) {
  return (
    <button
      className={paint ? "unique" : undefined}
      disabled={disabled}
      title={hint}
      style={{ "--order": Math.min(order, 12) } as CSSProperties}
      onClick={(e) => pick(e.currentTarget)}
    >
      {paint && <Backdrop paint={paint} unit={42} middle={66} />}
      {mark}
      <Figure file={file} side={92} enabled={!disabled} />
      <span className="price" style={tight(price)}>
        {from && "от"} <Stars n={price} size={price >= 1e6 ? 11 : 13} />
      </span>
    </button>
  )
}

// The chosen gift: its card grows to the whole window, the gift itself flies to the middle.
// The way back leads to the same card, from wherever the gift is at that moment.
function Scene({
  from,
  file,
  paint,
  name,
  number = 0,
  wish,
  door,
  closed,
  children,
}: {
  from: HTMLElement
  file: number
  paint?: Paint | null
  name: string
  // Of a unique gift.
  number?: number
  // What stands under the gift in the chat.
  wish?: ReactNode
  door: RefObject<(() => void) | undefined>
  closed: () => void
  children: ReactNode
}) {
  const scene = useRef<HTMLDivElement>(null)
  const plate = useRef<HTMLDivElement>(null)
  const figure = useRef<HTMLSpanElement>(null)
  const ways = useRef<Animation[]>([])
  const leaving = useRef(false)
  const [landed, setLanded] = useState(false)
  // How the window and the gift look while they are still the card.
  function small() {
    const all = plate.current!.getBoundingClientRect()
    const card = from.getBoundingClientRect()
    const art = (from.querySelector(".figure") ?? from).getBoundingClientRect()
    const own = figure.current!
    const home = scene.current!.getBoundingClientRect()
    const x = home.x + own.offsetLeft + own.offsetWidth / 2
    const y =
      home.y +
      own.offsetTop +
      own.offsetHeight / 2 -
      (scene.current!.scrollTop || 0)
    return {
      clipPath: `inset(${card.top - all.top}px ${all.right - card.right}px ${all.bottom - card.bottom}px ${card.left - all.left}px round 14px)`,
      transform: `translate(${art.x + art.width / 2 - x}px, ${art.y + art.height / 2 - y}px) scale(${art.width / own.offsetWidth})`,
    }
  }
  useLayoutEffect(() => {
    from.dataset.away = ""
    scene.current!.focus({ preventScroll: true })
    if (still()) setLanded(true)
    else {
      const { clipPath, transform } = small()
      const time = {
        duration: 460,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        fill: "both",
      } as const
      ways.current = [
        plate.current!.animate(
          [
            { clipPath, opacity: 0, background: "var(--card)" },
            { opacity: 1, offset: 0.16 },
            {
              clipPath: "inset(0px 0px 0px 0px round 16px)",
              opacity: 1,
              background: "var(--sheet)",
            },
          ],
          time,
        ),
        figure.current!.animate([{ transform }, { transform: "none" }], time),
      ]
      ways.current[1].onfinish = () => setLanded(true)
    }
    return () => {
      delete from.dataset.away
      ways.current.forEach((way) => way.cancel())
    }
  }, [])
  door.current = () => {
    if (leaving.current) return
    leaving.current = true
    // The list may be another one by now.
    if (!from.isConnected || still() || !ways.current.length) return closed()
    const [here, art] = [plate.current!, figure.current!].map((e) => {
      const { clipPath, opacity, transform } = getComputedStyle(e)
      return { clipPath, opacity, transform }
    })
    const { clipPath, transform } = small()
    const time = {
      duration: 330,
      easing: "cubic-bezier(0.4, 0, 0.12, 1)",
      fill: "both",
    } as const
    scene.current!.dataset.leaving = ""
    const old = ways.current
    ways.current = [
      plate.current!.animate(
        [
          { clipPath: here.clipPath, opacity: here.opacity },
          { opacity: 1, offset: 0.6 },
          { clipPath, opacity: 0, background: "var(--card)" },
        ],
        time,
      ),
      figure.current!.animate([{ transform: art.transform }, { transform }], {
        ...time,
      }),
    ]
    old.forEach((way) => way.cancel())
    ways.current[1].onfinish = closed
  }
  return (
    <div className="gift-scene" ref={scene} tabIndex={-1}>
      <div className="gift-plate" ref={plate}>
        <div
          className={"gift-show" + (paint ? " painted" : "")}
          onPointerMove={(e) => turn(e, scene.current!)}
          onPointerLeave={(e) => turn(e, scene.current!, true)}
        >
          {paint ? (
            <Backdrop paint={paint} unit={90} middle={146} />
          ) : (
            <i className="gift-light" />
          )}
          <h3 dir="auto">{name}</h3>
          {number > 0 && (
            <p className="gift-number">№ {number.toLocaleString("ru")}</p>
          )}
          {wish && <p dir="auto">{wish}</p>}
        </div>
        <div className="gift-rest">{children}</div>
      </div>
      <span className="gift-flies" ref={figure}>
        <Figure file={file} side={FIGURE} enabled={landed} />
      </span>
    </div>
  )
}

const tabs = [
  ["all", "Все"],
  ["rare", "Лимитированные"],
  ["market", "Маркет"],
] as const
type Tab = (typeof tabs)[number][0]
const suits = (g: Gift, tab: Tab) =>
  tab === "all" ||
  (tab === "market" ? g.resale > 0 : g.direct && g.total > 0 && g.left > 0)

// Choosing and sending a gift. Nothing is paid before the last button.
export function SendGift({
  user,
  title,
  avatar,
  balance,
  report,
  close,
}: {
  user: number
  title: string
  avatar: number
  balance: number | null
  report: (text: string) => void
  close: () => void
}) {
  const [gifts, setGifts] = useState<Gift[]>()
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>("all")
  const [market, setMarket] = useState<Gift>()
  const [fresh, setFresh] = useState(0)
  const [chosen, choose] = useState<{ choice: Choice; card: HTMLElement }>()
  const [text, setText] = useState("")
  const [hide, setHide] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [top, setTop] = useState(false)
  // The window opens with the first rows, the others come when it has stopped.
  const [whole, setWhole] = useState(false)
  const [returned, setReturned] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const door = useRef<() => void>(undefined)
  // Where the list of all gifts was left for the sales of one of them.
  const left = useRef(0)
  useEffect(() => {
    quietly<Gift[]>({ kind: "gifts" })
      .then(setGifts)
      .catch(() => setFailed(true))
  }, [])
  useEffect(() => {
    if (!gifts) return
    const timer = setTimeout(() => startTransition(() => setWhole(true)), 420)
    return () => clearTimeout(timer)
  }, [gifts])
  // The card that opened the sales.
  const opener = useRef<HTMLElement>(undefined)
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = market ? 0 : left.current
    if (market) return
    opener.current?.focus({ preventScroll: true })
    opener.current = undefined
  }, [market])
  // The title keeps clear of the balance, whatever that is.
  const purse = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const { offsetWidth } = purse.current!
    purse
      .current!.closest<HTMLElement>("dialog")!
      .style.setProperty("--purse", offsetWidth + "px")
  }, [balance])
  // The keyboard goes on from the card that was looked at.
  const last = useRef<HTMLElement>(undefined)
  useEffect(() => {
    if (chosen) return
    last.current?.focus({ preventScroll: true })
    last.current = undefined
  }, [chosen])
  function look(choice: Choice, card: HTMLElement) {
    last.current = card
    setError("")
    choose({ choice, card })
  }
  function browse(gift: Gift, card: HTMLElement) {
    opener.current = card
    left.current = body.current?.scrollTop ?? 0
    setError("")
    setMarket(gift)
  }
  function back() {
    setError("")
    if (chosen) return door.current?.()
    setReturned(true)
    setMarket(undefined)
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
  const choice = chosen?.choice
  const plain = choice && "gift" in choice ? choice.gift : undefined
  const unique = choice && "resold" in choice ? choice.resold : undefined
  const item = plain ?? unique
  const shown = gifts?.filter((g) => suits(g, tab))
  const kinds = tabs.filter(([id]) => gifts?.some((g) => suits(g, id)))
  return (
    <Sheet
      title={market ? market.title || "Маркет" : `Подарок: ${title}`}
      busy={busy}
      body={body}
      close={() => (chosen || market ? back() : close())}
      cover={{ ink: unique?.paint ? "#fff" : undefined }}
      kind={
        "light card gifting" +
        (market ? " inner" : "") +
        (chosen ? " showing" : "")
      }
    >
      {(chosen || market) && (
        <button className="flat step-back" aria-label="Назад" onClick={back}>
          <Icon name="back" />
        </button>
      )}
      <button
        className="gift-balance"
        ref={purse}
        title="Пополнить баланс"
        aria-label={`Баланс: ${balance ?? "неизвестен"}. Пополнить`}
        onClick={() => setTop(true)}
      >
        <Stars n={balance} size={13} />
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
          <path
            d="M6 1.500v9M1.500 6h9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.800"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <div
        className="gift-page"
        hidden={!!market}
        inert={!!chosen}
        data-back={returned || undefined}
      >
        <div className="gift-hero">
          <span className="gift-for">
            <Avatar large chat={{ id: user, title, avatar }} />
            <Sparks />
          </span>
          <h3 dir="auto">{title}</h3>
          <p>Подарок появится в профиле. К нему можно добавить пожелание.</p>
        </div>
        {failed ? (
          <p role="alert">Telegram не отдал список подарков.</p>
        ) : !shown ? (
          <div className="gifts" aria-label="Загрузка">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} className="gift-blank" />
            ))}
          </div>
        ) : (
          <>
            {kinds.length > 1 && (
              <div
                className="tabs sliding"
                style={
                  {
                    "--all": kinds.length,
                    "--at": kinds.findIndex(([id]) => id === tab),
                  } as CSSProperties
                }
              >
                <i aria-hidden />
                {kinds.map(([id, name]) => (
                  <button
                    key={id}
                    aria-pressed={tab === id}
                    onClick={() => setTab(id)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            <div className="gifts" key={tab} data-first={!whole || undefined}>
              {(whole ? shown : shown.slice(0, 15)).map((g, i) => {
                // Sold out by Telegram, but owners may still sell theirs.
                const resale = g.resale > 0 && (tab === "market" || !g.direct)
                return (
                  <Card
                    key={g.id}
                    order={i}
                    file={g.sticker.file}
                    disabled={!g.direct && !resale}
                    hint={
                      g.direct && g.total > 0
                        ? `Осталось ${g.left.toLocaleString("ru")} из ${g.total.toLocaleString("ru")}`
                        : undefined
                    }
                    mark={
                      resale ? (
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
                      )
                    }
                    price={resale ? g.floor : g.stars}
                    from={resale}
                    pick={(card) =>
                      resale ? browse(g, card) : look({ gift: g }, card)
                    }
                  />
                )
              })}
            </div>
          </>
        )}
      </div>
      {market && (
        <Market
          key={market.id + "/" + fresh}
          gift={market}
          covered={!!chosen}
          pick={(resold, card) => look({ resold }, card)}
        />
      )}
      {chosen && choice && item && (
        <Scene
          from={chosen.card}
          file={item.sticker.file}
          paint={unique?.paint}
          name={unique?.title ?? "Ваш подарок"}
          number={unique?.number}
          wish={plain && (text.trim() || <Stars n={plain.stars} />)}
          door={door}
          closed={() => choose(undefined)}
        >
          {plain && plain.total > 0 && (
            <div
              className="gift-stock"
              style={{ "--left": plain.left / plain.total } as CSSProperties}
            >
              <span>
                <b>Осталось {plain.left.toLocaleString("ru")}</b>
                из {plain.total.toLocaleString("ru")}
              </span>
              <i />
            </div>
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
          <label className="gift-wish">
            <textarea
              placeholder="Пожелание (необязательно)"
              maxLength={255}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <small>{text.length > 180 && 255 - text.length}</small>
          </label>
          <div className="part">
            <Switch
              label="Скрыть имя и текст"
              note="Их увидит только получатель"
              on={hide}
              set={setHide}
            />
          </div>
          <div className="gift-foot">
            {error && <p role="alert">{error}</p>}
            {balance !== null && balance < item.stars ? (
              <button className="primary wide" onClick={() => setTop(true)}>
                Не хватает {(item.stars - balance).toLocaleString("ru")}{" "}
                <StarIcon size={18} /> Пополнить
              </button>
            ) : (
              <button
                className="primary wide"
                disabled={busy}
                onClick={() => void send(choice)}
              >
                Подарить за {item.stars.toLocaleString("ru")}{" "}
                <StarIcon size={18} />
              </button>
            )}
          </div>
        </Scene>
      )}
      {!chosen && error && (
        <p className="gift-alert" role="alert">
          {error}
        </p>
      )}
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
  covered,
  pick,
}: {
  gift: Gift
  covered: boolean
  pick: (g: Resold, card: HTMLElement) => void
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
    if (state !== "ready" || !next || covered) return
    return whenNear(end.current!, 500, () => latest.current(next))
  }, [state, next, covered, items])
  return (
    <div className="market gift-page" inert={covered}>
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
      <div className="gifts" data-first={items.length <= 20 || undefined}>
        {items.map((g, i) => (
          <Card
            key={g.name}
            order={i}
            file={g.sticker.file}
            paint={g.paint}
            hint={[g.model, g.backdrop, g.symbol].filter(Boolean).join(" · ")}
            mark={<Ribbon text={"#" + g.number} paint={g.paint} />}
            price={g.stars}
            pick={(card) => pick(g, card)}
          />
        ))}
        {state === "loading" &&
          Array.from({ length: items.length ? 3 : 9 }, (_, i) => (
            <i key={i} className="gift-blank" />
          ))}
      </div>
      <div ref={end} />
      {state === "failed" ? (
        <p>
          <button className="link" onClick={() => more(next)}>
            Не загрузилось. Повторить
          </button>
        </p>
      ) : (
        state === "ready" &&
        !items.length &&
        !next && <p className="gift-none">Ничего не продаётся</p>
      )}
    </div>
  )
}
