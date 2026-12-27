import { createRoot } from "react-dom/client"
import "./style.css"
import "./chat.css"
import { App } from "./App"
import { Viewer } from "./Viewer"
import { native } from "./native"
import { start } from "./settings"

start()
native()
const view = location.hash.match(/^#view=([0-9a-f]{32})$/)
createRoot(document.getElementById("root")!).render(
  view ? <Viewer first={view[1]} /> : <App />,
)
