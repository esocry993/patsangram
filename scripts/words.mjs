// The interface is written in Russian right in the sources. When the page is built, every
// Russian phrase of src becomes say("phrase"), and words/<language>.json has its translation.
//   "Удалить чат"            → say("Удалить чат")
//   `Осталось ${n} из ${m}`  → say("Осталось {0} из {1}", n, m)
//   n.toLocaleString("ru")   → n.toLocaleString(locale)
// Spaces around a phrase are not a part of it. Rust does the same by hand, see words.rs.
// Used by vite.config.ts and by tests/words.test.mjs, which finds what is not translated.
import ts from "typescript"

const russian = /[а-яё]/i
// Here letters are data, not words.
const data = /(numbers|lang|tongue)\.ts$/
const quote = JSON.stringify

// What JSX makes of a text with line breaks.
const flat = (text) =>
  text
    .split("\n")
    .map((line, i, all) => line.replace(/\r$/, "").replace(i ? /^[ \t]+/ : /^$/, "").replace(i < all.length - 1 ? /[ \t]+$/ : /^$/, ""))
    .filter(Boolean)
    .join(" ")
const entities = { nbsp: "\u00a0", amp: "&", lt: "<", gt: ">", quot: '"' }
const decoded = (text) => text.replace(/&(\w+);/g, (whole, name) => entities[name] ?? whole)

export function translate(code, file) {
  const phrases = []
  if (!russian.test(code) && !/toLocale|Intl\./.test(code)) return { code, phrases }
  if (data.test(file)) return { code, phrases }
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const changes = []
  const say = (text, values = []) => {
    const [, before, phrase, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
    phrases.push(phrase)
    const call = `_say(${[quote(phrase), ...values].join(", ")})`
    return before || after ? `(${[before && quote(before), call, after && quote(after)].filter(Boolean).join(" + ")})` : call
  }
  // The text of a node with everything inside it already changed.
  const inside = (node) => {
    const own = []
    walk(node, own)
    return apply(code, own, node.getStart(source), node.getEnd())
  }
  const walk = (node, list) => {
    const put = (text) => list.push([node.getStart(source), node.getEnd(), text])
    const { parent } = node
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (node.text === "ru" && (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments[0] === node && /\.toLocale\w+$|^Intl\.\w+$/.test(parent.expression.getText(source)))
        return put("_locale")
      if (!russian.test(node.text)) return
      if (ts.isPropertyAssignment(parent) && parent.name === node) throw new Error(`${file}: русское имя свойства ${node.text}`)
      return put(ts.isJsxAttribute(parent) ? `{${say(decoded(node.text))}}` : say(node.text))
    }
    if (ts.isTemplateExpression(node) && russian.test(node.head.text + node.templateSpans.map((s) => s.literal.text).join(""))) {
      const text = node.head.text + node.templateSpans.map((s, i) => `{${i}}` + s.literal.text).join("")
      return put(say(text, node.templateSpans.map((s) => inside(s.expression))))
    }
    if (ts.isJsxText(node)) {
      if (!russian.test(node.text)) return
      const lines = node.text.split("\n").length - 1
      // Line numbers stay as they were.
      return list.push([node.pos, node.end, `{${say(decoded(flat(node.text)))}${"\n".repeat(lines)}}`])
    }
    // A value given back would stop it.
    node.forEachChild((x) => {
      walk(x, list)
    })
  }
  walk(source, changes)
  if (!changes.length) return { code, phrases }
  return {
    code: `import { say as _say, locale as _locale } from "/src/lang.ts";` + apply(code, changes, 0, code.length),
    phrases,
  }
}

function apply(code, changes, start, end) {
  let out = "", at = start
  for (const [from, to, text] of changes.sort((a, b) => a[0] - b[0])) {
    out += code.slice(at, from) + text
    at = to
  }
  return out + code.slice(at, end)
}

// The phrases of Rust: say("…"), say!("…", …) and nothing else in Russian outside the tests.
// A line with "// data" at its end is not said to anybody.
export function rust(code) {
  const phrases = [], bare = []
  const own = code.replace(/\n#\[(?:cfg\()?test\)?\]\n[^;{]*\{[\s\S]*?\n\}(?=\n|$)/g, "").replace(/\n.*\/\/ data(?=\n)/g, "")
  const text = /r#"[\s\S]*?"#|(\bsay!?\(\s*)?"((?:[^"\\]|\\[\s\S])*)"|\/\/.*|'(?:[^'\\]|\\.)'/g
  for (const [, call, raw] of own.matchAll(text)) {
    if (raw === undefined || !russian.test(raw)) continue
    const phrase = raw.replace(/\\\n\s*/g, "").replace(/\\(["\\])/g, "$1").replace(/\\n/g, "\n")
    ;(call ? phrases : bare).push(phrase)
  }
  return { phrases, bare }
}
