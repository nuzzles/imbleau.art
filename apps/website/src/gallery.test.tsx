import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"
import { SignIn } from "./components/SignIn"
import { Portfolio } from "./components/Portfolio"
import { failure, archive, gallery, highlights, label, priceInCents, status, type Work } from "./gallery"

const painting: Work = {
    id: "oil",
    visibility: "published",
    details: { title: "Harbor", medium: "Oil", dimensions: '10" x 20"', availability: "on_request" },
}
const profile = {
    profile: { has_portrait: false, headline: "About the artist", summary: "Painter." },
    revision: 1,
    has_draft: false,
}
const draft: Work = {
    id: "study",
    visibility: "draft",
    details: { title: "Study", dimensions: "12 x 10 in", availability: "private", collection: "Studies" },
}

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})
test("keeps public environments on their own published catalog even with a draft query", () => {
    for (const prefix of ["dev", "stg", ""]) {
        const site = gallery(prefix ? prefix + ".imbleau.art" : "imbleau.art", true)
        expect(site.draft).toBe(false)
        expect(site.image(painting)).toBe(
            "https://" + (prefix ? prefix + "." : "") + "imbleau.art/gallery/oil/preview?size=1920"
        )
    }
})
test("public gallery provides contact and an uncropped detail view", () => {
    const site = gallery("imbleau.art")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting]} initial={painting.id} />)
    expect(page).toMatch(/crossorigin="anonymous"/i)
    expect(page).toContain("Contact")
    expect(page).toContain("Inquire about this work")
    expect(page).toContain("Price on request")
    expect(page).not.toContain("Private preview")
    expect(renderToStaticMarkup(<Portfolio site={site} works={[]} />)).toContain("opening soon")
})
test("suppresses a repeated medium and size but keeps the artist’s prose", () => {
    const site = gallery("imbleau.art")
    const view = (description: string) => {
        const work = { ...painting, details: { ...painting.details, medium: "Oil on canvas", description } }
        return renderToStaticMarkup(<Portfolio site={site} works={[work]} initial={work.id} />)
    }
    expect(view("Oil on canvas, 10 x 20").match(/Oil on canvas/g)).toHaveLength(1)
    expect(view("Oil on canvas, 10 x 20. A summer evening.")).toContain("A summer evening.")
})
test("private gallery includes drafts, omits inquiries and never asks for the key", () => {
    const site = gallery("admin-dev.imbleau.art")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting, draft]} initial={draft.id} />)
    expect(page).toMatch(/crossorigin="use-credentials"/i)
    expect(page).not.toContain("Studies")
    expect(page).toContain("Add painting")
    expect(page).toContain("Sign out")
    expect(page).toContain("https://api-dev.imbleau.art/draft/study/preview?size=1920")
    expect(page).not.toMatch(/Contact|Inquire/)
    const locked = renderToStaticMarkup(<SignIn site={site} expired={false} />)
    expect(locked).toContain("Email me a sign-in link")
    expect(locked).toContain('type="email"')
    expect(locked).not.toContain("API key")
    expect(renderToStaticMarkup(<SignIn site={site} expired />)).toContain("already used")
})
test("exchanges the handoff only on draft and follows the last visible cursor", async () => {
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json(Array(50).fill(draft)))
        .mockResolvedValueOnce(Response.json([painting]))
    vi.stubGlobal("fetch", fetch)
    const admin = gallery("admin-dev.imbleau.art")
    await admin.claimLink("sample")
    expect(await admin.load()).toHaveLength(51)
    const exchange = fetch.mock.calls[0][0] as Request
    expect(exchange.url).toBe("https://api-dev.imbleau.art/draft/session")
    expect(exchange.method).toBe("POST")
    expect(exchange.credentials).toBe("include")
    expect(await exchange.json()).toEqual({ token: "sample" })
    expect(fetch.mock.calls[2][0].url).toMatch(/draft\?after=study$/)
    fetch.mockResolvedValueOnce(Response.json([]))
    const publicSite = gallery("imbleau.art")
    await expect(publicSite.claimLink("sample")).rejects.toThrow("locked")
    await publicSite.load()
    expect(fetch.mock.calls[3][0].url).toBe("https://api.imbleau.art/gallery")
    expect(fetch.mock.calls[3][0].credentials).toBe("omit")
    for (const [request] of fetch.mock.calls) {
        expect(request.redirect).toBe("error")
        expect(request.headers.has("X-API-Key")).toBe(false)
    }
})
test.each([
    ["admin-dev.imbleau.art", "https://dev.imbleau.art/"],
    ["admin-stg.imbleau.art", "https://stg.imbleau.art/"],
    ["admin.imbleau.art", "https://imbleau.art/"],
    ["localhost", "/"],
])("uses the matching public gallery after signing out of %s", (host, destination) => {
    expect(gallery(host, true).publicUrl).toBe(destination)
})
test("shows the sign-in instructions for expired sessions and handles sign-out", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }))
    vi.stubGlobal("fetch", fetch)
    const site = gallery("admin-dev.imbleau.art")
    await expect(site.requireSession()).rejects.toThrow("locked")
    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await site.logout()
    const request = fetch.mock.calls[1][0]
    expect(request.url).toBe("https://api-dev.imbleau.art/draft/logout")
    expect(request.method).toBe("POST")
    expect(request.credentials).toBe("include")
})
test("retries a busy gateway during sign-out and stops on a permanent error", async () => {
    vi.useFakeTimers()
    const fetch = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Network error"))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal("fetch", fetch)
    const site = gallery("admin-dev.imbleau.art")
    const signingOut = site.logout()
    await vi.runAllTimersAsync()
    await signingOut
    expect(fetch).toHaveBeenCalledTimes(3)
    await expect(site.logout()).rejects.toThrow("unavailable")
    expect(fetch).toHaveBeenCalledTimes(4)
})
test("sends only public inquiry fields and reports failed delivery", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 202 }))
    vi.stubGlobal("fetch", fetch)
    const form = new FormData()
    const fields = { name: "Test", email: "visitor@example.org", message: "Hello", website: "", painting_id: "oil" }
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    form.set("recipient", "other@example.org")
    const site = gallery("imbleau.art")
    await site.inquire(form)
    const request = fetch.mock.calls[0][0]
    expect(request.url).toBe("https://api.imbleau.art/gallery/inquiries")
    expect(request.credentials).toBe("omit")
    expect(await request.json()).toEqual(fields)
    fetch.mockResolvedValueOnce(new Response(null, { status: 500 }))
    await expect(site.inquire(form)).rejects.toThrow("unavailable")
})
test("uses wide features and formats supplied prices and measurements", () => {
    expect(highlights([draft, painting])[0]).toBe(painting)
    expect(label(painting)).toBe('Oil  ·  10" × 20"')
    expect(
        status({ ...painting, details: { ...painting.details, availability: "available", price_usd_cents: 42025 } })
    ).toBe("$420.25")
    expect(status(draft)).toBe("Private")
})

