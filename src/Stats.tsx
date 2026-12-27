import { useEffect, useState, type ReactNode } from "react"
import { Avatar } from "./Avatar"
import { Graph } from "./Graph"
import { compact, parse, type Plot } from "./plot"
import { Icon } from "./icons"
import { command, type Dialog, type Message } from "./inbox"
import { get, quietly } from "./native"
import { Sheet } from "./Picker"
import { clean } from "./settings"
import { useNear } from "./Stickers"
import { full, plural, stamp } from "./when"

type Source = {
  "@type": string
  json_data?: string
  token?: string
}
const dark = () => document.documentElement.dataset.theme !== "light"

// A graph arrives at once or has to be asked for by its token.
function Chart({
  title,
  chat,
  source,
}: {
  title: string
  chat: number
  source: Source
}) {
  const [ref, near] = useNear<HTMLElement>("200px")
  const [plot, setPlot] = useState<Plot | null>()
  useEffect(() => {
    if (!near || plot !== undefined) return
    let live = true
    const ready =
      source["@type"] === "statisticalGraphAsync"
        ? get<Source>("getStatisticalGraph", {
            chat_id: chat,
            token: source.token,
            x: 0,
          })
        : Promise.resolve(source)
    ready
      .then((g) => (g.json_data ? parse(g.json_data) : null))
      .catch(() => null)
      .then((p) => live && setPlot(p))
    return () => {
      live = false
    }
  }, [near])
  return (
    <section className="part chart" ref={ref}>
      <h4>{title}</h4>
      {plot ? (
        <Graph plot={plot} />
      ) : (
        <p className="note">
          {plot === null ? "Пока мало данных для графика" : "Загрузка…"}
        </p>
      )}
    </section>
  )
}
function Tiles({ items }: { items: [string, ReactNode, ReactNode?][] }) {
  return (
    <section className="part chart">
      <h4>Обзор</h4>
      <div className="tiles">
        {items.map(([label, value, change]) => (
          <div key={label}>
            <b>
              {value}
              {change}
            </b>
            <small>{label}</small>
          </div>
        ))}
      </div>
    </section>
  )
}

type Share = {
  chat: number
  id: number
  story: boolean
  title: string
  avatar: number
  date: number
  views: number
}
type Shares = { items: Share[]; total: number; next: string }
type Post = Pick<
  Message,
  "id" | "text" | "date" | "views" | "shares" | "reactions"
