import { createRoot } from "react-dom/client"
import "@fontsource/allura/latin-400.css"
import "@fontsource/libre-caslon-display/latin-400.css"
import "@fontsource-variable/dm-sans"
import "./style.css"
import { Portfolio, Notice } from "./components/Portfolio"
import { gallery } from "./gallery"

const site = gallery(location.hostname, new URLSearchParams(location.search).has("draft"))
const fragment = new URLSearchParams(location.hash.slice(1))
if (site.draft) {
    history.replaceState(null, "", location.pathname + location.search)
    document.title = "Private gallery · Roselynn Imbleau"
    const meta = document.createElement("meta")
    meta.name = "robots"
    meta.content = "noindex, nofollow, noarchive"
    document.head.append(meta)
    window.addEventListener("hashchange", () => {
        if (location.hash.startsWith("#access=")) location.reload()
    })
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) location.reload()
    })
}
const root = createRoot(document.getElementById("root")!)
root.render(<Notice state="loading" />)
site.load(fragment.get("access"))
    .then((works) => {
        root.render(<Portfolio site={site} works={works} initial={site.draft ? fragment.get("painting") : null} />)
    })
    .catch((error) => {
        root.render(<Notice state={error.message === "locked" ? "locked" : "unavailable"} />)
    })
fragment.delete("access")