test("sizes the carousel from all captions but exposes only the active slide and image", () => {
    const other = {
        ...painting,
        id: "other",
        details: { ...painting.details, title: "A long title on multiple lines" },
    }
    const page = renderToStaticMarkup(<Portfolio site={gallery("imbleau.art")} works={[painting, other]} />)
    const hero = page.slice(page.indexOf('<section class="hero"'), page.indexOf("</section>"))
    expect(hero.match(/class="feature-caption" aria-hidden="false"/g)).toHaveLength(1)
    expect(hero.match(/class="feature-caption" aria-hidden="true"/g)).toHaveLength(1)
    expect(hero.match(/<img /g)).toHaveLength(1)
    expect(hero).toContain('aria-label="Pause slideshow"')
    expect(hero).not.toContain('aria-live="polite"')
    const single = renderToStaticMarkup(<Portfolio site={gallery("imbleau.art")} works={[painting]} />)
    const admin = renderToStaticMarkup(<Portfolio site={gallery("admin.imbleau.art")} works={[painting, other]} />)
    expect(single).not.toContain("Pause slideshow")
    expect(admin).not.toContain("Pause slideshow")
})
test("moves the biography to About and keeps the shared footer on both pages", () => {
    const site = gallery("imbleau.art")
    const home = renderToStaticMarkup(<Portfolio site={site} works={[painting]} />)
    const about = renderToStaticMarkup(<Portfolio site={site} works={[]} profile={profile} about />)
    expect(home).not.toMatch(/About the artist|Publication status|class="badge/)
    expect(home).toContain('href="/about"')
    expect(about).toContain('href="/about" aria-current="page"')
    expect(about).toContain("About the artist</h1>")
    expect(about).not.toMatch(/opening soon|Featured paintings/)
    for (const page of [home, about]) {
        expect(page.match(/href="\/about"/g)).toHaveLength(1)
        expect(page).toMatch(/<footer>.*href="\/about"/)
        expect(page).toMatch(/<header>.*href="\/bio">Bio<\/a>.*href="\/cv">CV<\/a>.*<\/header>/)
        expect(page.match(/href="\/today"/g)).toHaveLength(1)
        expect(page).toMatch(/<footer>.*href="\/today">Today<\/a>/)
        expect(page).toContain("To the top")
        expect(page.match(/href="\/contact">Contact<\/a>/g)).toHaveLength(2)
        expect(page).toContain("All rights reserved.")
        expect(page).toContain("Instagram")
        expect(page).toContain("Facebook")
        expect(page).toContain("X (Twitter)")
    }
})

test("links each artist page to its own public or editable view", () => {
    for (const page of ["bio", "cv"] as const) {
        for (const admin of [false, true]) {
            const html = renderToStaticMarkup(
                <Portfolio
                    site={gallery("localhost", admin)}
                    works={[]}
                    page={{
                        page,
                        revision: 1,
                        has_draft: false,
                        text: page === "bio" ? "A biography." : "An artist CV.",
                    }}
                />
            )
            expect(html).toContain(`href="/${page}${admin ? "?draft" : ""}" aria-current="page"`)
            expect(html.includes("page controls")).toBe(admin)
            expect(html).not.toContain("Add painting")
            const label = page === "bio" ? "Bio" : "CV"
            expect(html).toContain(admin ? "Download preview (PDF)" : `Download ${label} (PDF)`)
            expect(html).toContain(`download="artist-${page}.pdf"`)
            expect(html).toContain(`aria-label="${label} document"`)
        }
    }
})

test("marks the featured work, every thumbnail and the open preview in the private gallery", () => {
    const site = gallery("localhost", true)
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting, draft]} initial={draft.id} />)
    expect(page).toContain('aria-label="Publication status"')
    expect(page).toContain("Drafts 1")
    expect(page).toContain("Published 1")
    expect(page.match(/>Draft<\/span>/g)).toHaveLength(2)
    expect(page.match(/>Published<\/span>/g)).toHaveLength(2)
    expect(page).toContain('href="/about?draft"')
    const about = renderToStaticMarkup(<Portfolio site={site} works={[draft]} profile={profile} about />)
    expect(about).toContain('href="/?draft"')
    expect(about).toContain("Sign out")
    expect(about).not.toMatch(/Contact|Publication status|Study/)
})

