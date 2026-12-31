import { useState } from "react"
import { Icon } from "./icons"
import { Shape } from "./Shapes"
import { explain, set } from "./inbox"
import { Group, Switch } from "./Options"
import type { Card } from "./Profile"
import { calm } from "./reel"
import { plural } from "./when"
import { toWeek } from "./hours"
import { connected, links, regular, replies } from "./businessData"
import {
  businessTitles,
  features,
  Feature,
  useData,
  type BusinessPart,
  type PageProps,
} from "./BusinessForm"
import { Place, Hours, Start } from "./BusinessProfile"
import { Automatic, Bots } from "./BusinessAuto"
import { Replies, Links } from "./BusinessLists"

export type { BusinessInfo } from "./businessData"
export { businessTitles, type BusinessPart, type Leave } from "./BusinessForm"

function Coin() {
  return (
    <div
      className="business-coin"
      aria-hidden
      onPointerMove={(e) => {
        if (calm() || document.documentElement.hasAttribute("data-still"))
          return
        const box = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty(
          "--turn",
          ((e.clientX - box.left) / box.width - 0.5) * 36 + "deg",
        )
        e.currentTarget.style.setProperty(
          "--tilt",
          (0.5 - (e.clientY - box.top) / box.height) * 30 + "deg",
        )
      }}
      onPointerLeave={(e) => {
        e.currentTarget.style.removeProperty("--turn")
        e.currentTarget.style.removeProperty("--tilt")
      }}
    >
      <i>
        <Shape name="shop" size={65} />
      </i>
    </div>
  )
}
export function Business({
  card,
  reload,
  go,
}: {
  card?: Card
  reload: () => void
  go: (part: BusinessPart | "premium") => void
}) {
  const info = card?.business
  const days = toWeek(info?.opening_hours?.opening_hours ?? []).filter(
    (d) => d.length,
  ).length
  const { data: counts } = useData(async () => {
    if (!card?.premium) return {}
    const [own, urls, bot] = await Promise.all([
      replies().catch(() => []),
      links().catch(() => []),
      connected().catch(() => null),
    ])
    return {
      replies: own.filter(regular).length,
      links: urls.length,
      bots: bot?.bot_user_id ? 1 : 0,
    }
  }, card?.premium)
  const status: Partial<Record<BusinessPart, string | number>> = {
    place: info?.location?.address,
    hours: days ? plural(days, "день", "дня", "дней") : "",
    greeting: info?.greeting_message_settings ? "Вкл." : "",
    away: info?.away_message_settings ? "Вкл." : "",
    start: info?.start_page ? "Своя" : "",
    ...counts,
  }
  const [ads, toggle] = useState<boolean>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState("")
  if (!card || card.businessUnavailable)
    return (
      <p role="alert">
        Не удалось получить настройки.{" "}
        <button onClick={reload}>Повторить</button>
      </p>
    )
  return (
    <>
      <div className="premium-head">
        <Coin />
        <b>Telegram Бизнес</b>
        <p>Инструменты для общения с клиентами</p>
      </div>
      <Group>
        {(Object.keys(businessTitles) as BusinessPart[]).map((part) => {
          const [icon, color, note] = features[part]
          return (
            <button
              className="row feature business-row"
              key={part}
              disabled={!card}
              onClick={() => go(card?.premium ? part : "premium")}
            >
              <i style={{ background: color }}>
                <Shape name={icon} size={19} />
              </i>
              <span>
                {businessTitles[part]}
                <small>{note}</small>
              </span>
              {!!status[part] && <em dir="auto">{status[part]}</em>}
              <Icon name="right" size={17} />
            </button>
          )
        })}
      </Group>
      {card?.premium && (
        <Group>
          <Switch
            label="Не скрывать рекламу в каналах"
            on={ads ?? !!card.sponsored}
            disabled={busy}
            set={(value) => {
              wait(true)
              fail("")
              set("toggleHasSponsoredMessagesEnabled", {
                has_sponsored_messages_enabled: value,
              })
                .then(() => {
                  toggle(value)
                  reload()
                })
                .catch((e) => fail(explain(e)))
                .finally(() => wait(false))
            }}
          />
        </Group>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
export function BusinessPage({
  card,
  ...rest
}: Omit<PageProps, "info" | "username"> & { card?: Card }) {
  if (!card?.premium)
    return <p className="note">Для настройки нужен Telegram Premium.</p>
  const Page = {
    place: Place,
    hours: Hours,
    start: Start,
    greeting: Automatic,
    away: Automatic,
    links: Links,
    replies: Replies,
    bots: Bots,
  }[rest.part]
  return (
    <>
      <Feature part={rest.part} />
      <Page {...rest} info={card.business ?? {}} username={card.username} />
    </>
  )
}
