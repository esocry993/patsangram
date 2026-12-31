import { onLeave } from "./ipc"
import { RatingSheet, Shield, type Rating } from "./Rating"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Backdrop, type Paint } from "./Backdrop"
import { useFold } from "./Fold"
import { Sheet, type Point } from "./Picker"
import { Icon } from "./icons"
import { Page } from "./Page"
import { Code } from "./Code"
import { Shot as Preview } from "./Sidebar"
import { Songs } from "./Songs"
import { live, showLive, Stories, type Live } from "./Stories"
import { OwnActions, OwnBadge } from "./Account"
import { LeaveRow } from "./AccountList"
import { Menu, type Item } from "./Menu"
import { Shape } from "./Shapes"
import type { BusinessInfo } from "./businessData"
import { BusinessFacts } from "./BusinessProfile"
import { Avatar, drawn } from "./Avatar"
import { Crewman, Kick, useFresh, type Rank } from "./Crew"
import { Badge } from "./Badge"
import { command, explain, type Dialog } from "./inbox"
import { Confirm, type Ask } from "./ChatMenu"
import { showFace, type Shot } from "./gallery"
import { ReceivedGifts } from "./Gifts"
import { source, type Attachment } from "./Media"
import { calm } from "./reel"
import { get, inspect, quietly } from "./native"
import { Common, Shared, type Kind, type Item as PhotoItem } from "./Shared"
import { PickBar } from "./Select"
import { clean, settings, useSettings } from "./settings"
import { plural, stamp, status, type Presence } from "./when"

