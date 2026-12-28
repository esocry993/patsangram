import { base64 } from "./native"
import { repaint } from "./motion"
import { phone, pick } from "./phone"
import { invoke } from "./ipc"
import { useState } from "react"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { Group, Slider, Switch } from "./Options"
import { sideways } from "./Stickers"
import { change, useSettings, type Settings } from "./settings"
import { doodle, wallpaper, walls } from "./walls"

const themes = [
  ["telegram", "Telegram", "#18222d", "#3d69a5"],
  ["violet", "Сиреневая", "#1b1a29", "#604dae"],
  ["black", "Чёрная", "#000000", "#35353c"],
  ["light", "Светлая", "#ffffff", "#cdeeab"],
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
const tabs = ["Тема", "Обои", "Сообщения", "Вид"] as const

// A little chat made of the real parts: every change is seen in it at once.
function Sample({ s }: { s: Settings }) {
  return (
    <div className="sample" aria-hidden>
      <i
        style={{
          background: wallpaper(s),
          filter: s.blur ? `blur(${s.blur / 2}px)` : undefined,
          inset: s.blur ? -s.blur : 0,
        }}
      />
      <i className="shade" style={{ background: `rgb(0 0 0 / ${s.dim}%)` }} />
      {s.pattern && (
        <i className="doodles" style={{ backgroundImage: doodle(s) }} />
      )}
      <div className="chat-head">
        <span className="person">
          <Avatar chat={{ id: 5, title: "Саня", avatar: 0 }} />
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
  )
}

// The computer shows its own window for the file, on the phone the page asks for it.
async function choose() {
  if (!phone) return invoke<boolean>("wallpaper")
  const [file] = await pick("image/jpeg,image/png")
  return !!file && invoke<boolean>("wallpaper", { data: await base64(file) })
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
      {tab === "Тема" && (
        <>
          <Group>
            <div className="swatches">
              {themes.map(([id, name, back, bubble]) => (
                <button
                  key={id}
                  aria-pressed={s.theme === id}
                  onClick={(e) => repaint(e, () => set("theme")(id))}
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
                  onClick={(e) => repaint(e, () => set("accent")(c))}
                >
                  {!c && "A"}
                </button>
              ))}
            </div>
          </Group>
        </>
      )}
      {tab === "Обои" && (
        <>
          <Group>
            <div className="swatches walls-line" onWheel={sideways}>
              <button
                aria-pressed={own}
                onClick={() => {
                  setError(false)
                  choose()
                    .then((ok) => ok && set("wallpaper")("own:" + Date.now()))
                    .catch(() => setError(true))
                }}
              >
                <i style={{ background: own ? wallpaper(s) : "var(--field)" }}>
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
                  <i style={{ background: wallpaper({ ...s, wallpaper: id }) }}>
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
              <p role="alert">Подойдёт JPG, PNG или WebP размером до 15 МБ.</p>
            )}
          </Group>
          <Group>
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
      {tab === "Сообщения" && (
        <Group>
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
        <Group>
          <Switch
            label="Стекло"
            note="Сквозь шапку, строку ввода и меню видно чат"
            on={s.glass}
            set={set("glass")}
          />
          <Switch
            label="Квадратные аватарки"
            on={s.square}
            set={set("square")}
          />
          <Switch label="Анимации" on={s.animations} set={set("animations")} />
        </Group>
      )}
    </>
  )
}