test("keeps sign-in links and private reads on the matching API", async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response(null, { status: 202 }))
    vi.stubGlobal("fetch", fetch)
    for (const suffix of ["-dev", "-stg", ""]) {
        const site = gallery("admin" + suffix + ".imbleau.art")
        const api = "https://api" + suffix + ".imbleau.art"
        expect(site.draft).toBe(true)
        expect(site.image(draft)).toBe(api + "/draft/study/preview?size=1920")
        const email = "test@example.org"
        expect(await site.requestLink(email)).toBe(202)
        const request = fetch.mock.lastCall![0] as Request
        expect(request.url).toBe(api + "/draft/sign-in")
        expect(request.method).toBe("POST")
        expect(request.headers.has("X-API-Key")).toBe(false)
        expect(await request.json()).toEqual({ email })
    }
    fetch.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect(await gallery("admin.imbleau.art").requestLink("test@example.org")).toBe(429)
})

test("shows the price alongside the medium, isolates deleted work and distinguishes sold from published", () => {
    const priced = {
        ...painting,
        details: { ...painting.details, price_usd_cents: 120000, availability: "available" as const },
    }
    const sold = {
        ...painting,
        id: "sold",
        details: { ...painting.details, title: "Evening", availability: "sold" as const },
    }
    const deleted = { ...draft, visibility: "archived" as const }
    const html = renderToStaticMarkup(<Portfolio site={gallery("admin.imbleau.art")} works={[priced, sold, deleted]} />)
    for (const text of ["$1,200", "Sold 1", "Published 2", "All 2", "Deleted 1", "MCP setup"])
        expect(html).toContain(text)
    expect(html).not.toContain("Study")
    expect(html).not.toContain('href="/today"')
})
test("links to the matching admin site without sharing a key", () => {
    for (const env of ["dev", "stg", ""]) {
        const site = gallery((env ? env + "." : "") + "imbleau.art")
        const html = renderToStaticMarkup(<Portfolio site={site} works={[painting]} />)
        expect(html).toContain('href="https://admin' + (env ? "-" + env : "") + '.imbleau.art/"')
        expect(html).not.toMatch(/MCP setup|Edit profile/)
    }
})

