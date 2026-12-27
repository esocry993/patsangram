import { NAME } from "./brand"

// The same picture is in index.html, so that it is there before the scripts.
export const Splash = () => (
  <div
    className="splash shown"
    role="status"
    aria-label={NAME + " запускается"}
  >
    <img src="/mark.svg" alt="" />
  </div>
)
