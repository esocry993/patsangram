// Who may see or do something, as Telegram keeps it.
export type Rule = { "@type": string; user_ids?: number[]; chat_ids?: number[] }
export type Who = "all" | "contacts" | "nobody"
const RULE = "userPrivacySettingRule"
const bases: Record<Who, string> = {
  all: RULE + "AllowAll",
  contacts: RULE + "AllowContacts",
  nobody: RULE + "RestrictAll",
}

// The base is the general answer, everything before it are the exceptions.
export function base(rules: Rule[]): Who {
  for (const r of [...rules].reverse()) {
    const who = (Object.keys(bases) as Who[]).find(
      (w) => bases[w] === r["@type"],
    )
    if (who) return who
  }
  return "nobody"
}
export function people(rules: Rule[], allow: boolean) {
  const type = RULE + (allow ? "AllowUsers" : "RestrictUsers")
  return rules
    .filter((r) => r["@type"] === type)
    .flatMap((r) => r.user_ids ?? [])
}
// Exceptions for groups, bots and others that are not shown here stay as they are.
export function compose(
  old: Rule[],
  who: Who,
  always: number[],
  never: number[],
): Rule[] {
  const shown = [
    ...Object.values(bases),
    RULE + "AllowUsers",
    RULE + "RestrictUsers",
  ]
  return [
    ...(never.length
      ? [{ "@type": RULE + "RestrictUsers", user_ids: never }]
      : []),
    ...(always.length
      ? [{ "@type": RULE + "AllowUsers", user_ids: always }]
      : []),
    ...old.filter((r) => !shown.includes(r["@type"])),
    { "@type": bases[who] },
  ]
}
