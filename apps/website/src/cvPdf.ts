import pdfMake from "pdfmake/build/pdfmake.js"
import fonts from "pdfmake/build/vfs_fonts.js"
import type { Content } from "pdfmake/interfaces"

pdfMake.addVirtualFileSystem(fonts)

export function createCvPdf(text: string) {
    const content: Content[] = []
    let afterBlank = false
    for (const line of text.trim().split(/\r?\n/)) {
        if (!line.trim()) {
            afterBlank = true
            continue
        }
        const title = content.length === 0
        const heading = line.trimEnd().endsWith(":")
        content.push({
            text: line,
            fontSize: title ? 24 : heading ? 14 : 10.5,
            bold: title || heading,
            headlineLevel: heading ? 1 : undefined,
            margin: [0, afterBlank ? 9 : 0, 0, 3],
        })
        afterBlank = false
    }
    return pdfMake.createPdf({
        info: { title: "Roselynn Imbleau — Curriculum Vitae", author: "Roselynn Imbleau" },
        pageSize: "LETTER",
        pageMargins: [48, 45, 48, 45],
        defaultStyle: { lineHeight: 1.15, color: "#202e29" },
        content,
        footer: (page) => ({ text: String(page), alignment: "center", fontSize: 9, marginTop: 12 }),
        pageBreakBefore: (node, context) => node.headlineLevel === 1 && !context.getFollowingNodesOnPage().length,
    })
}
