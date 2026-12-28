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
        data[i + 3] = 0.3 * (data[i] + data[i + 1] + data[i + 2])
      g.putImageData(picture, 0, 0)
    },
  }
  return Object.assign(canvas, { getContext: () => own })
}
Object.assign(globalThis, {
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
