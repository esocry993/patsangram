import { version } from "./version"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { account, invoke } from "./ipc"
import { Sheet } from "./Picker"
import { Changes, Check } from "./Update"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { Page } from "./Page"
import { change, defaults, useSettings, type Settings } from "./settings"
import { Account } from "./Account"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { quietly } from "./native"
import { Backdrop } from "./Backdrop"
import {
  Business,
  BusinessPage,
  businessTitles,
  type BusinessPart,
  type Leave,
} from "./Business"
import { Folders } from "./Folders"
import { keepSize } from "./gallery"
import { lang, languages } from "./lang"
import { Language } from "./Language"
import { Licenses } from "./Licenses"
import { Look } from "./Look"
import { Group, Switch, Text } from "./Options"
import { Premium } from "./Premium"
import { Privacy } from "./Privacy"
import { known, profile, type Card } from "./Profile"
import { Face, ReactionGrid, same, setQuick, usual } from "./Reactions"
import { command, explain, type Dialog, type Emote, type Folder } from "./inbox"
import { tune } from "./tune"
import { day, plural, size, time } from "./when"

const sections: [Open, string][][] = [
  [["account", "me"]],
  [
    ["alerts", "bell"],
    ["privacy", "lock"],
    ["chats", "chats"],
    ["folders", "folder"],
    ["look", "palette"],
    ["devices", "device"],
    ["language", "globe"],
  ],
]
// The reaction that is always at hand, and the left button pressed twice.
function QuickReaction({
  s,
  now,
  premium,
}: {
  s: Settings
  now: Emote | null
  premium: boolean
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const mine = (e: Emote) => !!now && same(now, e)
  return (
    <Group title="Быстрая реакция">
      <Switch
        label="Кнопка рядом с сообщением"
        on={s.quickBeside}
        set={(quickBeside) => change({ quickBeside })}
      />
      <Switch
        label="Первой в меню сообщения"
        on={s.quickOn}
        set={(quickOn) => change({ quickOn })}
      />
      {s.quickOn && (
        <>
          <button className="option quick-choice" onClick={() => setOpen(true)}>
            <span>Реакция</span>
            <i>{now && <Face of={usual.find(mine) ?? now} />}</i>
          </button>
          <label className="option">
            <span>Двойной щелчок</span>
            <select
              aria-label="Двойной щелчок"
              value={s.double}
              onChange={(e) =>
                change({ double: e.target.value as Settings["double"] })
              }
            >
              <option value="reply">Отвечает</option>
              <option value="react">Ставит реакцию</option>
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
        </>
      )}
      {open && (
        <Sheet
          title="Быстрая реакция"
          busy={false}
          close={() => setOpen(false)}
          kind="quick-sheet"
        >
          <ReactionGrid
            allowed={{ list: usual, any: premium }}
            chosen={mine}
            pick={(e) => {
              setOpen(false)
              setError("")
              setQuick(e).catch((e) => setError(explain(e)))
            }}
          />
        </Sheet>
      )}
    </Group>
  )
}
const titles: Record<Open, string> = {
  account: "Мой аккаунт",
  alerts: "Уведомления",
  privacy: "Конфиденциальность",
  chats: "Настройки чатов",
  folders: "Папки с чатами",
  look: "Кастомизация",
  devices: "Устройства",
  kept: "Удалённые сообщения",
  language: "Язык",
  premium: "Telegram Premium",
  business: "Telegram Бизнес",
  ...businessTitles,
  about: "О программе",
  licenses: "Лицензии",
}
type Open =
  | BusinessPart
  | "account"
  | "alerts"
  | "privacy"
  | "chats"
  | "folders"
  | "look"
  | "devices"
  | "kept"
  | "language"
  | "premium"
  | "business"
  | "about"
  | "licenses"
export type Section =
  | Open

export function SettingsView({
  me,
  section,
  listed,
  folder,
  folders,
  dialogs,
  person,
  write,
  balance,
  quick,
  archive,
  stars,
  alerts,
  close,
}: {
  me: number
  section?: Section
  // The list of the blocked people is open.
  listed?: boolean
  // The folder that is edited at once.
  folder?: number
  folders: Folder[]
  dialogs: Dialog[]
  person: (id: number) => void
  write: (user: number) => void
  balance: number | null
  quick: Emote | null
  archive: () => void
  stars: () => void
  alerts: boolean
  close: () => void
}) {
  // Without a section the list of all of them is shown.
  const [at, setAt] = useState(section)
  // Pages move aside, but the first one appears together with the window.
  const [came, setCame] = useState("")
  const [news, setNews] = useState<"" | "now" | "all">("")
  const body = useRef<HTMLDivElement>(null)
  const history = useRef<{ section?: Section; top: number }[]>([])
  const position = useRef(0)
  const go = (to: Section) => {
    history.current.push({ section: at, top: body.current?.scrollTop ?? 0 })
    position.current = 0
    setAt(to)
    setCame(" page-in")
  }
  function back() {
    const previous = history.current.pop()
    position.current = previous?.top ?? 0
    setAt(previous?.section)
    setCame(" page-back")
  }
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = position.current
  }, [at])
  const [card, setCard] = useState(known(me))
  const load = () =>
    void profile(me)
      .then(setCard)
      .catch(() => {})
  const [devices, setDevices] = useState(0)
  // The pages inside change the name and the sessions, so the way back asks once more.
  useEffect(() => {
    if (at) return
    load()
    quietly<Session[]>({ kind: "sessions" })
      .then((list) => setDevices(list.length))
      .catch(() => {})
  }, [me, !at])
  const s = useSettings()
  const set =
    <K extends keyof Settings>(key: K) =>
    (value: Settings[K]) =>
      change({ [key]: value } as Partial<Settings>)
  const guard = useRef<Leave>(null)
  const leave = (next: () => void) =>
    guard.current ? guard.current(next) : next()
  const pages: Record<Exclude<Open, BusinessPart>, ReactNode> = {
    account: <Account me={me} />,
    look: <Look />,
    chats: (
      <>
        {/* In Telegram Desktop the themes are looked for here. */}
        <Group title="Оформление">
          <button className="row" onClick={() => go("look")}>
            <Icon name="palette" size={24} />
            <span>Темы, обои и стекло</span>
            <Icon name="right" size={17} />
          </button>
        </Group>
        <Group title="Сообщения">
          <Switch
            label="Секунды во времени"
            on={s.seconds}
            set={set("seconds")}
          />
          <Switch label="Реакции" on={s.reactions} set={set("reactions")} />
          <Text
            label="Метка изменённых"
            value={s.editedMark}
            set={set("editedMark")}
          />
        </Group>

        {s.reactions && (
          <QuickReaction s={s} now={quick} premium={card?.premium === true} />
        )}
        <Group title="Отправка">
          <Switch
            label="Отправлять по Ctrl+Enter"
            note="Тогда Enter добавляет новую строку"
            on={s.ctrlEnter}
            set={set("ctrlEnter")}
          />
          <Switch
            label="Спрашивать перед отправкой стикера и GIF"
            on={s.confirmSticker}
            set={set("confirmSticker")}
          />
          <Switch
            label="Прослушивать голосовое перед отправкой"
            on={s.confirmVoice}
            set={set("confirmVoice")}
          />
        </Group>

        <Group title="Профили">
          <Switch label="Показывать ID" on={s.ids} set={set("ids")} />
        </Group>
      </>
    ),
    folders: <Folders folders={folders} dialogs={dialogs} first={folder} />,
    kept: <Kept s={s} set={set} archive={archive} />,
    alerts: <Alerts available={alerts} />,
    language: <Language />,
    privacy: <Privacy person={person} listed={listed} />,
    premium: (
      <Premium
        card={card}
        business={() => go("business")}
        profile={() => go("account")}
        write={write}
        reload={load}
      />
    ),
    business: <Business card={card} reload={load} go={go} />,
    devices: <Devices />,
    about: (
      <>
        <Group>
          <p>
            {NAME} {version}, неофициальный клиент Telegram. Сессия защищена
            Windows DPAPI. Все настройки вида хранятся на этом компьютере.
          </p>
          <Reset s={s} />
        </Group>
        <div className="part">
          <button className="row" onClick={() => setNews("now")}>
            <Icon name="info" size={24} />
            <span>Что нового</span>
            <Icon name="right" size={17} />
          </button>
          <button className="row" onClick={() => setNews("all")}>
            <Icon name="clock" size={24} />
            <span>История изменений</span>
            <Icon name="right" size={17} />
          </button>
          <Check />
          <button className="row" onClick={() => go("licenses")}>
            <Icon name="file" size={24} />
            <span>Лицензии</span>
            <Icon name="right" size={17} />
          </button>
        </div>
        {news && <Changes all={news === "all"} close={() => setNews("")} />}
      </>
    ),
    licenses: <Licenses />,
  }
  let title = at ? titles[at as Open] : "Настройки"
  // A page and its row that only some builds have.
  let more: ReactNode = null
  let door: ReactNode = null
  return (
    <Sheet
      title={title}
      busy={false}
      close={() => leave(close)}
      body={body}
      kind={"light settings" + (at ? " inner" : "")}
      // The background of the gift goes on behind the title.
      cover={
        at === "account" && card?.paint
          ? { edge: card.paint.edge, ink: "#fff" }
          : undefined
      }
    >
      {at && (
        <button
          className="flat step-back"
          aria-label="Назад к настройкам"
          onClick={() => leave(back)}
        >
          <Icon name="back" />
        </button>
      )}
      <Page name="settings-page" came={came} key={at ?? "all"}>
        {more ??
          (at ? (
            at in businessTitles ? (
              <BusinessPage
                part={at as BusinessPart}
                card={card}
                dialogs={dialogs}
                guard={guard}
                back={back}
                reload={load}
              />
            ) : (
              pages[at as keyof typeof pages]
            )
          ) : (
            <>
              <Me id={me} card={card} open={() => person(me)} />
              {sections.map((group, i) => (
                <div className="part" key={i}>
                  {group.map(([name, icon]) => (
                    <button key={name} className="row" onClick={() => go(name)}>
                      <Icon name={icon} size={24} />
                      <span>{titles[name]}</span>
                      {name === "devices" && devices > 0 && <em>{devices}</em>}
                      {name === "folders" && folders.length > 0 && (
                        <em>{folders.length}</em>
                      )}
                      {name === "language" && (
                        <em>{languages.find((l) => l.id === lang)?.name}</em>
                      )}
                      <Icon name="right" size={17} />
                    </button>
                  ))}
                </div>
              ))}
              <div className="part">
                <button className="row" onClick={() => go("premium")}>
                  <Icon name="premium" size={24} />
                  <span>{titles.premium}</span>
                  <Icon name="right" size={17} />
                </button>
                <button className="row" onClick={stars}>
                  <Icon name="outline-star" size={24} />
                  <span>Звёзды</span>
                  {balance !== null && <em>{balance.toLocaleString("ru")}</em>}
                  <Icon name="right" size={17} />
                </button>
                <button className="row" onClick={() => go("business")}>
                  <Icon name="shop" size={24} />
                  <span>{titles.business}</span>
                  <Icon name="right" size={17} />
                </button>
              </div>
              {door}
              <div className="part">
                <button className="row" onClick={() => go("kept")}>
                  <Icon name="trash" size={24} />
                  <span>{titles.kept}</span>
                  <Icon name="right" size={17} />
                </button>
                <button className="row" onClick={() => go("about")}>
                  <Icon name="info" size={24} />
                  <span>О программе</span>
                  <Icon name="right" size={17} />
                </button>
              </div>
            </>
          ))}
      </Page>
    </Sheet>
  )
}
// The own card above the list of settings, on the background of the worn gift. It leads to the
// own profile, where the gifts are, and everything can be changed from the line below it.
function Me({ id, card, open }: { id: number; card?: Card; open: () => void }) {
  return (
    <button
      className={"me" + (card?.paint ? " painted" : "")}
      title="Мой профиль"
      onClick={open}
    >
      {card?.paint && (
        <Backdrop paint={card.paint} unit={46} middle={45} left={47} whole />
      )}
      <Avatar
        large
        chat={{ id, title: card?.title ?? "", avatar: card?.avatar ?? 0 }}
      />
      <span>
        <b dir="auto" className="with-badge">
          <span>{card?.title}</span>
          {card && <Badge who={card} />}
        </b>
        {card?.phone && <small>+{card.phone}</small>}
        {card?.username && <small className="handle">@{card.username}</small>}
      </span>
    </button>
  )
}

