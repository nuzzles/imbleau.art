import { useState } from "react"
import { Check } from "lucide-react"
import { failure, priceInCents, type Gallery, type Work } from "../gallery"
import type { Availability, Visibility } from "../generated/api"
import { PhotoEditor, type PhotoChange } from "./PhotoEditor"

export function PaintingEditor({
    work,
    site,
    busy,
    setBusy,
    updated,
    cancel,
}: {
    work: Work
    site: Gallery
    busy: boolean
    setBusy: (value: boolean) => void
    updated: (work: Work) => void
    cancel: () => void
}) {
    const { details, id, revision } = work
    const published = work.visibility === "published"
    const [photo, setPhoto] = useState<PhotoChange>()
    const [visibility, setVisibility] = useState(work.visibility)
    const [availability, setAvailability] = useState(details.availability)
    const [error, setError] = useState("")
    const publishing = visibility === "published"
    const button = publishing
        ? published
            ? "Update public painting"
            : "Publish painting"
        : published
          ? "Move to drafts"
          : "Save draft"
    async function save(form: FormData) {
        if (busy || photo === "reading" || !revision) return
        const text = (field: string) => String(form.get(field) ?? "").trim()
        const price = priceInCents(text("price"))
        if (!text("title") || new TextEncoder().encode(text("title")).length > 256)
            return setError("Enter a title of up to 256 bytes.")
        if (Number.isNaN(price)) return setError("Enter a positive price in dollars, such as 125 or 125.50.")
        if (publishing && availability === "available" && !price)
            return setError("Enter a price or choose Price on request.")
        if (publishing && availability === "private")
            return setError("Choose a public availability or save this painting as a draft.")
        if (publishing && (photo || !work.has_photo))
            return setError("Save a draft with a photo and review it before publishing.")
        const changes = {
            title: text("title"),
            medium: text("medium") || null,
            dimensions: text("dimensions") || null,
            description: text("description") || null,
            collection: text("collection") || null,
            alt_text: text("alt_text") || null,
            gallery_name: text("gallery_name") || null,
            availability,
            price_usd_cents: price,
        }
        if (new TextEncoder().encode(JSON.stringify(changes)).length > 8192)
            return setError("The painting details are too long. Shorten the text and try again.")
        if (
            (published || publishing) &&
            !window.confirm(
                publishing
                    ? "Show these changes to “" + changes.title + "” on the public gallery now?"
                    : "Save your changes and remove this painting from the public gallery until you publish it again?"
            )
        )
            return
        setBusy(true)
        setError("")
        try {
            updated(
                await site.savePainting({
                    id,
                    revision,
                    details: changes,
                    visibility,
                    image_base64: photo?.split(",")[1],
                })
            )
        } catch (e) {
            setError(failure(e))
        } finally {
            setBusy(false)
        }
    }
    return (
        <form
            className="painting-form"
            onSubmit={(e) => {
                e.preventDefault()
                void save(new FormData(e.currentTarget))
            }}
        >
            <h2 id="dialog-title">Edit painting</h2>
            {published ? (
                <p>To replace the photo, move this painting to drafts first.</p>
            ) : (
                <PhotoEditor
                    current={work.has_photo ? site.image(work, true) : undefined}
                    photo={photo}
                    change={(next) => {
                        if (next) setVisibility("draft")
                        setPhoto(next)
                    }}
                    disabled={busy}
                />
            )}
            <label>
                Title
                <input name="title" required maxLength={256} defaultValue={details.title} />
            </label>
            <div className="field-pair">
                <label>
                    Medium
                    <input name="medium" defaultValue={details.medium ?? ""} />
                </label>
                <label>
                    Dimensions with units
                    <input name="dimensions" defaultValue={details.dimensions ?? ""} />
                </label>
            </div>
            <label>
                Description
                <textarea rows={3} name="description" defaultValue={details.description ?? ""} />
            </label>
            <label>
                Image description for screen readers
                <textarea rows={2} name="alt_text" defaultValue={details.alt_text ?? ""} />
            </label>
            <div className="field-pair">
                <label>
                    Collection
                    <input name="collection" defaultValue={details.collection ?? ""} />
                </label>
                <label>
                    Gallery name
                    <input name="gallery_name" defaultValue={details.gallery_name ?? ""} />
                </label>
                <label>
                    Availability
                    <select value={availability} onChange={(e) => setAvailability(e.target.value as Availability)}>
                        <option value="available">Available</option>
                        <option value="on_request">Price on request</option>
                        <option value="reserved">Reserved</option>
                        <option value="sold">Sold</option>
                        <option value="gallery">At a gallery</option>
                        <option value="private">Private</option>
                    </select>
                </label>
                <label>
                    Price (USD)
                    <input
                        name="price"
                        inputMode="decimal"
                        placeholder="e.g. 125.00"
                        defaultValue={details.price_usd_cents ? (details.price_usd_cents / 100).toFixed(2) : ""}
                    />
                </label>
            </div>
            <label>
                Visibility
                <select value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
                    <option value="draft">Draft · Only visible in admin</option>
                    <option value="published" disabled={!!photo || !work.has_photo}>
                        Published · Public gallery
                    </option>
                </select>
            </label>
            {!published && (photo || !work.has_photo) && (
                <p>Save a draft with a photo and review it before publishing.</p>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="edit-row">
                <button type="button" disabled={busy} onClick={cancel}>
                    Cancel
                </button>
                <button className="solid" disabled={busy || photo === "reading"}>
                    <Check size={18} />
                    {busy ? "Saving…" : button}
                </button>
            </div>
        </form>
    )
}
