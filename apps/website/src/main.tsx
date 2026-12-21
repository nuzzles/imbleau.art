import { createRoot } from "react-dom/client"
import "@fontsource/allura/latin-400.css"
import "@fontsource/libre-caslon-display/latin-400.css"
import "@fontsource-variable/dm-sans"
import "./style.css"
import { Portfolio, Notice } from "./components/Portfolio"
import { SignIn } from "./components/SignIn"
import { gallery } from "./gallery"

const query = new URLSearchParams(location.search)
const site = gallery(location.hostname, query.has("draft"))
const code = query.get("code")
if (query.has("code")) {
    query.delete("code")
    const remaining = query.size ? "?" + query : ""
    history.replaceState(null, "", location.pathname + remaining + location.hash)
}
if (location.hash === "#about") history.replaceState(null, "", "/about" + location.search)
const about = location.pathname === "/about" || location.pathname === "/about/"
if (about) {
    document.title = "About the artist · Roselynn Imbleau"
    document
        .querySelector('meta[name="description"]')
        ?.setAttribute(
            "content",
            "Meet Roselynn Imbleau, painter, children’s book illustrator and pastel workshop teacher, and learn about her practice, Coalesced Play."
        )
}
const fragment = new URLSearchParams(location.hash.slice(1))
if (site.draft) {
    history.replaceState(null, "", location.pathname + location.search)
    if (!about) document.title = "Private gallery · Roselynn Imbleau"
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
if (about && !site.draft) {
    root.render(<Portfolio site={site} works={[]} about />)
} else {
    root.render(<Notice state="loading" />)
    const token = site.draft ? (code ?? fragment.get("access")) : null
    const expired = Boolean(token)
    site.load(token)
        .then((works) => {
            root.render(
                <Portfolio
                    site={site}
                    about={about}
                    works={works}
                    initial={site.draft ? fragment.get("painting") : null}
                />
            )
        })
        .catch((error) => {
            root.render(
                site.draft && error.message === "locked" ? (
                    <SignIn site={site} expired={expired} />
                ) : (
                    <Notice state="unavailable" />
                )
            )
        })
    fragment.delete("access")
}
