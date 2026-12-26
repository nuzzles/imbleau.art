import { AnnotationMode, getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs"
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"
import { EventBus, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs"
import "pdfjs-dist/legacy/web/pdf_viewer.css"

GlobalWorkerOptions.workerSrc = workerUrl

export async function showPdf(
    container: HTMLDivElement,
    url: string,
    withCredentials: boolean,
    signal: AbortSignal,
    setStatus: (message: string) => void,
    setPage: (label: string) => void
) {
    const eventBus = new EventBus()
    const options = {
        container,
        eventBus,
        abortSignal: signal,
        removePageBorders: true,
        annotationMode: AnnotationMode.DISABLE,
    }
    const viewer = new PDFViewer(options)
    const task = getDocument({ url, withCredentials })
    const resize = new ResizeObserver(() => {
        if (viewer.pagesCount && viewer.currentScaleValue === "page-width") viewer.currentScaleValue = "page-width"
    })
    resize.observe(container)
    signal.addEventListener(
        "abort",
        () => {
            resize.disconnect()
            viewer.setDocument(null)
            void task.destroy()
        },
        { once: true }
    )
    const updatePage = () => setPage(`Page ${viewer.currentPageNumber} of ${viewer.pagesCount}`)
    eventBus.on("pagechanging", updatePage)
    eventBus.on("pagesinit", () => {
        updatePage()
        viewer.currentScaleValue = "page-width"
    })
    eventBus.on("pagerendered", ({ error }: { error?: Error }) => {
        if (!signal.aborted) setStatus(error ? "Preview unavailable. Use the download button to read the CV." : "")
    })
    const pdf = await task.promise
    if (!signal.aborted) viewer.setDocument(pdf)
    return viewer
}
