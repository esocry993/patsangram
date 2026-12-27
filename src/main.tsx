import { createRoot } from "react-dom/client"
import "./style.css"
import "./chat.css"
import "./phone.css"
import { App } from "./App"
import { Viewer } from "./Viewer"
import { native } from "./native"
import { setup } from "./phone"
import { start } from "./settings"

start()
native()
setup()
const view = location.hash.match(/^#view=([0-9a-f]{32})$/)
// The photo window is half transparent, see desktop.rs.
if (view) document.documentElement.dataset.view = ""
createRoot(document.getElementById("root")!).render(
  view ? <Viewer first={view[1]} /> : <App />,
)
