// What goes away with its window or its chat keeps its moving pictures until it has gone. Taken
// away at once, a video would fade as the small blurred picture that lies under it. What goes is
// marked in motion.ts.
export function parted(from: Element, end: () => void) {
  if (!from.closest("[data-parting]")) return end()
  const start = performance.now()
  const look = () => {
    if (from.isConnected && performance.now() - start < 3000)
      setTimeout(look, 120)
    else end()
  }
  // It is out of the page for a moment, before it is put back to fade.
  setTimeout(look, 300)
}