test("offers email on the public footer only", () => {
    const render = (host: string) => renderToStaticMarkup(<Portfolio site={gallery(host)} works={[]} />)
    const page = render("imbleau.art")
    expect(page).toMatch(/<footer>.*aria-haspopup="dialog">Reveal email/)
    expect(page).not.toMatch(/mailto:|@imbleau/)
    expect(render("admin.imbleau.art")).not.toContain("Reveal email")
})

test("opens a standalone Contact page with the general inquiry form and plain internal links", () => {
    const page = renderToStaticMarkup(<Portfolio site={gallery("imbleau.art")} works={[]} contact />)
    expect(page).toContain("<h1>Contact Roselynn</h1>")
    expect(page).toContain('href="/contact" aria-current="page">Contact</a>')
    expect(page).toContain('href="https://admin.imbleau.art/">Admin</a>')
    expect(page).toContain('name="message"')
    expect(page).not.toMatch(/painting_id|<dialog[^>]*class="contact"|lucide-arrow-up-right/)
})
test("makes public paintings shareable and keeps admin work private", () => {
    const site = gallery("imbleau.art")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting]} initial={painting.id} />)
    expect(page).toContain(">Share<")
    expect(renderToStaticMarkup(<Portfolio site={site} works={[]} initial="removed" />)).toContain(
        "Painting unavailable"
    )
    const privatePage = renderToStaticMarkup(
        <Portfolio site={gallery("admin.imbleau.art")} works={[draft]} initial={draft.id} />
    )
    expect(privatePage).not.toContain(">Share<")
})

