import { useEffect, useRef, useState } from "react"
import { Avatar } from "./Avatar"
import { Contacts, type Person } from "./Contacts"
import { Art } from "./Gifts"
import type { Someone } from "./GiftCard"
import { quietly } from "./native"
import { Icon } from "./icons"
import { phone } from "./phone"
import { Sheet } from "./Picker"
import { StarIcon } from "./Shapes"
import { TopUp } from "./Stars"
import { useNear, type Sticker } from "./Stickers"
import { moment, plural } from "./when"

type Way = "all" | "in" | "out"
type Entry = {
  id: string
  // Less than nothing when they were spent. May be a part of a star.
  stars: number
  date: number
  refund: boolean
  kind: string
  who: Someone
  sticker: Sticker | null
  title: string | null
  // Messages or months.
  count: number
}
type Page = { balance: number; items: Entry[]; next: string }

const ways: [Way, string][] = [
  ["all", "Все"],
  ["in", "Поступления"],
  ["out", "Списания"],
]
// What Telegram calls starTransactionType…
const kinds: Record<string, string> = {
  PremiumBotDeposit: "Premium Bot",
  AppStoreDeposit: "App Store",
  GooglePlayDeposit: "Google Play",
  FragmentDeposit: "Fragment",
  UserDeposit: "Звёзды в подарок",
  GiveawayDeposit: "Розыгрыш звёзд",
  FragmentWithdrawal: "Вывод через Fragment",
  TelegramAdsWithdrawal: "Реклама в Telegram",
  TelegramApiUsage: "Платные сообщения бота",
  BotPaidMediaPurchase: "Платное фото или видео",
  BotPaidMediaSale: "Продажа фото или видео",
  ChannelPaidMediaPurchase: "Платное фото или видео",
  ChannelPaidMediaSale: "Продажа фото или видео",
  BotInvoicePurchase: "Покупка в боте",
  BotInvoiceSale: "Продажа в боте",
  BotSubscriptionPurchase: "Подписка на бота",
  BotSubscriptionSale: "Подписка на бота",
  ChannelSubscriptionPurchase: "Подписка на канал",
  ChannelSubscriptionSale: "Подписка на канал",
  GiftAuctionBid: "Ставка на подарок",
  GiftPurchase: "Подарок отправлен",
  GiftPurchaseOffer: "Предложение за подарок",
  GiftTransfer: "Подарок передан",
  GiftOriginalDetailsDrop: "Подпись подарка убрана",
  GiftSale: "Подарок обменян на звёзды",
  GiftUpgrade: "Подарок улучшен",
  GiftUpgradePurchase: "Улучшение подарка",
  UpgradedGiftPurchase: "Подарок куплен",
  UpgradedGiftSale: "Подарок продан",
  ChannelPaidReactionSend: "Платная реакция",
  ChannelPaidReactionReceive: "Платная реакция",
  AffiliateProgramCommission: "Партнёрская программа",
  PaidMessageSend: "Платные сообщения",
  PaidMessageReceive: "Платные сообщения",
  PaidGroupCallMessageSend: "Сообщение в эфире",
  PaidGroupCallMessageReceive: "Сообщение в эфире",
  PaidGroupCallReactionSend: "Реакция в эфире",
  PaidGroupCallReactionReceive: "Реакция в эфире",
  SuggestedPostPaymentSend: "Предложенный пост",
  SuggestedPostPaymentReceive: "Предложенный пост",
  PremiumPurchase: "Telegram Premium",
  BusinessBotTransferSend: "Перевод через бота",
  BusinessBotTransferReceive: "Перевод через бота",
  PublicPostSearch: "Поиск по постам",
}
const deposits =
  /^(PremiumBot|AppStore|GooglePlay|Fragment|User|Giveaway)Deposit$/
const told = (n: number) =>
  Math.abs(n).toLocaleString("ru", { maximumFractionDigits: 2 })
// Shown at once the next time, until Telegram answers.
const known = new Map<Way, Page>()

