import { useRef, useState } from "react"
import { ArrowRight, Pencil, Check } from "lucide-react"
import portrait from "../roselynn.webp"
import { failure, type Gallery } from "../gallery"
import type { Decision, ProfilePreview } from "../generated/api"

function readPhoto(file: File) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => resolve(String(reader.result).split(",")[1])
        reader.readAsDataURL(file)
    })
}

export function About({ home, site, initial }: { home: string; site: Gallery; initial: ProfilePreview }) {
    const [preview, setPreview] = useState(initial)
    const [editing, setEditing] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const [message, setMessage] = useState("")
    const [decision, setDecision] = useState<Decision | null>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    const { profile, revision, has_draft } = preview
    const focusTitle = () => requestAnimationFrame(() => heading.current?.focus())
    async function update(action: Decision | "save", form?: FormData) {
        if (busy) return
        setBusy(true)
        setError("")
        setMessage("")
        try {
            if (form) {
                const file = form.get("portrait") as File
                if (
                    file.size > 4194304 ||
                    (file.size && !["image/jpeg", "image/webp", "image/png"].includes(file.type))
                ) {
                    setError("Choose a JPEG, PNG or WebP under 4 MB.")
                    return
                }
                setPreview(
                    await site.saveProfile({
                        revision,
                        headline: String(form.get("headline")),
                        summary: String(form.get("summary")),
                        image_base64: file.size ? await readPhoto(file) : undefined,
                    })
                )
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
                    <label>
                        Profile photo <span> · Optional, up to 4 MB</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" name="portrait" />
                    </label>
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
                                setEditing(false)
                                setError("")
                                focusTitle()
                            }}
                        >
                            Cancel
                        </button>
                        <button className="solid" disabled={busy}>
                            <Check size={18} />
                            {busy ? "Saving…" : "Save and preview"}
                        </button>
                    </div>
                    {error && <p role="alert">{error}</p>}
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
                                src={profile.has_portrait ? site.portrait() : portrait}
                                alt="RoseLynn Imbleau"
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
