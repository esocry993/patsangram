import { useEffect, useState } from "react"
import { Avatar } from "./Avatar"
import { tones, useSign, type Paint } from "./Backdrop"
import { Badge } from "./Badge"
import { Boost } from "./Channel"
import { fill } from "./ChatWall"
import { Icon } from "./icons"
import { command, explain, same, set } from "./inbox"
import { get, quietly } from "./native"
import { Group, Slider, Switch } from "./Options"
import { Sheet, type Point } from "./Picker"
import { choosePicture, shrink } from "./PicturePick"
import { Hero } from "./Profile"
import { CustomEmoji } from "./StickerArt"
import { Cover, sideways, Stickers, type Pack, type Sticker } from "./Stickers"
import { clean } from "./settings"

// A colour that Telegram offers, see Shade in dialogs.rs.
type Shade = {
  id: number
  tone?: number
  dark: string[]
  light: string[]
  ground?: [string, string]
  level?: number
}
type Colour = { id: number; sign: string }
type Looks = {
  channel: boolean
  group: number
  title: string
  avatar: number
  emoji: string
  // The gift worn beside the name paints the profile instead of the colour.
  worn: Paint | null
  name: Colour
  profile: Colour
  names: Shade[]
  profiles: Shade[]
  themes: { name: string; colors: string[]; angle: number }[]
  wall: { theme: string; own: boolean }
  sets: boolean
  stickers: string
  symbols: string
}
type Draft = Pick<
  Looks,
  "emoji" | "name" | "profile" | "wall" | "stickers" | "symbols"
> & { src: string; blur: boolean; dim: number }
// From which level of boosts something is allowed, see getChatBoostFeatures.
type Needs = {
  features: { level: number; accent_color_count: number }[]
  min_profile_background_custom_emoji_boost_level: number
  min_background_custom_emoji_boost_level: number
  min_emoji_status_boost_level: number
  min_chat_theme_background_boost_level: number
  min_custom_background_boost_level: number
  min_custom_emoji_sticker_set_boost_level: number
}
const draw = (l: Looks): Draft => ({
  emoji: l.emoji,
  name: l.name,
  profile: l.profile,
  wall: l.wall,
  stickers: l.stickers,
  symbols: l.symbols,
  src: "",
  blur: false,
  dim: 20,
})

