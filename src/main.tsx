import { createRoot } from "react-dom/client"
import "./style.css"
import "./chat.css"
import "./glass.css"
import { App } from "./App"
import { Frame } from "./Frame"
import { Viewer } from "./Viewer"
import { native } from "./native"
import { start } from "./settings"

start()
native()
const view = location.hash.match(/^#view=([0-9a-f]{32})$/)
// The photo window is half transparent, see desktop.rs.
if (view) document.documentElement.dataset.view = ""
// The main window draws its bar itself.
else document.documentElement.dataset.framed = ""
createRoot(document.getElementById("root")!).render(
  view ? (
    <Viewer first={view[1]} />
  ) : (
    <>
      <Frame />
      <App />
    </>
  ),
)
