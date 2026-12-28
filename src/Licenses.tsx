import { useEffect, useState } from "react"
import { OWN_EMOJI } from "./brand"

type Part = { name: string; license: string; text: string }

// What the page itself is made of. The texts of everything, together with the parts written
// in Rust, are put next to the program by scripts/licenses.mjs.
const page: Part[] = [
  ["React", "MIT", "Meta Platforms, Inc. and affiliates"],
  ["React Virtuoso", "MIT", "Petyo Ivanov"],
  [
    "Tauri",
    "MIT / Apache-2.0",
    "Tauri Programme within The Commons Conservancy",
  ],
  ["Tailwind CSS", "MIT", "Tailwind Labs, Inc."],
  ["lottie-web", "MIT", "Bodymovin"],
  ["jsQR", "Apache-2.0", "Cosmo Wolfe"],
].map(([name, license, who]) => ({ name, license, text: "© " + who }))

export function Licenses() {
  const [list, setList] = useState<Part[]>([])
  useEffect(() => {
    let live = true
    // Read from the disk only when somebody looks at it.
    void import("../docs/components.json").then(({ default: parts }) => {
      if (!live) return
      const own = OWN_EMOJI
        ? parts
            .filter((p) => !p.name.startsWith("Noto Emoji"))
            .concat({
              name: "Рисунки эмодзи",
              version: "",
              license: "Apple",
              text: "Рисунки принадлежат Apple Inc., взяты из набора emoji-datasource-apple.",
            })
        : parts
      setList(
        [...own, ...page].sort((a, b) => a.name.localeCompare(b.name, "en")),
      )
    })
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="part licenses">
      {list.map((p) => (
        <details key={p.name}>
          <summary>
            <span>{p.name.replace(/ \(.*/, "")}</span>
            <small>{p.license}</small>
          </summary>
          <p>{p.text}</p>
        </details>
      ))}
    </div>
  )
}