// How a channel or a big group looks for everybody. A choice is seen here at once and goes
// to Telegram with one button.
export function Appearance({
  chat,
  report,
}: {
  chat: { id: number; kind: string; title: string }
  report: (text: string) => void
}) {
  // The own account: all its colours come with the subscription, the rest is set elsewhere.
  const mine = chat.kind === "me"
  const channel = mine || chat.kind === "channel"
  const [base, setBase] = useState<Looks>()
  const [draft, setDraft] = useState<Draft>()
  // Without an answer nothing is locked here, Telegram itself decides.
  const [level, setLevel] = useState<number>()
  const [needs, setNeeds] = useState<Needs>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [over, setOver] = useState<"boost" | "stickers" | "symbols">()
  const [packs, setPacks] = useState<Record<string, string>>({})
  const count = () =>
    !mine &&
    void get<{ level: number }>("getChatBoostStatus", { chat_id: chat.id })
      .then((b) => setLevel(b.level))
      .catch(() => {})
  useEffect(() => {
    quietly<Looks>({ kind: "style", chat: chat.id })
      .then((l) => {
        setBase(l)
        setDraft(draw(l))
        for (const id of [l.stickers, l.symbols])
          if (id)
            quietly<{ title: string }>({ kind: "set", id })
              .then((s) => setPacks((old) => ({ ...old, [id]: s.title })))
              .catch(() => {})
      })
      .catch(() => setFailed(true))
    count()
    if (!mine)
      get<Needs>("getChatBoostFeatures", { is_channel: channel })
        .then(setNeeds)
        .catch(() => {})
  }, [])
  const tone = base?.names.find((s) => s.id === draft?.name.id)?.tone ?? 5
  const sign = useSign(channel ? draft?.name.sign : "", tone)
  if (failed) return <p role="alert">Telegram не прислал оформление.</p>
  if (!base || !draft) return <p>Загрузка…</p>

  const change = (patch: Partial<Draft>) => {
    setError("")
    setDraft({ ...draft, ...patch })
  }
  const from = (key: Exclude<keyof Needs, "features">) => needs?.[key] ?? 0
  // The first colours are not listed one by one, only how many there are on a level.
  const first =
    needs?.features.find((f) => f.accent_color_count > 0)?.level ?? 0
  const cost = (s?: Shade) => s?.level ?? (s?.tone === undefined ? 0 : first)
  const shade = base.profiles.find((s) => s.id === draft.profile.id)
  const at = { chat_id: chat.id }
  const wallLevel = draft.wall.theme
    ? from("min_chat_theme_background_boost_level")
    : draft.wall.own
      ? from("min_custom_background_boost_level")
      : 0
  const parts: {
    is: boolean
    level: number
    run: () => Promise<unknown>
    done: Partial<Looks>
  }[] = [
    {
      is: !same(draft.name, base.name),
      level: Math.max(
        cost(base.names.find((s) => s.id === draft.name.id)),
        draft.name.sign ? from("min_background_custom_emoji_boost_level") : 0,
      ),
      run: () =>
        set(mine ? "setAccentColor" : "setChatAccentColor", {
          ...(!mine && at),
          accent_color_id: draft.name.id,
          background_custom_emoji_id: draft.name.sign || "0",
        }),
      done: { name: draft.name },
    },
    {
      is: !same(draft.profile, base.profile),
      level: Math.max(
        cost(shade),
        draft.profile.sign
          ? from("min_profile_background_custom_emoji_boost_level")
          : 0,
      ),
      run: () =>
        set(mine ? "setProfileAccentColor" : "setChatProfileAccentColor", {
          ...(!mine && at),
          profile_accent_color_id: draft.profile.id,
          profile_background_custom_emoji_id: draft.profile.sign || "0",
        }),
      done: { profile: draft.profile },
    },
    {
      is: draft.emoji !== base.emoji,
      level: draft.emoji ? from("min_emoji_status_boost_level") : 0,
      run: () =>
        set("setChatEmojiStatus", {
          ...at,
          emoji_status: draft.emoji
            ? {
                "@type": "emojiStatus",
                type: {
                  "@type": "emojiStatusTypeCustomEmoji",
                  custom_emoji_id: draft.emoji,
                },
                expiration_date: 0,
              }
            : null,
        }),
      done: { emoji: draft.emoji, worn: null },
    },
    {
      is: !!draft.src || !same(draft.wall, base.wall),
      level: wallLevel,
      run: async () =>
        command({
          kind: "wall",
          chat: chat.id,
          image: draft.src ? await shrink(draft.src) : null,
          ...(draft.wall.theme && { theme: draft.wall.theme }),
          blur: draft.blur,
          dim: draft.dim,
          both: true,
        }),
      done: { wall: draft.wall },
    },
    {
      is: draft.stickers !== base.stickers,
      level: 0,
      run: () =>
        set("setSupergroupStickerSet", {
          supergroup_id: base.group,
          sticker_set_id: draft.stickers || "0",
        }),
      done: { stickers: draft.stickers },
    },
    {
      is: draft.symbols !== base.symbols,
      level: draft.symbols
        ? from("min_custom_emoji_sticker_set_boost_level")
        : 0,
      run: () =>
        set("setSupergroupCustomEmojiStickerSet", {
          supergroup_id: base.group,
          custom_emoji_sticker_set_id: draft.symbols || "0",
        }),
      done: { symbols: draft.symbols },
    },
  ]
  const changed = parts.filter((p) => p.is)
  const wanted = Math.max(0, ...changed.map((p) => p.level))
  const short = level !== undefined && wanted > level
  const lock = (n: number) => (level !== undefined && n > level ? n : 0)
  async function save() {
    setBusy(true)
    setError("")
    let accepted = base!
    try {
      for (const part of changed) {
        await part.run()
        // What has gone through is not sent again when the next part is refused.
        accepted = { ...accepted, ...part.done }
      }
      report("Оформление обновлено.")
    } catch (e) {
      setError(explain(e))
    }
    setBase(accepted)
    setDraft(draw(accepted))
    setBusy(false)
  }
  const worn = draft.emoji === base.emoji ? base.worn : null
  const paint: Paint | null =
    worn ??
    (shade?.ground
      ? {
          center: shade.ground[0],
          edge: shade.ground[1],
          linear: true,
          ink: "#ffffff",
          symbol: "#ffffff",
          pattern: draft.profile.sign,
        }
      : null)
  const theme = base.themes.find((t) => t.name === draft.wall.theme)
  const title = clean(base.title)
  return (
    <>
      <div className="style-head">
        <Hero paint={paint} middle={65}>
          <div className="portrait">
            <div className="portrait-face">
              <Avatar
                chat={{ id: chat.id, title: base.title, avatar: base.avatar }}
                large
              />
            </div>
            <h2 dir="auto">
              <span>{title}</span>
              <Badge who={{ emoji: draft.emoji }} size={20} />
            </h2>
          </div>
        </Hero>
        <div
          className={"sample" + (channel ? " tinted" : "")}
          style={
            {
              "--tone": tones[tone],
              "--sign": sign && `url("${sign}")`,
            } as React.CSSProperties
          }
          aria-hidden
        >
          <i
            style={{
              background: draft.src
                ? `center / cover url("${draft.src}")`
                : theme
                  ? fill(theme)
                  : "var(--chat)",
              filter: draft.src && draft.blur ? "blur(5px)" : undefined,
              inset: draft.src && draft.blur ? -10 : 0,
            }}
          />
          {draft.src && (
            <i style={{ background: `rgb(0 0 0 / ${draft.dim}%)` }} />
          )}
          <div className="sample-list">
            <div className="bubble last">
              <b className="name" style={{ color: tones[channel ? tone : 3] }}>
                {channel ? title : "Саня"}
              </b>
              <span className="quoted">
                <b>{title}</b>
                <span>Так выглядят ответы и ссылки</span>
              </span>
              {channel && !mine ? "Новая запись канала" : "Всем привет!"}
              <span className="meta">
                <time>20:30</time>
              </span>
            </div>
          </div>
        </div>
      </div>

      {level !== undefined && (
        <div className="part">
          <button className="row" onClick={() => setOver("boost")}>
            <Icon name="rocket" size={24} />
            <span>Уровень {level}</span>
            <em>Бусты</em>
            <Icon name="right" size={17} />
          </button>
        </div>
      )}

      <Group title="Фон профиля">
        {worn && (
          <p className="style-note">
            {mine
              ? "Сейчас фон задаёт подарок рядом с именем."
              : "Сейчас фон задаёт подарок рядом с названием."}
          </p>
        )}
        <div className="shades">
          <button
            type="button"
            aria-label="Без цвета"
            title="Без цвета"
            aria-pressed={draft.profile.id < 0}
            onClick={() => change({ profile: { id: -1, sign: "" } })}
          >
            <Icon name="close" size={18} />
          </button>
          {base.profiles.map((s, i) => (
            <Swatch
              key={s.id}
              shade={s}
              label={"Фон " + (i + 1)}
              on={draft.profile.id === s.id}
              lock={lock(cost(s))}
              pick={() => change({ profile: { ...draft.profile, id: s.id } })}
            />
          ))}
        </div>
        {draft.profile.id >= 0 && (
          <SymbolRow
            label="Узор на фоне"
            icon="palette"
            value={draft.profile.sign}
            lock={lock(from("min_profile_background_custom_emoji_boost_level"))}
            only="plain"
            pick={(id) => change({ profile: { ...draft.profile, sign: id } })}
          />
        )}
      </Group>

      {channel && (
        <Group
          title={
            mine
              ? "Цвет имени, ответов и ссылок"
              : "Цвет названия, ответов и ссылок"
          }
        >
          <div className="shades">
            {base.names.map((s, i) => (
              <Swatch
                key={s.id}
                shade={s}
                label={"Цвет " + (i + 1)}
                on={draft.name.id === s.id}
                lock={lock(cost(s))}
                pick={() => change({ name: { ...draft.name, id: s.id } })}
              />
            ))}
          </div>
          <SymbolRow
            label="Узор на ответах"
            icon="reply"
            value={draft.name.sign}
            lock={lock(from("min_background_custom_emoji_boost_level"))}
            only="plain"
            pick={(id) => change({ name: { ...draft.name, sign: id } })}
          />
        </Group>
      )}

      {!mine && (
        <div className="part">
          <SymbolRow
            label="Смайлик у названия"
            icon="smile"
            value={draft.emoji}
            lock={lock(from("min_emoji_status_boost_level"))}
            only="status"
            pick={(emoji) => change({ emoji })}
          />
          {!channel && base.sets && (
            <button className="row" onClick={() => setOver("stickers")}>
              <Icon name="sticker" size={24} />
              <span>Стикеры группы</span>
              <em>{draft.stickers ? (packs[draft.stickers] ?? "…") : "Нет"}</em>
            </button>
          )}
          {!channel && (
            <button className="row" onClick={() => setOver("symbols")}>
              <Icon name="heart" size={24} />
              <span>Эмодзи группы</span>
              <em>{draft.symbols ? (packs[draft.symbols] ?? "…") : "Нет"}</em>
              <Lock
                level={lock(from("min_custom_emoji_sticker_set_boost_level"))}
              />
            </button>
          )}
        </div>
      )}
      {!mine && (
        <Group title="Обои для всех">
          <div className="swatches walls-line" onWheel={sideways}>
            <button
              type="button"
              aria-pressed={!draft.wall.own}
              onClick={() =>
                change({ wall: { theme: "", own: false }, src: "" })
              }
            >
              <i>
                <Icon name="close" />
              </i>
              Без обоев
            </button>
            <button
              type="button"
              aria-pressed={draft.wall.own && !draft.wall.theme}
              onClick={() =>
                void choosePicture().then(
                  (src) =>
                    src && change({ wall: { theme: "", own: true }, src }),
                )
              }
            >
              <i
                style={
                  draft.src
                    ? { background: `center / cover url("${draft.src}")` }
                    : undefined
                }
              >
                {!draft.src && <Icon name="photo" />}
                <Lock level={lock(from("min_custom_background_boost_level"))} />
              </i>
              Своя картинка
            </button>
            {base.themes.map((t) => (
              <button
                type="button"
                key={t.name}
                aria-label={"Тема " + t.name}
                aria-pressed={draft.wall.theme === t.name}
                onClick={() =>
                  change({ wall: { theme: t.name, own: true }, src: "" })
                }
              >
                <i style={{ background: fill(t) }}>
                  <Lock
                    level={lock(from("min_chat_theme_background_boost_level"))}
                  />
                </i>
                {t.name}
              </button>
            ))}
          </div>
          {draft.src && (
            <>
              <Switch
                label="Размыть"
                on={draft.blur}
                set={(blur) => change({ blur })}
              />
              <Slider
                label="Затемнение"
                value={draft.dim}
                min={0}
                max={80}
                unit="%"
                set={(dim) => change({ dim })}
              />
            </>
          )}
        </Group>
      )}
      <div className="style-save">
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={busy || !changed.length}
          onClick={() => (short ? setOver("boost") : void save())}
        >
          {short ? `Нужен уровень ${wanted}` : "Применить"}
        </button>
      </div>

      {over === "boost" && (
        <Boost
          chat={chat}
          report={report}
          close={() => {
            setOver(undefined)
            count()
          }}
        />
      )}
      {(over === "stickers" || over === "symbols") && (
        <SetPick
          custom={over === "symbols"}
          now={draft[over]}
          pick={(p) => {
            if (p) setPacks((old) => ({ ...old, [p.id]: p.title }))
            change({ [over]: p?.id ?? "" })
            setOver(undefined)
          }}
          close={() => setOver(undefined)}
        />
      )}
    </>
  )
}

