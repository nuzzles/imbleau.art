import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { createCvPdf } from "./cvPdf"

async function pdfText(bytes: Uint8Array) {
    const task = getDocument({ data: bytes, useSystemFonts: true })
    try {
        const pdf = await task.promise
        const pages = []
        for (let n = 1; n <= pdf.numPages; n++) {
            const page = await pdf.getPage(n)
            const content = await page.getTextContent()
            const lines = content.items.flatMap((item) => ("str" in item && item.str ? [item.str] : []))
            expect(lines.pop()).toBe(String(n))
            pages.push(lines.join(""))
        }
        return pages.join("").replace(/\s/g, "")
    } finally {
        await task.destroy()
    }
}

test("the starter download and a regenerated CV contain every line of the editable source", async () => {
    const assets = new URL("../../api/assets/", import.meta.url)
    const source = readFileSync(new URL("artist-cv.txt", assets), "utf8")
    const expected = source.replace(/\s/g, "")
    expect(await pdfText(new Uint8Array(readFileSync(new URL("artist-cv.pdf", assets))))).toBe(expected)
    expect(await pdfText(new Uint8Array(await createCvPdf(source).getBuffer()))).toBe(expected)
})
