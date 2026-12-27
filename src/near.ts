// Calls when the end of a long list comes near. The margin counts from the part that
// scrolls: measured from the window it would do nothing inside of a dialog.
export function whenNear(target: Element, margin: number, act: () => void) {
  let root = target.parentElement
  while (root && !/auto|scroll/.test(getComputedStyle(root).overflowY))
    root = root.parentElement
  const watcher = new IntersectionObserver(
    // Several changes can come at once, only the last one is true now.
    (all) => all.at(-1)!.isIntersecting && act(),
    { root, rootMargin: `${margin}px` },
  )
  watcher.observe(target)
  return () => watcher.disconnect()
}