const Lock = ({ level }: { level: number }) =>
  level ? (
    <span className="lock-mark" title={`Откроется с уровня ${level}`}>
      <Icon name="lock" size={11} />
      {level}
    </span>
  ) : null

function Swatch({
  shade,
  label,
  on,
  lock,
  pick,
}: {
  shade: Shade
  label: string
  on: boolean
  lock: number
  pick: () => void
}) {
  const light = document.documentElement.dataset.theme === "light"
  const own = light && shade.light.length ? shade.light : shade.dark
  const [a, b, c] = own.length ? own : [tones[shade.tone ?? 0]]
  return (
    <button
      type="button"
      aria-label={label}
      title={lock ? `Откроется с уровня ${lock}` : undefined}
      aria-pressed={on}
      style={{
        background: c
          ? `linear-gradient(135deg, ${a} 34%, ${b} 34% 66%, ${c} 66%)`
          : b
            ? `linear-gradient(135deg, ${a} 50%, ${b} 50%)`
            : a,
      }}
      onClick={pick}
    >
      {!!lock && <Icon name="lock" size={13} />}
    </button>
  )
}

// One custom emoji: a symbol for a background, or the badge beside the name.
function SymbolRow({
  label,
  icon,
  value,
  lock,
  only,
  pick,
}: {
  label: string
  icon: string
  value: string
  lock: number
  // What Telegram accepts there: shapes of one colour, or badges.
  only: "plain" | "status"
  pick: (id: string) => void
}) {
  const [at, setAt] = useState<Point>()
  const choose = (id: string) => {
    setAt(undefined)
    pick(id)
  }
  const first = () =>
    only === "plain"
      ? quietly<Sticker[]>({ kind: "symbols" })
      : get<{ custom_emoji_ids: string[] }>("getDefaultChatEmojiStatuses").then(
          (r) =>
            quietly<Sticker[]>({
              kind: "known",
              ids: r.custom_emoji_ids.slice(0, 200),
            }),
        )
  return (
    <>
      <button
        type="button"
        className="row"
        aria-haspopup="dialog"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const wide = Math.min(360, window.innerWidth - 24)
          setAt({
            x: Math.max(12, box.right - wide),
            y:
              box.bottom < window.innerHeight / 2
                ? box.bottom + 6
                : Math.max(box.top - 6, window.innerHeight / 2 + 1),
          })
        }}
      >
        <Icon name={icon} size={24} />
        <span>{label}</span>
        <em>
          {value ? <CustomEmoji key={value} id={value} alt="" still /> : "Нет"}
        </em>
        <Lock level={lock} />
      </button>
      {at && (
        <Sheet
          title={label}
          busy={false}
          at={at}
          kind="status-sheet"
          close={() => setAt(undefined)}
        >
          <div className="status-pick">
            <Stickers
              insert={(_, id) => choose(id)}
              only={only}
              first={first}
            />
          </div>
          {value && (
            <button className="row danger" onClick={() => choose("")}>
              <Icon name="close" size={20} />
              <span>Убрать</span>
            </button>
          )}
        </Sheet>
      )}
    </>
  )
}

