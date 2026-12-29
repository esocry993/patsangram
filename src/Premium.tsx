import { useEffect, useState, type ReactNode } from "react"
import { price } from "./card"
import { useFresh } from "./Crew"
import { endOf, nameOf, type Entity } from "./format"
import { Icon } from "./icons"
import { explain, set } from "./inbox"
import { get, inspect, quietly } from "./native"
import { Group } from "./Options"
import type { Card } from "./Profile"
import { Shape } from "./Shapes"
import { BigStar } from "./Star3D"
import { TopUp, type Plan } from "./Stars"

type Feature = { "@type": string }
type Limit = {
  type: { "@type": string }
  default_value: number
  premium_value: number
}
type Option = Plan & {
  discount: number
  // The term that is paid now, and one that it can be changed to.
  now: boolean
  change: boolean
  // How Telegram lets this account pay: with an invoice, through its bot or not here.
  way: "invoice" | "bot" | ""
}
type State = { text: string; entities: Entity[]; options: Option[] }
const BOT = "https://t.me/PremiumBot"

// Every sentence of Telegram stands in its own line, so the places of the links stay.
const lines = (text: string) =>
  text.trimEnd().replace(/([.!?]) (?=\S)/g, "$1\n")
// The words of Telegram about the subscription, with its links. The bot is named in them,
// and it is a link even when Telegram has not marked it.
function told(text: string, entities: Entity[], bot: () => void) {
  const parts = entities.flatMap((e) => {
    const word = text.slice(e.offset, endOf(e))
    const url =
      nameOf(e) === "TextUrl"
        ? (e.type.url ?? "")
        : nameOf(e) === "Mention"
          ? "https://t.me/" + word.slice(1)
          : nameOf(e) === "Url"
            ? word
            : ""
    return url ? [{ from: e.offset, to: endOf(e), url }] : []
  })
  for (const m of text.matchAll(/@?Premium\s?Bot/gi))
    if (!parts.some((p) => p.from < m.index + m[0].length && m.index < p.to))
      parts.push({ from: m.index, to: m.index + m[0].length, url: BOT })
  parts.sort((a, b) => a.from - b.from)
  const out: ReactNode[] = []
  let at = 0
  for (const { from, to, url } of parts) {
    out.push(text.slice(at, from))
    out.push(
      <a
        key={from}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          if (!/PremiumBot/i.test(url)) return
          e.preventDefault()
          bot()
        }}
      >
        {text.slice(from, to)}
      </a>,
    )
    at = to
  }
  return [...out, text.slice(at)]
}
// The signs of the features, in the order of the colours from orange to blue.
const signs: Record<string, string> = {
  IncreasedLimits: "twice",
  IncreasedUploadFileSize: "file",
  ImprovedDownloadSpeed: "bolt",
  VoiceRecognition: "mic",
  DisabledAds: "horn",
  UniqueReactions: "smile",
  UniqueStickers: "gift",
  CustomEmoji: "smile",
  AdvancedChatManagement: "chats",
  ProfileBadge: "star",
  EmojiStatus: "smile",
  AnimatedProfilePhoto: "video",
  ForumTopicIcon: "chat",
  RealTimeChatTranslation: "translate",
  UpgradedStories: "photo",
  ChatBoost: "bolt",
  AccentColor: "palette",
  BackgroundForBoth: "photo",
  SavedMessagesTags: "bookmark",
  MessagePrivacy: "lock",
  LastSeenTimes: "eye",
  Business: "shop",
  MessageEffects: "spark",
  Checklists: "checks",
  PaidMessages: "star",
}
const rainbow = [
  [245, 146, 42],
  [238, 96, 52],
  [232, 62, 92],
  [212, 62, 148],
  [154, 84, 228],
  [92, 104, 240],
  [52, 148, 240],
]
function tint(part: number) {
  const place = part * (rainbow.length - 1)
  const i = Math.min(rainbow.length - 2, Math.floor(place))
  const mixed = rainbow[i].map((c, k) =>
    Math.round(c + (rainbow[i + 1][k] - c) * (place - i)),
  )
  return `rgb(${mixed.join()})`
}
const about: Record<string, [string, string]> = {
  IncreasedLimits: [
    "Больше лимиты",
    "Каналы, папки, закрепления, длина текста",
  ],
  IncreasedUploadFileSize: ["Файлы до 4 ГБ", "Вместо 2 ГБ"],
  ImprovedDownloadSpeed: ["Быстрая загрузка", "Без ограничения скорости"],
  VoiceRecognition: ["Расшифровка голосовых", "Голос и кружки текстом"],
  DisabledAds: ["Без рекламы", "Telegram не показывает её в каналах"],
  UniqueReactions: ["Свои реакции", "Любой смайлик вместо обычных"],
  UniqueStickers: ["Особые стикеры", "С эффектом на весь экран"],
  CustomEmoji: ["Премиум-смайлики", "В любом чате, а не только в «Избранном»"],
  AdvancedChatManagement: ["Порядок в чатах", "Автоархив и своя главная папка"],
  ProfileBadge: ["Звезда у имени", "Видна всем рядом с вашим именем"],
  EmojiStatus: ["Смайлик у имени", "Вместо звезды, сменить можно нажатием"],
  AnimatedProfilePhoto: ["Живое фото", "Видео вместо фото профиля"],
  ForumTopicIcon: ["Значки тем", "Свои смайлики в темах групп"],
  RealTimeChatTranslation: ["Перевод чатов", "Целиком и сразу"],
  UpgradedStories: ["Истории", "Больше историй и скрытый просмотр"],
  ChatBoost: ["Бусты", "Голоса за каналы и группы"],
  AccentColor: ["Цвет имени", "И фон ответов на ваши сообщения"],
  BackgroundForBoth: ["Обои на двоих", "Поставить и собеседнику"],
  SavedMessagesTags: ["Метки в «Избранном»", "Поиск по реакциям"],
  MessagePrivacy: ["Кто может писать", "Только контакты и Premium"],
  LastSeenTimes: ["Время захода и прочтения", "Даже если своё вы скрыли"],
  Business: ["Telegram Бизнес", "Часы работы, автоответы, быстрые ответы"],
  MessageEffects: ["Эффекты сообщений", "Анимация вместе с текстом"],
  Checklists: ["Списки дел", "Общие с собеседником"],
  PaidMessages: ["Платные сообщения", "Плата за письма от незнакомых"],
}
const limits: Record<string, string> = {
  SupergroupCount: "Группы и каналы",
  PinnedChatCount: "Закреплённые чаты",
  PinnedArchivedChatCount: "Закреплённые в архиве",
  CreatedPublicChatCount: "Публичные ссылки",
  FavoriteStickerCount: "Избранные стикеры",
  SavedAnimationCount: "Сохранённые GIF",
  BioLength: "Длина «О себе»",
  CaptionLength: "Длина подписи",
  MessageTextLength: "Длина сообщения",
  ChatFolderCount: "Папки",
  ChatFolderChosenChatCount: "Чаты в папке",
}
const short = (type: string, prefix: string) => type.replace(prefix, "")