type Set = <K extends keyof Settings>(key: K) => (value: Settings[K]) => void
type Info = {
  enabled: boolean
  failed: boolean
  limit: number
  count: number
  bytes: number
}
const base = (request: object) => invoke<Info>("archive", { request })
const limits = [0, 5, 20, 50, 200].map((n) => n * 1048576)
function Kept({
  s,
  set,
  archive,
}: {
  s: Settings
  set: Set
  archive: () => void
}) {
  const [info, setInfo] = useState<Info>()
  const [failed, setFailed] = useState(false)
  function ask(request: object) {
    setFailed(false)
    return base(request)
      .then(() => base({ kind: "info" }))
      .then(setInfo)
      .catch(() => setFailed(true))
  }
  useEffect(() => void ask({ kind: "info" }), [])
  return (
    <>
      {failed && <p role="alert">Локальная база недоступна.</p>}
      <Group>
        <Switch
          label="Сохранять удалённые сообщения"
          note="Они остаются в чате в пунктирной рамке, вместе с историей правок"
          on={info?.enabled ?? false}
          disabled={!info}
          set={(enabled) => void ask({ kind: "toggle", enabled })}
        />
        <label className="option">
          <span>
            Фото, голосовые и файлы
            <small>
              Скачиваются сразу при получении, иначе после удаления их не
              вернуть
            </small>
          </span>
          <select
            disabled={!info?.enabled}
            value={info?.limit ?? limits[2]}
            onChange={(e) =>
              void ask({ kind: "media", limit: Number(e.target.value) })
            }
          >
            {limits.map((n) => (
              <option key={n} value={n}>
                {n ? "до " + size(n) : "не сохранять"}
              </option>
            ))}
            {info && !limits.includes(info.limit) && (
              <option value={info.limit}>до {size(info.limit)}</option>
            )}
          </select>
        </label>
        <Switch
          label="Полупрозрачные удалённые"
          on={s.dimDeleted}
          set={set("dimDeleted")}
        />
      </Group>
      {info && (
        <p className="note">
          В базе {plural(info.count, "удалённое", "удалённых", "удалённых")}
          {info.bytes ? `, файлы занимают ${size(info.bytes)}` : ""}. Исчезающие
          сообщения и чаты с запретом копирования не сохраняются.
        </p>
      )}
      <Group>
        <button className="wide" onClick={archive}>
          <Icon name="history" />
          Открыть все удалённые и изменённые
        </button>
      </Group>
    </>
  )
}