>
// What happened to one post: how many saw it, passed it on and reacted.
export function PostStats({
  chat,
  post,
  report,
  back,
  close,
}: {
  chat: Pick<Dialog, "id" | "title">
  post: Post
  report: (text: string) => void
  back?: () => void
  close: () => void
}) {
  const [graphs, setGraphs] = useState<{
    message_interaction_graph: Source
    message_reaction_graph: Source
  }>()
  const [failed, setFailed] = useState(false)
  const [shares, setShares] = useState<Shares>()
  const [busy, setBusy] = useState(false)
  const load = (offset: string) => {
    setBusy(true)
    quietly<Shares>({ kind: "forwards", chat: chat.id, id: post.id, offset })
      .then((r) =>
        setShares((old) => ({
          ...r,
          items: [...(old?.items ?? []), ...r.items],
        })),
      )
      .catch(() => setShares((old) => old ?? { items: [], total: 0, next: "" }))
      .finally(() => setBusy(false))
  }
  useEffect(() => {
    get<typeof graphs>("getMessageStatistics", {
      chat_id: chat.id,
      message_id: post.id,
      is_dark: dark(),
    })
      .then(setGraphs)
      .catch(() => setFailed(true))
    load("")
  }, [])
  const open = shares?.total
  return (
    <Sheet
      title="Статистика сообщения"
      busy={false}
      close={back ?? close}
      kind="light settings stats"
    >
      <div className="stats-post">
        <span dir="auto">{clean(post.text) || "Сообщение"}</span>
        <small>{full(post.date).replace(/:\d\d$/, "")}</small>
      </div>
      <Tiles
        items={[
          ["Просмотры", post.views.toLocaleString("ru")],
          [
            "Публичные пересылки",
            open === undefined ? "…" : open.toLocaleString("ru"),
          ],
          [
            "Реакции",
            post.reactions
              .reduce((n, r) => n + r.count, 0)
              .toLocaleString("ru"),
          ],
          [
            "Личные пересылки",
            open === undefined
              ? "…"
              : Math.max(0, post.shares - open).toLocaleString("ru"),
          ],
        ]}
      />
      {graphs && (
        <>
          <Chart
            title="Просмотры и пересылки"
            chat={chat.id}
            source={graphs.message_interaction_graph}
          />
          <Chart
            title="Реакции"
            chat={chat.id}
            source={graphs.message_reaction_graph}
          />
        </>
      )}
      {failed && (
        <p className="note">Графики для этого сообщения Telegram не отдал.</p>
      )}
      <section className="part chart">
        <h4>Кто переслал публично</h4>
        {shares?.items.length ? (
          <div className="people">
            {shares.items.map((s, i) => (
              <button
                key={i}
                onClick={() => {
                  close()
                  command(
                    s.id
                      ? { kind: "jump", chat: s.chat, id: s.id }
                      : { kind: "visit", chat: s.chat },
                  ).catch(() => report("Этот чат сейчас недоступен."))
                }}
              >
                <Avatar
                  chat={{ id: s.chat, title: s.title, avatar: s.avatar }}
                />
                <span>
                  <span dir="auto">{s.title}</span>
                  <small>
                    {s.story
                      ? "В истории"
                      : plural(s.views, "просмотр", "просмотра", "просмотров")}
                  </small>
                </span>
                <time>{stamp(s.date)}</time>
              </button>
            ))}
            {shares.next && (
              <button disabled={busy} onClick={() => load(shares.next)}>
                Показать ещё
              </button>
            )}
          </div>
        ) : (
          <p className="note">{shares ? "Пока никто" : "Загрузка…"}</p>
        )}
        <p className="note">
          Кто переслал в личные чаты, Telegram не сообщает, видно только
          сколько.
        </p>
      </section>
    </Sheet>
  )
}

