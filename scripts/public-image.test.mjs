import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const code = readFileSync(new URL("../terraform/public-image.js", import.meta.url), "utf8")
function edge(uri, fields, day = "2026-12-31T23:59:59Z") {
    const request = { uri, querystring: Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value }])) }
    const DateAtEdge = class extends Date {
        constructor() {
            super(day)
        }
    }
    return structuredClone(runInNewContext(code + "\nhandler({request})", { request, Date: DateAtEdge }))
}

test("daily JPEG cache keys roll over at UTC midnight and keep dated sizes separate", () => {
    const daily = (params, time) => edge("/today.jpg", params, time).querystring
    assert.deepEqual(daily({}), daily({ year: "2026", month: "12", day: "31" }))
    assert.deepEqual(daily({}, "2027-01-01T00:00:00Z"), daily({ year: "2027", month: "01", day: "01" }))
    assert.notDeepEqual(daily({ size: "360" }), daily({ size: "720" }))
    assert.equal(edge("/today.jpg", { size: "1" }).statusCode, 400)
    assert.equal(edge("/today.jpg", { month: "1" }).statusCode, 400)
})

test("only public previews and their size selector reach the image origin", () => {
    const uri = "/gallery/00000000-0000-0000-0000-000000000001/preview"
    assert.deepEqual(edge(uri, { thumbnail: "false", extra: "test" }).querystring, {})
    assert.deepEqual(edge(uri, { thumbnail: "true" }).querystring, { thumbnail: { value: "true" } })
    for (const size of ["360", "720", "1200", "1920"])
        assert.deepEqual(edge(uri, { size, thumbnail: "true", other: "secret" }).querystring, { size: { value: size } })
    assert.equal(edge(uri, { size: "480" }).statusCode, 400)
    assert.equal(edge(uri.replace("/gallery/", "/draft/"), {}).statusCode, 404)
    assert.equal(edge("/gallery/profile/portrait", {}).statusCode, 404)
})
