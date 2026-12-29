import { invoke } from "./ipc"
import { useState } from "react"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { Group, Slider, Switch } from "./Options"
import { sideways } from "./Stickers"
import {
  change,
  CLEAREST,
  defaults,
  useSettings,
  type Settings,
} from "./settings"
import { doodle, wallpaper, walls } from "./walls"

// The name, the list of chats, a message to you and your own one.
const themes = [
  ["telegram", "Telegram", "#18222d", "#212d3a", "#3d69a5"],
  ["violet", "Сиреневая", "#1b1a29", "#272539", "#604dae"],
  ["black", "Чёрная", "#121214", "#1c1c1f", "#35353c"],
  ["light", "Светлая", "#ffffff", "#ffffff", "#e2f8cb"],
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
const tabs = ["Тема", "Обои", "Стекло", "Сообщения", "Вид"] as const

const people = [
  { id: 5, title: "Саня", avatar: 0 },
  { id: 3, title: "Лёха", avatar: 0 },
  { id: 6, title: "Мама", avatar: 0 },
]
// A little window made of the real parts: every change is seen in it at once.
function Sample({ s }: { s: Settings }) {
  const back = wallpaper(s)
  return (
    <div className="sample framed" aria-hidden>
      <i
        // A new background comes over the plate instead of jumping into its place.
        key={back}
        className="sample-back"
        style={{
          background: back,
          filter: s.blur ? `blur(${s.blur / 2}px)` : undefined,
          inset: s.blur ? -s.blur : 0,
        }}
      />
      <i className="shade" style={{ background: `rgb(0 0 0 / ${s.dim}%)` }} />
      {s.pattern && (
        <i className="doodles" style={{ backgroundImage: doodle(s) }} />
      )}
      <div className="sample-side">
        {people.map((chat) => (
          <Avatar key={chat.id} chat={chat} />
        ))}
      </div>
      <div className="sample-chat">
        <div className="chat-head">
          <span className="person">
            <Avatar chat={people[0]} />
            <span className="detail">
              <b>Саня</b>
              <small className="online">в сети</small>
            </span>
          </span>
        </div>
        <div className="sample-list">
          <div className="bubble last">
            Ну как тебе новый вид?
            <span className="meta">
              <time>20:30</time>
            </span>
          </div>
          <div className="bubble out last">
            Огонь, вообще другое дело
            <span className="meta">
              <time>20:31</time>
              <Icon name="checks" size={15} />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

// Everything about how the program looks lies in this one folder.
export function Look() {
  const s = useSettings()
  const [tab, setTab] = useState<(typeof tabs)[number]>("Тема")
  const [error, setError] = useState(false)
  const set =
    <K extends keyof Settings>(key: K) =>
    (value: Settings[K]) =>
      change({ [key]: value } as Partial<Settings>)
  const own = s.wallpaper.startsWith("own:")
  const mine = /^#[0-9a-f]{6}$/i.test(s.accent) && !accents.includes(s.accent)
  return (
    <>
      <div className="look-top">
        <Sample s={s} />
        <div className="look-tabs" role="tablist">
          {tabs.map((name) => (
            <button
              key={name}
              role="tab"
              aria-selected={tab === name}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="look-page" key={tab}>
        {tab === "Тема" && (
          <>
            <Group title="Оформление">
              <div className="swatches themes">
                {themes.map(([id, name, side, theirs, mine]) => (
                  <button
                    key={id}
                    aria-pressed={s.theme === id}
                    onClick={() => set("theme")(id)}
                  >
                    <i
                      style={{
                        background: wallpaper({ theme: id, wallpaper: "auto" }),
                      }}
                    >
                      <s style={{ background: side }} />
                      <em style={{ background: theirs }} />
                      <b style={{ background: mine }} />
                    </i>
                    {name}
                  </button>
                ))}
              </div>
            </Group>
            <Group title="Цвет акцента">
              <div className="shades">
                {accents.map((c) => (
                  <button
                    key={c}
                    aria-label={c || "Как в теме"}
                    title={c || "Как в теме"}
                    aria-pressed={s.accent === c}
                    style={c ? { background: c } : undefined}
                    onClick={() => set("accent")(c)}
                  >
                    {c
                      ? s.accent === c && <Icon name="check" size={18} />
                      : "A"}
                  </button>
                ))}
                <label
                  className="own-shade"
                  title="Свой цвет"
                  data-on={mine || undefined}
                  style={mine ? { background: s.accent } : undefined}
                >
                  <input
                    type="color"
                    aria-label="Свой цвет"
                    value={mine ? s.accent : "#5eb5f7"}
                    onChange={(e) => set("accent")(e.target.value)}
                  />
                  <Icon name={mine ? "check" : "plus"} size={18} />
                </label>
              </div>
            </Group>
          </>
        )}
        {tab === "Обои" && (
          <>
            <Group title="Фон">
              <div className="swatches walls-line" onWheel={sideways}>
                <button
                  aria-pressed={own}
                  onClick={() => {
                    setError(false)
                    invoke<boolean>("wallpaper")
                      .then((ok) => ok && set("wallpaper")("own:" + Date.now()))
                      .catch(() => setError(true))
                  }}
                >
                  <i
                    style={{ background: own ? wallpaper(s) : "var(--field)" }}
                  >
                    <Icon name="photo" />
                  </i>
                  Своя картинка
                </button>
                {Object.entries(walls).map(([id, w]) => (
                  <button
                    key={id}
                    aria-pressed={s.wallpaper === id}
                    onClick={() => set("wallpaper")(id)}
                  >
                    <i
                      style={{ background: wallpaper({ ...s, wallpaper: id }) }}
                    >
                      {s.pattern && (
                        <u
                          style={{
                            backgroundImage: doodle({ ...s, wallpaper: id }),
                          }}
                        />
                      )}
                    </i>
                    {w.name}
                  </button>
                ))}
              </div>
              {error && (
                <p role="alert">
                  Подойдёт JPG, PNG или WebP размером до 15 МБ.
                </p>
              )}
            </Group>
            <Group title="Настройка фона">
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
              <Switch label="Узор" on={s.pattern} set={set("pattern")} />
              <Switch
                label="Обои из Telegram"
                note="Если в чате стоят свои обои, видны они"
                on={s.chatWalls}
                set={set("chatWalls")}
              />
            </Group>
          </>
        )}
        {tab === "Стекло" && (
          <>
            <Group title="Прозрачность">
              <Switch
                label="Стекло"
                note="Сквозь панели, меню и окна видно чат"
                on={s.glass}
                set={set("glass")}
              />
              <Switch
                label="Стеклянная панель чатов"
                note="Сквозь список чатов видны обои"
                on={s.glassSide}
                set={set("glassSide")}
              />
              <Slider
                label="Непрозрачность"
                value={s.solid}
                min={CLEAREST}
                max={100}
                unit="%"
                home={defaults.solid}
                disabled={!s.glass && !s.glassSide}
                set={set("solid")}
              />
            </Group>
            <p className="look-note">
              Левее видно больше фона, правее он закрыт полностью. Отметка на
              линии — обычный вид.
            </p>
          </>
        )}
        {tab === "Сообщения" && (
          <Group title="Текст и форма">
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
            <Switch label="Хвостик" on={s.tail} set={set("tail")} />
            <Switch label="Широкие сообщения" on={s.wide} set={set("wide")} />
          </Group>
        )}
        {tab === "Вид" && (
          <Group title="Интерфейс">
            <Switch
              label="Квадратные аватарки"
              on={s.square}
              set={set("square")}
            />
            <label className="option">
              <span>Индикатор непрочитанных</span>
              <select
                aria-label="Индикатор непрочитанных"
                value={s.indicator}
                onChange={(e) =>
                  set("indicator")(e.target.value as Settings["indicator"])
                }
              >
                <option value="number">С числом</option>
                <option value="dot">Кружок</option>
                <option value="off">Выключен</option>
              </select>
            </label>
            <Switch
              label="Анимации"
              on={s.animations}
              set={set("animations")}
            />
          </Group>
        )}
      </div>
    </>
  )
}
