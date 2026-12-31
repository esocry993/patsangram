import { useState } from "react"
import { invoke } from "./ipc"
import { lang, languages, locale, type Language as Id } from "./lang"
import { Group, Switch } from "./Options"
import { usePerks } from "./perks"
import { Sheet } from "./Picker"
import { change, useSettings } from "./settings"
import { nameOf, target, tongues } from "./translate"

// What is already on the screen keeps its words, so the program begins anew, see words.rs.
const speak = (language: Id) => invoke("speak", { language })
const names = new Intl.DisplayNames(locale, { type: "language" })
const named = (id: Id) => {
  const name = names.of(id) ?? id
  return name[0].toUpperCase() + name.slice(1)
}

// The page of the settings.
export function Language() {
  const [asked, setAsked] = useState<Id>()
  return (
    <>
      <div className="part tongues-list" role="radiogroup" aria-label="Язык">
        {languages.map(({ id, name }) => (
          <label className="option" key={id}>
            <input
              type="radio"
              name="language"
              checked={(asked ?? lang) === id}
              onChange={() => setAsked(id === lang ? undefined : id)}
            />
            <span lang={id}>
              {name}
              {id !== lang && <small lang={lang}>{named(id)}</small>}
            </span>
          </label>
        ))}
      </div>
      <Tongue />
      {asked && <Anew language={asked} close={() => setAsked(undefined)} />}
    </>
  )
}

// Messages in other languages. Telegram translates one message for everybody, a whole chat
// only with the subscription.
function Tongue() {
  const s = useSettings()
  const { premium } = usePerks()
  return (
    <Group title="Перевод сообщений">
      <label className="option">
        <span>
          Переводить на
          <small>Пункт «Перевести» есть в меню сообщения</small>
        </span>
        <select
          value={target()}
          onChange={(e) =>
            change({
              translateTo: e.target.value === lang ? "" : e.target.value,
            })
          }
        >
          {tongues.map((code) => (
            <option key={code} value={code}>
              {nameOf(code)}
            </option>
          ))}
        </select>
      </label>
      {premium && (
        <Switch
          label="Предлагать перевод чатов"
          note="Полоса над чатом на другом языке"
          on={s.offerTranslation}
          set={(offerTranslation) => change({ offerTranslation })}
        />
      )}
      {s.understood.map((code) => (
        <button
          className="row plain"
          key={code}
          onClick={() =>
            change({ understood: s.understood.filter((c) => c !== code) })
          }
        >
          <span>Не переводится: {nameOf(code)}</span>
          <em>Вернуть</em>
        </button>
      ))}
    </Group>
  )
}

function Anew({ language, close }: { language: Id; close: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <Sheet title="Сменить язык?" busy={busy} close={close}>
      <p>Программа перезапустится, это займёт пару секунд.</p>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            speak(language).catch(() => {
              setError("Не удалось сменить язык. Попробуйте ещё раз.")
              setBusy(false)
            })
          }}
        >
          Перезапустить
        </button>
      </div>
    </Sheet>
  )
}

// Before the entrance there is nothing to lose, so nobody is asked.
export function Tongues() {
  const [busy, setBusy] = useState(false)
  return (
    <nav className="tongues" aria-label="Язык">
      {languages
        .filter((l) => l.id !== lang)
        .map(({ id, name }) => (
          <button
            key={id}
            type="button"
            className="link"
            lang={id}
            disabled={busy}
            onClick={() => {
              setBusy(true)
              speak(id).catch(() => setBusy(false))
            }}
          >
            {name}
          </button>
        ))}
    </nav>
  )
}
