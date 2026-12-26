import { useRef, useState } from "react"
import { Pencil } from "lucide-react"
import { failure, type Gallery } from "../gallery"
import type { Decision, PagePreview } from "../generated/api"
import { CvPreview } from "./CvPreview"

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
                const text = String(form.get("text") ?? "").trim()
                if (!text) {
                    setError(`Enter the ${isBio ? "biography" : "CV text"} before saving.`)
                    return
                }
                setPreview(await site.savePage(page, { revision, text }))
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
                    <label>
                        {isBio ? "Biography" : "CV text"}
                        <textarea
                            name="text"
                            defaultValue={text}
                            rows={isBio ? 9 : 20}
                            maxLength={isBio ? 4000 : 32000}
                            required
                            aria-describedby={isBio ? undefined : "cv-hint"}
                        />
                    </label>
                    {!isBio && (
                        <p id="cv-hint">Use a blank line between sections and end section headings with a colon.</p>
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
                <article className={isBio ? "artist-page" : "artist-page cv-page"}>
                    <div className="artist-page-inner">
                        {isBio ? (
                            <>
                                <div>
                                    <span className="kicker">The artist</span>
                                    <h1 ref={heading} tabIndex={-1}>
                                        Bio
                                    </h1>
                                </div>
                                <p className="bio-copy">{text}</p>
                            </>
                        ) : (
                            <CvPreview key={text} text={text} draft={site.draft}>
                                <h1 ref={heading} tabIndex={-1}>
                                    Curriculum vitae
                                </h1>
                            </CvPreview>
                        )}
                    </div>
                </article>
            )}
        </main>
    )
}
