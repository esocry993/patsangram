import { invoke } from "@tauri-apps/api/core"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Face } from "./Avatar"
import { NAME } from "./brand"
import { Icon } from "./icons"
import { switchTo } from "./roster"
import { invokeFor } from "./ipc"
import { clean, settingsOf } from "./settings"

type Popup = {
  // Every account counts its messages by itself, so the number of the account is in here.
  id: string
  account: number
  // Whose account it is, when there are several.
  owner?: string | null
  // Somebody is calling: it stays while they do.
  call?: boolean
  chat: number
  title: string
  avatar: number
  sender: string
  text: string
}
type News = Popup | { gone: string[] }
// How long one stays, and how many there are at most.
const STAY = 6000
const STEP = 250
const MOST = 4
// The window waits for the next message before it goes away. Making it anew takes about
// 0.3 s, a hidden one is there at once.
const LAST = 60_000

// The notifications of the program itself, in the corner of the screen. See alerts.rs.
export function Popups() {
  const [list, setList] = useState<Popup[]>([])
  const [leaving, setLeaving] = useState<string[]>([])
  const box = useRef<HTMLElement>(null)
  const over = useRef(false)
  const age = useRef(new Map<string, number>())
  function leave(ids: string[]) {
    if (!ids.length) return
    setLeaving((old) => [...old, ...ids])
    setTimeout(() => {
      setList((old) => old.filter((p) => !ids.includes(p.id)))
      setLeaving((old) => old.filter((id) => !ids.includes(id)))
      ids.forEach((id) => age.current.delete(id))
    }, 170)
  }
  async function take() {
    const news = await invoke<News[]>("popups").catch((): News[] => [])
    const came = news.filter((n) => "id" in n)
    leave(news.flatMap((n) => ("gone" in n ? n.gone : [])))
    if (!came.length) return
    came.forEach((p) => p.call || age.current.set(p.id, 0))
    setList((old) =>
      [...old.filter((p) => !came.some((c) => c.id === p.id)), ...came].slice(
        -MOST,
      ),
    )
    const loud = came.find((p) => settingsOf(p.account).alertSound)
    if (loud) void invokeFor(loud.account, "chime").catch(() => {})
  }
  useEffect(() => {
    void take()
    window.addEventListener("popups", take)
    return () => window.removeEventListener("popups", take)
  }, [])
  // The window is as large as what is in it. An empty one is hidden, and closed later.
  useLayoutEffect(() => {
    const height = list.length ? box.current!.offsetHeight : 0
    void invoke("place_popups", { height }).catch(() => {})
    if (list.length) return
    // A window that is hidden under the mouse never hears that the mouse has left.
    over.current = false
    const timer = setTimeout(
      () =>
        void invoke<boolean>("close_popups")
          .then((closed) => (closed ? undefined : take()))
          .catch(() => {}),
      LAST,
    )
    return () => clearTimeout(timer)
  }, [list])
  // Nothing goes away under the mouse, or while nobody is at the computer to read it.
  useEffect(() => {
    if (!list.length) return
    const timer = setInterval(async () => {
      if (over.current || (await invoke<number>("rest").catch(() => 0)) > 5)
        return
      const old: string[] = []
      for (const [id, time] of age.current) {
        age.current.set(id, time + STEP)
        if (time < STAY && time + STEP >= STAY) old.push(id)
      }
      leave(old)
    }, STEP)
    return () => clearInterval(timer)
  }, [list.length > 0])
  function open(p: Popup) {
    leave(
      list
        .filter((x) => x.chat === p.chat && x.account === p.account)
        .map((x) => x.id),
    )
    void invoke("front").catch(() => {})
    if (!p.chat) return
    // The chat is opened first, so that the account comes with it.
    void (
      p.call
        ? Promise.resolve()
        : invokeFor(p.account, "messaging", {
            command: { kind: "open", chat: p.chat },
          })
    )
      .catch(() => {})
      .then(() => switchTo(p.account))
      .catch(() => {})
  }
  return (
    <main
      className="popups"
      ref={box}
      onPointerEnter={() => (over.current = true)}
      onPointerLeave={() => (over.current = false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {list.length > 2 && (
        <button
          className="popups-all"
          onClick={() => leave(list.map((p) => p.id))}
        >
          Скрыть все
        </button>
      )}
      {list.map((p) => {
        const { alertShow: show, square } = settingsOf(p.account)
        return (
          <article
            key={p.id}
            className={"popup" + (leaving.includes(p.id) ? " popup-out" : "")}
          >
            <button className="popup-main" onClick={() => open(p)}>
              <span
                className="popup-face"
                style={
                  {
                    "--face-radius": square ? "26%" : "50%",
                  } as React.CSSProperties
                }
              >
                {show === "none" || !p.chat ? (
                  <img src="/mini.svg" alt="" />
                ) : (
                  <>
                    <Face
                      slot={p.account}
                      id={p.chat}
                      title={p.title}
                      photo={p.avatar}
                    />
                    <img src="/mini.svg" alt="" />
                  </>
                )}
              </span>
              <span className="popup-text">
                <b dir="auto">
                  {show === "none" ? NAME : clean(p.title) || NAME}
                  {p.owner && <small> → {clean(p.owner)}</small>}
                </b>
                <span dir="auto">
                  {show === "all" ? (
                    <>
                      {p.sender && <i>{clean(p.sender)}: </i>}
                      {clean(p.text)}
                    </>
                  ) : (
                    "Новое сообщение"
                  )}
                </span>
              </span>
            </button>
            <button
              className="popup-close"
              aria-label="Скрыть"
              onClick={() => leave([p.id])}
            >
              <Icon name="close" size={16} />
            </button>
          </article>
        )
      })}
    </main>
  )
}
