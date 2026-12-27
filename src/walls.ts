import { source } from "./Media"
import type { Settings } from "./settings"

// Pictures are gradients, so they weigh nothing and scale to any window.
export const walls: Record<string, { name: string; css: string }> = {
  none: { name: "Без обоев", css: "var(--chat)" },
  night: {
    name: "Ночь",
    css: "radial-gradient(120% 90% at 80% 0%, #1c3a56, transparent 60%), radial-gradient(120% 90% at 0% 100%, #23234d, transparent 60%), #0e1621",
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
// Little drawings of our own: a cat, a planet, a cup, a leaf, a note, a star.
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M24 58V34l9 8h14l9-8v24a16 16 0 0 1-32 0ZM34 52v1M46 52v1M37 60q3 3 6 0"/><circle cx="142" cy="42" r="15"/><path d="M120 50q22 6 45-16"/><path d="M194 92h26v14a13 13 0 0 1-26 0ZM220 95h5a5 5 0 0 1 0 11h-6M202 84q-3-4 0-8M211 84q-3-4 0-8"/><path d="M92 128q-4-26 26-30 4 28-26 30Zm0 0q6-14 16-20"/><path d="M34 142v-26l20-5v25"/><circle cx="28" cy="142" r="6"/><circle cx="48" cy="136" r="6"/><path d="m160 138 5 11 12 1-9 8 3 12-11-6-10 6 2-12-9-8 12-1Z"/><path d="M34 206c-14-10-12-24-2-24 5 0 7 4 8 7 1-3 3-7 8-7 10 0 12 14-2 24l-6 5Z"/><path d="M96 190h34v24H96zM96 192l17 13 17-13"/><path d="M202 188a14 14 0 1 0 14 18 12 12 0 0 1-14-18Z"/></svg>`
export const doodles = `url("data:image/svg+xml,${encodeURIComponent(drawing)}")`

export function wallpaper(s: Pick<Settings, "wallpaper">) {
  // A picture of the user is kept in the profile, the number only refreshes it.
  if (s.wallpaper.startsWith("own:"))
    return `center / cover url("${source("wallpaper")}?${s.wallpaper.slice(4)}")`
  return (walls[s.wallpaper] ?? walls.night).css
}
