import { afterEach, expect, test, vi } from "vitest"

vi.mock("./render", () => ({ confirmAccess: vi.fn(), show: vi.fn(), unavailable: vi.fn() }))

afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
})

async function visit(path: string) {
    vi.stubGlobal("location", new URL(path, "https://admin.imbleau.art"))
    vi.stubGlobal("document", { title: "" })
    vi.stubGlobal("window", { addEventListener: vi.fn() })
    const replaceState = vi.fn()
    vi.stubGlobal("history", { replaceState })
    const fetch = vi.fn<(request: Request) => Promise<Response>>()
    vi.stubGlobal("fetch", fetch)
    const ui = await import("./render")
    vi.clearAllMocks()
    await import("./main")
    await vi.dynamicImportSettled()
    return { fetch, replaceState, ui }
}

test.each(["/?code=test-code", "/#access=test-code&painting=selected"])(
    "leaves a preview of %s unused until confirmation",
    async (path) => {
        const { fetch, replaceState, ui } = await visit(path)
        expect(replaceState).toHaveBeenCalledWith(null, "", "/")
        expect(fetch).not.toHaveBeenCalled()
        expect(ui.show).not.toHaveBeenCalled()
        fetch
            .mockResolvedValueOnce(new Response(null, { status: 204 }))
            .mockResolvedValueOnce(Response.json(true))
            .mockResolvedValueOnce(Response.json({}))
            .mockResolvedValueOnce(Response.json([]))
        await vi.mocked(ui.confirmAccess).mock.calls[0][0]()
        const [request] = fetch.mock.calls[0]
        expect(new URL(request.url).pathname).toBe("/draft/session")
        expect(request.method).toBe("POST")
        expect(await request.json()).toEqual({ token: "test-code" })
        expect(ui.show).toHaveBeenCalledWith(
            expect.objectContaining({ initial: path.includes("painting") ? "selected" : null })
        )
    }
)

test("offers a new sign-in link when the confirmed link has expired", async () => {
    const { fetch, ui } = await visit("/?code=expired")
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await vi.mocked(ui.confirmAccess).mock.calls[0][0]()
    expect(ui.unavailable).toHaveBeenCalledWith(expect.anything(), true, true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(ui.show).not.toHaveBeenCalled()
})
