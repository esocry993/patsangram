import "./renamed"
import { createRoot } from "react-dom/client"
import "./style.css"
import "./chat.css"
import "./parts.css"
import "./profile.css"
import "./gifts.css"
import "./glass.css"
import "./login.css"
import "./count.css"
import "./perks.css"
import "./flow.css"
import { App } from "./App"
import { Frame } from "./Frame"
import { Popups } from "./Popups"
import { freshEmoji } from "./freshEmoji"
import { Gallery } from "./Viewer"
import { locale } from "./lang"
import { native } from "./native"
import { start } from "./settings"
import { dressTray } from "./tray"
import { smoothWheel } from "./wheel"

document.documentElement.lang = locale
start()
native()
smoothWheel()
void freshEmoji().catch(() => {})
const view = location.hash.match(/^#view=([0-9a-f]{32})&account=\d+$/)
// The window of the notifications, see alerts.rs.
const popups = location.hash === "#popups"
// The photo window is half transparent, see desktop.rs.
if (view || popups) document.documentElement.dataset.view = ""
// The main window draws its bar itself.
else {
  document.documentElement.dataset.framed = ""
  dressTray()
}
createRoot(document.getElementById("root")!).render(
  view ? (
    <Gallery first={view[1]} />
  ) : popups ? (
    <Popups />
  ) : (
    <>
      <Frame />
      <App />
    </>
  ),
)
