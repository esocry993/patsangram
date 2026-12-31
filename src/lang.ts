// The language of the page. The sources are written in Russian, scripts/words.mjs puts say()
// around every phrase when the page is built, and the folder words has the other languages.
// The language is chosen in Rust (words.rs) and is known before the first line of the page.
export const languages = [
  { id: "ru", name: "Русский", locale: "ru" },
  { id: "en", name: "English", locale: "en-GB" },
  { id: "de", name: "Deutsch", locale: "de" },
  { id: "uk", name: "Українська", locale: "uk" },
] as const
export type Language = (typeof languages)[number]["id"]

declare global {
  interface Window {
    words?: string
  }
}
const chosen =
  languages.find((l) => l.id === globalThis.window?.words) ?? languages[0]
export const lang: Language = chosen.id
export const locale: string = chosen.locale
const words: Record<string, string> =
  lang === "ru" ? {} : (await import(`../words/${lang}.json`)).default

// Where one Russian word needs different ones, a mark says which it is: "Выйти¦звонок".
export function say(phrase: string, ...values: unknown[]) {
  const text = Object.hasOwn(words, phrase)
    ? words[phrase]
    : phrase.split("¦")[0]
  if (!values.length) return text
  return text.replace(/\{(\d)\}/g, (_, n) => String(values[+n]))
}
