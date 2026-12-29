// Original small TGS clips. Compare worker pixels with the SVG renderer in a separate page.
const assert = require("node:assert/strict")
const { gzipSync } = require("node:zlib")
const k = (k) => ({ a: 0, k })
const ks = { p: k([0, 0]), a: k([0, 0]), s: k([100, 100]), r: k(0), o: k(100) }
const rect = (x = 50, w = 80) => ({
  ty: "rc",
  p: k([x, 50]),
  s: k([w, 60]),
  r: k(4),
  d: 1,
})
const fill = (c = [1, 0, 0]) => ({ ty: "fl", c: k([...c, 1]), o: k(100), r: 1 })
const layer = (ind, shapes, more) => ({
  ty: 4,
  ind,
  ip: 0,
  op: 60,
  st: 0,
  sr: 1,
  ks: {
    ...ks,
    p: {
      a: 1,
      k: [
        { t: 0, s: [0, 0], i: { x: 0.5, y: 1 }, o: { x: 0.5, y: 0 } },
        { t: 59, s: [3, 2] },
      ],
    },
  },
  shapes,
  ...more,
})
const group = (...items) => ({ ty: "gr", it: [...items, { ty: "tr", ...ks }] })
const clip = (layers, assets = []) => ({
  v: "5.9.0",
  fr: 60,
  ip: 0,
  op: 60,
  w: 100,
  h: 100,
  layers,
  assets,
})
const matte = (tt, ind = 2, td = 1) =>
  clip([
    layer(1, [rect(30, 40), fill([1, 1, 1])], { td }),
    layer(ind, [rect(), fill()], { tt }),
    layer(ind + 1, [rect(), fill([0, 0, 1])]),
  ])
