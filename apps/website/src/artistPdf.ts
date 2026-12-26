import pdfMake from "pdfmake/build/pdfmake.js"
import fonts from "pdfmake/build/vfs_fonts.js"
import type { Content } from "pdfmake/interfaces"
import type { ArtistPage } from "./generated/api"

pdfMake.addVirtualFileSystem(fonts)

function cvContent(text: string): Content[] {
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
    return content
}

export function createArtistPdf(kind: ArtistPage, text: string) {
    const bio = kind === "bio"
    const title = bio ? "Artist Biography" : "Curriculum Vitae"
    const content: Content[] = bio
        ? [
              { text: "Roselynn Imbleau", fontSize: 24, bold: true },
              { text: title, fontSize: 14, margin: [0, 3, 0, 16] },
              ...text
                  .trim()
                  .replace(/\r\n/g, "\n")
                  .split(/\n[ \t]*\n+/)
                  .map((paragraph) => ({
                      text: paragraph,
                      fontSize: 12,
                      lineHeight: 1.3,
                      marginBottom: 10,
                  })),
          ]
        : cvContent(text)
    return pdfMake.createPdf({
        info: { title: `Roselynn Imbleau — ${title}`, author: "Roselynn Imbleau" },
        pageSize: "LETTER",
        pageMargins: [48, 45, 48, 45],
        defaultStyle: { lineHeight: 1.15, color: "#202e29" },
        content,
        footer: (page) => ({ text: String(page), alignment: "center", fontSize: 9, marginTop: 12 }),
        pageBreakBefore: (node, context) => node.headlineLevel === 1 && !context.getFollowingNodesOnPage().length,
    })
}
