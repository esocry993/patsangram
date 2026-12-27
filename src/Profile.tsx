import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { StoryArchive } from "./Channel"
import { ChannelBox } from "./ChannelBox"
import { Backdrop, type Paint } from "./Backdrop"
import { Sheet, type Point } from "./Picker"
import { Icon } from "./icons"
import { OwnActions, OwnBadge } from "./Account"
import { Menu, type Item } from "./Menu"
import { Shape } from "./Shapes"
import type { BusinessInfo } from "./Business"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { command, explain, type Dialog } from "./inbox"
import { Confirm, type Ask } from "./ChatMenu"
import { showGallery, type Shot } from "./gallery"
import { ReceivedGifts } from "./Gifts"
import type { Attachment } from "./Media"
import { inspect, quietly } from "./native"
import { Common, Shared, type Kind } from "./Shared"
import { useSettings } from "./settings"
import { plural, stamp, status, type Presence } from "./when"

type Person = {
  id: number
  title: string
  avatar: number
  status: Presence
  emoji?: string
  premium?: boolean
  role?: string
}
export type Card = Person & {
  kind: "user" | "group" | "channel"
  username: string
  first?: string
  last?: string
  phone?: string
  contact?: boolean
  mutual?: boolean
  premium?: boolean
  verified?: boolean
  scam?: boolean
  bot?: boolean
  service?: boolean
  call?: boolean
  video?: boolean
  blocked?: boolean
  gifts?: number
  note?: string
  link?: string
  member?: boolean
  // The gift worn as a status, or the colour of the profile.
  paint?: Paint | null
  // Hours, address and automatic answers of a business account.
  business?: BusinessInfo | null
  personal?: {
    id: number
    title: string
    avatar: number
    preview: string
    date: number
    status: Presence
  } | null
  big: number
  me: boolean
  about: string
  birthdate?: { day: number; month: number; year: number } | null
  common?: number
  members: Person[]
}
export type Photo = Attachment & { id: string; date: number }
// What was shown before is shown at once, and then replaced with the fresh answer.
const cards = new Map<number, Card>()
const totals = new Map<number, number[]>()
export const known = (id: number) => cards.get(id)
export const profile = (id: number) =>
  inspect<Card>({ kind: "profile", id }).then((card) => {
    cards.set(id, card)
    return card
  })
export const photos = (id: number) => quietly<Photo[]>({ kind: "photos", id })
export async function showPhotos(card: Card) {
  const list = await photos(card.id)
  if (!list.length) throw Error("empty")
  const shots: Shot[] = list.map((file) => ({
    file,
    title: card.title,
    date: file.date,
  }))
  await showGallery(shots, 0)
}

export const born = (b: NonNullable<Card["birthdate"]>) => {
  const now = new Date()
  const passed =
    now.getMonth() + 1 > b.month ||
    (now.getMonth() + 1 === b.month && now.getDate() >= b.day)
  const age = now.getFullYear() - b.year - (passed ? 0 : 1)
  return (
    new Date(b.year || 2000, b.month - 1, b.day).toLocaleDateString("ru", {
      day: "numeric",
      month: "long",
      ...(b.year ? { year: "numeric" } : {}),
    }) + (b.year ? ` (${plural(age, "год", "года", "лет")})` : "")
  )
}

export function Facts({ card }: { card: Card }) {
  const { ids } = useSettings()
  const [copied, setCopied] = useState("")
  const rows: [string, string][] = []
  if (card.phone) rows.push(["+" + card.phone, "Телефон"])
  if (card.about)
    rows.push([card.about, card.kind === "user" ? "О себе" : "Описание"])
  if (card.username) rows.push(["@" + card.username, "Имя пользователя"])
  if (card.birthdate) rows.push([born(card.birthdate), "День рождения"])
  if (card.note) rows.push([card.note, "Заметка, видна только вам"])
  if (card.link) rows.push([card.link, "Ссылка-приглашение"])
  if (ids && !card.me) rows.push([String(card.id), "ID"])
  if (!rows.length) return null
  return (
    <div className="facts">
      {rows.map(([value, label]) => (
        <button
          key={label}
          title="Скопировать"
          onClick={() =>
            void navigator.clipboard
              .writeText(value)
              .then(() => setCopied(label))
              .catch(() => {})
          }
        >
          <b
            dir="auto"
            className={label === "Имя пользователя" ? "handle" : undefined}
          >
            {value}
          </b>
          <small>{copied === label ? "Скопировано" : label}</small>
        </button>
      ))}
    </div>
  )
}

