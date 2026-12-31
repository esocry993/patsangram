import { useEffect, useRef, useState } from "react"
import type { Draft, Entity } from "./format"
import { inspect } from "./native"
import { Switch } from "./Options"
import { Sheet } from "./Picker"
import { usePerks } from "./perks"
import { RichText } from "./RichText"
import { nameOf, tongues } from "./translate"

type Answer = { text: string; entities: Entity[] } | { error: string }

// The own text before it is sent: in another language, in another tone, with emoji. Telegram
// does it, and nothing is changed until it is taken over.
export function Rewrite({
  draft,
  take,
  close,
}: {
  draft: Draft
  take: (next: Draft) => void
  close: () => void
}) {
  const { styles } = usePerks()
  const [to, setTo] = useState("")
  const [style, setStyle] = useState("")
  const [emoji, setEmoji] = useState(false)
  const [found, setFound] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const turn = useRef(0)
  const wanted = !!(to || style || emoji)
  useEffect(() => {
    const mine = ++turn.current
    setError("")
    if (!wanted) {
      setBusy(false)
      return setFound(undefined)
    }
    setBusy(true)
    // Several choices one after another are one question.
    const timer = setTimeout(() => {
      inspect<Answer>({ kind: "reword", ...draft, to, style, emoji })
        .catch(() => ({ error: "failed" }))
        .then((a) => {
          if (mine !== turn.current) return
          setBusy(false)
          if (!("error" in a)) return setFound(a)
          // What was found before does not answer this choice.
          setFound(undefined)
          setError(
            a.error === "premium"
              ? "Бесплатные правки на сегодня кончились, дальше нужен Telegram Premium."
              : a.error === "wait"
                ? "Telegram просит подождать. Попробуйте чуть позже."
                : "Не получилось. Попробуйте ещё раз.",
          )
        })
    }, 350)
    return () => clearTimeout(timer)
  }, [to, style, emoji])
  const shown = found ?? draft
  return (
    <Sheet
      title="Переписать текст"
      busy={false}
      close={close}
      kind="light card rewrite"
    >
      <div className="rewrite-body" data-busy={busy || undefined} dir="auto">
        <div key={shown.text}>
          <RichText value={shown} />
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <label className="option">
        <span>Язык</span>
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Не менять</option>
          {tongues.map((code) => (
            <option key={code} value={code}>
              {nameOf(code)}
            </option>
          ))}
        </select>
      </label>
      {styles.length > 0 && (
        <>
          <div className="scope rewrite-tones" role="group" aria-label="Тон">
            {[{ name: "", title: "Как есть" }, ...styles].map((s) => (
              <button
                type="button"
                key={s.name}
                aria-pressed={style === s.name}
                onClick={() => setStyle(s.name)}
              >
                {s.title}
              </button>
            ))}
          </div>
          <Switch label="Добавить эмодзи" on={emoji} set={setEmoji} />
        </>
      )}
      <div className="buttons">
        <button onClick={close}>Отмена</button>
        <button
          className="primary"
          disabled={!found || busy}
          onClick={() => {
            close()
            take(found!)
          }}
        >
          Взять этот текст
        </button>
      </div>
    </Sheet>
  )
}