type Person = Rank & {
  id: number
  title: string
  avatar: number
  status: Presence
  emoji?: string
  premium?: boolean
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
  // Whether the user may change something in this group or channel.
  manage?: boolean
  note?: string
  link?: string
  member?: boolean
  // The gift worn as a status, or the colour of the profile.
  paint?: Paint | null
  // Hours, address and automatic answers of a business account.
  business?: BusinessInfo | null
  sponsored?: boolean
  businessUnavailable?: boolean
  // The name of the gift worn beside the name, the level of the account.
  tag?: string
  rating?: Rating | null
  // Only of the own account: the rating that is about to come, and when.
  soon?: Rating | null
  soon_at?: number
  // The first track of the profile.
  song?: { title: string; artist: string } | null
  // Whether it shows stories to everybody.
  stories?: boolean
  personal?: {
    id: number
    title: string
    avatar: number
    preview: string
    thumb?: number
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
export type Photo = Attachment & {
  id: string
  date: number
  thumb?: string | null
  // The one that the user has set for this person himself.
  personal?: boolean
}
// What was shown before is shown at once, and then replaced with the fresh answer.
const cards = new Map<number, Card>()
const totals = new Map<number, number[]>()
onLeave(() => {
  cards.clear()
  totals.clear()
})
export const known = (id: number) => cards.get(id)
export const profile = (id: number) =>
  inspect<Card>({ kind: "profile", id }).then((card) => {
    cards.set(id, card)
    return card
  })
export const photos = (id: number) => quietly<Photo[]>({ kind: "photos", id })
export const portraits = async (id: number, title: string) =>
  (await photos(id)).map((file): Shot => ({
    file,
    title,
    date: file.date,
    thumb: file.thumb,
    caption: file.personal ? "Эту аватарку поставили вы" : null,
  }))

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

// "+41 76 000 00 00": how a number is written in its country.
const numbers = new Map<string, string>()
function usePhone(phone?: string) {
  const [, seen] = useState("")
  useEffect(() => {
    if (!phone || numbers.has(phone)) return
    let live = true
    get<{ country_calling_code: string; formatted_phone_number: string }>(
      "getPhoneNumberInfo",
      { phone_number_prefix: phone },
    )
      .then((n) => {
        if (!n.formatted_phone_number) return
        numbers.set(
          phone,
          `+${n.country_calling_code} ${n.formatted_phone_number}`,
        )
        if (live) seen(phone)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [phone])
  return phone && (numbers.get(phone) ?? "+" + phone)
}

export function Facts({ card }: { card: Card }) {
  const { ids } = useSettings()
  const [copied, setCopied] = useState("")
  const [code, setCode] = useState(false)
  const phone = usePhone(card.phone)
  const rows: [string, string][] = []
  if (phone) rows.push([phone, "Телефон"])
  if (card.about)
    rows.push([card.about, card.kind === "user" ? "О себе" : "Описание"])
  if (card.username) rows.push(["@" + card.username, "Имя пользователя"])
  if (card.birthdate) rows.push([born(card.birthdate), "День рождения"])
  if (card.note) rows.push([card.note, "Заметка, видна только вам"])
  if (card.link) rows.push([card.link, "Ссылка-приглашение"])
  if (ids && !card.me) rows.push([String(card.id), "ID"])
  if (card.business?.location)
    rows.push([card.business.location.address, "Адрес"])
  if (
    !rows.length &&
    !card.business?.opening_hours &&
    !card.business?.local_opening_hours
  )
    return null
  return (
    <>
      {!!rows.length && (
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
          {card.username && (
            <button
              className="flat code-button"
              title="QR-код"
              aria-label="QR-код"
              style={{
                top: `${(100 * (rows.findIndex((r) => r[1] === "Имя пользователя") + 0.5)) / rows.length}%`,
              }}
              onClick={() => setCode(true)}
            >
              <Icon name="qr" />
            </button>
          )}
          {code && <Code card={card} close={() => setCode(false)} />}
        </div>
      )}
      {(card.business?.opening_hours ||
        card.business?.local_opening_hours ||
        card.business?.location?.location) && (
        <div className="facts">
          <BusinessFacts info={card.business} />
        </div>
      )}
    </>
  )
}

// The photo of a person with the subscription moves, the still one stays under it.
function Lively({ card }: { card: Card }) {
  const [key, setKey] = useState("")
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    setKey("")
    setOn(false)
    if (!(card.premium || card.me) || !card.big || calm()) return
    if (!settings().animations) return
    void photos(card.id)
      .then(async ([first]) => {
        if (first?.kind !== "gif" || !live) return
        if (!first.ready) await quietly({ kind: "fetch", key: first.key })
        if (live) setKey(first.key)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [card.id, card.big])
  if (!key) return null
  return (
    <video
      className="lively"
      data-on={on || undefined}
      src={source(key)}
      autoPlay
      loop
      muted
      playsInline
      onPlaying={() => setOn(true)}
      onError={() => setKey("")}
    />
  )
}
export function Portrait({
  card,
  report,
  reload,
  stories,
}: {
  card: Card
  reload: () => void
  report?: (text: string) => void
  // What was published in the last day.
  stories?: Live
}) {
  const picture = (
    <>
      <Avatar
        large
        chat={{
          id: card.id,
          title: card.title,
          avatar: card.big || card.avatar,
        }}
      />
      <Lively card={card} />
    </>
  )
  const fresh = stories?.items.some((m) => m.id > stories.read)
  const [told, setTold] = useState(true)
  useEffect(() => {
    setTold(true)
    const timer = setTimeout(() => setTold(false), 1400)
    return () => clearTimeout(timer)
  }, [card.tag])
  const [rated, setRated] = useState(false)
  const missing = () => report?.("Сейчас это не открывается.")
  return (
    <div className="portrait">
      <div className="portrait-face">
        {stories?.items.length ? (
          <button
            className="portrait-photo ring"
            data-seen={!fresh || undefined}
            title="Смотреть историю"
            aria-label="Смотреть историю"
            onClick={() =>
              void showLive(card.id, card.title, stories).catch(missing)
            }
          >
            {picture}
          </button>
        ) : card.big || card.avatar ? (
          <button
            className="portrait-photo"
            title="Посмотреть фото"
            aria-label="Посмотреть фото профиля"
            onClick={() =>
              void showFace(
                card.id,
                card.title,
                drawn(card.big, card.avatar),
              ).catch(missing)
            }
          >
            {picture}
          </button>
        ) : (
          picture
        )}
        {card.tag && (
          <span className="gift-tag" data-told={told || undefined}>
            {card.tag}
          </span>
        )}
      </div>
      <h2 dir="auto">
        <span>{card.title}</span>
        {card.me ? (
          <OwnBadge card={card} size={20} reload={reload} />
        ) : (
          <Badge who={card} size={20} />
        )}
      </h2>
      <small className={card.me ? "online" : card.status.kind}>
        {!!card.rating?.level && (
          <button
            className="level-button"
            title={`Уровень ${card.rating.level}. Сколько до следующего?`}
            onClick={() => setRated(true)}
          >
            <Shield value={card.rating.level} />
          </button>
        )}
        {card.me ? "в сети" : status(card.status)}
        {card.scam && <b className="scam">МОШЕННИК</b>}
      </small>
      {rated && card.rating && (
        <RatingSheet
          me={!!card.me}
          now={card.rating}
          soon={card.soon}
          at={card.soon_at}
          close={() => setRated(false)}
        />
      )}
    </div>
  )
}

// The top of a profile with its background, up to the row of buttons.
export function Hero({
  paint,
  middle,
  fold,
  children,
}: {
  paint?: Paint | null
  // How far the middle of the photo is from the top.
  middle: number
  // Scrolled, it turns into the title of the window.
  fold?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useFold(ref, fold)
  return (
    <div
      ref={ref}
      className={"hero" + (paint ? " painted" : "") + (fold ? " folds" : "")}
      style={paint ? { color: paint.ink, background: paint.edge } : undefined}
    >
      {paint && <Backdrop paint={paint} unit={40} middle={middle} round />}
      {children}
    </div>
  )
}

type Place = Kind | "common" | "gifts" | "songs" | "archive" | "main"
const names: [Kind, string][] = [
  ["photos", "photo"],
  ["videos", "video"],
  ["files", "file"],
  ["links", "link"],
  ["voice", "mic"],
  ["music", "music"],
  ["gifs", "gif"],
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
  songs: "Музыка",
  archive: "Архив историй",
}

export function Profile({
  id,
  chat,
  dialogs,
  open,
  back,
  go,
  write,
  call,
  unreachable,
  contact,
  gift,
  wall,
  manage,
  search,
  archive,
  jump,
  edit,
  story,
  lives,
  report,
  close,
}: {
  id: number
  // The same chat in the list, if it is there.
  chat?: Dialog
  dialogs: Dialog[]
  // Another profile, from the list of members.
  open: (id: number) => void
  back?: () => void
  go: (chat: number) => void
  write?: (id: number) => void
  call: (video: boolean) => void
  // This person takes no calls.
  unreachable: (title: string) => void
  contact: () => void
  gift: (title: string, avatar: number) => void
  wall: () => void
  manage: (kind: string, title: string) => void
  search?: () => void
  archive?: () => void
  jump: (chat: number, message: number) => void
  // Opens the own account in the settings.
  edit: () => void
  story: () => void
  // Changes together with the own stories.
  lives?: string
  report: (text: string) => void
  close: () => void
}) {
  const [card, setCard] = useState(known(id))
  // The name and the photo are known from the list before anything else.
  const seed = chat ?? dialogs.find((d) => d.id === id)
  const [failed, setFailed] = useState(false)
  const [counts, setCounts] = useState(totals.get(id))
  const [came, setCame] = useState("")
  const [picked, select] = useState<PhotoItem[]>([])
  const [removed, setRemoved] = useState<Set<number>>(new Set())
  const cancel = () => select([])
  const [place, setPlace] = useState<Place>("main")
  const [ask, setAsk] = useState<Ask>()
  const [menu, setMenu] = useState<Point>()
  const [stories, setStories] = useState<Live>()
  const [out, setOut] = useState<Person>()
  // How many own stories lie in the archive.
  const [stored, setStored] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const left = useRef(0)
  // A list opens from its top, and the way back leads to the same row.
  function enter(next: Place) {
    if (next !== "main") left.current = body.current?.scrollTop ?? 0
    setPlace(next)
    setCame(next === "main" ? " page-back" : " page-in")
  }
  useLayoutEffect(() => {
    // Back to the same row, but never to a top that is folded half way.
    const hero = body.current?.querySelector<HTMLElement>(".hero")
    const fold = parseFloat(hero?.style.getPropertyValue("--fold") || "210")
    const top = left.current < fold ? 0 : left.current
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
  // Titles and rights of the members change while the card is open.
  useFresh(
    () =>
      void profile(id)
        .then((c) => setCard((old) => (old?.id === c.id ? c : old)))
        .catch(() => {}),
    !!card?.members.length,
  )
  // Groups, bots and the service chat have no stories.
  const alive =
    !!card &&
    card.id === id &&
    card.kind !== "group" &&
    !card.bot &&
    !card.service
  const mine = !!card?.me
  const ringed = useRef(id)
  useEffect(() => {
    let here = true
    // Only somebody else's ring goes at once, the own one waits for the news.
    if (ringed.current !== id || !alive) setStories(undefined)
    ringed.current = id
    if (!alive) return
    let request = 0
    const refresh = () => {
      const turn = ++request
      live(id)
        .then((l) => here && turn === request && setStories(l))
        .catch(() => {})
    }
    refresh()
    // Other people's read marker changes in the separate story window.
    if (!mine) window.addEventListener("focus", refresh)
    if (mine)
      quietly<{ total: number }>({
        kind: "stories",
        chat: id,
        from: 0,
        limit: 1,
      })
        .then((r) => here && setStored(r.total))
        .catch(() => {})
    return () => {
      here = false
      window.removeEventListener("focus", refresh)
    }
  }, [id, alive, mine, lives])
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
        card.kind !== "user" &&
          write && {
            icon: "chat",
            label: card.kind === "channel" ? "Открыть канал" : "Открыть группу",
            run: () => go(card.id),
          },
        chat && {
          icon: muted ? "mute" : "bell",
          label: muted ? "Без звука" : "Звук",
          run: () =>
            act({
              kind: "dialog",
              chat: chat.id,
              action: { kind: "mute", seconds: muted ? 0 : 2147483647 },
            }),
        },
        callable && {
          icon: "phone",
          label: "Звонок",
          // Telegram says beforehand that the call would be refused.
          run: () => (card.call ? call(false) : unreachable(card.title)),
        },
        card.kind !== "user" &&
          search && { icon: "search", label: "Поиск", run: search },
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
          run: () => gift(card.title, card.avatar),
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
        !!card.manage && {
          icon: "gear",
          label:
            card.kind === "channel"
              ? "Управление каналом"
              : "Управление группой",
          run: () => manage(card.kind, card.title),
        },
        archive && {
          icon: "trash",
          label: "Удалённые сообщения",
          run: archive,
        },
        card.kind !== "user" &&
          card.member && {
            icon: "logout",
            label:
              card.kind === "group" ? "Выйти из группы" : "Выйти из канала",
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
          // The answer of Telegram comes a moment later.
          if (ask === "block" || ask === "uncontact") setTimeout(load, 400)
          else close()
        }}
      />
    )
  return (
    <Sheet
      title={
        place !== "main" ? titles[place] : (card ?? seed)?.title || "Профиль"
      }
      close={() =>
        picked.length
          ? cancel()
          : place === "main"
            ? (back ?? close)()
            : enter("main")
      }
      tools={
        card &&
        picked.length > 0 && (
          <PickBar
            chat={
              chat ?? { id, title: card.title, kind: card.kind, saved: card.me }
            }
            dialogs={dialogs}
            picked={picked}
            report={report}
            close={cancel}
            removed={() => {
              const ids = new Set(picked.map((m) => m.id))
              setRemoved((old) => new Set([...old, ...ids]))
              setCounts((old) =>
                old?.map((n, i) => (i ? n : Math.max(0, n - ids.size))),
              )
              cancel()
            }}
          />
        )
      }
      back={place === "main" ? back : undefined}
      dismiss={close}
      busy={false}
      body={body}
      cover={
        place === "main" && !failed && (card || seed)
          ? (card?.paint ?? {})
          : undefined
      }
      kind={"light card profile" + (place === "main" ? "" : " inner")}
    >
      {place !== "main" && !picked.length && (
        <button
          className="flat step-back"
          aria-label="Назад к профилю"
          onClick={() => enter("main")}
        >
          <Icon name="back" />
        </button>
      )}
      <Page name="place" came={came} key={place}>
        {failed ? (
          <p role="alert">Профиль сейчас недоступен. Попробуйте ещё раз.</p>
        ) : !card && seed ? (
          <Hero middle={64} fold>
            <div className="portrait" aria-busy="true">
              <div className="portrait-face">
                <Avatar large chat={seed} />
              </div>
              <h2 dir="auto">
                <span>{seed.title}</span>
              </h2>
              <small>Загрузка…</small>
            </div>
          </Hero>
        ) : !card ? (
          <p>Загрузка…</p>
        ) : place === "common" ? (
          <Common id={card.id} open={go} />
        ) : place === "songs" ? (
          <Songs id={card.id} own={card.me} report={report} changed={load} />
        ) : place === "archive" ? (
          <Shared
            id={card.id}
            kind="stories"
            title="История"
            note="Архив видите только вы. Правая кнопка мыши на истории показывает её в профиле."
            jump={() => {}}
            report={report}
          />
        ) : place === "gifts" ? (
          <ReceivedGifts
            id={card.id}
            name={card.title}
            avatar={card.avatar}
            person={open}
            report={report}
          />
        ) : place !== "main" ? (
          <Shared
            key={place}
            id={id}
            kind={place}
            selection={
              place === "photos" ? { picked, select, removed } : undefined
            }
            title={titles[place]}
            jump={(m) => jump(id, m)}
            report={report}
          />
        ) : (
          <>
            <Hero paint={card.paint} middle={64} fold>
              <Portrait
                card={card}
                report={report}
                reload={load}
                stories={stories}
              />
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
                          <Shape name={a.icon} size={22} />
                          {a.label}
                        </button>
                      ),
                  )}
                </div>
              )}
              {card.song && (
                <button
                  className="song-pill"
                  title="Музыка профиля"
                  onClick={() => enter("songs")}
                >
                  <Icon name="notes" size={14} />
                  <span dir="auto">
                    {card.song.artist && <b>{card.song.artist}</b>}
                    {card.song.artist && " – "}
                    {card.song.title}
                  </span>
                  <Icon name="right" size={12} />
                </button>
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
                      <span dir="auto">
                        {!!card.personal.thumb && (
                          <Preview
                            chat={{
                              id: card.personal.id,
                              thumb: card.personal.thumb,
                            }}
                          />
                        )}
                        {clean(card.personal.preview)}
                      </span>
                    </span>
                    <small>
                      {card.personal.status.members
                        ? "Канал · " + status(card.personal.status)
                        : "Канал"}
                    </small>
                  </span>
                </button>
              </div>
            )}
            <Facts card={card} />
            {(lists.length > 0 ||
              !!card.common ||
              !!card.gifts ||
              stored > 0) && (
              <div className="part">
                {!!card.gifts && (
                  <button className="row" onClick={() => enter("gifts")}>
                    <Icon name="gift" size={24} />
                    <span>Подарки</span>
                    <em>{card.gifts.toLocaleString("ru")}</em>
                  </button>
                )}
                {stored > 0 && (
                  <button className="row" onClick={() => enter("archive")}>
                    <Icon name="replay" size={24} />
                    <span>{titles.archive}</span>
                    <em>{stored.toLocaleString("ru")}</em>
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
                  </button>
                ))}
                {!!card.common && (
                  <button className="row" onClick={() => enter("common")}>
                    <Icon name="users" size={24} />
                    <span>{titles.common}</span>
                    <em>{card.common}</em>
                  </button>
                )}
              </div>
            )}
            {person && (
              <div className="part">
                {!card.bot && (
                  <button
                    className={"row" + (card.contact ? " danger" : "")}
                    onClick={card.contact ? () => setAsk("uncontact") : contact}
                  >
                    <Icon name="user" size={24} />
                    <span>
                      {card.contact
                        ? "Удалить из контактов"
                        : "Добавить в контакты"}
                    </span>
                  </button>
                )}
                <button
                  className={"row" + (card.blocked ? "" : " danger")}
                  onClick={() => setAsk("block")}
                >
                  <Icon name="block" size={24} />
                  <span>
                    {card.blocked ? "Разблокировать" : "Заблокировать"}
                  </span>
                </button>
              </div>
            )}
            {card.members.length > 0 && (
              <div className="people part">
                <h4>Участники</h4>
                {card.members.map((p) => (
                  <Crewman
                    key={p.id}
                    who={p}
                    press={() => open(p.id)}
                    kick={() => setOut(p)}
                  >
                    <Avatar chat={p} />
                    <span>
                      <span className="with-badge">
                        <span dir="auto">{p.title}</span>
                        <Badge who={p} still size={16} />
                      </span>
                      <small className={p.status.kind}>
                        {status(p.status)}
                      </small>
                    </span>
                  </Crewman>
                ))}
              </div>
            )}
            {alive && (card.me || card.stories) && (
              <Stories
                chat={card.id}
                own={card.me}
                title="История"
                report={report}
              />
            )}
            {card.me && <LeaveRow />}
            {out && (
              <Kick
                chat={card}
                who={out}
                done={() => {
                  setCard(
                    (old) =>
                      old && {
                        ...old,
                        members: old.members.filter((m) => m.id !== out.id),
                      },
                  )
                  setTimeout(load, 700)
                }}
                report={report}
                close={() => setOut(undefined)}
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
      </Page>
    </Sheet>
  )
}
