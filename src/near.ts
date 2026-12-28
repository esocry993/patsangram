// The part that scrolls around an element. Margins count from it: measured from the window
// they would do nothing inside of a list, which cuts off everything beyond its own edge.
export function scroller(target: Element) {
  let root = target.parentElement
  while (root && !/auto|scroll/.test(getComputedStyle(root).overflowY))
    root = root.parentElement
  return root
}
// Calls when the end of a long list comes near.
export function whenNear(target: Element, margin: number, act: () => void) {
  const watcher = new IntersectionObserver(
    // Several changes can come at once, only the last one is true now.
    (all) => all.at(-1)!.isIntersecting && act(),
    { root: scroller(target), rootMargin: `${margin}px` },
  )
  watcher.observe(target)
  return () => watcher.disconnect()
}
