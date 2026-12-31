import { useEffect, useState } from "react"
import { Notice, useNotice } from "./Tally"
import lad from "./assets/lad.svg?raw"
import { Tongues } from "./Language"
import { settings } from "./settings"

const KEY = "potsangram.met"
export function met() {
  try {
    return !!localStorage.getItem(KEY)
  } catch {
    return true
  }
}
// The first thing that is ever seen of the program. After that there is only the entrance.
export function Welcome({ done }: { done: () => void }) {
  const notice = useNotice()
  const [leaving, setLeaving] = useState(false)
  function go() {
    if (leaving) return
    try {
      localStorage.setItem(KEY, "1")
    } catch {}
    if (!settings().animations) return done()
    setLeaving(true)
    setTimeout(done, 340)
  }
  // Enter is enough, and no frame around the button before anybody has pressed a key.
  useEffect(() => {
    const press = (e: KeyboardEvent) =>
      e.key === "Enter" && !(e.target as Element).closest?.(".tongues") && go()
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  })
  return (
    <main className={"welcome" + (leaving ? " leaving" : "")}>
      {/* Our own drawing from scripts/icon.cjs. In the page, so that he can blink. */}
      <div
        className="welcome-lad"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: lad }}
      />
      <h1>Ну, здарова</h1>
      <p>Тут за слова отвечают.</p>
      <button className="go" onClick={go}>
        <span>Начать общение</span>
      </button>
      <Tongues />
      {notice && <Notice />}
    </main>
  )
}
