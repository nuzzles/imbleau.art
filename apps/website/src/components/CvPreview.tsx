import { Download, ZoomIn, ZoomOut } from "lucide-react"
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs"
import { useEffect, useRef, useState, type ReactNode } from "react"

export function CvPreview({ text, draft, children }: { text: string; draft: boolean; children: ReactNode }) {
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
            const { createCvPdf } = await import("../cvPdf")
            if (signal.aborted) return
            const blob = await createCvPdf(text).getBlob()
            if (signal.aborted) return
            url = URL.createObjectURL(blob)
            setDownload(url)
            const [{ showPdf }, data] = await Promise.all([import("../cvViewer"), blob.arrayBuffer()])
            if (signal.aborted) return
            const result = await showPdf(element, data, signal, setStatus, setPage)
            if (!signal.aborted) viewer.current = result
        }
        void render().catch(() => {
            if (!signal.aborted)
                setStatus(
                    url
                        ? "Preview unavailable. Use the download button to read the CV."
                        : "Could not generate the PDF. Refresh the page to try again."
                )
        })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
            viewer.current = null
        }
    }, [text])
    return (
        <>
            <div>
                {children}
                <a className="solid" href={download} aria-disabled={!download} download="artist-cv.pdf">
                    <Download size={18} /> {draft ? "Download preview (PDF)" : "Download CV (PDF)"}
                </a>
            </div>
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
        </>
    )
}
