import { createRoot } from "react-dom/client"
import "./style.css"
import "./chat.css"
import "./parts.css"
import "./glass.css"
import "./login.css"
import "./phone.css"
import { App } from "./App"
import { Frame } from "./Frame"
import { Popups } from "./Popups"
import { Viewer } from "./Viewer"
import { native } from "./native"
import { phone, setup } from "./phone"
import { start } from "./settings"

start()
native()
setup()
const view = location.hash.match(/^#view=([0-9a-f]{32})&account=\d+$/)
// The window of the notifications, see alerts.rs.
const popups = location.hash === "#popups"
// The photo window is half transparent, see desktop.rs.
if (view || popups) document.documentElement.dataset.view = ""
// The main window draws its bar itself.
else if (!phone) document.documentElement.dataset.framed = ""
createRoot(document.getElementById("root")!).render(
  view ? (
    <Viewer first={view[1]} />
  ) : popups ? (
    <Popups />
  ) : (
    <>
      {!phone && <Frame />}
      <App />
    </>
  ),
)