const path = {
  c: true,
  v: [
    [10, 20],
    [50, 20],
    [50, 80],
    [10, 80],
  ],
  i: Array(4).fill([0, 0]),
  o: Array(4).fill([0, 0]),
}
const gradient = (t, alpha) => ({
  ty: "gf",
  t,
  o: k(100),
  s: k([10, 50]),
  e: k([90, 50]),
  h: k(0),
  a: k(0),
  g: { p: 2, k: k([0, 1, 0, 0, 1, 0, 0, 1, ...alpha]) },
})
const cases = {
  ellipse: clip([
    layer(1, [{ ty: "el", p: k([50, 50]), s: k([60, 36]), d: 1 }, fill()]),
  ]),
  rounded: clip([
    layer(1, [{ ty: "sh", ks: k(path) }, { ty: "rd", r: k(8) }, fill()]),
  ]),
  multiply: clip([
    layer(1, [rect(30, 36), fill([1, 1, 0])], { bm: 1 }),
    layer(2, [rect(), fill([0, 1, 1])]),
  ]),
  parent: clip([
    layer(1, [rect(32, 32), fill()], { parent: 2 }),
    layer(2, [], { ty: 3, ks: { ...ks, p: k([12, 8]) } }),
  ]),
  groups: clip([
    layer(1, [group(rect(32, 32), fill()), group(rect(), fill([0, 1, 0]))]),
  ]),
  precomp: clip(
    [layer(1, [], { ty: 0, refId: "box", w: 100, h: 100 })],
    [{ id: "box", layers: [layer(1, [rect(), fill()])] }],
  ),
  alpha: matte(1),
  inverse: matte(2),
  luma: matte(3),
  sparse: matte(1, 7),
  implicit: matte(1, 2, 0),
  gradient: clip([layer(1, [rect(), gradient(1, [0, 1, 0.5, 0, 1, 1])])]),
  radial: clip([layer(1, [rect(), gradient(2, [0, 0, 0.8, 1])])]),
  faint: clip([
    layer(1, [rect(), { ...fill(), o: k(40) }], { ks: { ...ks, o: k(50) } }),
  ]),
  "gradient stroke": clip([
    layer(1, [
      rect(50, 60),
      {
        ...gradient(1, [0, 1, 1, 1]),
        ty: "gs",
        lc: 1,
        lj: 1,
        w: {
          a: 1,
          k: [
            { t: 0, s: [14], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 59, s: [20] },
          ],
        },
      },
    ]),
  ]),
  trim: clip([
    layer(1, [
      { ty: "sh", ks: k(path) },
      { ty: "st", c: k([1, 0, 0, 1]), w: k(8), lc: 1, lj: 1, o: k(100) },
      { ty: "tm", s: k(0), e: k(50), o: k(0), m: 1 },
    ]),
  ]),
  // Outside the TGS authoring subset, also exercise a plain additive mask and a union.
  mask: clip([
    layer(1, [rect(), fill()], {
      hasMask: true,
      masksProperties: [
        { mode: "a", inv: false, pt: k(path), o: k(100), x: k(0) },
      ],
    }),
  ]),
  union: clip([
    layer(1, [rect(34, 44), rect(64, 44), { ty: "mm", mm: 2 }, fill()]),
  ]),
}
module.exports = {
  async "gift vector layers match Lottie SVG"(p) {
    const fs = require("node:fs")
    const assets = require("node:path").join(
      process.env.DIST || "dist",
      "assets",
    )
    const worker = fs
      .readdirSync(assets)
      .find((x) => /^reel\.worker-.*\.js$/.test(x))
    const reference = await p.context().browser().newPage()
    await reference.addScriptTag({
      path: require.resolve("lottie-web/build/player/lottie_light.js"),
    })
    const failures = []
    for (const [name, data] of Object.entries(cases)) {
      const src = "tgs:" + gzipSync(JSON.stringify(data)).toString("base64")
      const actual = await p.evaluate(
        async ([worker, src]) => {
          const w = new Worker("/assets/" + worker, { type: "module" })
          const img = await new Promise((ok, bad) => {
            w.onerror = () => bad(Error("worker"))
            w.onmessage = (e) => ok(e.data.picture)
            w.postMessage({ kind: "picture", id: 1, src, side: 100 })
          })
          w.terminate()
          if (!img) return []
          const c = document.createElement("canvas")
          c.width = c.height = 100
          const g = c.getContext("2d")
          g.drawImage(img, 0, 0)
          img.close()
          return [...g.getImageData(0, 0, 100, 100).data]
        },
        [worker, src],
      )
      const expected = await reference.evaluate(
        async (data) => {
          const div = document.body.appendChild(document.createElement("div"))
          const item = lottie.loadAnimation({
            container: div,
            renderer: "svg",
            animationData: data,
            loop: false,
            autoplay: false,
          })
          if (!item.isLoaded)
            await new Promise((ok) => item.addEventListener("DOMLoaded", ok))
          item.goToAndStop(0, true)
          const img = new Image()
          img.src =
            "data:image/svg+xml;charset=utf-8," +
            encodeURIComponent(
              new XMLSerializer().serializeToString(div.querySelector("svg")),
            )
          await img.decode()
          const g = document.createElement("canvas").getContext("2d")
          g.drawImage(img, 0, 0, 100, 100)
          item.destroy()
          div.remove()
          return [...g.getImageData(0, 0, 100, 100).data]
        },
        JSON.parse(JSON.stringify(data)),
      )
      // Allow edge antialiasing, compare premultiplied colours even in translucent pixels.
      let wrong = 0,
        ink = 0
      for (let i = 0; i < expected.length; i += 4) {
        const a = actual[i + 3],
          b = expected[i + 3]
        if (b > 10) ink++
        if (
          Math.abs(a - b) > 12 ||
          [0, 1, 2].some(
            (j) => Math.abs(actual[i + j] * a - expected[i + j] * b) > 12 * 255,
          )
        )
          wrong++
      }
      if (!actual.length || !ink || wrong > 120)
        failures.push({ name, wrong, ink, size: actual.length })
    }
    await reference.close()
    assert.deepEqual(failures, [])
  },
}
