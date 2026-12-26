import { ZoomIn, ZoomOut } from "lucide-react"
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs"
import { useEffect, useRef, useState } from "react"

export function CvPreview({ url, draft }: { url: string; draft: boolean }) {
    const container = useRef<HTMLDivElement>(null)
    const viewer = useRef<PDFViewer | null>(null)
    const [zoomed, setZoomed] = useState(false)
    const [page, setPage] = useState("")
    const [status, setStatus] = useState("Loading PDF…")
    useEffect(() => {
        const controller = new AbortController()
        const element = container.current!
        import("../cvViewer")
            .then(async ({ showPdf }) => {
                if (controller.signal.aborted) return
                const result = await showPdf(element, url, draft, controller.signal, setStatus, setPage)
                if (!controller.signal.aborted) viewer.current = result
            })
            .catch(() => {
                if (!controller.signal.aborted)
                    setStatus("Preview unavailable. Use the download button to read the CV.")
            })
        return () => {
            controller.abort()
            viewer.current = null
        }
    }, [url, draft])
    return (
        <section className="cv-preview" aria-label="CV document">
            <div className="cv-tools">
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
            <div className="cv-frame">
                <div
                    ref={container}
                    className="cv-scroll"
                    role="region"
                    aria-label="Scrollable PDF preview"
                    tabIndex={0}
                >
                    <div className="pdfViewer" />
                </div>
                {status && <p role="status">{status}</p>}
            </div>
        </section>
    )
}
