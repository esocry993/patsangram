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
type Way = { x: number | number[]; y: number | number[] }
type Key = { i: Way; o: Way; to?: unknown; s?: unknown[] }
const one = (n: number | number[]) => (Array.isArray(n) ? n[0] : n)
const many = (n: number | number[]) => (Array.isArray(n) ? n : [n])
// Telegram makes its files smaller: how a key goes on may be written as one number for all
// directions and next to it as a list, {x: 0.5, y: [1, 0, 0]}. The player understands only
// one or the other. With both its sum fails and that part moves in jumps, like the wings of
// the angel bear.
function even(node: unknown) {
  if (!node || typeof node !== "object") return
  if (Array.isArray(node)) {
    if (typeof node[0] === "object") node.forEach(even)
    return
  }
  const { i, o, to, s } = node as Key
  if (i && o && i.x !== undefined && o.x !== undefined) {
    const mixed = [i.x, i.y, o.x, o.y].some(Array.isArray)
    // A way through the picture and a shape have one speed for all of it.
    const whole = !!to || typeof s?.[0] === "object"
    if (mixed)
      for (const way of [i, o]) {
        way.x = whole ? one(way.x) : many(way.x)
        way.y = whole ? one(way.y) : many(way.y)
      }
    return
  }
  for (const name in node) even((node as Record<string, unknown>)[name])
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
  if (/"[xy]":\s*\[/.test(text)) even(data)
  // Without an explicit reference the preceding layer supplies the matte.
  // Layer IDs are not necessarily consecutive, including in precompositions.
  for (const comp of [data, ...(data.assets ?? [])]) {
    const layers = comp.layers
    for (let i = 1; i < layers?.length; i++) {
      const layer = layers[i]
      if (layer.tt && layer.tp == null) layer.tp = layers[i - 1].ind
    }
  }
  return data
}