export function Portrait({
  card,
  report,
  reload,
}: {
  card: Card
  reload: () => void
  report?: (text: string) => void
}) {
  const picture = (
    <Avatar
      large
      chat={{ id: card.id, title: card.title, avatar: card.big || card.avatar }}
    />
  )
  return (
    <div className="portrait">
      {card.big || card.avatar ? (
        <button
          className="portrait-photo"
          title="Посмотреть фото"
          aria-label="Посмотреть фото профиля"
          onClick={() =>
            void showPhotos(card).catch(() =>
              report?.("Фото профиля сейчас недоступны."),
            )
          }
        >
          {picture}
        </button>
      ) : (
        picture
      )}
      <h2 dir="auto">
        {card.title}
        {card.me ? (
          <OwnBadge card={card} size={22} reload={reload} />
        ) : (
          <Badge who={card} size={22} />
        )}
      </h2>
      {card.username && (
        <button
          className="handle"
          title="Скопировать"
          onClick={() =>
            void navigator.clipboard
              .writeText("@" + card.username)
              .then(() => report?.("Имя пользователя скопировано."))
          }
        >
          @{card.username}
        </button>
      )}
      <small className={card.me ? "online" : card.status.kind}>
        {card.me ? "в сети" : status(card.status)}
        {card.scam && <b className="scam">МОШЕННИК</b>}
      </small>
    </div>
  )
}

// The top of a profile with its background, up to the row of buttons.
export function Hero({
  paint,
  middle,
  children,
}: {
  paint?: Paint | null
  // How far the middle of the photo is from the top.
  middle: number
  children: ReactNode
}) {
  return (
    <div
      className={"hero" + (paint ? " painted" : "")}
      style={paint ? { color: paint.ink } : undefined}
    >
      {paint && <Backdrop paint={paint} unit={58} middle={middle} />}
      {children}
    </div>
  )
}

type Place = Kind | "common" | "gifts" | "main"
const names: [Kind, string][] = [
  ["photos", "photo"],
  ["videos", "video"],
  ["files", "file"],
  ["links", "link"],
  ["voice", "mic"],
  ["music", "music"],
  ["gifs", "play"],
]
const titles: Record<Place, string> = {
  main: "",
  photos: "Фотографии",
  videos: "Видео",
  files: "Файлы",
  links: "Ссылки",
  voice: "Голосовые и кружки",
  music: "Аудио",
  gifs: "GIF",
  common: "Общие группы",
  gifts: "Подарки",
}

