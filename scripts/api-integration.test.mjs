import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { spawn } from "node:child_process"
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"

const folder = await mkdtemp(join(tmpdir(), "art-test-"))
const key = randomBytes(32).toString("hex")
const origin = "http://127.0.0.1:19072"
const binary = resolve(process.env.CARGO_TARGET_DIR ?? "target", "debug/art_api")
const testEmail = randomBytes(8).toString("hex") + "@imbleau.art"
const api = spawn(binary, [], {
    cwd: folder,
    env: { ...process.env, HOST: "127.0.0.1", PORT: "19072", HTTPS: "false", SERVICE_API_KEY: key },
    stdio: ["ignore", "pipe", "pipe"],
})
let logs = ""
for (const stream of [api.stdout, api.stderr]) {
    stream.on("data", (chunk) => {
        logs += chunk
    })
}
const client = spawn(process.execPath, ["apps/api/desktop.mjs"], {
    env: { ART_ENV: "local", ART_LOCAL_PORT: "19072", ART_FOLDER: folder, SERVICE_API_KEY: key },
    stdio: ["pipe", "pipe", "inherit"],
})
const lines = createInterface({ input: client.stdout })[Symbol.asyncIterator]()
let seq = 0
async function rpc(method, params) {
    client.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }) + "\n")
    const line = (await lines.next()).value
    assert.ok(line && !line.includes(key))
    const message = JSON.parse(line)
    assert.equal(message.id, seq)
    return message
}
async function call(name, args) {
    const { result, error } = await rpc("tools/call", { name, arguments: args })
    assert.equal(error, undefined)
    assert.ok(!result.isError, JSON.stringify(result.structuredContent))
    return result.structuredContent?.result ?? result.content[0]
}

async function http(method, path, body, expected = 200, auth = true) {
    const response = await fetch(origin + path, {
        method,
        headers: {
            "Content-Type": Buffer.isBuffer(body) ? "image/png" : "application/json",
            ...(auth ? { "X-API-Key": key } : {}),
        },
        body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    })
    assert.equal(response.status, expected, method + " " + path)
    if (response.headers.get("content-type") === "image/jpeg") return Buffer.from(await response.arrayBuffer())
    const text = await response.text()
    assert.ok(!text.includes(key))
    return text && response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text
}

