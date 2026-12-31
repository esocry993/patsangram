import { latest } from "./latest.js"

// Whose screen is shown in the example.
const demo = document.querySelector(".demo")
for (const button of demo.querySelectorAll("[data-to]"))
  button.addEventListener("click", () => {
    demo.dataset.side = button.dataset.to
    for (const other of demo.querySelectorAll("[data-to]"))
      other.ariaPressed = String(other === button)
  })

// The glass: one picture gives way to the other.
const range = document.querySelector(".window input")
const clear = document.querySelector(".window .clear")
const thick = () => {
  clear.style.opacity = 1 - range.value / 100
  range.style.setProperty("--at", range.value + "%")
}
range.addEventListener("input", thick)
thick()

// The page may have been built before the newest release.
const release = await latest()
if (release) {
  for (const link of document.querySelectorAll("[data-get]"))
    link.href = release.setup
  document.querySelector("[data-about]").textContent = release.about
}
