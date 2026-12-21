import { useRef, useState } from "react"
import { RotateCcw, Upload } from "lucide-react"

export type PhotoChange = "reset" | "reading" | `data:${string}` | undefined

export function PhotoEditor({
    current,
    original,
    photo,
    change,
    disabled,
}: {
    current?: string
    original?: string
    photo: PhotoChange
    change: (photo: PhotoChange) => void
    disabled: boolean
}) {
    const input = useRef<HTMLInputElement>(null)
    const [error, setError] = useState("")
    const label = original ? "Profile photo" : "Painting photo"
    const pending = photo === "reading"
    const preview = photo === "reset" ? original : pending ? current : (photo ?? current)
    function choose(file?: File) {
        if (!file) return
        setError("")
        if (!file.size || file.size > 4194304 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            setError("Choose a JPEG, PNG or WebP up to 4 MB.")
            return
        }
        change("reading")
        const reader = new FileReader()
        reader.onerror = () => {
            change(photo)
            setError("Couldn’t open this photo. Try another file.")
        }
        reader.onload = () => change(reader.result as `data:${string}`)
        reader.readAsDataURL(file)
    }
    return (
        <div className="photo-editor" role="group" aria-label={label}>
            {preview && (
                <img src={preview} alt={label} crossOrigin={preview === current ? "use-credentials" : undefined} />
            )}
            <div>
                <strong>{label}</strong>
                <p>JPEG, PNG or WebP up to 4 MB</p>
                <input
                    hidden
                    ref={input}
                    aria-label={label}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                        choose(e.currentTarget.files?.[0])
                        e.currentTarget.value = ""
                    }}
                />
                <div className="edit-row">
                    <button type="button" disabled={disabled || pending} onClick={() => input.current?.click()}>
                        <Upload size={18} /> {pending ? "Reading…" : "Upload photo"}
                    </button>
                    {photo && !pending ? (
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                                change(undefined)
                                setError("")
                            }}
                        >
                            <RotateCcw size={17} /> Discard photo change
                        </button>
                    ) : (
                        original &&
                        original !== current &&
                        !pending && (
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                    change("reset")
                                    setError("")
                                }}
                            >
                                <RotateCcw size={17} /> Use original photo
                            </button>
                        )
                    )}
                </div>
                {error && <p role="alert">{error}</p>}
            </div>
        </div>
    )
}