export function Profile({
  id,
  chat,
  open,
  go,
  write,
  call,
  contact,
  gift,
  wall,
  search,
  archive,
  jump,
  edit,
  story,
  report,
  close,
}: {
  id: number
  // The same chat in the list, if it is there.
  chat?: Dialog
  // Another profile, from the list of members.
  open: (id: number) => void
  go: (chat: number) => void
  write?: (id: number) => void
  call: (video: boolean) => void
  contact: () => void
  gift: (title: string) => void
  wall: () => void
  search?: () => void
  archive?: () => void
  jump: (chat: number, message: number) => void
  // Opens the own account in the settings.
  edit: () => void
  story: () => void
  report: (text: string) => void
  close: () => void
}) {
  const [card, setCard] = useState(known(id))
  const [failed, setFailed] = useState(false)
  const [counts, setCounts] = useState(totals.get(id))
  const [came, setCame] = useState("")
  const [place, setPlace] = useState<Place>("main")
  const [ask, setAsk] = useState<Ask>()
  const [menu, setMenu] = useState<Point>()
  // The channel of the own profile.
  const [choosing, setChoosing] = useState(false)
  const [stories, setStories] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const left = useRef(0)
  // A list opens from its top, and the way back leads to the same row.
  function enter(next: Place) {
    left.current = body.current?.scrollTop ?? 0
    setPlace(next)
    setCame(next === "main" ? " page-back" : " page-in")
  }
  useLayoutEffect(() => {
    // Back to the same row, but never to a photo that is cut in half.
    const top = left.current < 210 ? 0 : left.current
    if (body.current) body.current.scrollTop = place === "main" ? top : 0
  }, [place])
  const load = () =>
    profile(id)
      .then(setCard)
      .catch(() => setFailed(!known(id)))
  useEffect(() => {
    let live = true
    left.current = 0
    setCard(known(id))
    setCounts(totals.get(id))
    setPlace("main")
    setCame("")
    setFailed(false)
    profile(id)
      .then((c) => live && setCard(c))
      .catch(() => live && setFailed(!known(id)))
    quietly<number[]>({ kind: "counts", id })
      .then((c) => {
        totals.set(id, c)
        if (live) setCounts(c)
      })
      .catch(() => live && setCounts((old) => old ?? []))
    return () => {
      live = false
    }
  }, [id])
  const person = card?.kind === "user" && !card.me && !card.service
  const act = (action: Parameters<typeof command>[0]) =>
    void command(action)
      .then(load)
      .catch((e) => report(explain(e)))
  const muted = !!chat?.muted
  // The files of the chat with oneself are not a part of the own profile.
  const lists = card?.me
    ? []
    : names.flatMap(([kind, icon], i) =>
        counts?.[i] ? [[kind, icon, counts[i]] as const] : [],
      )
  const callable = person && !card.bot
  const actions = card
    ? [
        card.kind === "user" && {
          icon: "chat",
          label: "Чат",
          // The chat that is open is under this window already.
          run: () => (write ? write(card.id) : close()),
        },
        callable && {
          icon: "phone",
          label: "Звонок",
          off: !card.call,
          hint: card.call ? undefined : "Человек не принимает звонки",
          run: () => call(false),
        },
        chat && {
          icon: muted ? "belloff" : "bell",
          label: muted ? "Без звука" : "Звук",
          run: () =>
            act({
              kind: "dialog",
              chat: chat.id,
              action: { kind: "mute", seconds: muted ? 0 : 2147483647 },
            }),
        },
        card.kind !== "user" &&
          search && { icon: "search", label: "Поиск", run: search },
        person &&
          !card.contact && {
            icon: "user",
            label: "В контакты",
            run: contact,
          },
        {
          icon: "dots",
          label: "Ещё",
          run: (e: React.MouseEvent) => {
            const box = e.currentTarget.getBoundingClientRect()
            setMenu({ x: box.right - 250, y: box.bottom + 6 })
          },
        },
      ].map(
        (a) =>
          a &&
          (a as {
            icon: string
            label: string
            off?: boolean
            hint?: string
            run: (e: React.MouseEvent) => void
          }),
      )
    : []
  const more: Item[] = card
    ? [
        callable && {
          icon: "gift",
          label: "Подарить подарок",
          run: () => gift(card.title),
        },
        callable &&
          !!card.video && {
            icon: "video",
            label: "Видеозвонок",
            run: () => call(true),
          },
        card.kind === "user" &&
          search && { icon: "search", label: "Поиск в чате", run: search },
        person &&
          !!card.contact && {
            icon: "edit",
            label: "Изменить контакт",
            run: contact,
          },
        person && { icon: "photo", label: "Обои чата", run: wall },
        archive && {
          icon: "trash",
          label: "Удалённые сообщения",
          run: archive,
        },
        person && "line",
        person && {
          icon: "block",
          label: card.blocked ? "Разблокировать" : "Заблокировать",
          danger: !card.blocked,
          run: () => setAsk("block"),
        },
        card.kind !== "user" &&
          card.member && {
            icon: "logout",
            label: card.kind === "group" ? "Выйти из группы" : "Отписаться",
            danger: true,
            run: () => setAsk("leave"),
          },
      ]
    : []
  if (ask && card)
    return (
      <Confirm
        chat={{
          id,
          title: card.title,
          kind: card.kind,
          peer: card.id,
          saved: false,
          blocked: !!card.blocked,
        }}
        ask={ask}
        report={report}
        close={() => {
          setAsk(undefined)
          if (ask !== "block") close()
          else setTimeout(load, 400)
        }}
      />
    )
  return (
    <Sheet
      title={place !== "main" ? titles[place] : (card?.title ?? "Профиль")}
      close={() => (place === "main" ? close() : enter("main"))}
      busy={false}
      body={body}
      cover={
        place === "main" && !failed && card ? (card.paint ?? {}) : undefined
      }
      kind={"light card profile" + (place === "main" ? "" : " inner")}
    >
      {place !== "main" && (
        <button
          className="flat step-back"
          aria-label="Назад к профилю"
          onClick={() => enter("main")}
        >
          <Icon name="back" />
        </button>
      )}
      <div className={"place" + came} key={place}>
        {failed ? (
          <p role="alert">Профиль сейчас недоступен. Попробуйте ещё раз.</p>
        ) : !card ? (
          <p>Загрузка…</p>
        ) : place === "common" ? (
          <Common id={card.id} open={go} />
        ) : place === "gifts" ? (
          <ReceivedGifts
            id={card.id}
            name={card.title}
            avatar={card.avatar}
            person={open}
          />
        ) : place !== "main" ? (
          <Shared
            key={place}
            id={id}
            kind={place}
            title={titles[place]}
            jump={(m) => jump(id, m)}
            report={report}
          />
        ) : (
          <>
            <Hero paint={card.paint} middle={82}>
              <Portrait card={card} report={report} reload={load} />
              {card.me ? (
                <OwnActions
                  card={card}
                  reload={load}
                  edit={edit}
                  story={story}
                />
              ) : (
                <div className="card-actions">
                  {actions.map(
                    (a) =>
                      a && (
                        <button
                          key={a.label}
                          disabled={a.off}
                          title={a.hint}
                          aria-haspopup={a.label === "Ещё" ? "menu" : undefined}
                          onClick={a.run}
                        >
                          <Icon name={a.icon} size={24} />
                          {a.label}
                        </button>
                      ),
                  )}
                </div>
              )}
            </Hero>
            {card.personal && (
              <div className="part">
                <button
                  className="channel-card"
                  onClick={() => go(card.personal!.id)}
                >
                  <Avatar chat={card.personal} />
                  <span>
                    <span className="row-line">
                      <b dir="auto">{card.personal.title}</b>
                      <time>{stamp(card.personal.date)}</time>
                    </span>
                    <span className="row-line">
                      <span dir="auto">{card.personal.preview}</span>
                    </span>
                    <small>
                      {card.personal.status.members
                        ? "Канал · " + status(card.personal.status)
                        : "Канал"}
                    </small>
                  </span>
                </button>
                {card.me && (
                  <button className="row" onClick={() => setChoosing(true)}>
                    <Icon name="edit" size={24} />
                    <span>Сменить канал</span>
                  </button>
                )}
              </div>
            )}
            {card.me && !card.personal && (
              <div className="part">
                <button className="row" onClick={() => setChoosing(true)}>
                  <Icon name="horn" size={24} />
                  <span>Добавить канал</span>
                </button>
              </div>
            )}
            <Facts card={card} />
            {card.me && (
              <div className="part">
                <button className="row" onClick={() => setStories(true)}>
                  <Icon name="stories" size={24} />
                  <span>Мои истории</span>
                  <Icon name="right" size={17} />
                </button>
              </div>
            )}
            {(lists.length > 0 || !!card.common || !!card.gifts) && (
              <div className="part">
                {!!card.gifts && card.kind === "user" && (
                  <button className="row" onClick={() => enter("gifts")}>
                    <Icon name="gift" size={24} />
                    <span>Подарки</span>
                    <em>{card.gifts.toLocaleString("ru")}</em>
                    <Icon name="right" size={17} />
                  </button>
                )}
                {lists.map(([kind, icon, n]) => (
                  <button
                    key={kind}
                    className="row"
                    onClick={() => enter(kind)}
                  >
                    <Icon name={icon} size={24} />
                    <span>{titles[kind]}</span>
                    <em>{n.toLocaleString("ru")}</em>
                    <Icon name="right" size={17} />
                  </button>
                ))}
                {!!card.common && (
                  <button className="row" onClick={() => enter("common")}>
                    <Icon name="users" size={24} />
                    <span>{titles.common}</span>
                    <em>{card.common}</em>
                    <Icon name="right" size={17} />
                  </button>
                )}
              </div>
            )}
            {card.members.length > 0 && (
              <div className="people part">
                <h4>Участники</h4>
                {card.members.map((p) => (
                  <button key={p.id} onClick={() => open(p.id)}>
                    <Avatar chat={p} />
                    <span>
                      <span className="with-badge">
                        {p.title}
                        <Badge who={p} still size={16} />
                      </span>
                      <small className={p.status.kind}>
                        {status(p.status)}
                      </small>
                    </span>
                    {p.role && <em>{p.role}</em>}
                  </button>
                ))}
              </div>
            )}
            {stories && (
              <StoryArchive
                chat={{ id: card.id, kind: "user", title: card.title }}
                report={report}
                close={() => setStories(false)}
              />
            )}
            {choosing && (
              <ChannelBox
                card={card}
                close={() => setChoosing(false)}
                done={() => void load()}
              />
            )}
            {menu && (
              <Menu
                title="Ещё"
                at={menu}
                close={() => setMenu(undefined)}
                items={more}
              />
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