function Reset({ s }: { s: Settings }) {
  const [issue, setIssue] = useState("")
  async function reset() {
    setIssue("")
    // The own sound is a file of the program: without this it would go on playing under the
    // name of the usual one.
    if (s.alertTune)
      try {
        await invoke("own_chime", { data: null })
      } catch {
        return setIssue("Не удалось вернуть стандартный звук. Попробуйте ещё.")
      }
    change({
      ...defaults,
      recent: s.recent,
      recentCustom: s.recentCustom,
      used: s.used,
      owner: s.owner,
    })
    keepSize(true)
  }
  return (
    <>
      <button className="wide" onClick={() => void reset()}>
        Сбросить настройки
      </button>
      {issue && <p role="alert">{issue}</p>}
    </>
  )
}
// The usual sound, or any of the own files.
function Tunes({ own }: { own: string }) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState("")
  const play = () => void invoke("chime").catch(() => {})
  async function put(file?: File) {
    setBusy(true)
    setIssue("")
    // While the file is made ready another account may be opened, this sound is not for it.
    const slot = account()
    try {
      const data = file ? await tune(file) : null
      if (account() !== slot) return
      await invoke("own_chime", { data })
      if (account() !== slot) return
      change({ alertTune: file ? file.name.replace(/\.\w+$/, "") : "" })
      play()
    } catch {
      setIssue("Этот звук не открылся. Подойдёт MP3, WAV, OGG или M4A.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="option tune"
        aria-pressed={!own}
        disabled={busy}
        onClick={() => (own ? void put() : play())}
      >
        <Icon name={own ? "play" : "check"} size={20} />
        <span>Стандартный</span>
      </button>
      {own && (
        <button
          className="option tune"
          aria-pressed
          disabled={busy}
          onClick={play}
        >
          <Icon name="check" size={20} />
          <span dir="auto">{own}</span>
        </button>
      )}
      <label className="option tune" aria-disabled={busy}>
        <Icon name="music" size={20} />
        <span>
          {busy ? "Готовим звук…" : own ? "Выбрать другой файл" : "Свой звук…"}
          <small>Любой файл, играют первые 10 секунд</small>
        </span>
        <input
          type="file"
          accept="audio/*"
          hidden
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void put(file)
          }}
        />
      </label>
      {issue && <p role="alert">{issue}</p>}
    </>
  )
}
function Alerts({ available }: { available: boolean }) {
  const s = useSettings()
  const [on, setOn] = useState<boolean>()
  const [failed, setFailed] = useState(false)
  const ask = (enabled: boolean | null) =>
    invoke<boolean>("alerts", { enabled })
      .then(setOn)
      .catch(() => setFailed(true))
  // They are also turned on and off in the menu near the clock.
  useEffect(() => {
    const again = () => void ask(null)
    again()
    window.addEventListener("alerts", again)
    return () => window.removeEventListener("alerts", again)
  }, [])
  return (
    <>
      <Group>
        <Switch
          label="Уведомления"
          note="Окошки самой программы в углу экрана"
          on={on ?? false}
          disabled={!available || on === undefined}
          set={(v) => void ask(v)}
        />
        <label className="option">
          <span>Что показывать</span>
          <select
            aria-label="Что показывать в уведомлении"
            value={s.alertShow}
            disabled={!on}
            onChange={(e) =>
              change({ alertShow: e.target.value as Settings["alertShow"] })
            }
          >
            <option value="all">Имя и текст</option>
            <option value="name">Только имя</option>
            <option value="none">Без подробностей</option>
          </select>
        </label>
        <Switch
          label="Звук"
          on={s.alertSound}
          disabled={!on}
          set={(alertSound) => change({ alertSound })}
        />
        {on && s.alertSound && <Tunes own={s.alertTune} />}
      </Group>
      <Group>
        <button
          className="wide"
          onClick={() => void invoke("sample_popup").catch(() => {})}
        >
          Показать пример
        </button>
      </Group>
      {(failed || !available) && (
        <p role="alert">Telegram не включил уведомления для этой сессии.</p>
      )}
    </>
  )
}