test("keeps the permalink and image pinned to the returned date across midnight", async () => {
    const site = gallery("dev.imbleau.art")
    const query = "?year=2026&month=11&day=20"
    const art = {
        ...painting.details,
        id: painting.id,
        artist: "Roselynn Imbleau",
        date: "2026-11-20",
        permalink: "https://dev.imbleau.art/today" + query,
        painting: "https://dev.imbleau.art/painting/oil",
        image: "https://dev.imbleau.art/today.jpg" + query,
        json: "https://api-dev.imbleau.art/today.json" + query,
    }
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json(art))
        .mockResolvedValueOnce(Response.json(art))
        .mockResolvedValueOnce(Response.json({}, { status: 404 }))
        .mockResolvedValueOnce(Response.json({}, { status: 400 }))
    vi.stubGlobal("fetch", fetch)
    expect(await site.today(new URLSearchParams())).toEqual(art)
    expect(fetch.mock.calls[0][0].url).toBe("https://api-dev.imbleau.art/today.json")
    expect(await site.today(new URLSearchParams(query))).toEqual(art)
    expect(fetch.mock.calls[1][0].url).toBe(art.json)
    expect(fetch.mock.calls[1][0].credentials).toBe("omit")
    expect(await site.today(new URLSearchParams("year=2026"))).toBe("invalid")
    expect(await site.today(new URLSearchParams(query + "&day=12"))).toBe("invalid")
    expect(await site.today(new URLSearchParams())).toBe("missing")
    expect(await site.today(new URLSearchParams("year=2026&month=2&day=31"))).toBe("invalid")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[]} daily={art} />)
    expect(page).toContain("November 20, 2026")
    expect(page).toContain(art.permalink.replaceAll("&", "&amp;"))
    expect(page).toContain(art.image.replaceAll("&", "&amp;"))
    expect(page).toContain('value="https://dev.imbleau.art/today.jpg?size=720"')
    expect(page).toContain('value="' + art.permalink.replaceAll("&", "&amp;") + '"')
    expect(page).toContain('aria-haspopup="dialog"')
    expect(page).not.toContain("Back to the gallery")
    expect(page).toMatch(/<footer>.*href="\/today" aria-current="page">Today<\/a>/)
    for (const size of [360, 720, 1200]) expect(page).toContain(site.image(art, size) + " " + size + "w")
    expect(page).toContain('value="https://api-dev.imbleau.art/today.json"')
    expect(page).toContain('href="https://dev.imbleau.art/painting/oil"')
})

test("opening a public painting directly defers unrelated gallery images", () => {
    const site = gallery("dev.imbleau.art")
    const other = { ...painting, id: "second" }
    const html = renderToStaticMarkup(<Portfolio site={site} works={[painting, other]} initial={painting.id} />)
    expect(html.match(/<img /g)).toHaveLength(1)
    expect(html).toContain("oil/preview?size=720 720w")
    expect(html).toContain("oil/preview?size=1920 1920w")
    expect(html).not.toContain("second/preview")
})

test("links the Codex download and formats the API header in the private setup guide", () => {
    const guide = {
        endpoint: "https://api-dev.imbleau.art/mcp",
        instructions: ["Install the ChatGPT Codex app.", "Request a key.", "Connect.", "Add X-API-Key.", "Try it."],
    }
    const page = renderToStaticMarkup(<Portfolio site={gallery("admin-dev.imbleau.art")} works={[]} guide={guide} />)
    expect(page).toContain('Install the <a href="https://developers.openai.com/codex/app/">ChatGPT Codex app</a>.')
    expect(page).toContain("Get your API key")
    expect(page).toContain("Email me my API key")
    expect(page).toContain("Add <code>X-API-Key</code>.")
    expect(page).toContain("List all of my paintings. Tell me what we could change on the website with AI tools.")
})

test("shows published branding to visitors and keeps header editing in Admin", () => {
    const initialHeader = { revision: 1, has_draft: false, header: { name: "Studio name", tagline: "Works on paper" } }
    for (const admin of [true, false]) {
        const html = renderToStaticMarkup(
            <Portfolio site={gallery("localhost", admin)} works={[]} initialHeader={initialHeader} />
        )
        expect(html).toMatch(/<header>.*Studio name.*Works on paper.*<\/header>/)
        expect(html.includes("Edit header")).toBe(admin)
        expect(html).toContain("Roselynn Imbleau. All rights reserved.")
    }
})