export function Premium({
  card,
  business,
  profile,
  write,
  reload,
}: {
  card?: Card
  business: () => void
  profile: () => void
  // Opens the chat with a person, here it is the bot of Telegram.
  write: (user: number) => void
  reload: () => void
}) {
  const [data, setData] = useState<{ features: Feature[]; limits: Limit[] }>()
  const [state, setState] = useState<State>()
  const [plan, setPlan] = useState<Plan>()
  const [problem, setProblem] = useState("")
  const [failed, setFailed] = useState(false)
  const load = () =>
    void quietly<State>({ kind: "premium" })
      .then(setState)
      .catch(() => {})
  // It is paid in another window or in the chat with the bot, and is seen here at once.
  useFresh(() => {
    load()
    reload()
  }, true)
  useEffect(() => {
    get<{ features: Feature[]; limits: Limit[] }>("getPremiumFeatures", {
      source: { "@type": "premiumSourceSettings" },
    })
      .then(setData)
      .catch(() => setFailed(true))
    load()
  }, [])
  // The official bot takes payments, changes and ends the subscription. With an offer it is
  // told which one, as the button "Start" does.
  async function bot(offer?: string) {
    setProblem("")
    try {
      const found = await inspect<{ chat?: number }>({
        kind: "follow",
        url: BOT,
      })
      if (!found.chat) throw Error("none")
      write(found.chat)
      if (offer)
        await set("sendBotStartMessage", {
          bot_user_id: found.chat,
          chat_id: found.chat,
          parameter: offer,
        })
    } catch (e) {
      setProblem(
        e instanceof Error ? "Не удалось открыть @PremiumBot." : explain(e),
      )
    }
  }
  const open: Record<string, () => void> = {
    EmojiStatus: profile,
    Business: business,
  }
  const active = card?.premium === true
  const options = state?.options ?? []
  // Another term can be bought over an active subscription only where Telegram allows that.
  const offered = options.filter((o) => o.way && (!active || o.change))
  const closed = active ? [] : options.filter((o) => !o.way)
  const now = options.find((o) => o.now)
  const own = lines(state?.text ?? "")
  const linked =
    /Premium\s?Bot/i.test(own) ||
    !!state?.entities.some((e) => /\bPremiumBot\b/i.test(e.type.url ?? ""))
  const more = active
    ? "Вы можете продлить Premium."
    : offered.length
      ? "Подключить его можно здесь или в чате с Premium Bot."
      : "Подключить его можно в чате с Premium Bot."
  const words = [
    own || (active ? "Ваша подписка активна." : "Premium пока не подключён."),
    !linked && more,
  ]
    .filter(Boolean)
    .join("\n")
  const entities = [...(state?.entities ?? [])]
  if (active && !linked)
    entities.push({
      offset: words.lastIndexOf("Premium"),
      length: "Premium".length,
      type: { "@type": "textEntityTypeTextUrl", url: BOT },
    })
  if (plan)
    return (
      <TopUp
        balance={null}
        plan={plan}
        close={() => {
          setPlan(undefined)
          load()
          reload()
        }}
      />
    )
  return (
    <>
      <div className="premium-head">
        <BigStar premium />
        <b>Telegram Premium</b>
        <p>{state ? told(words, entities, () => void bot()) : " "}</p>
        {problem && <p role="alert">{problem}</p>}
      </div>
      {(offered.length > 0 || closed.length > 0) && (
        <Group title={active ? "Сменить срок" : "Подключить"}>
          {active && now && (
            <div className="option">
              <span>Сейчас: {now.months} мес.</span>
              <b>{price(now.amount, now.currency)}</b>
            </div>
          )}
          {offered.map((o) => (
            <button
              key={o.months + o.way}
              className="row plain"
              onClick={() => (o.way === "bot" ? void bot(o.name) : setPlan(o))}
            >
              <span>
                {active ? "Перейти на" : "Подключить на"} {o.months} мес.
                <small>
                  {[
                    o.discount > 0 && `Скидка ${o.discount}%`,
                    o.way === "bot" && "Оплата в чате с @PremiumBot",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <b>{price(o.amount, o.currency)}</b>
              <Icon name="right" size={17} />
            </button>
          ))}
          {closed.map((o) => (
            <div className="option" key={o.months}>
              <span>На {o.months} мес.</span>
              <b>{price(o.amount, o.currency)}</b>
            </div>
          ))}
        </Group>
      )}
      {failed && <p role="alert">Telegram не прислал список возможностей.</p>}
      {data && (
        <Group title="Что даёт">
          {data.features
            .map((f) => short(f["@type"], "premiumFeature"))
            .filter((name) => about[name])
            .map((name, i, all) => (
              <button
                key={name}
                className="row feature"
                disabled={!open[name]}
                onClick={open[name]}
              >
                <i
                  style={{ background: tint(i / Math.max(1, all.length - 1)) }}
                >
                  <Shape name={signs[name]} size={19} />
                </i>
                <span>
                  {about[name][0]}
                  <small>{about[name][1]}</small>
                </span>
                {open[name] && <Icon name="right" size={17} />}
              </button>
            ))}
        </Group>
      )}
      {data && (
        <Group title="Лимиты: обычный и Premium">
          {data.limits
            .map(
              (l) => [short(l.type["@type"], "premiumLimitType"), l] as const,
            )
            .filter(([name]) => limits[name])
            .map(([name, l]) => (
              <div className="option" key={name}>
                <span>{limits[name]}</span>
                <em>
                  {l.default_value.toLocaleString("ru")} →{" "}
                  <b>{l.premium_value.toLocaleString("ru")}</b>
                </em>
              </div>
            ))}
        </Group>
      )}
    </>
  )
}
