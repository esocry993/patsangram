import { invoke } from "@tauri-apps/api/core"
import { settings, watch } from "./settings"

// The menu of the icon near the clock is drawn by the program itself, without a page, see
// traymenu.rs. It is told the colours of the theme each time they change.
const names = ["menu", "text", "dim", "line", "press", "accent", "count"]

// "rgb(30, 40, 51)", "rgba(…, 0.1)" or "color(srgb 0.1 0.2 0.3 / 0.5)" as four parts of one.
export function parts(css: string) {
  const all = (css.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number)
  const whole = css.startsWith("color(") ? 1 : 255
  const [r = 0, g = 0, b = 0] = all.map((n) => n / whole)
  return [r, g, b, all[3] ?? 1].map((n) => Math.min(1, Math.max(0, n)))
}

let last = ""
function tell() {
  const probe = document.createElement("i")
  probe.hidden = true
  document.body.append(probe)
  const colours = names.map((name) => {
    probe.style.color = `var(--${name})`
    return [name, parts(getComputedStyle(probe).color)]
  })
  probe.remove()
  const { glass, square, animations, indicator, solid } = settings()
  const look = {
    ...Object.fromEntries(colours),
    glass,
    square,
    indicator,
    // The usual 76 of the slider is 0.8 here: what is behind is softened beforehand.
    solid: 1 - (1 - solid / 100) / 1.2,
    still:
      !animations || matchMedia("(prefers-reduced-motion: reduce)").matches,
  }
  const now = JSON.stringify(look)
  if (now === last) return
  last = now
  void invoke("tray_look", { look }).catch(() => {})
}
export function dressTray() {
  let timer = 0
  // While a colour is being chosen it changes many times in a second.
  const later = () => {
    clearTimeout(timer)
    timer = window.setTimeout(tell, 300)
  }
  watch(later)
  later()
}