test("places setup beside sign out and limits editing to active admin paintings", () => {
    function render(site: string, work: Work) {
        return renderToStaticMarkup(
            <Portfolio site={gallery(site)} works={[{ ...work, revision: 2 }]} initial={work.id} />
        )
    }
    const admin = render("admin-dev.imbleau.art", draft)
    expect(admin).toContain('aria-expanded="false" aria-controls="admin-tools"')
    expect(admin).toMatch(/<aside\b[^>]*>.*MCP setup<\/a><button>.*?Sign out<\/button>.*?<\/aside>/)
    expect(admin).not.toMatch(/<header>.*MCP setup.*<\/header>/)
    expect(admin).toContain("Edit painting")
    expect(render("admin-dev.imbleau.art", { ...draft, visibility: "archived" })).not.toContain("Edit painting")
    expect(render("dev.imbleau.art", painting)).not.toContain("Edit painting")
})
test("accepts exact US cents and clears a blank price without rounding or guessing", () => {
    expect(priceInCents("")).toBeNull()
    expect(priceInCents("125")).toBe(12500)
    expect(priceInCents(" 125.1 ")).toBe(12510)
    expect(priceInCents("1.15")).toBe(115)
    for (const price of ["0", "-3", "1.155", "1,50", "1e2", "9007199254740992"]) expect(priceInCents(price)).toBeNaN()
})
test("saves a painting with an admin session and reports conflicts", async () => {
    const body = { id: draft.id, revision: 5, details: draft.details, visibility: draft.visibility }
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ ...body, revision: 6 }))
        .mockResolvedValueOnce(new Response(null, { status: 409 }))
    vi.stubGlobal("fetch", fetch)
    const admin = gallery("admin-dev.imbleau.art")
    expect((await admin.savePainting(body)).revision).toBe(6)
    const req = fetch.mock.calls[0][0] as Request
    expect(req.url).toBe("https://api-dev.imbleau.art/draft/painting")
    expect(req.credentials).toBe("include")
    expect(req.headers.has("X-API-Key")).toBe(false)
    expect(await req.json()).toEqual(body)
    await expect(admin.savePainting(body)).rejects.toThrow("conflict")
})

test("keeps both painting arrows outside the scrolling viewer on public and admin sites", () => {
    const second = {
        ...painting,
        id: "second",
        details: { ...painting.details, title: "A longer title that wraps across several lines" },
    }
    for (const host of ["dev.imbleau.art", "admin-dev.imbleau.art"]) {
        const page = renderToStaticMarkup(
            <Portfolio site={gallery(host)} works={[painting, second]} initial={painting.id} />
        )
        const dialog = page.slice(page.indexOf("<dialog"))
        const actions = dialog.slice(0, dialog.indexOf('class="viewer"'))
        expect(actions).toContain('aria-label="Previous painting"')
        expect(actions).toContain('aria-label="Next painting"')
        expect(dialog).toContain('class="viewer"')
    }
})

test("offers an enlarge control for paintings with photos, including older catalog entries", () => {
    const site = gallery("admin-dev.imbleau.art")
    const render = (work: Work) => renderToStaticMarkup(<Portfolio site={site} works={[work]} initial={work.id} />)
    expect(render({ ...draft, has_photo: true })).toContain('title="Enlarge painting"')
    expect(render(draft)).toContain('title="Enlarge painting"')
    expect(render({ ...draft, has_photo: false })).not.toContain('title="Enlarge painting"')
})

