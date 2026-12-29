import { useEffect, useRef, useState } from "react"
import { invoke } from "./ipc"
import { Avatar } from "./Avatar"
import { cardReady, digits, price, type Card } from "./card"
import { Icon } from "./icons"
import { inspect, quietly } from "./native"
import { Sheet } from "./Picker"
import { StarIcon } from "./Shapes"
import { plural } from "./when"

type Offer = { stars: number; currency: string; amount: number; more: boolean }
type Provider =
  | { kind: "smart"; token: string; url: string; test: boolean }
  | {
      kind: "stripe"
      token: string
      country: boolean
      zip: boolean
      name: boolean
    }
  | { kind: "page"; url: string }
type Form = {
  id: string
  currency: string
  total: number
  provider: Provider | null
  seller: string
  pages: { title: string; url: string }[]
  cards: { id: string; title: string }[]
  save: boolean
  terms: string
  // The terms of a subscription that goes on by itself.
  renews?: string
  test: boolean
}
type Refusal = { error: string; code: string }
type Result = { done: true } | { verify: string } | Refusal
type Page =
  | { kind: "form"; title: string; credentials: string }
  | { kind: "back" | "closed" }
type Way =
  | { kind: "saved"; id: string; title: string }
  | { kind: "card"; title: string }
  | { kind: "page"; title: string; url: string }
  // The page has taken the card, only the last button is left.
  | { kind: "ready"; title: string; credentials: string }

const reasons: Record<string, string> = {
  limit: "Telegram просит подождать. Попробуйте позже.",
  wrong: "Пароль не подошёл.",
  paid: "Этот счёт уже оплачен.",
  expired: "Счёт устарел. Откройте его ещё раз.",
  card: "Карта не прошла. Проверьте данные или возьмите другую.",
  network: "Платёжная система не ответила. Деньги не списаны.",
  page: "Не удалось открыть страницу оплаты. Деньги не списаны.",
  rejected: "Telegram отказал в оплате.",
}
const explain = (e: Refusal) =>
  (reasons[e.error] ?? reasons.rejected) +
  (e.error === "rejected" && e.code ? ` Код: ${e.code}` : "")
const visit = (url: string) =>
  invoke<Page>("pay_page", { url }).catch(() => Promise.reject("page"))
const refused = (r: object): r is Refusal => "error" in r

// The own balance is not known in the first moment.
export const Stars = ({
  n,
  size = 14,
}: {
  n: number | null
  size?: number
}) => (
  <span className="stars">
    <StarIcon size={size + 3} />
    {n?.toLocaleString("ru") ?? "…"}
  </span>
)

