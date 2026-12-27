import { useEffect, useState } from "react"
import { Icon } from "./icons"
import { get } from "./native"
import { Group } from "./Options"
import type { Card } from "./Profile"
import { StarIcon } from "./Shapes"

type Feature = { "@type": string }
type Limit = {
  type: { "@type": string }
  default_value: number
  premium_value: number
}
type Option = {
  payment_option: {
    currency: string
    amount: number
    month_count: number
    discount_percentage: number
  }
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
}: {
  card?: Card
  business: () => void
  profile: () => void
}) {
  const [data, setData] = useState<{ features: Feature[]; limits: Limit[] }>()
  const [state, setState] = useState<{
    state: { text: string }
    payment_options: Option[]
  }>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    get<{ features: Feature[]; limits: Limit[] }>("getPremiumFeatures", {
      source: { "@type": "premiumSourceSettings" },
    })
      .then(setData)
      .catch(() => setFailed(true))
    get<typeof state>("getPremiumState")
      .then(setState)
      .catch(() => {})
  }, [])
  const open: Record<string, () => void> = {
    EmojiStatus: profile,
    Business: business,
  }
  const options = state?.payment_options ?? []
  return (
    <>
      <div className="premium-head">
        <StarIcon size={92} />
        <b>Telegram Premium</b>
        <small>
          {card?.premium ? "Подключён" : "Не подключён"}
          {state?.state.text ? ". " + state.state.text : ""}
        </small>
      </div>
      {!card?.premium && (
        <Group title="Подключить">
          {options.map(({ payment_option: o }) => (
            <div className="option" key={o.month_count}>
              <span>
                На {o.month_count} мес.
                {o.discount_percentage > 0 && (
                  <small>Скидка {o.discount_percentage}%</small>
                )}
              </span>
              <b>
                {(o.amount / 100).toLocaleString("ru", {
                  style: "currency",
                  currency: o.currency,
                })}
              </b>
            </div>
          ))}
          <a
            className="wide"
            href="https://t.me/PremiumBot"
            target="_blank"
            rel="noopener noreferrer"
          >
            Открыть @PremiumBot
          </a>
        </Group>
      )}
      {failed && <p role="alert">Telegram не прислал список возможностей.</p>}
      {data && (
        <Group title="Что даёт">
          {data.features
            .map((f) => short(f["@type"], "premiumFeature"))
            .filter((name) => about[name])
            .map((name) => (
              <button
                key={name}
                className="row plain"
                disabled={!open[name]}
                onClick={open[name]}
              >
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
