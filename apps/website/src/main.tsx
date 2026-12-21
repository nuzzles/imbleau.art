import "@fontsource/allura/latin-400.css"
import "@fontsource/libre-caslon-display/latin-400.css"
import "@fontsource-variable/dm-sans"
import "./style.css"
import { gallery, highlights, heroSources, dailySources } from "./gallery"

const query = new URLSearchParams(location.search)
const site = gallery(location.hostname, query.has("draft"))
const fragment = new URLSearchParams(location.hash.slice(1))
const token = site.draft ? (query.get("code") ?? fragment.get("access")) : null
if (query.has("code") || fragment.has("access")) {
    query.delete("code")
    history.replaceState(null, "", location.pathname + (query.size ? "?" + query : ""))
}
if (location.hash === "#about") history.replaceState(null, "", "/about" + location.search)
const route = location.pathname.replace(/\/$/, "")
const painting = !site.draft && route.startsWith("/painting/") ? route.slice("/painting/".length) : null
const about = route === "/about"
const setup = site.draft && route === "/mcp"
if (site.draft) {
    document.title = (setup ? "MCP setup" : about ? "About preview" : "Gallery admin") + " · RoseLynn Imbleau"
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) location.reload()
    })
    window.addEventListener("hashchange", () => {
        if (location.hash.startsWith("#access=")) location.reload()
    })
}
const ui = import("./render")
async function start() {
    if (site.draft) await site.authorize(token)
    const profile = about ? await site.profile() : undefined
    const guide = setup ? await site.guide() : undefined
    const daily = !site.draft && route === "/today" ? await site.today(query) : undefined
    const works = about || setup || daily ? [] : await site.load(null)
    // Start the largest image as soon as the catalog arrives, alongside React.
    const selection = daily && typeof daily !== "string" ? daily : null
    if (selection) document.title = selection.title + " · Painting of the day · " + selection.artist
    if (selection || (!site.draft && works.length && !painting)) {
        const image = new Image()
        image.crossOrigin = "anonymous"
        image.fetchPriority = "high"
        const sources = selection ? dailySources(site, selection) : heroSources(site, highlights(works)[0])
        image.sizes = sources.sizes
        image.srcset = sources.srcSet
    }
    const { show } = await ui
    show({ site, works, about, profile, guide, daily, initial: site.draft ? fragment.get("painting") : painting })
}
start().catch(async (error) => {
    const { unavailable } = await ui
    unavailable(site, site.draft && error.message === "locked", Boolean(token))
})