try {
    for (let i = 0; i < 600; i++) {
        assert.equal(api.exitCode, null, "Local API stopped before it was ready")
        if (await fetch(origin + "/").catch(() => false)) break
        await sleep(100)
    }
    assert.equal((await http("GET", "/", undefined, 200, false)).status, "ok")
    const docs = await fetch(origin + "/", { headers: { Accept: "text/html" } })
    assert.equal(docs.url, origin + "/swagger-ui/")
    assert.match(await docs.text(), /Swagger UI/)
    const initializer = await fetch(origin + "/swagger-ui/swagger-initializer.js")
    assert.match(await initializer.text(), /application\/json, text\/event-stream/)
    const spec = await http("GET", "/openapi.json", undefined, 200, false)
    assert.deepEqual(spec.components.securitySchemes.service_api_key, {
        type: "apiKey",
        in: "header",
        name: "X-API-Key",
    })
    const operationIds = new Set()
    for (const [path, methods] of Object.entries(spec.paths)) {
        for (const op of Object.values(methods)) {
            assert.ok(
                op.operationId && !operationIds.has(op.operationId),
                "Missing or duplicate operation ID at " + path
            )
            operationIds.add(op.operationId)
            if (path.startsWith("/draft") && !["/draft/session", "/draft/sign-in"].includes(path))
                assert.deepEqual(op.security, [{ draft_view: [] }])
            else if (
                [
                    "/draft/session",
                    "/draft/sign-in",
                    "/health",
                    "/forgot",
                    "/today.jpg",
                    "/today.json",
                    "/gallery",
                    "/gallery/profile",
                    "/gallery/profile/portrait",
                    "/gallery/pages/{page}",
                    "/gallery/header",
                    "/gallery/inquiries",
                    "/gallery/{id}",
                    "/gallery/{id}/preview",
                ].includes(path)
            )
                assert.equal(op.security, undefined)
            else assert.deepEqual(op.security, [{ service_api_key: [] }])
        }
    }
    assert.ok(spec.paths["/mcp"].post)
    const uploads = spec.paths["/paintings/{id}/photo/{revision}"].put.requestBody.content
    for (const mime of ["image/jpeg", "image/png", "image/webp"]) assert.equal(uploads[mime].schema.format, "binary")
    for (const path of ["/today.jpg", "/gallery/{id}/preview", "/draft/{id}/preview", "/paintings/{id}/photo"])
        assert.equal(spec.paths[path].get.responses[200].content["image/jpeg"].schema.format, "binary")
    assert.equal((await http("GET", "/health", undefined, 200, false)).status, "ok")
    await http("POST", "/forgot", { email: "ignored@example.org" }, 202, false)
    await http("POST", "/mcp", {}, 401, false)
    assert.equal((await http("GET", "/whoami")).role, "artist")
    const init = await rpc("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "integration", version: "1" },
    })
    assert.equal(init.result.serverInfo.name, "imbleau-art")
    client.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n")
    const tools = (await rpc("tools/list", {})).result.tools
    assert.ok(tools.find((t) => t.name === "attach_photo").inputSchema.properties.filename)
    const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64"
    )
    await writeFile(join(folder, "test.png"), png)
    await symlink(join(folder, "test.png"), join(folder, "link.png"))
    assert.deepEqual(JSON.parse((await call("list_local_photos", {})).text), ["test.png"])
    const createSchema = tools.find((t) => t.name === "create_painting").inputSchema
    assert.ok(createSchema.required.includes("painted_on"))
    assert.ok(createSchema.required.includes("title"))
    const info = { title: "Test", availability: "available", medium: "Oil" }
    await http("POST", "/paintings", info, 422)
    await http("POST", "/paintings", { ...info, painted_on: "2023-02-29" }, 400)
    const draft = await call("create_painting", { ...info, painted_on: "2024-02-29" })
    assert.equal(draft.details.painted_on, "2024-02-29")
    const { id } = draft
    assert.equal(draft.visibility, "draft")
    assert.equal((await http("GET", "/paintings/" + id)).revision, 1)
    await http("PATCH", "/paintings", { id, revision: 1, visibility: "published" }, 400)
    for (const filename of ["link.png", "../test.png"]) {
        const denied = await rpc("tools/call", { name: "attach_photo", arguments: { id, revision: 1, filename } })
        assert.ok(denied.error)
    }
    const photo = await call("attach_photo", { id, revision: 1, filename: "test.png" })
    assert.equal(photo.revision, 2)
    assert.ok(tools.some((t) => t.name === "open_draft_gallery"))
    const browser = "http://localhost:5173"
    // The local build validates addresses and never sends email.
    const requestSignIn = (email, site = browser) =>
        fetch(origin + "/draft/sign-in", {
            method: "POST",
            headers: { Origin: site, "Content-Type": "application/json" },
            body: JSON.stringify({ email }),
        })
    const accepted = await requestSignIn(testEmail.toUpperCase())
    assert.equal(accepted.status, 202)
    assert.equal(await accepted.text(), "")
    assert.equal(accepted.headers.get("set-cookie"), null)
    assert.equal((await requestSignIn(testEmail + ".example.org")).status, 400)
    assert.equal((await requestSignIn(testEmail, "https://example.org")).status, 403)
    assert.equal((await requestSignIn("outside@example.org")).status, 400)
    await http("POST", "/forgot", { email: testEmail }, 202, false)
    const link = new URL(await call("open_draft_gallery", { id }))
    assert.equal(link.origin, browser)
    const params = new URLSearchParams(link.hash.slice(1))
    assert.equal(params.get("painting"), id)
    const token = params.get("access")
    assert.ok(token && token.length === 32)
    const exchange = (site) =>
        fetch(origin + "/draft/session", {
            method: "POST",
            headers: { Origin: site, "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
        })
    assert.equal((await exchange("https://example.org")).status, 403)
    const result = await exchange(browser)
    assert.equal(result.status, 204)
    assert.equal(result.headers.get("access-control-allow-origin"), browser)
    assert.equal(result.headers.get("access-control-allow-credentials"), "true")
    const raw = result.headers.get("set-cookie")
    assert.ok(raw.includes("HttpOnly; SameSite=Strict") && raw.includes("Secure"))
    const cookie = raw.split(";")[0]
    assert.ok(!cookie.includes(token))
    assert.equal((await exchange(browser)).status, 401)
    const view = (path, method = "GET") =>
        fetch(origin + path, { method, headers: { Origin: browser, Cookie: cookie } })
    const image = "/draft/" + id + "/preview"
    for (const path of [
        "/draft",
        image,
        "/draft/setup",
        "/draft/profile",
        "/draft/profile/portrait",
        "/draft/pages/bio",
        "/draft/pages/cv",
        "/draft/header",
    ]) {
        assert.equal((await fetch(origin + path, { headers: { Origin: browser } })).status, 401)
        assert.equal(
            (await fetch(origin + path, { headers: { Origin: "https://example.org", Cookie: cookie } })).status,
            403
        )
    }
    for (const path of ["/paintings", "/whoami"]) assert.equal((await view(path)).status, 401)
    assert.equal((await view("/mcp", "POST")).status, 401)
    const update = async (path, body, expected = 200, site = browser) => {
        const res = await fetch(origin + path, {
            method: "POST",
            headers: { Origin: site, Cookie: cookie, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        })
        assert.equal(res.status, expected, path)
        if (res.ok && expected !== 202) return res.json()
    }
    assert.equal(await (await view("/draft/session")).json(), true)
    const pagePath = (page) => "/draft/pages/" + page
    const bioBefore = await http("GET", "/gallery/pages/bio", undefined, 200, false)
    const bioState = await (await view(pagePath("bio"))).json()
    const cvState = await (await view(pagePath("cv"))).json()
    const publicCv = () => http("GET", "/gallery/pages/cv", undefined, 200, false)
    const cvBefore = await publicCv()
    assert.ok(cvBefore.text.length > 0)
    assert.equal(cvState.text, cvBefore.text)
    if (cvState.revision === 1) {
        assert.match(cvBefore.text, /^Roselynn Imbleau\nCurriculum Vitae/)
        assert.match(cvBefore.text, /Art Santa Fe, Booth #315/)
    }
    const cvText = "Roselynn Imbleau\n\nExhibitions:\nA new exhibition " + id
    const bioDraft = await update(pagePath("bio"), { revision: bioState.revision, text: "New bio " + id })
    await update(pagePath("cv"), { revision: cvState.revision, text: cvText, pdf_base64: "obsolete" }, 422)
    for (const text of [" ", "a".repeat(32001), "CV\0text"])
        await update(pagePath("cv"), { revision: cvState.revision, text }, 400)
    const cvDraft = await update(pagePath("cv"), { revision: cvState.revision, text: cvText })
    assert.equal(cvDraft.text, cvText)
    assert.ok(cvDraft.has_draft)
    assert.deepEqual(await (await view(pagePath("cv"))).json(), cvDraft)
    assert.deepEqual(await publicCv(), cvBefore)
    assert.deepEqual(await http("GET", "/gallery/pages/bio", undefined, 200, false), bioBefore)
    await update(pagePath("bio") + "/decision", { revision: bioState.revision, action: "publish" }, 409)
    await update(pagePath("bio") + "/decision", { revision: bioDraft.revision, action: "publish" })
    assert.equal((await http("GET", "/gallery/pages/bio", undefined, 200, false)).text, bioDraft.text)
    assert.deepEqual(await publicCv(), cvBefore)
    await update(pagePath("cv"), { revision: cvState.revision, text: "Stale edit" }, 409)
    await update(pagePath("cv") + "/decision", { revision: cvState.revision, action: "publish" }, 409)
    const publishedCv = await update(pagePath("cv") + "/decision", { revision: cvDraft.revision, action: "publish" })
    assert.deepEqual(await publicCv(), { page: "cv", has_draft: false, revision: 0, text: cvText })
    const nextDraft = await update(pagePath("cv"), { revision: publishedCv.revision, text: "Discard me" })
    const restoredCv = await update(pagePath("cv") + "/decision", { revision: nextDraft.revision, action: "discard" })
    assert.equal(restoredCv.text, cvText)
    assert.equal(restoredCv.has_draft, false)
    const publicHeader = () => http("GET", "/gallery/header", undefined, 200, false)
    const beforeHeader = await publicHeader()
    const adminHeader = await (await view("/draft/header")).json()
    const header = { name: "Studio " + id, tagline: "Works on paper" }
    await update("/draft/header", { revision: adminHeader.revision, header: { name: " ", tagline: "" } }, 400)
    const draftHeader = await update("/draft/header", { revision: adminHeader.revision, header })
    assert.deepEqual(await publicHeader(), beforeHeader)
    assert.deepEqual((await (await view("/draft/header")).json()).header, header)
    await update("/draft/header/decision", { revision: adminHeader.revision, action: "publish" }, 409)
    const publishedHeader = await update("/draft/header/decision", {
        revision: draftHeader.revision,
        action: "publish",
    })
    assert.deepEqual(await publicHeader(), header)
    const discardedHeader = await update("/draft/header", { revision: publishedHeader.revision, header: beforeHeader })
    await update("/draft/header/decision", { revision: discardedHeader.revision, action: "discard" })
    assert.deepEqual(await publicHeader(), header)
    const guide = await (await view("/draft/setup")).json()
    assert.equal(guide.endpoint, origin + "/mcp")
    assert.equal(guide.instructions.length, 5)
    assert.match(guide.instructions[0], /ChatGPT Codex app.*Plugins/)
    assert.equal(guide.instructions[1], "You will need an API key to manage your website with AI.")
    assert.match(guide.instructions[3], /add X-API-Key as the name.*choose Restart\.$/)
    assert.ok(!JSON.stringify(guide).includes(key))
    await update("/draft/setup", { email: "visitor@example.org" }, 400)
    await update("/draft/setup", { email: testEmail }, 202)
    const readBio = () => http("GET", "/gallery/profile", undefined, 200, false)
    const before = await readBio()
    const profile = await call("get_profile", {})
    const edit = {
        revision: profile.revision,
        headline: "Studio " + seq + " " + id,
        summary: "First paragraph.\n\nSecond paragraph.",
        image_base64: png.toString("base64"),
    }
    await update("/draft/profile", edit, 403, "https://example.org")
    await update("/draft/profile", { ...edit, headline: " " }, 400)
    await update("/draft/profile", { ...edit, image_base64: "bad" }, 400)
    const saved = await update("/draft/profile", edit)
    assert.equal(saved.has_draft, true)
    assert.equal(saved.profile.headline, edit.headline)
    assert.equal(saved.profile.has_portrait, true)
    assert.deepEqual(await readBio(), before)
    if (!before.has_portrait) await http("GET", "/gallery/profile/portrait", undefined, 404, false)
    assert.equal((await view("/draft/profile/portrait")).status, 200)
    assert.deepEqual(await (await view("/draft/profile")).json(), saved)
    await update("/draft/profile", edit, 409)
    await update("/draft/profile/decision", { revision: profile.revision, action: "publish" }, 409)
    const approved = await update("/draft/profile/decision", { revision: saved.revision, action: "publish" })
    assert.equal(approved.has_draft, false)
    assert.deepEqual(await readBio(), saved.profile)
    assert.equal((await http("GET", "/gallery/profile/portrait", undefined, 200, false)).readUInt16BE(), 0xffd8)
    assert.equal((await fetch(origin + "/gallery/profile/portrait?size=720")).headers.get("content-type"), "image/webp")
    const reset = { revision: approved.revision, reset_portrait: true }
    await update("/draft/profile", { ...edit, ...reset }, 400)
    const original = await update("/draft/profile", reset)
    assert.equal(original.profile.has_portrait, false)
    assert.equal((await readBio()).has_portrait, true)
    const reverted = await update("/draft/profile/decision", { revision: original.revision, action: "discard" })
    const changed = await call("edit_profile", { revision: reverted.revision, headline: "Unpublished" })
    assert.equal(changed.profile.summary, edit.summary)
    assert.equal(changed.profile.has_portrait, true)
    const discarded = await call("decide_profile", { revision: changed.revision, action: "discard" })
    assert.deepEqual(discarded, { ...approved, revision: changed.revision + 1 })
    const page = await view("/draft")
    assert.equal(page.headers.get("cache-control"), "private, no-store")
    assert.match(page.headers.get("x-robots-tag"), /noindex/)
    assert.equal((await page.json()).find((p) => p.id === id).visibility, "draft")
    assert.equal((await view(image)).status, 200)
    assert.equal((await view(image + "?thumbnail=true")).headers.get("cache-control"), "private, no-store")
    const works = () => http("GET", "/gallery", undefined, 200, false)
    const publicWork = "/gallery/" + id
    for (const path of ["/paintings", "/paintings/" + id, "/paintings/" + id + "/photo"])
        await http("GET", path, undefined, 401, false)
    const publicPhoto = "/gallery/" + id + "/preview"
    const inquiry = { name: "A visitor", email: "reader@example.org", message: "Test inquiry", painting_id: id }
    assert.ok(!(await works()).some((p) => p.id === id))
    await http("GET", publicWork, undefined, 404, false)
    await http("GET", publicPhoto, undefined, 404, false)
    await http("POST", "/gallery/inquiries", inquiry, 404, false)
    const daily = (path, expected = 200) => http("GET", path, undefined, expected, false)
    for (const bad of ["year=2025", "year=2025&month=2&day=29", "year=9999&month=1&day=1"])
        await daily("/today.json?" + bad, 400)
    for (const bad of ["size=0", "size=9999", "size=small", "size=360&size=720", "size=360&month=5"])
        await daily("/today.jpg?" + bad, 400)
    await daily("/today.json?size=360", 400)
    await daily("/today.json", 404)
    const preview = await http("GET", "/paintings/" + id + "/photo")
    assert.equal(preview.readUInt16BE(), 0xffd8)
    assert.equal((await call("view_photo", { id })).data, preview.toString("base64"))
    await http("PUT", "/paintings/" + id + "/photo/2", png)
    await http("PATCH", "/paintings", { id, revision: 3, visibility: "published" }, 400)
    const published = await call("edit_painting", { id, revision: 3, price_usd_cents: 40000, visibility: "published" })
    assert.equal(published.details.medium, "Oil")
    assert.deepEqual(
        (await works()).find((p) => p.id === id),
        { id, details: published.details, visibility: "published" }
    )
    assert.deepEqual(await http("GET", publicWork, undefined, 200, false), {
        id,
        details: published.details,
        visibility: "published",
    })
    assert.deepEqual(await http("GET", publicPhoto, undefined, 200, false), preview)
    for (const edge of [360, 720, 1200, 1920]) {
        const webp = await fetch(origin + publicPhoto + "?size=" + edge)
        assert.equal(webp.headers.get("content-type"), "image/webp")
        assert.equal(Buffer.from(await webp.arrayBuffer()).toString("ascii", 8, 12), "WEBP")
    }
    assert.equal((await fetch(origin + publicPhoto + "?size=1")).status, 400)
    const thumb = await fetch(origin + publicPhoto + "?thumbnail=true")
    assert.equal(thumb.status, 200)
    assert.match(thumb.headers.get("cache-control"), /public, max-age=0, s-maxage=60/)
    // Repeated local runs may already have reserved earlier days for archived fixtures.
    let chosen
    for (let n = 0; n < 365 && !chosen; n++) {
        const day = new Date(Date.UTC(2024, 0, 1 + n))
        const query = "?year=2024&month=" + (day.getUTCMonth() + 1) + "&day=" + day.getUTCDate()
        const responses = await Promise.all(Array.from({ length: 3 }, () => fetch(origin + "/today.json" + query)))
        if (responses.every((r) => r.status === 404)) continue
        for (const response of responses) {
            assert.equal(response.status, 200)
            assert.equal(response.headers.get("cache-control"), "no-store")
            assert.equal(response.headers.get("access-control-allow-origin"), "*")
            const art = await response.json()
            assert.equal(art.id, id)
            assert.equal(art.date, day.toISOString().slice(0, 10))
            assert.equal(art.title, "Test")
            assert.equal(art.price_usd_cents, 40000)
            assert.equal(new URL(art.painting).pathname, "/painting/" + id)
            assert.equal(new URL(art.permalink).search, query)
            assert.equal(art.image, origin + "/today.jpg" + query)
            assert.equal(art.json, origin + "/today.json" + query)
            assert.ok(!("revision" in art || "photo_id" in art))
            chosen = query
        }
    }
    assert.ok(chosen)
    assert.deepEqual(await daily("/today.jpg" + chosen), preview)
    // The tiny fixture is already below each cap. It should never be enlarged.
    for (const size of [360, 720, 1200]) {
        assert.deepEqual(await daily("/today.jpg" + chosen + "&size=" + size), preview)
    }
    const later = await http("POST", "/paintings", {
        title: "Later",
        painted_on: "2025-01-01",
        availability: "on_request",
    })
    await http("PUT", "/paintings/" + later.id + "/photo/1", png)
    await http("PATCH", "/paintings", { id: later.id, revision: 2, visibility: "published" })
    assert.equal((await daily("/today.json" + chosen)).id, id)
    await http("POST", "/gallery/inquiries", inquiry, 202, false)
    await http("POST", "/gallery/inquiries", { ...inquiry, recipient: "other@example.org" }, 422, false)
    await http("POST", "/gallery/inquiries", { ...inquiry, email: "invalid" }, 400, false)
    await http("PATCH", "/paintings", { id, revision: 3, price_usd_cents: 50000 }, 409)
    assert.equal((await call("get_painting", { id })).details.price_usd_cents, 40000)
    const sold = await http("PATCH", "/paintings", {
        id,
        revision: 4,
        details: { ...draft.details, availability: "sold" },
    })
    assert.equal(sold.details.availability, "sold")
    await http("POST", "/gallery/inquiries", inquiry, 404, false)
    assert.equal((await call("edit_painting", { id, revision: 5, visibility: "archived" })).visibility, "archived")
    assert.ok(!(await works()).some((p) => p.id === id))
    await http("GET", publicWork, undefined, 404, false)
    await http("GET", publicPhoto, undefined, 404, false)
    await http("POST", "/gallery/inquiries", inquiry, 404, false)
    assert.equal((await view(image)).status, 200)
    assert.equal((await view(image + "?thumbnail=true")).headers.get("cache-control"), "private, no-store")
    await daily("/today.json" + chosen, 404)
    await daily("/today.jpg" + chosen, 404)
    await daily("/today.jpg" + chosen + "&size=360", 404)
    await http("PATCH", "/paintings", { id: later.id, revision: 3, visibility: "archived" })
    const deleted = (await (await view("/draft")).json()).find((p) => p.id === id)
    assert.equal(deleted.visibility, "archived")
    const status = (revision, action, expected) => update("/draft/status", { revision, id, action }, expected)
    await status(deleted.revision, "sell", 400)
    const restored = await status(deleted.revision, "restore")
    assert.equal(restored.visibility, "draft")
    await http("GET", publicWork, undefined, 404, false)
    await status(deleted.revision, "restore", 409)
    const unsold = await status(restored.revision, "undo_sale")
    const sale = await call("change_status", { revision: unsold.revision, id, action: "sell" })
    assert.equal(sale.details.availability, "sold")
    assert.equal(sale.visibility, "draft")
    assert.deepEqual((await status(sale.revision, "undo_sale")).details, unsold.details)
    const newPath = "/draft/paintings"
    const newDraft = { details: draft.details, image_base64: edit.image_base64 }
    await update(newPath, newDraft, 403, "https://example.org")
    await update(newPath, { details: info }, 422)
    await update(newPath, { ...newDraft, visibility: "published" }, 422)
    await update(newPath, { ...newDraft, image_base64: "bad" }, 400)
    const staged = { id: crypto.randomUUID(), parts: 2 }
    const stage = (part, body, session = cookie) =>
        fetch(origin + "/draft/uploads/" + staged.id + "/" + part, {
            method: "POST",
            headers: { Origin: browser, Cookie: session, "Content-Type": "application/octet-stream" },
            body,
        })
    const first = Buffer.alloc(4 * 1024 * 1024)
    png.copy(first)
    assert.equal((await stage(0, first, "")).status, 401)
    assert.equal((await stage(16, png)).status, 400)
    assert.equal((await stage(0, Buffer.alloc(first.length + 1))).status, 413)
    assert.equal((await stage(0, first)).status, 204)
    const phone = { details: draft.details, upload: staged }
    await update(newPath, phone, 400)
    await update(newPath, { ...newDraft, upload: staged }, 400)
    assert.equal((await stage(1, Buffer.from([1]))).status, 204)
    const large = await update(newPath, phone)
    assert.ok(large.has_photo)
    const privatePreview = "/draft/" + large.id + "/preview?size=360"
    assert.equal((await view(privatePreview)).headers.get("content-type"), "image/webp")
    assert.equal((await fetch(origin + privatePreview.replace("/draft", "/gallery"))).status, 404)
    const added = await update(newPath, newDraft)
    assert.equal(added.visibility, "draft")
    assert.equal(added.has_photo, true)
    assert.equal(added.details.painted_on, "2024-02-29")
    await http("GET", "/gallery/" + added.id, undefined, 404, false)
    const kept = await http("PATCH", "/paintings", { id: added.id, revision: 1, details: info })
    assert.equal(kept.details.painted_on, "2024-02-29")
    const paintingPath = "/draft/painting"
    const manual = {
        id,
        revision: sale.revision + 1,
        visibility: "draft",
        details: {
            ...unsold.details,
            title: "Morning light",
            painted_on: "2021-06-13",
            availability: "available",
            price_usd_cents: 15250,
        },
        image_base64: edit.image_base64,
    }
    await update(paintingPath, manual, 403, "https://example.org")
    await update(paintingPath, { ...manual, image_base64: "bad" }, 400)
    await update(paintingPath, { ...manual, visibility: "published" }, 400)
    const revised = await update(paintingPath, manual)
    assert.equal(revised.revision, manual.revision + 1)
    assert.equal(revised.has_photo, true)
    assert.deepEqual(revised.details, manual.details)
    await update(paintingPath, manual, 409)
    await http("GET", publicWork, undefined, 404, false)
    const publish = { id, revision: revised.revision, visibility: "published", details: revised.details }
    await update(paintingPath, { ...publish, details: { ...revised.details, price_usd_cents: null } }, 400)
    const visible = await update(paintingPath, publish)
    assert.deepEqual((await http("GET", publicWork, undefined, 200, false)).details, revised.details)
    await update(paintingPath, { ...manual, revision: visible.revision }, 400)
    const hidden = await update(paintingPath, { ...publish, revision: visible.revision, visibility: "draft" })
    await http("GET", publicWork, undefined, 404, false)
    const archived = await status(hidden.revision, "delete")
    assert.equal(archived.visibility, "archived")
    await update(paintingPath, { ...manual, revision: archived.revision }, 400)
    assert.equal((await view("/draft/logout", "POST")).status, 204)
    assert.equal((await view("/draft")).status, 401)
    assert.equal(await (await view("/draft/session")).json(), false)
    await status(deleted.revision, "restore", 401)
    await update(newPath, newDraft, 401)
    await update(paintingPath, manual, 401)
    await update("/draft/profile", edit, 401)
    await update("/draft/setup", { email: "visitor@example.org" }, 401)
    assert.equal((await view("/draft/setup")).status, 401)
    assert.ok(Array.isArray(await call("list_paintings", {})))
    await http("GET", "/paintings/private-path-marker?query-marker", undefined, 404)
    await sleep(100)
    assert.match(logs, /response_ready_ms/)
    assert.match(logs, /request_id/)
    assert.match(logs, /paintings\/\{id\}/)
    for (const sensitive of [
        key,
        token,
        cookie.split("=")[1],
        "private-path-marker",
        "query-marker",
        "ignored@example.org",
        testEmail,
        inquiry.email,
        inquiry.message,
        id,
    ]) {
        assert.ok(!logs.includes(sensitive), "Private data appeared in request logs")
    }
    console.log("Swagger, logging, HTTP, MCP and desktop photo workflow passed")
} finally {
    client.kill()
    api.kill()
    await rm(folder, { recursive: true, force: true })
}
