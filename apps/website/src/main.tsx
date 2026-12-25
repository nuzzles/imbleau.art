import "@fontsource/allura/latin-400.css"
import "@fontsource/libre-caslon-display/latin-400.css"
import "@fontsource-variable/dm-sans"
import "./style.css"
import { gallery, highlights, paintingSources } from "./gallery"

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
const artistPage = route === "/bio" ? "bio" : route === "/cv" ? "cv" : undefined
const contact = !site.draft && route === "/contact"
const setup = site.draft && route === "/mcp"
if (site.draft) {
    document.title =
        (setup
            ? "MCP setup"
            : about
              ? "About preview"
              : artistPage === "bio"
                ? "Bio preview"
                : artistPage === "cv"
                  ? "CV preview"
                  : "Gallery admin") + " · Roselynn Imbleau"
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) location.reload()
    })
    window.addEventListener("hashchange", () => {
        if (location.hash.startsWith("#access=")) location.reload()
    })
}
const ui = import("./render")
function prioritize(sources: { sizes: string; srcSet: string }) {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.fetchPriority = "high"
    image.sizes = sources.sizes
    image.srcset = sources.srcSet
}
async function start() {
    // Public image requests check publication independently of the catalog.
    if (painting && /^[0-9a-f-]{36}$/.test(painting)) prioritize(paintingSources(site, { id: painting }))
    if (site.draft) await site.requireSession()
    const header = site.header().catch(() => undefined)
    const profile = about ? await site.profile() : undefined
    const page = artistPage ? await site.page(artistPage) : undefined
    const guide = setup ? await site.guide() : undefined
    const daily = !site.draft && route === "/today" ? await site.today(query) : undefined
    const works = about || page || contact || setup || daily ? [] : await site.load()
    // Start the largest image as soon as the catalog arrives, alongside React.
    if (daily && typeof daily !== "string") {
        document.title = daily.title + " · Painting of the day · " + daily.artist
    } else if (!site.draft && works.length && !painting) {
        prioritize(paintingSources(site, highlights(works)[0], true))
    }
    const { show } = await ui
    show({
        site,
        initialHeader: await header,
        works,
        about,
        contact,
        profile,
        page,
        guide,
        daily,
        initial: site.draft ? fragment.get("painting") : painting,
    })
}
function openGallery() {
    return start().catch(async (error) => {
        const { unavailable } = await ui
        unavailable(site, site.draft && error.message === "locked", false)
    })
}

if (token) {
    void ui.then(({ confirmAccess, unavailable }) => {
        confirmAccess(async () => {
            try {
                await site.claimLink(token)
            } catch (error) {
                if (!(error instanceof Error) || error.message !== "locked") throw error
                unavailable(site, true, true)
                return
            }
            await openGallery()
        })
    })
} else void openGallery()
