import { invoke } from "@tauri-apps/api/core"

// The pictures of the emoji may come while the program is open, see emoji.rs. The font is read
// before it takes the place of the former one, so nothing blinks.
export async function freshEmoji() {
  const path = await invoke<string | null>("emoji").catch(() => null)
  if (!path) return
  for (const own of [...document.fonts].filter((f) =>
    /Potsangram (Emoji|Keycaps)/.test(f.family),
  )) {
    const next = new FontFace(own.family, `url("${path}?new")`, {
      unicodeRange: own.unicodeRange,
    })
    // What nobody has needed so far is read when it is needed.
    if (own.status !== "unloaded") await next.load()
    document.fonts.add(next)
  }
}