type Value = {
  value: number
  previous_value: number
  growth_rate_percentage: number
}
type Channel = {
  "@type": string
  enabled_notifications_percentage?: number
  recent_interactions?: {
    object_type: { "@type": string; message_id?: number }
    view_count: number
    forward_count: number
    reaction_count: number
  }[]
} & Record<string, Value | Source>
const tiles: [string, string][] = [
  ["member_count", "Подписчики"],
  ["mean_message_view_count", "Просмотров на пост"],
  ["mean_message_share_count", "Пересылок на пост"],
  ["mean_message_reaction_count", "Реакций на пост"],
  ["mean_story_view_count", "Просмотров на историю"],
  ["mean_story_share_count", "Пересылок на историю"],
  ["mean_story_reaction_count", "Реакций на историю"],
  ["message_count", "Сообщения"],
  ["viewer_count", "Читали"],
  ["sender_count", "Писали"],
]
const charts: [string, string][] = [
  ["member_count_graph", "Рост"],
  ["join_graph", "Подписались и отписались"],
  ["mute_graph", "Уведомления"],
  ["view_count_by_hour_graph", "Просмотры по часам"],
  ["view_count_by_source_graph", "Откуда просмотры"],
  ["join_by_source_graph", "Откуда подписчики"],
  ["language_graph", "Языки"],
  ["message_interaction_graph", "Просмотры и пересылки"],
  ["message_reaction_graph", "Реакции на посты"],
  ["story_interaction_graph", "Истории"],
  ["story_reaction_graph", "Реакции на истории"],
  ["instant_view_interaction_graph", "Быстрый просмотр"],
  ["message_content_graph", "Сообщения"],
  ["action_graph", "Действия"],
  ["day_graph", "Активность по часам"],
  ["week_graph", "Активность по дням недели"],
]
function Change({ of }: { of: Value }) {
  const by = of.value - of.previous_value
  if (!by || !of.previous_value) return null
  return (
    <i data-down={by < 0 || undefined}>
      {by > 0 ? "+" : "−"}
      {compact(Math.abs(by))} ({Math.abs(of.growth_rate_percentage).toFixed(1)}
      %)
    </i>
  )
}
export function ChannelStats({
  chat,
  report,
  close,
}: {
  chat: Pick<Dialog, "id" | "title" | "kind">
  report: (text: string) => void
  close: () => void
}) {
  const [data, setData] = useState<Channel>()
  const [failed, setFailed] = useState(false)
  const [posts, setPosts] = useState<Post[]>([])
  const [post, setPost] = useState<Post>()
  useEffect(() => {
    let live = true
    get<Channel>("getChatStatistics", { chat_id: chat.id, is_dark: dark() })
      .then(async (d) => {
        if (!live) return
        setData(d)
        const seen = new Map(
          (d.recent_interactions ?? []).flatMap((r) =>
            r.object_type.message_id
              ? [[r.object_type.message_id, r] as const]
              : [],
          ),
        )
        if (!seen.size) return
        const found = await quietly<Pick<Post, "id" | "text" | "date">[]>({
          kind: "posts",
          chat: chat.id,
          ids: [...seen.keys()],
        })
        if (live)
          setPosts(
            found.map((p) => ({
              ...p,
              views: seen.get(p.id)?.view_count ?? 0,
              shares: seen.get(p.id)?.forward_count ?? 0,
              reactions: [
                {
                  emoji: "",
                  custom: null,
                  paid: false,
                  chosen: false,
                  count: seen.get(p.id)?.reaction_count ?? 0,
                },
              ],
            })),
          )
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  if (post)
    return (
      <PostStats
        chat={chat}
        post={post}
        report={report}
        back={() => setPost(undefined)}
        close={close}
      />
    )
  const value = (key: string) => {
    const v = data?.[key] as Value | undefined
    return v?.value ? v : undefined
  }
  return (
    <Sheet
      title="Статистика"
      busy={false}
      close={close}
      kind="light settings stats"
    >
      {!data && !failed && <p>Загрузка…</p>}
      {failed && (
        <p className="note">
          Telegram не отдал статистику. Она появляется, когда у канала
          достаточно подписчиков.
        </p>
      )}
      {data && (
        <>
          <Tiles
            items={[
              ...tiles.flatMap(([key, label]) => {
                const v = value(key)
                return v
                  ? [
                      [label, compact(v.value), <Change of={v} />] as [
                        string,
                        ReactNode,
                        ReactNode,
                      ],
                    ]
                  : []
              }),
              ...(data.enabled_notifications_percentage
                ? [
                    [
                      "Уведомления включены",
                      Math.round(data.enabled_notifications_percentage) + "%",
                    ] as [string, ReactNode],
                  ]
                : []),
            ]}
          />
          {charts.map(
            ([key, title]) =>
              data[key] &&
              (data[key] as Source)["@type"] !== "statisticalGraphError" && (
                <Chart
                  key={key}
                  title={title}
                  chat={chat.id}
                  source={data[key] as Source}
                />
              ),
          )}
          {posts.length > 0 && (
            <section className="part chart">
              <h4>Последние посты</h4>
              <div className="people">
                {posts.map((p) => (
                  <button key={p.id} onClick={() => setPost(p)}>
                    <span>
                      <span dir="auto">{clean(p.text) || "Сообщение"}</span>
                      <small>{stamp(p.date)}</small>
                    </span>
                    <time>
                      {plural(p.views, "просмотр", "просмотра", "просмотров")}
                      <br />
                      {plural(p.shares, "пересылка", "пересылки", "пересылок")}
                    </time>
                    <Icon name="right" size={17} />
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </Sheet>
  )
}
