import { phone } from "./phone"
import { version } from "../package.json"
import { Fragment, useEffect, useState, type ReactNode } from "react"
import { invoke } from "./ipc"
import { Sheet } from "./Picker"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { change, defaults, useSettings, type Settings } from "./settings"
import { Account } from "./Account"
import { AccountList } from "./AccountList"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { quietly } from "./native"
import { Backdrop } from "./Backdrop"
import { Business } from "./Business"
import { Devices } from "./Devices"
import { Folders } from "./Folders"
import { Licenses } from "./Licenses"
import { Look } from "./Look"
import { Group, Switch, Text } from "./Options"
import { Premium } from "./Premium"
import { Privacy } from "./Privacy"
import { known, profile, type Card } from "./Profile"
import { Face, quick, ReactionGrid, same, usual } from "./Reactions"
import { command, type Dialog, type Folder } from "./inbox"
import { tune } from "./tune"
import { Storage } from "./Storage"
import { Version } from "./Update"
import { day, plural, size, time } from "./when"

const sections: [Section, string][][] = [
  [["account", "me"]],
  [
    ["alerts", "bell"],
    ["privacy", "lock"],
    ["chats", "chats"],
    ["folders", "folder"],
    ["look", "palette"],
    ["devices", "device"],
    ["kept", "trash"],
  ],
]
// iOS lets a program that is not from the App Store work only while it is open. The own
// account is opened there by the button in the corner.
const listed_: typeof sections = phone
  ? sections
      .slice(1)
      .map((g) => [
        ...g.filter(([name]) => name !== "alerts"),
        ["storage", "disk"],
      ])
  : sections
// The reaction that is always at hand, and the left button pressed twice.
function QuickReaction({ s, premium }: { s: Settings; premium: boolean }) {
  const [open, setOpen] = useState(false)
  const now = quick(s)
  return (
    <Group title="Быстрая реакция">
      <Switch
        label="Первой в меню сообщения"
        on={s.quickOn}
        set={(quickOn) => change({ quickOn })}
      />
      {s.quickOn && (
        <>
          <button className="option quick-choice" onClick={() => setOpen(true)}>
            <span>Реакция</span>
            <i>
              <Face of={{ ...now, emoji: s.quick }} />
            </i>
          </button>
          <label className="option">
            <span>{phone ? "Двойное касание" : "Двойной щелчок"}</span>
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
            chosen={(e) => same(now, e)}
            pick={(e) => {
              change({ quick: e.emoji || s.quick, quickCustom: e.custom ?? "" })
              setOpen(false)
            }}
          />
        </Sheet>
      )}
    </Group>
  )
}
const titles: Record<Section, string> = {
  account: "Мой аккаунт",
  alerts: "Уведомления",
  privacy: "Конфиденциальность",
  chats: "Настройки чатов",
  folders: "Папки с чатами",
  look: "Кастомизация",
  devices: "Устройства",
  kept: "Удалённые сообщения",
  storage: "Память телефона",
  premium: "Telegram Premium",
  business: "Telegram Бизнес",
  about: "О программе",
  licenses: "Лицензии",
}
export type Section =
  | "account"
  | "alerts"
  | "privacy"
  | "chats"
  | "folders"
  | "look"
  | "devices"
  | "kept"
  | "storage"
  | "premium"
  | "business"
  | "about"
  | "licenses"

