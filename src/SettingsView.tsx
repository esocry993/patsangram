import { base64 } from "./native"
import { phone, pick } from "./phone"
import { version } from "../package.json"
import { useEffect, useState, type ReactNode } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Sheet } from "./Picker"
import { NAME, OWN_EMOJI } from "./brand"
import { Icon } from "./icons"
import { change, defaults, useSettings, type Settings } from "./settings"
import { Account } from "./Account"
import { Avatar } from "./Avatar"
import { Badge } from "./Badge"
import { quietly } from "./native"
import { Backdrop } from "./Backdrop"
import { Business } from "./Business"
import { Group, Slider, Switch, Text } from "./Options"
import { Premium } from "./Premium"
import { Privacy } from "./Privacy"
import { known, profile, type Card } from "./Profile"
import { Face, quick, ReactionGrid, same, usual } from "./Reactions"
import { doodles, wallpaper, walls } from "./walls"
import { command } from "./inbox"
import { day, plural, size, time } from "./when"

const sections: [Section, string][][] = [
  [["account", "me"]],
  [
    ["alerts", "bell"],
    ["privacy", "lock"],
    ["chats", "chats"],
    ["look", "palette"],
    ["devices", "device"],
    ["kept", "trash"],
  ],
]
// iOS lets a program that is not from the App Store work only while it is open.
const listed_ = sections.map((g) =>
  g.filter(([name]) => !phone || name !== "alerts"),
)
// The left button twice: an answer or a reaction.
function DoubleClick({ s, premium }: { s: Settings; premium: boolean }) {
  const [open, setOpen] = useState(false)
  const now = quick(s)
  return (
    <Group title="Двойной щелчок по сообщению">
      <label className="option">
        <span>Что делает</span>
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
      {s.double === "react" && (
        <button className="option quick-choice" onClick={() => setOpen(true)}>
          <span>Быстрая реакция</span>
          <i>
            <Face of={{ ...now, emoji: s.quick }} />
          </i>
        </button>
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
  look: "Оформление",
  devices: "Устройства",
  kept: "Удалённые сообщения",
  premium: "Telegram Premium",
  business: "Telegram Бизнес",
  about: "О программе",
}
export type Section =
  | "account"
  | "alerts"
  | "privacy"
  | "chats"
  | "look"
  | "devices"
  | "kept"
  | "premium"
  | "business"
  | "about"

export function SettingsView({
  me,
  section,
  listed,
  person,
  balance,
  logout,
  archive,
  stars,
  alerts,
  close,
}: {
  me: number
  section?: Section
  // The list of the blocked people is open.
  listed?: boolean
  person: (id: number) => void
  balance: number
  logout: () => void
  archive: () => void
  stars: () => void
  alerts: boolean
  close: () => void
}) {
  // Without a section the list of all of them is shown.
  const [at, setAt] = useState(section)
  // Pages move aside, but the first one appears together with the window.
  const [came, setCame] = useState("")
  const go = (to?: Section) => {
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
    quietly<Session[]>({ kind: "sessions" })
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
    look: <Look s={s} set={set} />,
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

        <DoubleClick s={s} premium={card?.premium === true} />
        <Group title="Отправка">
          <Switch
            label="Отправлять по Ctrl+Enter"
            note="Тогда Enter добавляет новую строку"
            on={s.ctrlEnter}
            set={set("ctrlEnter")}
          />
          <Switch
            label="Спрашивать перед отправкой стикера"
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
    kept: <Kept s={s} set={set} archive={archive} />,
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
        <Group>
          <p>
            {NAME} {version}, неофициальный клиент Telegram. Сессия защищена{" "}
            {phone ? "связкой ключей iPhone" : "Windows DPAPI"}. Все настройки
            вида хранятся только на этом устройстве.
          </p>
          <button
            className="wide"
            onClick={() => change({ ...defaults, recent: s.recent })}
          >
            Сбросить настройки
          </button>
        </Group>
        <p className="note">
          {OWN_EMOJI
            ? "Рисунки эмодзи принадлежат Apple и взяты из набора emoji-datasource-apple."
            : "Рисунки эмодзи: Noto Color Emoji, Google, лицензия SIL OFL 1.1."}
        </p>
      </>
    ),
  }
  return (
    <Sheet
      title={at ? titles[at] : "Настройки"}
      busy={false}
      close={close}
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
          onClick={() => go()}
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
const themes = [
  ["telegram", "Telegram", "#17212b", "#2b5278"],
  ["violet", "Сиреневая", "#1a1b27", "#5941ab"],
  ["black", "Чёрная", "#000000", "#2a2a2e"],
  ["light", "Светлая", "#ffffff", "#e3f3d3"],
] as const
const accents = [
  "",
  "#5eb5f7",
  "#8b7bff",
  "#e667af",
  "#f0604f",
  "#f0a030",
  "#4fc16d",
  "#2ec4b6",
]
function Look({ s, set }: { s: Settings; set: Set }) {
  const [error, setError] = useState(false)
  return (
    <>
      <Group title="Тема">
        <div className="swatches">
          {themes.map(([id, name, back, bubble]) => (
            <button
              key={id}
              aria-pressed={s.theme === id}
              onClick={() => set("theme")(id)}
            >
              <i style={{ background: back }}>
                <b style={{ background: bubble }} />
              </i>
              {name}
            </button>
          ))}
        </div>
      </Group>

      <Group title="Цвет акцента">
        <div className="accents">
          {accents.map((c) => (
            <button
              key={c}
              aria-label={c || "Как в теме"}
              title={c || "Как в теме"}
              aria-pressed={s.accent === c}
              style={{ background: c || "var(--field)" }}
              onClick={() => set("accent")(c)}
            >
              {!c && "A"}
            </button>
          ))}
        </div>
      </Group>

      <Group title="Обои чата">
        <Switch
          label="Обои из Telegram"
          note="В чатах, где вы или собеседник поставили свои обои"
          on={s.chatWalls}
          set={set("chatWalls")}
        />
        <div className="swatches walls">
          {Object.entries(walls).map(([id, w]) => (
            <button
              key={id}
              aria-pressed={s.wallpaper === id}
              onClick={() => set("wallpaper")(id)}
            >
              <i style={{ background: w.css }}>
                {s.pattern && <u style={{ backgroundImage: doodles }} />}
              </i>
              {w.name}
            </button>
          ))}
          <button
            aria-pressed={s.wallpaper.startsWith("own:")}
            onClick={() => {
              setError(false)
              own()
                .then((ok) => ok && set("wallpaper")("own:" + Date.now()))
                .catch(() => setError(true))
            }}
          >
            <i
              style={{
                background: s.wallpaper.startsWith("own:")
                  ? wallpaper(s)
                  : "var(--field)",
              }}
            >
              <Icon name="photo" />
            </i>
            Своя картинка
          </button>
        </div>
        {error && (
          <p role="alert">Подойдёт JPG, PNG или WebP размером до 15 МБ.</p>
        )}
        <Switch label="Узор поверх обоев" on={s.pattern} set={set("pattern")} />
        <Slider
          label="Затемнение"
          value={s.dim}
          min={0}
          max={80}
          unit="%"
          set={set("dim")}
        />
        <Slider
          label="Размытие"
          value={s.blur}
          min={0}
          max={30}
          unit=" px"
          set={set("blur")}
        />
      </Group>

      <Group title="Сообщения">
        <Slider
          label="Размер текста"
          value={s.font}
          min={12}
          max={22}
          unit=" px"
          set={set("font")}
        />
        <Slider
          label="Скругление"
          value={s.radius}
          min={0}
          max={22}
          unit=" px"
          set={set("radius")}
        />
        <Switch label="Стекло, как на айфоне" on={s.glass} set={set("glass")} />
        <Switch label="Хвостик у сообщений" on={s.tail} set={set("tail")} />
        <Switch label="Широкие сообщения" on={s.wide} set={set("wide")} />
        <Switch label="Квадратные аватары" on={s.square} set={set("square")} />
      </Group>

      <Group title="Движение">
        <Switch
          label="Анимации интерфейса"
          on={s.animations}
          set={set("animations")}
        />
      </Group>
    </>
  )
}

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

// The computer shows its own window for the file, on the phone the page asks for it.
async function own() {
  if (!phone) return invoke<boolean>("wallpaper")
  const file = await pick("image/jpeg,image/png")
  return !!file && invoke<boolean>("wallpaper", { data: await base64(file) })
}

function Alerts({ available }: { available: boolean }) {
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
          label="Уведомления Windows"
          note="Без текста сообщения"
          on={on ?? false}
          disabled={!available || on === undefined}
          set={(v) => void ask(v)}
        />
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
