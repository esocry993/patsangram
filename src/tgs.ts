export function bytes(raw: string) {
  return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
}
export async function unzip(raw: string) {
  const stream = new Blob([bytes(raw)])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
  const reader = stream.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 4 * 1024 * 1024) {
      await reader.cancel()
      throw Error("Size")
    }
    parts.push(value)
  }
  return new Blob(parts)
}
export async function unpackTgs(raw: string) {
  const text = await (await unzip(raw)).text()
  // To look at every key is slow, names like these have to be written in the text.
  if (/__proto__|prototype|constructor|\\u/.test(text))
    JSON.parse(text, (key) => {
      if (["__proto__", "prototype", "constructor"].includes(key))
        throw Error("Invalid property")
    })
  const data = JSON.parse(text)
  // Telegram animations are self-contained vector compositions.
  if (
    !Array.isArray(data.layers) ||
    data.segments ||
    data.fonts ||
    data.assets?.some((a: { p?: string; u?: string }) => a.p || a.u) ||
    !(
      data.w > 0 &&
      data.w <= 1024 &&
      data.h > 0 &&
      data.h <= 1024 &&
      data.fr > 0 &&
      data.fr <= 120 &&
      data.op - data.ip <= 600
    )
  )
    throw Error("Invalid animation")
  return data
}