export function SettingsView({
  me,
  section,
  listed,
  folder,
  folders,
  dialogs,
  person,
  balance,
  logout,
  archive,
  stars,
  alerts,
  profile: own,
  saved,
  report,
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
  balance: number
  logout: () => void
  archive: () => void
  stars: () => void
  alerts: boolean
  // Rows that the computer has in its menu.
  profile: () => void
  saved: () => void
  report: (text: string) => void
  close: () => void
}) {
  // Without a section the list of all of them is shown.
  const [at, setAt] = useState(section)
  // Pages move aside, but the first one appears together with the window.
  const [came, setCame] = useState("")
  // On the phone a page lies on the page before it.
  const [trail, setTrail] = useState<Section[]>([])
  const go = (to?: Section) => {
    if (phone) return setTrail((old) => (to ? [...old, to] : old.slice(0, -1)))
    setAt(to)
    setCame(to ? " page-in" : " page-back")
  }
  const [card, setCard] = useState(known(me))
  const load = () =>
    void profile(me)
      .then(setCard)
      .catch(() => {})
  useEffect(load, [me])
  const [devices, setDevices] = useState(0)
  useEffect(() => {
    quietly<object[]>({ kind: "sessions" })
      .then((list) => setDevices(list.length))
      .catch(() => {})
  }, [])
  const s = useSettings()
  const set =
    <K extends keyof Settings>(key: K) =>
    (value: Settings[K]) =>
      change({ [key]: value } as Partial<Settings>)
  const pages: Record<Section, ReactNode> = {
    account: <Account me={me} logout={logout} />,
    look: <Look />,
    chats: (
      <>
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
          <QuickReaction s={s} premium={card?.premium === true} />
        )}
        <Group title="Отправка">
          {!phone && (
            <Switch
              label="Отправлять по Ctrl+Enter"
              note="Тогда Enter добавляет новую строку"
              on={s.ctrlEnter}
              set={set("ctrlEnter")}
            />
          )}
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
    storage: <Storage report={report} />,
    alerts: <Alerts available={alerts} />,
    privacy: <Privacy person={person} listed={listed} />,
    premium: (
      <Premium
        card={card}
        business={() => go("business")}
        profile={() => go("account")}
      />
    ),
    business: <Business card={card} reload={load} />,
    devices: <Devices />,
    about: (
      <>
        <Version />
        <Group>
          <p>
            {NAME} — неофициальный клиент Telegram. Сессия защищена{" "}
            {phone ? "связкой ключей iPhone" : "Windows DPAPI"}. Все настройки
            вида хранятся только на этом устройстве.
          </p>
          <button
            className="wide"
            onClick={() =>
              change({
                ...defaults,
                recent: s.recent,
                recentCustom: s.recentCustom,
                used: s.used,
              })
            }
          >
            Сбросить настройки
          </button>
        </Group>
        <div className="part">
          <button className="row" onClick={() => go("licenses")}>
            <Icon name="file" size={24} />
            <span>Лицензии</span>
            <Icon name="right" size={17} />
          </button>
        </div>
      </>
    ),
    licenses: <Licenses />,
  }
  // The background of the gift goes on behind the title.
  const under = (name?: Section) =>
    name === "account" && card?.paint
      ? { edge: card.paint.edge, ink: "#fff" }
      : undefined
  if (phone) {
    const inner = trail.map((name, i) => (
      <Sheet
        key={i}
        title={titles[name]}
        busy={false}
        kind="settings inner"
        cover={under(name)}
        close={() => setTrail((old) => old.slice(0, i))}
      >
        {pages[name]}
      </Sheet>
    ))
    if (section)
      return (
        <Sheet
          title={titles[section]}
          busy={false}
          close={close}
          kind="settings inner"
          cover={under(section)}
        >
          {pages[section]}
          {inner}
        </Sheet>
      )
    const row = (icon: string, label: string, run: () => void, note = "") => (
      <button className="row" onClick={run}>
        <Icon name={icon} size={24} />
        <span>{label}</span>
        {note && <em>{note}</em>}
        <Icon name="right" size={17} />
      </button>
    )
    return (
      <Sheet
        title={card?.title ?? "Настройки"}
        busy={false}
        close={close}
        kind="settings"
        cover={card?.paint ?? {}}
      >
        <button
          className="flat head-action"
          aria-label="Изменить профиль"
          onClick={() => go("account")}
        >
          Изм.
        </button>
        <Own id={me} card={card} open={own} />
        <div className="part">
          <AccountList close={() => {}} />
        </div>
        <div className="part">
          {row("me", "Мой профиль", own)}
          {row("bookmark", "Избранное", saved)}
          {row(
            "outline-star",
            "Звёзды",
            stars,
            balance ? balance.toLocaleString("ru") : "",
          )}
        </div>
        {listed_.map((group, i) => (
          <div className="part" key={i}>
            {group.map(([name, icon]) => (
              <Fragment key={name}>
                {row(
                  icon,
                  titles[name],
                  () => go(name),
                  name === "devices" && devices
                    ? String(devices)
                    : name === "folders" && folders.length
                      ? String(folders.length)
                      : "",
                )}
              </Fragment>
            ))}
          </div>
        ))}
        <div className="part">
          {row("premium", titles.premium, () => go("premium"))}
          {row("shop", titles.business, () => go("business"))}
          {row("info", titles.about, () => go("about"), version)}
        </div>
        {inner}
      </Sheet>
    )
  }
  return (
    <Sheet
      title={at ? titles[at] : "Настройки"}
      busy={false}
      close={close}
      kind={"light settings" + (at ? " inner" : "")}
      cover={under(at)}
    >
      {at && (
        <button
          className="flat step-back"
          aria-label="Назад к настройкам"
          onClick={() => {
            go(at === "licenses" ? "about" : undefined)
            setCame(" page-back")
          }}
        >
          <Icon name="back" />
        </button>
      )}
      <div className={"settings-page" + came} key={at ?? "all"}>
        {at ? (
          pages[at]
        ) : (
          <>
            <Me id={me} card={card} open={() => go("account")} />
            {listed_.map((group, i) => (
              <div className="part" key={i}>
                {group.map(([name, icon]) => (
                  <button key={name} className="row" onClick={() => go(name)}>
                    <Icon name={icon} size={24} />
                    <span>{titles[name]}</span>
                    {name === "devices" && devices > 0 && <em>{devices}</em>}
                    {name === "folders" && folders.length > 0 && (
                      <em>{folders.length}</em>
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
              <button className="row" onClick={() => go("business")}>
                <Icon name="shop" size={24} />
                <span>{titles.business}</span>
                <Icon name="right" size={17} />
              </button>
              <button className="row" onClick={stars}>
                <Icon name="outline-star" size={24} />
                <span>Звёзды</span>
                <em>{balance.toLocaleString("ru")}</em>
                <Icon name="right" size={17} />
              </button>
              <button className="row" onClick={() => go("about")}>
                <Icon name="info" size={24} />
                <span>О программе</span>
                <Icon name="right" size={17} />
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
// The head of the settings on the phone: a large photo, the name, the number.
function Own({
  id,
  card,
  open,
}: {
  id: number
  card?: Card
  open: () => void
}) {
  return (
    <button
      className={"own-head" + (card?.paint ? " painted" : "")}
      aria-label="Мой профиль"
      onClick={open}
    >
      {card?.paint && (
        <Backdrop paint={card.paint} unit={48} middle={50} left={50} whole />
      )}
      <Avatar
        large
        chat={{ id, title: card?.title ?? "", avatar: card?.avatar ?? 0 }}
      />
      <h2 dir="auto" className="with-badge">
        <span>{card?.title}</span>
        {card && <Badge who={card} size={22} />}
      </h2>
      <small>
        {[
          card?.phone && "+" + card.phone,
          card?.username && "@" + card.username,
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
    </button>
  )
}
// The own card above the list of settings, on the background of the worn gift.
function Me({ id, card, open }: { id: number; card?: Card; open: () => void }) {
  return (
    <button
      className={"me" + (card?.paint ? " painted" : "")}
      title="Изменить"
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

// The usual sound, or any of the own files.
function Tunes({ own }: { own: string }) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState("")
  const play = () => void invoke("chime").catch(() => {})
  async function put(file?: File) {
    setBusy(true)
    setIssue("")
    try {
      await invoke("own_chime", { data: file ? await tune(file) : null })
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
  useEffect(() => void ask(null), [])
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