// The stars of the account: the balance, where they came from and where they went.
export function StarsHome({
  balance,
  person,
  close,
}: {
  balance: number
  person: (id: number) => void
  close: () => void
}) {
  const [way, setWay] = useState<Way>("all")
  const [page, setPage] = useState(known.get("all"))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [buying, setBuying] = useState(false)
  // A gift of stars: first the friend, then the purchase.
  const [giving, setGiving] = useState<Person | "choose">()
  const [end, near] = useNear<HTMLDivElement>("200px")
  const turn = useRef(0)
  function load(offset: string) {
    const mine = ++turn.current
    setBusy(true)
    setFailed(false)
    quietly<Page>({ kind: "ledger", way, offset })
      .then((p) => {
        if (turn.current !== mine) return
        if (!offset) known.set(way, p)
        setPage((old) =>
          offset && old ? { ...p, items: old.items.concat(p.items) } : p,
        )
      })
      .catch(() => turn.current === mine && setFailed(true))
      .finally(() => turn.current === mine && setBusy(false))
  }
  // A payment changes the balance, and there is a new line then.
  useEffect(() => {
    setPage((old) => known.get(way) ?? (old && { ...old, items: [], next: "" }))
    load("")
    return () => void turn.current++
  }, [way, balance])
  useEffect(() => {
    if (near && page?.next && !busy && !failed) load(page.next)
  }, [near, page?.next, busy])
  if (buying) return <TopUp balance={balance} close={() => setBuying(false)} />
  if (giving === "choose")
    return (
      <Contacts
        title="Кому подарить звёзды"
        pick={(_, friend) => setGiving(friend)}
        close={() => setGiving(undefined)}
      />
    )
  if (giving)
    return (
      <TopUp
        balance={balance}
        friend={giving}
        close={() => setGiving(undefined)}
      />
    )
  return (
    <Sheet
      title="Звёзды"
      busy={false}
      close={close}
      cover={{ edge: "var(--menu)" }}
      kind="light card stars-home"
    >
      <div className="stars-hero">
        <i aria-hidden>
          <StarIcon size={104} />
          {sparks.map(([x, y, size], i) => (
            <svg
              key={i}
              viewBox="0 0 10 10"
              width={size}
              height={size}
              style={
                {
                  "--x": x + "px",
                  "--y": y + "px",
                  "--wait": i * 22 + "ms",
                } as React.CSSProperties
              }
            >
              <path
                d={
                  i % 3
                    ? "M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4Z"
                    : "M5 .6 6.300 3.600 9.600 3.900 7.100 6 7.900 9.200 5 7.500 2.100 9.200 2.900 6 .4 3.900 3.700 3.600Z"
                }
              />
            </svg>
          ))}
        </i>
        <h3>Звёзды Telegram</h3>
        <p>Ими платят за подарки, реакции и покупки в мини-приложениях</p>
        <button className="primary" onClick={() => setBuying(true)}>
          <Icon name="plus" size={21} />
          Пополнить баланс
        </button>
        <span className="stars-balance">
          Ваш баланс: <StarIcon size={18} />
          <b>{told(page?.balance ?? balance)}</b>
        </span>
      </div>
      {/* On the phone nothing is bought, see TopUp. */}
      {!phone && (
        <button className="row stars-give" onClick={() => setGiving("choose")}>
          <Icon name="gift" size={24} />
          <span>Подарить звёзды друзьям</span>
        </button>
      )}
      <div className="stars-tabs" role="tablist">
        {ways.map(([name, label]) => (
          <button
            key={name}
            role="tab"
            aria-selected={way === name}
            onClick={() => setWay(name)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ledger" key={way}>
        {page?.items.map((t) => {
          const own = deposits.test(t.kind) && !t.who
          const label = kinds[t.kind] ?? "Операция со звёздами"
          const name = t.who?.name || t.title || (own ? "Пополнение" : label)
          const note = [
            t.refund && "Возврат",
            t.who && t.title,
            name !== label && label,
            t.count > 0 &&
              (t.kind === "PremiumPurchase"
                ? plural(t.count, "месяц", "месяца", "месяцев")
                : plural(t.count, "сообщение", "сообщения", "сообщений")),
          ].filter(Boolean)
          const to = t.who?.id
          return (
            <button
              key={t.id + t.date + t.stars}
              className="row"
              disabled={!to}
              onClick={() => to && person(to)}
            >
              {t.who ? (
                <Avatar
                  chat={{
                    id: t.who.id,
                    title: t.who.name,
                    avatar: t.who.avatar ?? 0,
                  }}
                />
              ) : (
                <span className="avatar star-face" aria-hidden>
                  <StarIcon size={25} />
                </span>
              )}
              <span className="ledger-text">
                <b dir="auto">{name}</b>
                <span>
                  {t.sticker && <Art file={t.sticker.file} still />}
                  {note.join(" · ")}
                </span>
                <small>{moment(t.date)}</small>
              </span>
              <em data-spent={t.stars < 0 || undefined}>
                {(t.stars < 0 ? "−" : "+") + told(t.stars)}
                <StarIcon size={17} />
              </em>
            </button>
          )
        })}
        {failed ? (
          <p role="alert">
            <button className="link" onClick={() => load(page?.next ?? "")}>
              История не загрузилась. Повторить
            </button>
          </p>
        ) : !page?.items.length ? (
          <p>{busy || !page ? "Загрузка…" : "Здесь пока пусто"}</p>
        ) : null}
        <div ref={end} />
      </div>
    </Sheet>
  )
}
// Where the sparks around the star stop, and how large they are.
const sparks = [
  [-104, -26, 13],
  [-84, 22, 10],
  [-66, -44, 11],
  [-58, 46, 14],
  [-118, 8, 8],
  [-40, -58, 8],
  [62, -48, 12],
  [84, -18, 15],
  [72, 34, 10],
  [106, 14, 11],
  [116, -36, 8],
  [40, 56, 8],
  [94, 48, 13],
  [-92, 52, 8],
]
