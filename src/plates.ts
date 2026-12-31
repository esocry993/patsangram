// The plates of glass over a chat as a picture for a mask. The messages are always seen through
// them, in rest and while one chat takes the place of another, and in the gaps between the
// plates there is only the wallpaper.
const PLATES =
  ".chat-head > *, .pinned, .player-bar, .composer .line-pill, .composer .round:not(.line-pill *), .composer > p, .keys button, .read-only, .pick-bar"

const round = (el: Element, width: number) => {
  const { borderTopLeftRadius: r } = getComputedStyle(el)
  return r.endsWith("%") ? (parseFloat(r) / 100) * width : parseFloat(r)
}
export function plates(chat: HTMLElement) {
  let shapes = ""
  // Where the lowest plate over the messages ends and the highest one under them begins.
  let [above, below] = [0, chat.clientHeight]
  for (const el of chat.querySelectorAll<HTMLElement>(PLATES)) {
    const [w, h] = [el.offsetWidth, el.offsetHeight]
    if (!w || !h || el.closest(".leaving, .covering, .ebbing")) continue
    // Buttons that are scrolled would leave their places in the picture.
    const keys = el.closest(".keys")
    if (keys && keys.scrollHeight > keys.clientHeight + 1) continue
    let [x, y] = [0, 0]
    // Not the box on the screen: a plate that is still on its way is meant where it will stand.
    for (let e: HTMLElement | null = el; e && e !== chat;)
      ((x += e.offsetLeft),
        (y += e.offsetTop),
        (e = e.offsetParent as HTMLElement))
    if (el.closest(".composer, .read-only, .pick-bar"))
      below = Math.min(below, y)
    else above = Math.max(above, y + h)
    const r = Math.min(round(el, w), w / 2, h / 2)
    shapes += `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='${r}'/>`
  }
  return { shapes, above, below: chat.clientHeight - below }
}
export const pictured = (shapes: string) =>
  shapes
    ? `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg'>${shapes}</svg>`)}")`
    : "none"
