import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import tailwind from "@tailwindcss/vite"

// The folder local is for a build of one's own: another name (name.txt) and another
// emoji font (emoji.ttf). It is in .gitignore and never gets into a release.
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const local = (name: string) => (existsSync(at("local/" + name)) ? at("local/" + name) : "")
const name =
  (local("name.txt") && readFileSync(local("name.txt"), "utf8").replace(/^\ufeff/, "").trim()) ||
  "Поцанграмм"

export default defineConfig({
  plugins: [
    tailwind(),
    { name: "app-name", transformIndexHtml: (html) => html.replace("%APP_NAME%", name) },
  ],
  define: { __APP_NAME__: JSON.stringify(name), __OWN_EMOJI__: !!local("emoji.ttf") },
  resolve: {
    alias: {
      // The iPhone draws emoji itself, the font would only make the program heavier.
      "@emoji": process.env.PHONE
        ? at("src-tauri/icons/mark.svg")
        : local("emoji.ttf") || at("src/assets/emoji.ttf"),
    },
  },
  publicDir: "src-tauri/icons",
})
