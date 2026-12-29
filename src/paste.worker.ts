// Only the thumbnail goes back to the page. img-src allows data: but not blob:.
export type Task =
  { file: Blob; side: number } | { file: Blob; compare: Blob[] }

async function thumbnail(file: Blob, side: number) {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const scale = Math.min(1, side / Math.max(width, height))
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    )
    // Keep the readback off the compositor. JPEG is fast for opaque screenshots,
    // but a transparent drawing needs its alpha channel.
    const g = canvas.getContext("2d", { willReadFrequently: true })!
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    let opaque = true
    if (file.type !== "image/jpeg") {
      const pixels = g.getImageData(0, 0, canvas.width, canvas.height).data
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 255) {
          opaque = false
          break
        }
      }
    }
    return await canvas.convertToBlob({
      type: opaque ? "image/jpeg" : "image/webp",
      quality: 0.9,
    })
  } finally {
    bitmap.close()
  }
}

// Only a second paste with matching metadata pays for this comparison.
async function equal(a: Blob, b: Blob) {
  const step = 1024 * 1024
  for (let i = 0; i < a.size; i += step) {
    const [left, right] = await Promise.all(
      [a, b].map(
        async (f) => new Uint8Array(await f.slice(i, i + step).arrayBuffer()),
      ),
    )
    for (let j = 0; j < left.length; j++) if (left[j] !== right[j]) return false
  }
  return true
}

self.onmessage = async ({ data }: MessageEvent<Task>) => {
  try {
    if ("compare" in data) {
      for (const other of data.compare)
        if (await equal(data.file, other)) return self.postMessage(true)
      self.postMessage(false)
    } else self.postMessage(await thumbnail(data.file, data.side))
  } catch {
    self.postMessage(null)
  }
}
