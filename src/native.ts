import { invoke, onLeave } from "./ipc"

// Many small requests at once would overflow the queue of the native side.
const waiting: (() => void)[] = []
let running = 0
export async function limited<T>(run: () => Promise<T>): Promise<T> {
  if (running >= 16) await new Promise<void>((next) => waiting.push(next))
  running++
  try {
    return await run()
  } finally {
    running--
    waiting.shift()?.()
  }
}
onLeave(() => {
  running = 0
  waiting.length = 0
})
export const inspect = <T>(request: object) => invoke<T>("inspect", { request })
export const quietly = <T>(request: object) =>
  limited(() => inspect<T>(request))

// One of the reading methods listed in manage.rs, with the answer as Telegram gives it.
export const get = <T>(name: string, args: object = {}) =>
  quietly<T>({ kind: "get", name, args })

export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.readAsDataURL(blob)
  })
}

export async function picture(src: string) {
  const image = new Image()
  image.crossOrigin = "anonymous"
  image.src = src
  await image.decode()
  return image
}
// The clipboard of the browser takes only PNG.
export async function copyImage(src: string) {
  const png = picture(src).then((image) => {
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext("2d")!.drawImage(image, 0, 0)
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error("PNG"))),
        "image/png",
      ),
    )
  })
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
}

// A name, a tag or a command in a message was pressed. See Follow.tsx.
export const WORD = "potsangram.word"
export const go = (word: string) =>
  window.dispatchEvent(new CustomEvent(WORD, { detail: word }))

// The window is a program, not a page: no browser menu, no reload, no printing.
export function native() {
  window.addEventListener("contextmenu", (e) => e.preventDefault())
  window.addEventListener("dragover", (e) => e.preventDefault())
  window.addEventListener("drop", (e) => e.preventDefault())
  window.addEventListener("keydown", (e) => {
    const ctrl = e.ctrlKey || e.metaKey
    if (
      ["F3", "F5", "F7", "BrowserRefresh"].includes(e.key) ||
      (ctrl && ["KeyR", "KeyP", "KeyS", "KeyG", "KeyJ"].includes(e.code)) ||
      (e.altKey && ["ArrowLeft", "ArrowRight"].includes(e.key))
    )
      e.preventDefault()
  })
}
