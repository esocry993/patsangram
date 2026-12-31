import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import tailwind from "@tailwindcss/vite"
import { translate } from "./scripts/words.mjs"

// The folder local is for a build of one's own: another name (name.txt) and another
// emoji font (emoji.ttf). It is in .gitignore and never gets into a release. PLAIN=1 leaves it out.
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const local = (name: string) => (!process.env.PLAIN && existsSync(at("local/" + name)) ? at("local/" + name) : "")
const name =
  (local("name.txt") && readFileSync(local("name.txt"), "utf8").replace(/^\ufeff/, "").trim()) ||
  "Potsangram"


export default defineConfig({
  // lottie-web 5.13.0's Canvas build never calls the luma loader factory and
  // skips opacity stops unless they coincide with colour stops. It also draws
  // with the opacity of the shape alone when its layer is translucent too, and
  // never updates an animated width or dash of a gradient stroke. Keep the
  // adapter local to the worker and fail loudly if the pinned build changes.
  worker: {
    plugins: () => [{
      name: "lottie-canvas",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith("/lottie-web/build/player/lottie_light_canvas.js")) return
        const loader = "var assetLoader = function () {"
        const colours = "var len = styleData.g.p;"
        const alpha = /if \(this\.currentOpacity !== op\) \{\s*this\.nativeContext\.globalAlpha = op;\s*this\.currentOpacity = op;/
        const stroke = /(styleElem\.coOp = itemData\.o\.v \* groupTransform\.opacity;)(\s*\};\s*CVShapeElement\.prototype\.renderStroke)/
        if (![loader, colours].every((x) => code.includes(x)) || !alpha.test(code) || !stroke.test(code))
          this.error("Check the Lottie canvas adapter")
        return code
          .replace(alpha, `if (this.currentOpacity !== currentOpacity) {
            this.nativeContext.globalAlpha = currentOpacity;
            this.currentOpacity = currentOpacity;`)
          .replace(stroke, `$1
            if (styleData.ty === "gs") {
              styleElem.wi = itemData.w.v;
              if (itemData.d) {
                styleElem.da = itemData.d.dashArray;
                styleElem.do = itemData.d.dashoffset[0];
              }
            }$2`)
          .replace(loader, "lumaLoader = lumaLoader(); " + loader)
          .replace(colours, colours + `
            if (itemData.g._hasOpacity && !itemData.g._collapsable) {
              globalThis.gradientStops(grd, itemData.g.c, itemData.g.o);
              len = 0;
            }`)
      },
    }],
  },
  plugins: [
    tailwind(),
    // The phrases of the page in the chosen language, see scripts/words.mjs.
    {
      name: "words",
      enforce: "pre",
      transform(code, id) {
        const file = id.replaceAll("\\", "/").split("?")[0]
        if (/\/src\/[^/]+\.tsx?$/.test(file)) return { code: translate(code, file).code, map: null }
      },
    },
    { name: "app-name", transformIndexHtml: (html) => html.replace("%APP_NAME%", name) },
  ],
  define: { __APP_NAME__: JSON.stringify(name), __OWN_EMOJI__: !!local("emoji.ttf") },
  resolve: {
    alias: {
      "@emoji": local("emoji.ttf") || at("src/assets/emoji.ttf"),
    },
  },
  publicDir: "src-tauri/icons",
})
