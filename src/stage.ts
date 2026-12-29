// The player of animations looks for a page around it, a worker has none. Only what the
// player touches is here: it draws on a canvas that is given to it.
const nothing = () => ({
  style: {},
  setAttribute() {},
  appendChild() {},
})
// The mask by brightness is made with a filter of the page. The same is counted here.
function byLight() {
  const canvas = new OffscreenCanvas(1, 1)
  const g = canvas.getContext("2d", { willReadFrequently: true })!
  const own = {
    filter: "",
    fillStyle: "",
    fillRect() {},
    drawImage(from: CanvasImageSource) {
      const { width, height } = canvas
      if (!width || !height) return
      g.clearRect(0, 0, width, height)
      g.drawImage(from, 0, 0)
      const picture = g.getImageData(0, 0, width, height)
      const { data } = picture
      for (let i = 0; i < data.length; i += 4)
        data[i + 3] =
          (data[i + 3] / 255) *
          (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
      g.putImageData(picture, 0, 0)
    },
  }
  return Object.assign(canvas, { getContext: () => own })
}
// Both series are ordered by position, in percent. Evaluate the two ramps
// at their combined stops, after Lottie interpolates this frame's keyframes.
function gradientStops(
  g: CanvasGradient,
  c: Uint8ClampedArray,
  a: Float32Array,
) {
  let i = 0,
    j = 0
  while (i < c.length || j < a.length) {
    const x = Math.min(c[i] ?? Infinity, a[j] ?? Infinity)
    if (!Number.isFinite(x)) throw Error("Invalid gradient")
    const sample = (
      values: ArrayLike<number>,
      at: number,
      step: number,
      channel: number,
    ) => {
      if (!at) return values[channel]
      const before = values[at - step + channel]
      if (at >= values.length) return before
      const left = values[at - step]
      const t = x === values[at] ? 1 : (x - left) / (values[at] - left)
      return before + (values[at + channel] - before) * t
    }
    const rgb = [1, 2, 3].map((n) => sample(c, i, 4, n))
    g.addColorStop(
      x / 100,
      "rgba(" + rgb.join(",") + "," + sample(a, j, 2, 1) + ")",
    )
    if (x === c[i]) i += 4
    if (x === a[j]) j += 2
  }
}
Object.assign(globalThis, {
  gradientStops,
  window: globalThis,
  document: {
    readyState: "complete",
    createElement: (tag: string) => (tag === "canvas" ? byLight() : nothing()),
    createElementNS: nothing,
    getElementsByClassName: () => [],
    getElementsByTagName: () => [],
    querySelectorAll: () => [],
    body: nothing(),
  },
})
export {}
