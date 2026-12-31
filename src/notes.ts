// CHANGELOG.md by versions, the newest first.
export const chapters = (markdown: string) =>
  markdown
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [head, ...rest] = part.split(/\r?\n/)
      const [version, date = ""] = head.split(" · ").map((x) => x.trim())
      // 0.9.2.1 has four numbers.
      const small = version.split(".").length > 3
      return { version, date, small, lines: notes(rest.join("\n")) }
    })

// The page of a release is in Russian, the other languages lie below it in comments. They
// are made by scripts/notes.mjs.
export const told = (page: string, lang: string) => {
  const part = (lang: string) =>
    new RegExp(`<!-- ${lang}\\s([\\s\\S]*?)-->`).exec(page)?.[1]
  // A language that is not there reads English, but never Russian.
  return notes(lang === "ru" ? page : (part(lang) ?? part("en") ?? ""))
}
// The list of changes of a release, as it is written on GitHub: headings, points, text.
export type Line = { kind: "head" | "point" | "text"; text: string }
export function notes(markdown: string): Line[] {
  const lines: Line[] = []
  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    const [, head] = /^#{1,6}\s+(.+)/.exec(raw) ?? []
    const [, point] = /^\s*[-*+]\s+(.+)/.exec(raw) ?? []
    const text = (head ?? point ?? raw)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|`)(.+?)\1/g, "$2")
      .trim()
    // Below a line there are only files and sums, they say nothing to a reader.
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(raw.trim())) break
    if (text)
      lines.push({ kind: head ? "head" : point ? "point" : "text", text })
  }
  return lines
}
