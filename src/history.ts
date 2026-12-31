import type { Entity } from "./format"
import type { Message } from "./inbox"
import { locale } from "./lang.ts"

// The history of a chat as pages for a browser, without scripts and outside requests.
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  )
const tags: Record<string, string> = {
  Bold: "b",
  Italic: "i",
  Underline: "u",
  Strikethrough: "s",
  Code: "code",
  Pre: "pre",
  PreCode: "pre",
  BlockQuote: "blockquote",
  ExpandableBlockQuote: "blockquote",
}
// Styles can overlap, so the text is cut at every edge and each piece is dressed alone.
export function dress(text: string, entities: Entity[]) {
  const edges = [
    ...new Set([
      0,
      text.length,
      ...entities.flatMap((e) => [e.offset, e.offset + e.length]),
    ]),
  ].sort((a, b) => a - b)
  let html = ""
  for (let i = 0; i + 1 < edges.length; i++) {
    const [from, to] = [edges[i], edges[i + 1]]
    let part = escape(text.slice(from, to)).replace(/\n/g, "<br>")
    for (const e of entities) {
      if (e.offset > from || e.offset + e.length < to) continue
      const name = e.type["@type"].replace("textEntityType", "")
      if (tags[name]) part = `<${tags[name]}>${part}</${tags[name]}>`
      const raw = text.slice(e.offset, e.offset + e.length)
      const url =
        name === "TextUrl"
          ? String(e.type.url)
          : name === "Url"
            ? raw.includes("://")
              ? raw
              : "https://" + raw
            : ""
      if (/^https?:\/\//i.test(url))
        part = `<a href="${escape(url)}" rel="noreferrer">${part}</a>`
    }
    html += part
  }
  return html
}

const style = `body{margin:0;background:#0e1621;color:#f5f7f9;font:15px/1.4 "Segoe UI",sans-serif}main{max-width:720px;margin:auto;padding:24px 16px}h1{font-size:20px}a{color:#5eb5f7}.day{text-align:center;color:#8393a3;margin:18px 0 8px}.m{margin:6px 0;padding:8px 12px;border-radius:12px;background:#182533;width:fit-content;max-width:80%;overflow-wrap:anywhere}.out{margin-left:auto;background:#2b5278}.m>b{color:#5eb5f7;display:block}.m time{color:#8393a3;font-size:12px;margin-left:8px}.m img,.m video{max-width:100%;border-radius:8px;display:block}blockquote{margin:0;padding-left:8px;border-left:3px solid #5eb5f7}nav{display:flex;gap:16px;justify-content:center;padding:16px}`
const media = (m: Message, name: string) => {
  const src = "files/" + encodeURIComponent(name)
  const kind = m.attachment!.kind
  if (kind === "photo") return `<a href="${src}"><img src="${src}" alt=""></a>`
  if (["video", "gif", "round"].includes(kind))
    return `<video src="${src}" controls preload="none"></video>`
  if (["voice", "audio"].includes(kind))
    return `<audio src="${src}" controls preload="none"></audio>`
  return `<a href="${src}">${escape(m.attachment!.name)}</a>`
}
export const pageName = (i: number) => `messages${i ? i + 1 : ""}.html`
export function page(
  title: string,
  messages: Message[],
  files: Map<number, string>,
  index: number,
  count: number,
) {
  let day = ""
  const rows = messages.map((m) => {
    const date = new Date(m.date * 1000)
    const today = date.toLocaleDateString("ru", {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    const divider = today === day ? "" : `<div class="day">${today}</div>`
    day = today
    const time = date.toLocaleTimeString("ru", {
      hour: "2-digit",
      minute: "2-digit",
    })
    const file = files.get(m.id)
    const own = m.plain || m.caption
    const text = own
      ? dress(m.caption ?? m.text, m.entities)
      : file
        ? ""
        : `<i>${escape(m.text)}</i>`
    return (
      divider +
      (m.service
        ? `<div class="day">${escape(m.text)}</div>`
        : `<div class="m${m.out ? " out" : ""}" id="m${m.id}">` +
          (m.out ? "" : `<b>${escape(m.sender)}</b>`) +
          (file ? media(m, file) : "") +
          text +
          `<time>${time}</time></div>`)
    )
  })
  const links = [
    index > 0 && `<a href="${pageName(index - 1)}">Раньше</a>`,
    index + 1 < count && `<a href="${pageName(index + 1)}">Позже</a>`,
  ].filter(Boolean)
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>${style}</style></head><body><main><h1>${escape(title)}</h1>${rows.join("\n")}<nav>${links.join("")}</nav></main></body></html>`
}
