// Check the same surface in all eight combinations, then restore the original settings.
exports.checkThemes = async (p, name, target, check) => {
  const original = await p.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.hasAttribute("data-glass")])
  const set = (theme, glass) => p.evaluate(async ([theme, glass]) => {
    const root = document.documentElement
    if (theme) root.dataset.theme = theme
    else delete root.dataset.theme
    root.toggleAttribute("data-glass", glass)
    await new Promise(requestAnimationFrame)
  }, [theme, glass])
  for (const theme of ["dark","light","violet","black"]) {
    for (const glass of [true,false]) {
      await set(theme,glass)
      await check()
      if (process.env.SHOTS) await target.screenshot({ path: process.env.SHOTS + "/" + name + "-" + theme + (glass ? "-glass" : "") + ".png" })
    }
  }
  await set(...original)
}
