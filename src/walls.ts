import drawing from "./assets/doodles.svg?raw"
import { account } from "./ipc"
import { source } from "./Media"
import type { Settings } from "./settings"

// Pictures are gradients, so they weigh nothing and scale to any window.
export const walls: Record<string, { name: string; css: string }> = {
  auto: {
    name: "По теме",
    css: "radial-gradient(90% 70% at 78% 0%, #14273a, transparent 70%), radial-gradient(80% 70% at 0% 100%, #1a1b38, transparent 65%), #090d12",
  },
  none: { name: "Без обоев", css: "var(--chat)" },
  night: {
    name: "Ночь",
    css: "radial-gradient(120% 90% at 80% 0%, #1c3a56, transparent 60%), radial-gradient(120% 90% at 0% 100%, #23234d, transparent 60%), #0e1621",
  },
  meadow: {
    name: "Луг",
    css: "radial-gradient(70% 65% at 88% 8%, #d6dc95, transparent 75%), radial-gradient(75% 70% at 8% 20%, #8fbf8d, transparent 75%), radial-gradient(75% 70% at 92% 92%, #7db391, transparent 75%), #c4d6a2",
  },
  violet: {
    name: "Сирень",
    css: "radial-gradient(110% 90% at 15% 10%, #59409b, transparent 60%), radial-gradient(110% 90% at 90% 95%, #8a3f72, transparent 60%), #1d1733",
  },
  aurora: {
    name: "Сияние",
    css: "radial-gradient(120% 80% at 10% 0%, #1f7a6d, transparent 60%), radial-gradient(120% 90% at 100% 80%, #2c4f9e, transparent 65%), #0c2230",
  },
  sunset: {
    name: "Закат",
    css: "linear-gradient(160deg, #43306b, #a34a64 55%, #d98a5b)",
  },
  forest: {
    name: "Лес",
    css: "radial-gradient(120% 90% at 0% 0%, #3f6b45, transparent 60%), radial-gradient(120% 90% at 100% 100%, #1f5550, transparent 65%), #16261f",
  },
  sea: {
    name: "Море",
    css: "linear-gradient(165deg, #1f5f8f, #2f8f9d 60%, #7cc3b2)",
  },
  graphite: {
    name: "Графит",
    css: "linear-gradient(170deg, #2b2d31, #17181b)",
  },
  morning: {
    name: "Утро",
    css: "linear-gradient(160deg, #cfe0f1, #dcd6ee 50%, #f3dcd6)",
  },
}
// Little drawings of our own, see scripts/doodles.mjs. White on dark, dark on light.
const pattern = (ink: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(drawing.replace('stroke="#fff"', `stroke="${ink}"`))}")`
const doodles = [pattern("#fff"), pattern("#12301c")]
const LIGHT = ["morning", "meadow"]
export const lighten = (s: Pick<Settings, "wallpaper" | "theme">) =>
  LIGHT.includes(
    s.wallpaper === "auto" && s.theme === "light" ? "meadow" : s.wallpaper,
  )
export const doodle = (s: Pick<Settings, "wallpaper" | "theme">) =>
  doodles[Number(lighten(s))]

export function wallpaper(s: Pick<Settings, "wallpaper" | "theme">) {
  // A picture of the user is kept in the profile, the number only refreshes it.
  if (s.wallpaper.startsWith("own:"))
    return `center / cover url("${source("wallpaper" + (account() ? "-" + account() : ""))}?${s.wallpaper.slice(4)}")`
  // By itself the wallpaper follows the theme.
  const own = s.wallpaper in walls ? s.wallpaper : "auto"
  return walls[own === "auto" && s.theme === "light" ? "meadow" : own].css
}
