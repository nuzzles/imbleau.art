import { useRef, useState } from "react"
import { ArrowRight, Pencil, Check } from "lucide-react"
import portrait from "../roselynn.webp"
import { failure, type Gallery } from "../gallery"
import type { Decision, ProfilePreview } from "../generated/api"
import { PhotoAlert, PhotoEditor, type PhotoChange } from "./PhotoEditor"

export function About({ home, site, initial }: { home: string; site: Gallery; initial: ProfilePreview }) {
    const [progress, setProgress] = useState("")
    const [photo, setPhoto] = useState<PhotoChange>()
    const [preview, setPreview] = useState(initial)
    const [editing, setEditing] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const [message, setMessage] = useState("")
    const [decision, setDecision] = useState<Decision | null>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    const { profile, revision, has_draft } = preview
    const current = profile.has_portrait ? site.portrait(revision) : portrait
    const focusTitle = () => requestAnimationFrame(() => heading.current?.focus())
    async function update(action: Decision | "save", form?: FormData) {
        if (busy || photo === "invalid") return
        setBusy(true)
        setError("")
        setMessage("")
        try {
            if (form) {
                setPreview(
                    await site.saveProfile({
                        revision,
                        headline: String(form.get("headline")),
                        summary: String(form.get("summary")),
                        upload: typeof photo === "object" ? await site.uploadPhoto(photo, setProgress) : undefined,
                        reset_portrait: photo === "reset",
                    })
                )
                setPhoto(undefined)
                setEditing(false)
                setMessage("Draft saved. Review your page below before publishing.")
            } else if (action !== "save") {
                setPreview(await site.decideProfile({ revision, action }))
                setMessage(
                    action === "publish"
                        ? "Your About page is now published."
                        : "Draft discarded. Your published page is unchanged."
                )
                setDecision(null)
            }
            focusTitle()
        } catch (e) {
            setError(failure(e))
        } finally {
            setProgress("")
            setBusy(false)
        }
    }
    return (
        <main id="content">
            {site.draft && (
                <section className="editor" aria-label="About page controls">
                    <div className="edit-row">
                        <strong>{has_draft ? "Draft preview" : "Published page"}</strong>
                        {!editing && !decision && (
                            <>
                                <button
                                    onClick={() => {
                                        setPhoto(undefined)
                                        setEditing(true)
                                        setError("")
                                        setMessage("")
                                        focusTitle()
                                    }}
                                >
                                    <Pencil size={17} /> Edit profile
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
                            <div className="edit-row" role="group" aria-label="Confirm changes">
                                <span>
                                    {decision === "publish"
                                        ? "Replace your public About page with this preview?"
                                        : "Discard your unpublished changes?"}
                                </span>
                                <button
                                    disabled={busy}
                                    onClick={() => {
                                        setDecision(null)
                                        setError("")
                                    }}
                                >
                                    Cancel
                                </button>
                                <button disabled={busy} className="solid" onClick={() => update(decision)}>
                                    {decision === "publish" ? "Yes, publish" : "Yes, discard"}
                                </button>
                            </div>
                        )}
                    </div>
                    <div role="status">{message}</div>
                </section>
            )}
            {editing ? (
                <form
                    className="bio-form"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void update("save", new FormData(e.currentTarget))
                    }}
                >
                    <h1 tabIndex={-1} ref={heading}>
                        Edit profile
                    </h1>
                    <PhotoEditor
                        current={current}
                        original={portrait}
                        photo={photo}
                        change={(next) => {
                            setError("")
                            setPhoto(next)
                        }}
                        disabled={busy}
                    />
                    <label>
                        Headline
                        <input name="headline" required maxLength={120} defaultValue={profile.headline} />
                    </label>
                    <label>
                        Summary
                        <textarea name="summary" rows={9} maxLength={4000} required defaultValue={profile.summary} />
                    </label>
                    <div className="edit-row">
                        <button
                            disabled={busy}
                            type="button"
                            onClick={() => {
                                setPhoto(undefined)
                                setEditing(false)
                                setError("")
                                focusTitle()
                            }}
                        >
                            Cancel
                        </button>
                        <button className="solid" aria-live="polite" disabled={busy || photo === "invalid"}>
                            <Check size={18} />
                            {busy ? progress || "Saving…" : "Save and preview"}
                        </button>
                    </div>
                    {error && <PhotoAlert message={error} />}
                </form>
            ) : (
                <>
                    {error && (
                        <p role="alert" className="editor">
                            {error}
                        </p>
                    )}
                    <article className="about">
                        <div className="portrait">
                            <img
                                key={revision}
                                src={current}
                                alt="Roselynn Imbleau"
                                width={258}
                                height={300}
                                crossOrigin={profile.has_portrait && site.draft ? "use-credentials" : undefined}
                                fetchPriority="high"
                            />
                        </div>
                        <div>
                            <h1 tabIndex={-1} ref={heading}>
                                {profile.headline}
                            </h1>
                            {profile.summary.split(/\n\s*\n/).map((text, i) => (
                                <p key={i}>{text}</p>
                            ))}
                            <a href={home}>
                                View paintings <ArrowRight size={20} />
                            </a>
                        </div>
                    </article>
                </>
            )}
        </main>
    )
}
