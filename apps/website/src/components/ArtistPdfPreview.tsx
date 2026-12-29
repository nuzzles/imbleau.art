import { Download, ZoomIn, ZoomOut } from "lucide-react"
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs"
import { useEffect, useRef, useState, type ReactNode } from "react"
import type { ArtistPage } from "../generated/api"

type Props = { kind: ArtistPage; text: string; draft: boolean; children: ReactNode }

export function ArtistPdfPreview({ kind, text, draft, children }: Props) {
    const label = kind === "bio" ? "Bio" : "CV"
    const container = useRef<HTMLDivElement>(null)
    const viewer = useRef<PDFViewer | null>(null)
    const [zoomed, setZoomed] = useState(false)
    const [page, setPage] = useState("")
    const [status, setStatus] = useState("Loading PDF…")
    const [download, setDownload] = useState<string>()
    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        const element = container.current!
        let url: string | undefined
        async function render() {
            const { createArtistPdf } = await import("../artistPdf")
            if (signal.aborted) return
            const blob = await createArtistPdf(kind, text).getBlob()
            if (signal.aborted) return
            url = URL.createObjectURL(blob)
            setDownload(url)
            const [{ showPdf }, data] = await Promise.all([import("../pdfViewer"), blob.arrayBuffer()])
            if (signal.aborted) return
            const result = await showPdf(element, data, signal, setStatus, setPage)
            if (!signal.aborted) viewer.current = result
        }
        void render().catch(() => {
            if (!signal.aborted)
                setStatus(
                    url
                        ? "Preview unavailable. Use the download button to read the PDF."
                        : "Could not generate the PDF. Refresh the page to try again."
                )
        })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
            viewer.current = null
        }
    }, [kind, text])
    return (
        <>
            <div className={kind === "cv" ? "cv-intro" : undefined}>
                {children}
                <a className="solid" href={download} aria-disabled={!download} download={`artist-${kind}.pdf`}>
                    <Download size={18} /> {draft ? "Download preview (PDF)" : `Download ${label} (PDF)`}
                </a>
            </div>
            <section aria-label={`${label} document`}>
                <div className="pdf-tools">
                    <span>{page}</span>
                    <button
                        disabled={!!status}
                        onClick={() => {
                            const pdf = viewer.current
                            if (!pdf) return
                            if (zoomed) pdf.currentScaleValue = "page-width"
                            else pdf.currentScale = Math.max(1.25, pdf.currentScale * 1.5)
                            setZoomed(!zoomed)
                        }}
                    >
                        {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
                        {zoomed ? "Fit to width" : "Zoom in"}
                    </button>
                </div>
                <div className="pdf-frame">
                    <div
                        ref={container}
                        className="pdf-scroll"
                        role="region"
                        aria-label="Scrollable PDF preview"
                        tabIndex={0}
                    >
                        <div className="pdfViewer" />
                    </div>
                    {status && <p role="status">{status}</p>}
                </div>
            </section>
        </>
    )
}
