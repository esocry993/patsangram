import { invoke } from "@tauri-apps/api/core"

// The pictures of the emoji may come while the program is open, and better ones after them, see
// emoji.rs. A font is read before it takes the place of the former one, so nothing blinks.
export async function freshEmoji() {
  const own = [...document.fonts].filter((f) =>
    /Potsangram (Emoji|Keycaps)/.test(f.family),
  )
  let now: FontFace[] = []
  for (let seen = 0; ; ) {
    const news = await invoke<[number, string] | null>("emoji", { after: seen })
    if (!news) return
    seen = news[0]
    const next = own.map(
      (f) =>
        new FontFace(f.family, `url("${news[1]}?${seen}")`, {
          unicodeRange: f.unicodeRange,
        }),
    )
    try {
      // What nobody has needed so far is read when it is needed.
      await Promise.all(
        next.filter((_, i) => own[i].status !== "unloaded").map((f) => f.load()),
      )
    } catch {
      continue
    }
    next.forEach((f) => document.fonts.add(f))
    now.forEach((f) => document.fonts.delete(f))
    now = next
  }
}