// A term of Telegram Premium and the invoice for it.
export type Plan = {
  name: string
  months: number
  amount: number
  currency: string
}
// Buying stars or Premium from Telegram. Money moves only with the button that names the sum.
export function TopUp({
  balance,
  need = 0,
  friend,
  plan,
  close,
}: {
  balance: number | null
  // Premium for this account instead of the stars.
  plan?: Plan
  // Who gets the stars, when it is not the user.
  friend?: { id: number; title: string; avatar: number }
  // How many stars the next purchase takes.
  need?: number
  close: () => void
}) {
  const [offers, setOffers] = useState<Offer[]>()
  const [all, setAll] = useState(false)
  const [offer, pick] = useState<Offer>()
  const [form, setForm] = useState<Form>()
  const [way, setWay] = useState<Way>()
  const [card, setCard] = useState<Card>(empty)
  const [password, setPassword] = useState("")
  const [locked, setLocked] = useState(false)
  const [save, setSave] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // The balance before the payment, while its result is awaited.
  const [before, setBefore] = useState<number | null>()
  const [slow, setSlow] = useState(false)
  // The page of the bank was closed by hand.
  const [left, setLeft] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    if (plan)
      void open({
        stars: 0,
        currency: plan.currency,
        amount: plan.amount,
        more: false,
      })
    else
      quietly<Offer[] | Refusal>({ kind: "offers", friend: friend?.id ?? 0 })
        .then((r) => {
          if (!alive.current) return
          if (refused(r)) setError(explain(r))
          else setOffers(r)
        })
        .catch(() => setError(reasons.rejected))
    return () => {
      alive.current = false
    }
  }, [])
  // The stars of a friend are not seen in the own balance.
  const more =
    typeof before === "number" && balance !== null && balance > before
  const arrived = before !== undefined && (friend || plan ? !left : more)
  useEffect(() => {
    if (before === undefined || arrived) return
    const timer = setTimeout(() => setSlow(true), 40_000)
    return () => clearTimeout(timer)
  }, [before, arrived])
  // Back to the gift that was waiting for the stars.
  useEffect(() => {
    if (!arrived || !need || (balance ?? 0) < need) return
    const timer = setTimeout(close, 1200)
    return () => clearTimeout(timer)
  }, [arrived])

  async function open(next: Offer) {
    pick(next)
    setForm(undefined)
    setError("")
    try {
      const r = await inspect<Form | Refusal>(
        plan
          ? { kind: "subscribe", name: plan.name }
          : {
              kind: "checkout",
              friend: friend?.id ?? 0,
              stars: next.stars,
              currency: next.currency,
              amount: next.amount,
            },
      )
      if (!alive.current) return
      if (refused(r)) return setError(explain(r))
      setForm(r)
      setAgreed(!r.terms && !r.renews)
      setWay(ways(r)[0])
    } catch {
      if (alive.current) setError(reasons.rejected)
    }
  }
  function back() {
    pick(undefined)
    setForm(undefined)
    setWay(undefined)
    setCard(empty)
    setPassword("")
    setLocked(false)
    setSave(false)
    setError("")
  }
  async function submit(more: {
    credentials?: string
    saved?: string
    password?: string
  }) {
    const old = balance
    const r = await inspect<Result>({
      kind: "pay",
      form: form!.id,
      credentials: more.credentials ?? null,
      saved: more.saved ?? null,
      save: save && !more.saved,
      password: more.password ?? null,
    })
    if (refused(r)) {
      if (r.error === "password") setLocked(true)
      else setError(explain(r))
      return
    }
    setCard(empty)
    setPassword("")
    if ("verify" in r) {
      const bank = await visit(r.verify)
      if (alive.current) setLeft(bank.kind === "closed")
    }
    if (alive.current) setBefore(old)
  }
  async function pay() {
    if (!form || !way || busy) return
    setBusy(true)
    setError("")
    try {
      if (way.kind === "page") {
        const r = await visit(way.url)
        if (r.kind === "form")
          setWay({
            kind: "ready",
            title: r.title || way.title,
            credentials: r.credentials,
          })
        else if (r.kind === "back") setBefore(balance)
      } else if (way.kind === "saved")
        await submit({ saved: way.id, password: password || undefined })
      else if (way.kind === "ready")
        await submit({ credentials: way.credentials })
      else {
        const credentials = await invoke<string>("card_token", {
          provider: form.provider,
          card: {
            number: digits(card.number),
            month: Number(card.until.slice(0, 2)),
            year: 2000 + Number(card.until.slice(3)),
            code: card.code,
            name: card.name.trim(),
            country: card.country.trim(),
            zip: card.zip.trim(),
          },
        })
        await submit({ credentials })
      }
    } catch (e) {
      setError(
        reasons[String(e)] ??
          "Ответа нет. Прежде чем платить ещё раз, проверьте " +
            (plan ? "подписку." : "баланс."),
      )
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const list = offers?.filter((o) => all || !o.more || o.stars < need)
  // With a price in mind only the packs that cover it make sense.
  const fits = list?.filter((o) => (balance ?? 0) + o.stars >= need)
  const shown = fits?.length ? fits : list
  const sum = form && price(form.total, form.currency)
  const ready =
    !!form &&
    agreed &&
    (way?.kind === "card"
      ? cardReady(card, form.provider?.kind === "stripe" ? form.provider : {})
      : way?.kind === "saved"
        ? !locked || !!password
        : !!way)
  return (
    <Sheet
      title={plan ? "Telegram Premium" : friend ? "Подарить звёзды" : "Звёзды"}
      busy={busy}
      close={() => (offer && before === undefined && !plan ? back() : close())}
      kind="light card"
    >
      {plan ? null : friend ? (
        <div className="stars-for">
          <Avatar chat={friend} />
          <span>
            <small>Кому</small>
            <b dir="auto">{friend.title}</b>
          </span>
        </div>
      ) : (
        <div className="balance">
          <span>Ваш баланс</span>
          <Stars n={balance} />
        </div>
      )}
      {before !== undefined ? (
        <div className="pay-result">
          <Icon name={arrived ? "check" : "clock"} size={44} />
          <b>
            {!arrived
              ? "Ждём Telegram"
              : plan
                ? "Подписка оплачена"
                : friend
                  ? "Звёзды подарены"
                  : "Звёзды на балансе"}
          </b>
          {arrived && friend && (
            <p>В чате с этим человеком появится сообщение о подарке.</p>
          )}
          {arrived && plan && (
            <p>Premium включится, как только Telegram проведёт платёж.</p>
          )}
          {!arrived && (
            <p>
              {left
                ? "Страница банка закрыта. Если вы не подтвердили платёж, деньги не спишутся."
                : slow
                  ? `Подтверждения пока нет. Если банк списал деньги, ${plan ? "Premium включится сам" : "звёзды придут сами"}. Второй раз не платите.`
                  : plan
                    ? "Обычно это занимает несколько секунд."
                    : "Обычно звёзды приходят за несколько секунд."}
            </p>
          )}
          <button className="primary" onClick={close}>
            Готово
          </button>
        </div>
      ) : !offer ? (
        <>
          {balance !== null && need > balance && (
            <p>
              Не хватает {plural(need - balance, "звезды", "звёзд", "звёзд")}.
            </p>
          )}
          {error ? (
            <p role="alert">{error}</p>
          ) : !shown ? (
            <p>Загрузка…</p>
          ) : !shown.length ? (
            <p>Telegram не продаёт звёзды этому аккаунту.</p>
          ) : (
            <div className="offers">
              {shown.map((o) => (
                <button
                  key={o.stars + o.currency}
                  className="row"
                  onClick={() => void open(o)}
                >
                  <Stars n={o.stars} size={18} />
                  <span>{price(o.amount, o.currency)}</span>
                </button>
              ))}
              {!all && offers!.some((o) => o.more && !shown.includes(o)) && (
                <button className="row more" onClick={() => setAll(true)}>
                  Другие наборы
                </button>
              )}
            </div>
          )}
        </>
      ) : !form ? (
        <p role={error ? "alert" : undefined}>{error || "Загрузка…"}</p>
      ) : (
        <form
          className="stack pay-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) void pay()
          }}
        >
          <div className="bill">
            {plan ? (
              <b>Premium на {plan.months} мес.</b>
            ) : (
              <Stars n={offer.stars} size={26} />
            )}
            <span>{sum}</span>
          </div>
          {form.test && <p className="note">Тестовый платёж.</p>}
          {way?.kind === "ready" ? (
            <p className="paid-with">
              <Icon name="card" />
              {way.title}
            </p>
          ) : (
            ways(form).length > 1 && (
              <div className="ways" role="radiogroup" aria-label="Чем платить">
                {ways(form).map((w) => {
                  const on =
                    way?.kind === w.kind &&
                    way.title === w.title &&
                    (w.kind !== "saved" ||
                      (way.kind === "saved" && way.id === w.id))
                  return (
                    <label className="row" key={w.kind + w.title}>
                      <input
                        type="radio"
                        name="way"
                        checked={on}
                        onChange={() => {
                          setWay(w)
                          setError("")
                        }}
                      />
                      <span>{w.title}</span>
                    </label>
                  )
                })}
              </div>
            )
          )}
          {way?.kind === "card" && (
            <Fields
              card={card}
              set={setCard}
              ask={form.provider?.kind === "stripe" ? form.provider : {}}
            />
          )}
          {way?.kind === "saved" && locked && (
            <label>
              Пароль Telegram (двухэтапная аутентификация)
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {form.save && way && way.kind !== "saved" && (
            <label className="check">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => setSave(e.target.checked)}
              />
              Запомнить карту в Telegram
            </label>
          )}
          {(form.terms || form.renews) && (
            <label className="check">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                Принимаю{" "}
                <a
                  href={form.renews || form.terms}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  условия Telegram
                </a>
                {form.renews &&
                  " и то, что подписка продлевается сама, пока её не отменить"}
              </span>
            </label>
          )}
          {!way && <p role="alert">Telegram не предложил способа оплаты.</p>}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={!ready || busy}>
            {busy
              ? "Подождите…"
              : way?.kind === "page"
                ? "Ввести карту"
                : `Заплатить ${sum}`}
          </button>
          {way?.kind === "card" && (
            <p className="note">
              Карта уходит сразу в {form.seller || "платёжную систему"}.
              Программа её не хранит.
            </p>
          )}
        </form>
      )}
    </Sheet>
  )
}