test("groups undated imports by display year until the artist supplies a date", () => {
    const dated = (title: string, painted_on: string) => ({
        ...painting,
        id: title,
        details: { ...painting.details, title, painted_on },
    })
    const marsh = { ...painting, id: "446763c8-eae4-49c4-adec-aeacf7437357" }
    const houses = { ...painting, id: "357a2bb5-00c2-425f-92a4-455f11ae650b" }
    const works = [
        houses,
        painting,
        marsh,
        dated("First", "2026-01-01"),
        dated("Early", "2024-01-01"),
        dated("Zinc", "2025-01-01"),
        dated("Late", "2024-12-31"),
        dated("Aster", "2025-01-01"),
    ]
    const { years, ordered } = archive(works)
    expect([...years.keys()]).toEqual(["2026", "2025", "2024", "2023"])
    expect(ordered.map((w) => w.id)).toEqual([
        "First",
        painting.id,
        "Aster",
        "Zinc",
        marsh.id,
        "Late",
        "Early",
        houses.id,
    ])
    expect(highlights(works).map((w) => w.details.painted_on)).toEqual(
        ordered.slice(0, 5).map((w) => w.details.painted_on)
    )
    const page = renderToStaticMarkup(<Portfolio site={gallery("imbleau.art")} works={works} />)
    expect(page).toMatch(/href="#year-2026".*href="#year-2025".*href="#year-2024".*href="#year-2023"/)
    expect(page).not.toMatch(/Collections|Add painting|Undated/)
    expect(painting.details.painted_on).toBeUndefined()
    expect(houses.details.painted_on).toBeUndefined()
    const corrected = { ...houses, details: { ...houses.details, painted_on: "2022-12-31" } }
    expect([...archive([corrected]).years.keys()]).toEqual(["2022"])
})
test("saves new dated drafts through the admin session", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(draft))
    vi.stubGlobal("fetch", fetch)
    const body = { details: { ...draft.details, painted_on: "2024-02-29" } }
    await gallery("admin-dev.imbleau.art").addPainting(body)
    const req = fetch.mock.calls[0][0] as Request
    expect(req.url).toBe("https://api-dev.imbleau.art/draft/paintings")
    expect(req.credentials).toBe("include")
    expect(await req.json()).toEqual(body)
})

test("refreshes private image URLs after a replacement without exposing revisions publicly", () => {
    const site = gallery("admin.imbleau.art")
    const next = { ...draft, revision: 2 }
    expect(site.image(next, 360)).not.toBe(site.image({ ...draft, revision: 1 }, 360))
    expect(site.portrait(2)).not.toBe(site.portrait(1))
    expect(gallery("imbleau.art").image(next)).not.toContain("revision")
})

test("uploads the original phone file in bounded binary parts, regardless of its reported MIME", async () => {
    const site = gallery("admin.imbleau.art")
    const bytes = new Uint8Array(4 * 1024 * 1024 + 2)
    bytes.set([125, 33], bytes.length - 2)
    const file = new File([bytes], "IMG.heic")
    const fetch = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetch)
    const progress = vi.fn()
    const upload = await site.uploadPhoto(file, progress)
    expect(upload.parts).toBe(2)
    expect(progress).toHaveBeenLastCalledWith("Preparing photo…")
    const requests = fetch.mock.calls.map(([request]) => request)
    for (const [index, request] of requests.entries()) {
        expect(request.url).toBe("https://api.imbleau.art/draft/uploads/" + upload.id + "/" + index)
        expect(request.credentials).toBe("include")
        expect(request.headers.get("Content-Type")).toBe("application/octet-stream")
    }
    expect((await requests[0].arrayBuffer()).byteLength).toBe(4194304)
    expect(Array.from(new Uint8Array(await requests[1].arrayBuffer()))).toEqual([125, 33])
})

test("reports a rejected upload without silently saving a draft or retrying an expired session", async () => {
    const site = gallery("admin.imbleau.art")
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ error: "Could not open this photo." }, { status: 400 }))
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
    vi.stubGlobal("fetch", fetch)
    const upload = () => site.uploadPhoto(new File(["broken"], "photo.jpg"), vi.fn()).catch(failure)
    expect(await upload()).toBe("Could not open this photo.")
    expect(await upload()).toContain("session expired")
    expect(fetch).toHaveBeenCalledTimes(2)
})
