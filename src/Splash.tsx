import { useRef } from "react"
import { NAME } from "./brand"
import { useFarewell } from "./motion"

// The same picture is in index.html, so that it is there before the scripts.
export function Splash() {
  const box = useRef<HTMLDivElement>(null)
  useFarewell(box)
  return (
    <div
      className="splash shown"
      role="status"
      aria-label={NAME + " запускается"}
      ref={box}
    >
      <img src="/mark.svg" alt="" />
    </div>
  )
}
