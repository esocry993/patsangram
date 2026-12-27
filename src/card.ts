// Checks that need no network, before a card is sent to the payment system.
export type Card = {
  number: string
  // MM/YY
  until: string
  code: string
  name: string
  country: string
  zip: string
}
export const digits = (s: string) => s.replace(/\D/g, "")

export function luhn(number: string) {
  let sum = 0
  ;[...number].reverse().forEach((c, i) => {
    const n = Number(c) * (i % 2 ? 2 : 1)
    sum += n > 9 ? n - 9 : n
  })
  return number.length >= 12 && sum % 10 === 0
}
export function cardReady(
  card: Card,
  ask: { name?: boolean; country?: boolean; zip?: boolean } = {},
  now = new Date(),
) {
  const until = card.until.match(/^(0[1-9]|1[0-2])\/(\d\d)$/)
  // A card works to the end of its last month.
  const valid =
    !!until && new Date(2000 + Number(until[2]), Number(until[1]), 1) > now
  return (
    valid &&
    luhn(digits(card.number)) &&
    /^\d{3,4}$/.test(card.code) &&
    (!ask.name || !!card.name.trim()) &&
    (!ask.country || card.country.length === 2) &&
    (!ask.zip || !!card.zip.trim())
  )
}

// Telegram counts money in the smallest units, and not every currency has a hundred of them.
export function price(amount: number, currency: string) {
  try {
    const format = new Intl.NumberFormat("ru", { style: "currency", currency })
    const unit = 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2)
    return format.format(amount / unit)
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency}`
  }
}