type Session = {
  id: string
  current: boolean
  app: string
  device: string
  system: string
  active: number
  place: string
}
function Devices() {
  const [list, setList] = useState<Session[]>()
  const [failed, setFailed] = useState("")
  const [sure, setSure] = useState("")
  const load = () =>
    invoke<Session[]>("inspect", { request: { kind: "sessions" } })
      .then(setList)
      .catch(() => setFailed("Не удалось получить список устройств."))
  useEffect(() => void load(), [])
  return (
    <>
      {failed && <p role="alert">{failed}</p>}
      {!list && !failed && <p>Загрузка…</p>}
      {list && (
        <Group>
          {list.map((d) => (
            <article className="session" key={d.id}>
              <Icon name="device" size={34} />
              <span>
                <b>
                  {d.device || d.app}
                  {d.current ? " · это устройство" : ""}
                </b>
                <small>
                  {d.app} · {d.system}
                </small>
                <small>
                  {d.place}
                  {d.current ? "" : ` · ${day(d.active)} в ${time(d.active)}`}
                </small>
              </span>
              {!d.current &&
                (sure === d.id ? (
                  <button
                    className="danger"
                    onClick={() =>
                      void command({ kind: "terminate", session: d.id })
                        .then(load)
                        .catch(() =>
                          setFailed(
                            "Telegram не завершил сеанс. Попробуйте позже.",
                          ),
                        )
                    }
                  >
                    Точно завершить
                  </button>
                ) : (
                  <button onClick={() => setSure(d.id)}>Завершить</button>
                ))}
            </article>
          ))}
        </Group>
      )}
    </>
  )
}
