import { useRef, useState } from "react"
import { Pencil, X } from "lucide-react"
import type { Decision, HeaderPreview } from "../generated/api"
import { failure, type Gallery } from "../gallery"

export function HeaderEditor({
    site,
    preview,
    change,
}: {
    site: Gallery
    preview?: HeaderPreview
    change: (value: HeaderPreview) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const [message, setMessage] = useState("")
    const [decision, setDecision] = useState<Decision | null>(null)
    const [editing, setEditing] = useState(false)

    async function open() {
        setError("")
        setMessage("")
        setDecision(null)
        setEditing(!preview?.has_draft)
        dialog.current?.showModal()
        if (!preview) {
            setBusy(true)
            try {
                const latest = await site.header()
                change(latest)
                setEditing(!latest.has_draft)
            } catch {
                setError("Could not load the header. Close and reopen to retry.")
            } finally {
                setBusy(false)
            }
        }
    }
    async function update(form?: FormData) {
        if (busy || !preview) return
        setBusy(true)
        setError("")
        setMessage("")
        try {
            if (form) {
                change(
                    await site.saveHeader({
                        revision: preview.revision,
                        header: { name: String(form.get("name")), tagline: String(form.get("tagline")) },
                    })
                )
                setEditing(false)
                setMessage("Draft saved. Only you can see this header until you publish it.")
            } else if (decision) {
                change(await site.decideHeader({ revision: preview.revision, action: decision }))
                setDecision(null)
                setMessage(decision === "publish" ? "Header published." : "Header draft discarded.")
            }
        } catch (cause) {
            setError(failure(cause))
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <button onClick={open} aria-haspopup="dialog">
                <Pencil size={17} aria-hidden="true" /> Edit header
            </button>
            <dialog
                ref={dialog}
                className="header-editor"
                aria-labelledby="header-editor-title"
                onCancel={(event) => {
                    if (busy) event.preventDefault()
                }}
            >
                <button
                    className="close"
                    aria-label="Close header editor"
                    disabled={busy}
                    onClick={() => dialog.current?.close()}
                >
                    <X />
                </button>
                <h2 id="header-editor-title">Edit header</h2>
                {preview &&
                    (editing ? (
                        <form
                            onSubmit={(event) => {
                                event.preventDefault()
                                void update(new FormData(event.currentTarget))
                            }}
                        >
                            <label>
                                Display name
                                <input name="name" defaultValue={preview.header.name} required maxLength={60} />
                            </label>
                            <label>
                                Tagline (optional)
                                <input name="tagline" defaultValue={preview.header.tagline} maxLength={60} />
                            </label>
                            <button className="solid" disabled={busy}>
                                {busy ? "Saving…" : "Save and preview"}
                            </button>
                        </form>
                    ) : (
                        <>
                            <p>{preview.has_draft ? "Draft preview" : "Published header"}</p>
                            <div className="brand-preview">
                                <span className="signature">{preview.header.name}</span>
                                {preview.header.tagline && <span className="fine">{preview.header.tagline}</span>}
                            </div>
                            <div className="edit-row">
                                {decision ? (
                                    <>
                                        <span>
                                            {decision === "publish"
                                                ? "Publish this header on every page?"
                                                : "Discard the unpublished header?"}
                                        </span>
                                        <button disabled={busy} onClick={() => setDecision(null)}>
                                            Cancel
                                        </button>
                                        <button className="solid" disabled={busy} onClick={() => update()}>
                                            {decision === "publish" ? "Yes, publish" : "Yes, discard"}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button onClick={() => setEditing(true)}>Edit text</button>
                                        {preview.has_draft && (
                                            <>
                                                <button onClick={() => setDecision("discard")}>Discard draft</button>
                                                <button className="solid" onClick={() => setDecision("publish")}>
                                                    Publish header
                                                </button>
                                            </>
                                        )}
                                    </>
                                )}
                            </div>
                        </>
                    ))}
                {error && <p role="alert">{error}</p>}
                <div role="status">{busy && !preview ? "Loading header…" : message}</div>
            </dialog>
        </>
    )
}