const empty: Card = {
  number: "",
  until: "",
  code: "",
  name: "",
  country: "",
  zip: "",
}
function ways(f: Form): Way[] {
  return [
    ...f.cards.map((c) => ({ kind: "saved" as const, ...c })),
    ...(!f.provider
      ? []
      : f.provider.kind === "page"
        ? [
            {
              kind: "page" as const,
              title: f.cards.length ? "Другая карта" : "Карта",
              url: f.provider.url,
            },
          ]
        : [
            {
              kind: "card" as const,
              title: f.cards.length ? "Другая карта" : "Карта",
            },
          ]),
    ...f.pages.map((p) => ({ kind: "page" as const, ...p })),
  ]
}

function Fields({
  card,
  set,
  ask,
}: {
  card: Card
  set: (c: Card) => void
  ask: { name?: boolean; country?: boolean; zip?: boolean }
}) {
  const until = (value: string, old: string) => {
    const d = digits(value).slice(0, 4)
    // A deleted slash takes the digit before it, otherwise it would come back at once.
    if (value.length < old.length) return d.length > 2 ? add(d) : d
    return d.length >= 2 ? add(d) : d
  }
  const add = (d: string) => d.slice(0, 2) + "/" + d.slice(2)
  const field = (
    name: keyof Card,
    label: string,
    more: Partial<React.InputHTMLAttributes<HTMLInputElement>>,
    clean: (v: string) => string = (v) => v,
  ) => (
    <input
      aria-label={label}
      placeholder={label}
      autoComplete="off"
      value={card[name]}
      onChange={(e) => set({ ...card, [name]: clean(e.target.value) })}
      {...more}
    />
  )
  return (
    <div className="card-fields">
      {field(
        "number",
        "Номер карты",
        { inputMode: "numeric", autoFocus: true },
        (v) =>
          digits(v)
            .slice(0, 19)
            .replace(/(.{4})(?=.)/g, "$1 "),
      )}
      {field("until", "ММ/ГГ", { inputMode: "numeric" }, (v) =>
        until(v, card.until),
      )}
      {field("code", "CVC", { inputMode: "numeric", type: "password" }, (v) =>
        digits(v).slice(0, 4),
      )}
      {ask.name && field("name", "Имя на карте", { maxLength: 64 })}
      {ask.country &&
        field("country", "Страна, две буквы (DE)", { maxLength: 2 }, (v) =>
          v.toUpperCase().replace(/[^A-Z]/g, ""),
        )}
      {ask.zip && field("zip", "Почтовый индекс", { maxLength: 12 })}
    </div>
  )
}
