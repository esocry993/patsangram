// Which language a message is written in. Telegram does not tell it, so it is guessed from the
// letters and the most common short words. An empty answer means that it is not clear.
const scripts: [string, RegExp][] = [
  ["cyrillic", /\p{Script=Cyrillic}/gu],
  ["latin", /\p{Script=Latin}/gu],
  ["ar", /\p{Script=Arabic}/gu],
  ["he", /\p{Script=Hebrew}/gu],
  ["el", /\p{Script=Greek}/gu],
  ["ka", /\p{Script=Georgian}/gu],
  ["hy", /\p{Script=Armenian}/gu],
  ["ko", /\p{Script=Hangul}/gu],
  ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ["zh", /\p{Script=Han}/gu],
  ["th", /\p{Script=Thai}/gu],
  ["hi", /\p{Script=Devanagari}/gu],
]
const common: Record<string, string> = {
  en: "the and is are was were you your i it its this that of to in on for with not have has be will what how when who from they we he she my me do don't can just but if or about all there new more out up",
  de: "der die das und ist sind nicht ich du sie wir ihr ein eine mit auf für von zu den dem im es was wie auch aber oder wenn noch nur schon hat habe bei über mehr heute",
  fr: "le la les des et est sont pas je tu il elle nous vous un une avec sur pour de du dans que qui ce cette mais ou où au aux plus c'est j'ai tout bien",
  es: "el los las y es son no yo tú él ella nosotros un una con en para por de del que qué cómo pero si más muy está están hoy todo esto como al",
  it: "il lo gli e è sono non io tu lui lei noi un una con su per di del della che chi ma se più anche oggi questo questa come nel alla",
  pt: "o os as e é são não eu você ele ela nós um uma com em para por de do da dos das que mas se mais muito hoje isso este está ao no na",
  pl: "i jest są nie ja ty on ona my wy z na do w że to jak co ale czy tak się dla już tylko dziś jeszcze może był",
  tr: "ve bir bu şu o ben sen biz siz değil için ile var yok ne nasıl ama çok daha gibi kadar bugün mi mı",
  nl: "de het een en is zijn niet ik je jij hij zij wij met op voor van te dat wat hoe maar ook als nog naar er aan",
  cs: "a je jsou není já ty on ona my s na do v že to jak co ale nebo už jen dnes ještě jsem pro by se",
  ro: "și este sunt nu eu tu el ea noi un o cu pe pentru de la că ce cum dar sau mai foarte azi în din",
  id: "dan yang di ini itu tidak saya kamu dia kami dengan untuk dari ke ada apa bagaimana tapi sudah akan juga",
}
const lists = Object.entries(common).map(
  ([code, words]) => [code, new Set(words.split(" "))] as const,
)
// Words that Russian and Ukrainian do not share.
const russian = new Set(
  "и что как это не но или если очень да нет был была были он она они мы вы ты я меня тебя его её их где когда почему сейчас только ещё уже все всё будет привет спасибо хорошо можно надо нужно с со к ко от из".split(
    " ",
  ),
)
const ukrainian = new Set(
  "та що як це але або якщо дуже ні так був була були він вона вони ми ви мене тебе його її де коли чому зараз тільки ще вже всі все буде привіт дякую добре можна треба з зі до від із".split(
    " ",
  ),
)
function cyrillic(text: string, words: string[]) {
  if (/ў/i.test(text)) return "be"
  if (/[әғқңөұүһ]/i.test(text)) return "kk"
  if (/[ђјљњћџ]/i.test(text)) return "sr"
  if (/[ӣӯҳҷ]/i.test(text)) return "tg"
  if (/[їєґ]/i.test(text)) return "uk"
  if (/[ыэё]/i.test(text)) return /і/i.test(text) ? "be" : "ru"
  if (/і/i.test(text)) return "uk"
  const count = (list: Set<string>) => words.filter((w) => list.has(w)).length
  const [ru, uk] = [count(russian), count(ukrainian)]
  return ru > uk ? "ru" : uk > ru ? "uk" : ""
}
// Addresses, names, tags and code say nothing about the language.
const bare = (text: string) =>
  text.replace(/https?:\/\/\S+|[@#/]\S+|\S+@\S+|\S+\.(com|ru|org|net|io)\S*/gi, " ")
export function tongue(raw: string): string {
  const text = bare(raw).slice(0, 1200)
  const counted = scripts.map(([name, one]) => [name, text.match(one)?.length ?? 0] as const)
  const all = counted.reduce((n, [, k]) => n + k, 0)
  if (all < 2) return ""
  const [best, share] = counted.reduce((a, b) => (b[1] > a[1] ? b : a))
  // A few kana are enough to tell Japanese from Chinese.
  if (best === "zh" && counted.some(([n, k]) => n === "ja" && k)) return "ja"
  if (share < all * 0.55) return ""
  const words = text.toLowerCase().match(/[\p{L}'’]+/gu) ?? []
  if (best === "cyrillic") return cyrillic(text, words)
  if (best === "ar" && /[پچژگ]/.test(text)) return "fa"
  if (best !== "latin") return best
  const votes = lists.map(([code, list]) => [code, words.filter((w) => list.has(w)).length] as const)
  const [code, most] = votes.reduce((a, b) => (b[1] > a[1] ? b : a))
  const again = votes.filter(([, n]) => n === most).length
  // One short word that several languages have is no evidence.
  return most && again === 1 && most >= Math.min(2, words.length / 6) ? code : ""
}
// Whether there is something in it to translate at all.
export const wordy = (text: string) => (bare(text).match(/\p{L}/gu)?.length ?? 0) > 1
