import { useRef, useState } from "react"
import { Download, Pencil } from "lucide-react"
import { failure, type Gallery } from "../gallery"
import type { Decision, PagePreview } from "../generated/api"

function encodePdf(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => resolve(String(reader.result).split(",")[1])
        reader.readAsDataURL(file)
    })
}

export function ArtistPageView({ site, initial }: { site: Gallery; initial: PagePreview }) {
    const [preview, setPreview] = useState(initial)
    const [editing, setEditing] = useState(false)
    const [decision, setDecision] = useState<Decision | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const [message, setMessage] = useState("")
    const heading = useRef<HTMLHeadingElement>(null)
    const { page, revision, has_draft, text } = preview
    const isBio = page === "bio"
    const title = isBio ? "Bio" : "CV"
    const focusHeading = () => requestAnimationFrame(() => heading.current?.focus())

    async function update(form?: FormData) {
        if (busy) return
        setError("")
        setMessage("")
        setBusy(true)
        try {
            if (form) {
                const file = form.get("pdf")
                if (!isBio && (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024)) {
                    setError("Choose a PDF no larger than 4 MiB.")
                    return
                }
                const content = isBio
                    ? { text: String(form.get("text")) }
                    : { pdf_base64: await encodePdf(file as File) }
                setPreview(await site.savePage(page, { revision, ...content }))
                setEditing(false)
                setMessage("Draft saved. Review it before publishing.")
            } else if (decision) {
                setPreview(await site.decidePage(page, { revision, action: decision }))
                setMessage(
                    decision === "publish" ? `${title} published.` : "Draft discarded. The published page is unchanged."
                )
                setDecision(null)
            }
            focusHeading()
        } catch (cause) {
            setError(failure(cause))
        } finally {
            setBusy(false)
        }
    }

    async function downloadPreview() {
        setError("")
        try {
            const link = document.createElement("a")
            link.href = URL.createObjectURL(await site.cvPreview())
            link.download = "artist-cv.pdf"
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        } catch {
            setError("Could not download the PDF. Refresh the page and try again.")
        }
    }

    return (
        <main id="content">
            {site.draft && (
                <section className="editor" aria-label={`${title} page controls`}>
                    <div className="edit-row">
                        <strong>{has_draft ? "Draft preview" : "Published page"}</strong>
                        {!editing && !decision && (
                            <>
                                <button
                                    onClick={() => {
                                        setEditing(true)
                                        setError("")
                                        setMessage("")
                                        focusHeading()
                                    }}
                                >
                                    <Pencil size={16} /> Edit {title}
                                </button>
                                {has_draft && (
                                    <>
                                        <button onClick={() => setDecision("discard")}>Discard draft</button>
                                        <button className="solid" onClick={() => setDecision("publish")}>
                                            Publish changes
                                        </button>
                                    </>
                                )}
                            </>
                        )}
                        {decision && (
                            <>
                                <span>
                                    {decision === "publish"
                                        ? `Publish this ${title} for everyone?`
                                        : "Discard these unpublished changes?"}
                                </span>
                                <button disabled={busy} onClick={() => setDecision(null)}>
                                    Cancel
                                </button>
                                <button className="solid" disabled={busy} onClick={() => update()}>
                                    {decision === "publish" ? "Yes, publish" : "Yes, discard"}
                                </button>
                            </>
                        )}
                    </div>
                    <div role="status">{message}</div>
                </section>
            )}
            {error && (
                <p className="editor" role="alert">
                    {error}
                </p>
            )}
            {editing ? (
                <form
                    className="bio-form"
                    onSubmit={(event) => {
                        event.preventDefault()
                        void update(new FormData(event.currentTarget))
                    }}
                >
                    <h1 ref={heading} tabIndex={-1}>
                        Edit {title}
                    </h1>
                    {isBio ? (
                        <label>
                            Biography
                            <textarea name="text" defaultValue={text ?? ""} rows={9} maxLength={4000} required />
                        </label>
                    ) : (
                        <label>
                            CV document (PDF, up to 4 MiB)
                            <input name="pdf" type="file" accept="application/pdf,.pdf" required />
                        </label>
                    )}
                    <div className="edit-row">
                        <button
                            disabled={busy}
                            type="button"
                            onClick={() => {
                                setEditing(false)
                                setError("")
                                focusHeading()
                            }}
                        >
                            Cancel
                        </button>
                        <button disabled={busy} className="solid">
                            {busy ? "Saving…" : "Save and preview"}
                        </button>
                    </div>
                </form>
            ) : (
                <article className="artist-page">
                    <div className="artist-page-inner">
                        <div>
                            <span className="kicker">{isBio ? "The artist" : "Artist document"}</span>
                            <h1 ref={heading} tabIndex={-1}>
                                {title}
                            </h1>
                        </div>
                        <div>
                            {isBio ? (
                                <p className="bio-copy">{text}</p>
                            ) : (
                                <>
                                    <h2>Curriculum vitae</h2>
                                    {site.draft ? (
                                        <button className="solid" onClick={downloadPreview}>
                                            <Download size={18} /> Download preview (PDF)
                                        </button>
                                    ) : (
                                        <a className="solid" href={site.cvUrl}>
                                            <Download size={18} /> Download CV (PDF)
                                        </a>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </article>
            )}
        </main>
    )
}
