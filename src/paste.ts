import type { Upload } from "./Attach"
import { account, invokeFor } from "./ipc"
import type { Task } from "./paste.worker"

// Keep the worker for the next photo in the same batch.
const idle: Worker[] = []
let rest = 0
function recycle(worker: Worker) {
  worker.onmessage = null
  worker.onerror = null
  idle.push(worker)
  clearTimeout(rest)
  rest = window.setTimeout(
    () => idle.splice(0).forEach((w) => w.terminate()),
    2000,
  )
}
function work<T>(task: Task, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted()
    const worker =
      idle.pop() ??
      new Worker(new URL("./paste.worker.ts", import.meta.url), {
        type: "module",
      })
    const cancel = () => {
      signal?.removeEventListener("abort", cancel)
      worker.terminate()
      reject(Error("file"))
    }
    signal?.addEventListener("abort", cancel)
    worker.onerror = cancel
    worker.onmessage = ({ data }) => {
      signal?.removeEventListener("abort", cancel)
      recycle(worker)
      if (data == null) reject(Error("file"))
      else resolve(data)
    }
    try {
      worker.postMessage(task)
    } catch {
      cancel()
    }
  })
}

// No full-size data address on the page. Small images need no decoding here.
export async function preview(file: Blob, many: boolean, signal?: AbortSignal) {
  try {
    const small =
      file.size < 500_000 && /^image\/(png|jpeg|webp)$/.test(file.type)
        ? file
        : await work<Blob>({ file, side: many ? 480 : 1100 }, signal)
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(reader.error)
      reader.onload = () => resolve(String(reader.result))
      reader.readAsDataURL(small)
    })
  } catch {
    return null
  }
}

// A request is read in the thread of the window, a big one would stop it. See handed.rs.
const PIECE = 256 * 1024
// WebView2 tells the program where a file from the disk lies. The page never learns it.
type Bridge = {
  postMessageWithAdditionalObjects?: (message: string, objects: File[]) => void
}
const bridge = () =>
  (globalThis as { chrome?: { webview?: Bridge } }).chrome?.webview
export const reaches = () => !!bridge()?.postMessageWithAdditionalObjects
function hand(id: string, file: File) {
  if (!reaches()) return false
  try {
    bridge()!.postMessageWithAdditionalObjects!(id, [file])
    return true
  } catch {
    return false
  }
}

// Capture the account before reading the file, including time spent in the queue.
export async function stage(
  chat: number,
  name: string,
  file: Blob,
  slot = account(),
  signal?: AbortSignal,
) {
  const id = `${Date.now()}-${Math.random()}`
  if (file instanceof File && hand(id, file)) {
    const args = { chat, id, name }
    const taken = await invokeFor<Upload | null>(slot, "take_file", args)
    if (taken) return taken
  }
  for (let at = 0; ; at += PIECE) {
    signal?.throwIfAborted()
    const piece = await file.slice(at, at + PIECE).arrayBuffer()
    signal?.throwIfAborted()
    const made = await invokeFor<Upload | null>(
      slot,
      "paste_file",
      new Uint8Array(piece),
      {
        chat: String(chat),
        name: encodeURIComponent(name),
        id,
        at: String(at),
        size: String(file.size),
      },
    )
    if (made) return made
  }
}
export function drop(slot: number, chat: number, token: string) {
  void invokeFor(slot, "messaging", {
    command: { kind: "discard", chat, token },
  }).catch(() => {})
}

// Bound the number of large buffers and decoded photos alive at once.
const waiting: (() => void)[] = []
let active = 0
async function run<T>(task: () => Promise<T>) {
  if (active >= 2) await new Promise<void>((next) => waiting.push(next))
  active++
  try {
    return await task()
  } finally {
    active--
    waiting.shift()?.()
  }
}

export type Pending = {
  batch: Set<File>
  cancel: () => void
  // A duplicate has no place in the message. A failure stops the whole send.
  ready: Promise<Upload | undefined | null>
}
let next = 0
export function prepare(
  chat: number,
  file: File,
  many: boolean,
  batch: Set<File>,
  previous: File[],
  show: (token: string, preview?: string) => void,
): Upload {
  const slot = account()
  const token = "pending-" + ++next
  const name = file.name || "image.png"
  const photo =
    file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(name)
  const matches = previous.filter(
    (f) => f.name === file.name && f.size === file.size && f.type === file.type,
  )
  batch.add(file)
  const controller = new AbortController()
  const { signal } = controller
  let staged: Upload | undefined
  function cancel() {
    batch.delete(file)
    controller.abort()
    if (staged) drop(slot, chat, staged.token)
  }
  const ready = run(async () => {
    signal.throwIfAborted()
    if (matches.length) {
      if (await work<boolean>({ file, compare: matches }, signal))
        return undefined
      signal.throwIfAborted()
      show(token)
    }
    const small =
      photo && file.size <= 10 * 1024 * 1024
        ? preview(file, many, signal)
        : undefined
    void small?.then((src) => {
      if (src && !staged && !signal.aborted) show(token, src)
    })
    staged = await stage(chat, name, file, slot, signal)
    if (signal.aborted) {
      drop(slot, chat, staged.token)
      return undefined
    }
    staged.row = token
    if (staged.format === "photo")
      staged.preview = await (small ?? preview(file, many, signal))
    return signal.aborted ? undefined : staged
  }).catch(() => {
    batch.delete(file)
    if (signal.aborted) return undefined
    controller.abort()
    return null
  })
  return {
    name,
    token,
    size: file.size,
    format: photo ? "photo" : "file",
    checking: !!matches.length,
    pending: { batch, ready, cancel },
  }
}
