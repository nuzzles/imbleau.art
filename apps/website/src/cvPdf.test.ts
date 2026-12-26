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

test("a multi-page CV preserves the edited text and numbers each page", async () => {
    const entries = Array.from({ length: 150 }, (_, i) => `Exhibition ${i + 1} — Café Étude`)
    const source = ["Roselynn Imbleau", "", "Exhibitions:", ...entries].join("\n")
    expect(await pdfText(new Uint8Array(await createCvPdf(source).getBuffer()))).toBe(source.replace(/\s/g, ""))
})
