import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"
import { Portfolio, Notice } from "./components/Portfolio"
import { gallery, highlights, label, status, type Work } from "./gallery"

const painting: Work = {
    id: "oil",
    visibility: "published",
    details: { title: "Harbor", medium: "Oil", dimensions: '10" x 20"', availability: "on_request" },
}
const draft: Work = {
    id: "study",
    visibility: "draft",
    details: { title: "Study", dimensions: "12 x 10 in", availability: "private", collection: "Studies" },
}

afterEach(() => vi.unstubAllGlobals())
test("keeps public environments on their own published catalog even with a draft query", () => {
    for (const prefix of ["dev", "stg", ""]) {
        const site = gallery(prefix ? prefix + ".imbleau.art" : "imbleau.art", true)
        expect(site.draft).toBe(false)
        expect(site.image(painting)).toBe(
            "https://api" + (prefix ? "-" + prefix : "") + ".imbleau.art/gallery/oil/preview"
        )
    }
})
test("public gallery provides contact and an uncropped detail view", () => {
    const site = gallery("imbleau.art")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting]} initial={painting.id} />)
    expect(page).toContain("Contact")
    expect(page).toContain("Inquire about this work")
    expect(page).toContain("Price on request")
    expect(page).not.toContain("Private preview")
    expect(renderToStaticMarkup(<Portfolio site={site} works={[]} />)).toContain("opening soon")
})
test("private gallery includes drafts, omits inquiries and never asks for the key", () => {
    const site = gallery("draft.imbleau.art")
    const page = renderToStaticMarkup(<Portfolio site={site} works={[painting, draft]} initial={draft.id} />)
    expect(page).toContain("Studies")
    expect(page).toContain("Sign out")
    expect(page).toContain("https://api-dev.imbleau.art/draft/study/preview")
    expect(page).not.toMatch(/Contact|Inquire/)
    const locked = renderToStaticMarkup(<Notice state="locked" />)
    expect(locked).toContain("Open my draft gallery")
    expect(locked).not.toContain("<input")
})
test("exchanges the handoff only on draft and follows the last visible cursor", async () => {
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json(Array(50).fill(draft)))
        .mockResolvedValueOnce(Response.json([painting]))
    vi.stubGlobal("fetch", fetch)
    expect(await gallery("draft.imbleau.art").load("sample")).toHaveLength(51)
    expect(fetch.mock.calls[0]).toEqual([
        "https://api-dev.imbleau.art/draft/session",
        expect.objectContaining({ method: "POST", credentials: "include", body: JSON.stringify({ token: "sample" }) }),
    ])
    expect(fetch.mock.calls[2][0]).toMatch(/draft\?after=study$/)
    fetch.mockResolvedValueOnce(Response.json([]))
    await gallery("imbleau.art").load("ignored")
    expect(fetch.mock.calls[3]).toEqual([
        "https://api.imbleau.art/gallery",
        expect.objectContaining({ credentials: "omit" }),
    ])
})
test("uses wide features and formats supplied prices and measurements", () => {
    expect(highlights([draft, painting])[0]).toBe(painting)
    expect(label(painting)).toBe('Oil  ·  10" × 20"')
    expect(
        status({ ...painting, details: { ...painting.details, availability: "available", price_usd_cents: 42025 } })
    ).toBe("$420.25")
    expect(status(draft)).toBe("Private")
})
