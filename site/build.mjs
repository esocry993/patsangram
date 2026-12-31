// The site on GitHub Pages: node site/build.mjs [folder]
// Drawings and fonts are the ones of the program, the history is CHANGELOG.md,
// the version and the installer come from the latest release on GitHub.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chapters } from "../src/notes.ts"
import { latest } from "./latest.js"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
const out = process.argv[2] ?? join(root, "dist-site")
const repo = "https://github.com/esocry993/patsangram"
const home = "https://esocry993.github.io/patsangram/"
const read = (path) => readFileSync(join(root, path), "utf8")
const safe = (text) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  )

const strokes = Object.fromEntries(
  [...read("src/icons.tsx").matchAll(/^ {2}(\w+):\s*"([^"]+)"/gm)].map(
    ([, name, path]) => [name, path],
  ),
)
const icon = (name) => {
  if (!strokes[name]) throw new Error("Нет значка " + name)
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${strokes[name]}"/></svg>`
}

const features = [
  [
    "chat",
    "Чаты, каналы, группы",
    "Папки, архив, поиск, черновики, опросы и истории.",
  ],
  [
    "reply",
    "Комментарии в каналах",
    "Открываются в том же окне и возвращают к публикации.",
  ],
  ["phone", "Звонки", "Личные с видео, групповые голосовые по ссылке."],
  [
    "mic",
    "Голосовые и кружки",
    "Скорость, перемотка, громкость отдельно от музыки.",
  ],
  [
    "sticker",
    "Стикеры, GIF, эмодзи",
    "Премиум-эмодзи, свои наборы и поиск на русском.",
  ],
  ["gift", "Подарки", "Маркет и сведения о каждом подарке."],
  ["palette", "Свой вид", "Четыре темы, цвет акцента, обои для каждого чата."],
  [
    "brush",
    "Рисование на фото",
    "Поворот и обрезка до отправки и при просмотре.",
  ],
  [
    "eye",
    "Невидимка",
    "Никто не видит, что вы в сети. Это настройка самого Telegram.",
  ],
]

// One release: the groups with their points.
const groups = (lines) => {
  const list = []
  for (const { kind, text } of lines)
    if (kind === "head") list.push({ name: text, points: [] })
    else
      (
        list.at(-1) ?? (list.push({ name: "", points: [] }), list[0])
      ).points.push(text)
  return list
}
const points = (list) =>
  `<ul>${list.map((x) => `<li>${safe(x)}</li>`).join("")}</ul>`
const more = (head, side, body) =>
  `<details><summary><span>${safe(head)}</span><i>${safe(side)}</i>${icon("chevron")}</summary><div>${body}</div></details>`

const history = chapters(read("CHANGELOG.md"))
const release = await latest(process.env.GITHUB_TOKEN)
// What is written about but not yet released waits for its release.
const from = release
  ? history.findIndex((x) => x.version === release.version)
  : 0
const [now, ...before] = history.slice(Math.max(from, 0))
const [first, ...rest] = groups(now.lines)
const news = `<div class="words"><h2>Что нового в ${now.version}</h2><p>${now.date}</p></div>
        <div class="fresh glass">${points(first.points)}</div>
        <div class="more">${rest.map((x) => more(x.name, String(x.points.length), points(x.points))).join("\n")}</div>
        <h3>Прежние версии</h3>
        <div class="more">${before
          .map((x) =>
            more(
              x.version,
              x.date,
              groups(x.lines)
                .map(
                  (g) =>
                    (g.name ? `<h4>${safe(g.name)}</h4>` : "") +
                    points(g.points),
                )
                .join(""),
            ),
          )
          .join("\n")}</div>`

// Two drawings on one page: the second is only the carpet, and its names must differ.
const lad = read("src/assets/lad.svg")
const carpet = /<g class="lad-carpet">[\s\S]*?(?=<g class="lad")/.exec(lad)?.[0]
if (!carpet) throw new Error("В lad.svg не найден ковёр")
const rug = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-70 28 652 380">${carpet.replaceAll("lad-", "rug-")}</svg>`

const fill = {
  repo,
  home,
  lad: lad.replace(
    "<svg ",
    '<svg role="img" aria-label="Парень в кепке сидит на корточках перед ковром" ',
  ),
  rug,
  news,
  trash: icon("trash"),
  setup: release?.setup ?? repo + "/releases/latest",
  about: release?.about ?? "Для Windows 11, 64 бита",
  features: features
    .map(
      ([i, name, text]) =>
        `<li>${icon(i)}<div><h3>${name}</h3><p>${text}</p></div></li>`,
    )
    .join("\n          "),
}

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, "fonts"), { recursive: true })
writeFileSync(
  join(out, "index.html"),
  readFileSync(join(here, "index.html"), "utf8").replace(
    /\{\{(\w+)\}\}/g,
    (_, name) => {
      if (!(name in fill)) throw new Error("Нечего поставить вместо " + name)
      return fill[name]
    },
  ),
)
for (const name of ["style.css", "script.js", "latest.js"])
  cpSync(join(here, name), join(out, name))
cpSync(join(here, "pictures"), join(out, "pictures"), { recursive: true })
cpSync(join(root, "src/assets/doodles.svg"), join(out, "doodles.svg"))
cpSync(join(root, "src-tauri/icons/mark.svg"), join(out, "mark.svg"))
for (const face of ["dela", "inter"]) {
  for (const part of ["latin", "cyrillic"])
    cpSync(
      join(root, "src/assets", face, part + ".woff2"),
      join(out, "fonts", `${face}-${part}.woff2`),
    )
  cpSync(
    join(root, "src/assets", face, "LICENSE.txt"),
    join(out, "fonts", face + "-LICENSE.txt"),
  )
}
writeFileSync(join(out, ".nojekyll"), "")
console.log(
  "Сайт собран:",
  release
    ? `выпуск ${release.version}`
    : "GitHub не ответил, ссылка ведёт на страницу выпусков",
  "→",
  out,
)
