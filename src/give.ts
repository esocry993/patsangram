import type { Upload } from "./Attach"
import { invoke, onLeave } from "./ipc"
import { base64 } from "./native"
import { phone } from "./phone"

const PIECE = 1536 * 1024
export const LARGEST = 2000 * 1024 * 1024

// A file goes to the program piece by piece: whole it would be in the memory several times.
async function give(
  file: Blob,
  name: string,
  chat: number,
  plain: boolean,
  told: (part: number) => void,
) {
  const token = await invoke<string>("file_begin", { name })
  try {
    for (let at = 0; at < file.size; at += PIECE) {
      const data = await base64(file.slice(at, at + PIECE))
      await invoke("file_part", { token, at, data })
      told(Math.min(1, (at + PIECE) / file.size))
    }
    return await invoke<Upload>("file_end", { token, chat, plain })
  } catch (e) {
    void invoke("file_drop", { token }).catch(() => {})
    throw e
  }
}

// The camera of the phone takes photos that are ten times larger than Telegram shows.
const SIDE = 2560
const GLANCE = 1100
type Drawn = { file: Blob; glance: string }
async function redraw(file: File): Promise<Drawn | undefined> {
  if (!/^image\/(?!gif|svg)/.test(file.type)) return
  const whole = await createImageBitmap(file)
  try {
    const { width: w, height: h } = whole
    const draw = (side: number) => {
      const scale = Math.min(1, side / Math.max(w, h))
      const canvas = document.createElement("canvas")
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      const g = canvas.getContext("2d")!
      g.imageSmoothingQuality = "high"
      // A photo for Telegram has nothing to see through.
      g.fillStyle = "#fff"
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.drawImage(whole, 0, 0, canvas.width, canvas.height)
      return canvas
    }
    const glance = draw(GLANCE).toDataURL("image/jpeg", 0.82)
    const known = /jpeg|png/.test(file.type)
    if (known && Math.max(w, h) <= SIDE && file.size < 1_500_000)
      return { file, glance }
    const small = await new Promise<Blob | null>((done) =>
      draw(SIDE).toBlob(done, "image/jpeg", 0.88),
    )
    return {
      file: small && (!known || small.size < file.size) ? small : file,
      glance,
    }
  } finally {
    whole.close()
  }
}

// The photos as they were chosen, by the tokens of the smaller ones.
const chosen = new Map<string, { file: File; token?: string }>()
onLeave(() => chosen.clear())
export const forgetChosen = (files: Upload[]) =>
  files.forEach((f) => chosen.delete(f.token))
// What to send when nothing is to be compressed. The program gets it only now, and once.
export async function untouched(files: Upload[], chat: number) {
  const tokens: string[] = []
  for (const { token } of files) {
    const own = chosen.get(token)
    if (own && !own.token)
      own.token = (
        await give(own.file, own.file.name || "photo.jpg", chat, true, () => {})
      ).token
    tokens.push(own?.token ?? token)
  }
  return tokens
}

export async function handOver(
  file: File,
  chat: number,
  plain: boolean,
  told: (part: number) => void = () => {},
): Promise<Upload> {
  let name = file.name || "image.png"
  // What cannot be drawn goes as it is.
  const drawn =
    phone && !plain ? await redraw(file).catch(() => undefined) : undefined
  const body = drawn?.file ?? file
  if (body !== file) name = name.replace(/\.\w+$/, "") + ".jpg"
  const made = await give(body, name, chat, plain, told)
  if (body !== file) chosen.set(made.token, { file })
  if (made.format === "photo")
    made.preview =
      drawn?.glance ??
      `data:${file.type || "image/png"};base64,${await base64(file)}`
  return made
}