// The set that a group gives to all its members, one of the own ones.
function SetPick({
  custom,
  now,
  pick,
  close,
}: {
  custom: boolean
  now: string
  pick: (pack?: Pack) => void
  close: () => void
}) {
  const [packs, setPacks] = useState<Pack[]>()
  useEffect(() => {
    let live = true
    quietly<Pack[]>({ kind: "packs", custom })
      .then((p) => live && setPacks(p))
      .catch(() => live && setPacks([]))
    return () => {
      live = false
    }
  }, [])
  return (
    <Sheet
      title={custom ? "Эмодзи группы" : "Стикеры группы"}
      busy={false}
      close={close}
      kind="light"
    >
      {!packs ? (
        <p>Загрузка…</p>
      ) : !packs.length && !now ? (
        <p>Сначала добавьте набор себе, он появится здесь.</p>
      ) : (
        <div className="part">
          <button className="row" onClick={() => pick()}>
            <Icon name="close" size={24} />
            <span>Без набора</span>
            {!now && <Icon name="check" size={18} />}
          </button>
          {packs.map((p) => (
            <button className="row" key={p.id} onClick={() => pick(p)}>
              <Cover file={p.cover} pack={p.id} />
              <span dir="auto">{p.title}</span>
              {now === p.id && <Icon name="check" size={18} />}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}
