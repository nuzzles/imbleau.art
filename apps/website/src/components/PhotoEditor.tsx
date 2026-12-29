import { useEffect, useRef, useState } from "react"
import { RotateCcw, Upload, CircleAlert } from "lucide-react"
import { maxPhotoBytes } from "../gallery"

export type PhotoChange = "reset" | "invalid" | File | undefined

export function PhotoAlert({ message }: { message: string }) {
    const alert = useRef<HTMLDivElement>(null)
    useEffect(() => {
        alert.current?.focus({ preventScroll: true })
        alert.current?.scrollIntoView({ block: "center" })
    }, [message])
    return (
        <div className="photo-alert" role="alert" tabIndex={-1} ref={alert}>
            <CircleAlert size={20} />
            {message}
        </div>
    )
}

function LocalPreview({ file, label }: { file: File; label: string }) {
    const image = useRef<HTMLImageElement>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const url = URL.createObjectURL(file)
        if (image.current) image.current.src = url
        return () => URL.revokeObjectURL(url)
    }, [file])
    return failed ? (
        <p role="status">This device can’t preview the file. Save the draft to check the photo.</p>
    ) : (
        <img alt={label} ref={image} onError={() => setFailed(true)} />
    )
}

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
    const preview = photo === "reset" ? original : current
    const [selection, setSelection] = useState(0)
    function choose(file?: File) {
        if (!file) return
        setSelection((n) => n + 1)
        if (!file.size || file.size > maxPhotoBytes) {
            change("invalid")
            setError(
                file.size
                    ? "This photo is over 64 MB. Choose another photo or a screenshot."
                    : "This file is empty. Choose another photo."
            )
            return
        }
        setError("")
        change(file)
    }
    return (
        <div className="photo-editor" role="group" aria-label={label}>
            {typeof photo === "object" ? (
                <LocalPreview key={selection} file={photo} label={label} />
            ) : (
                preview && (
                    <img src={preview} alt={label} crossOrigin={preview === current ? "use-credentials" : undefined} />
                )
            )}
            <div>
                <strong>{label}</strong>
                <p>Choose a photo from your phone, up to 64 MB. We’ll resize it for you.</p>
                {typeof photo === "object" && <p role="status">Photo selected. Save the draft to upload it.</p>}
                <input
                    hidden
                    ref={input}
                    aria-label={label}
                    type="file"
                    accept="image/*,.heic,.heif,.avif"
                    onChange={(e) => {
                        choose(e.currentTarget.files?.[0])
                        e.currentTarget.value = ""
                    }}
                />
                <div className="edit-row">
                    <button type="button" disabled={disabled} onClick={() => input.current?.click()}>
                        <Upload size={18} /> Upload photo
                    </button>
                    {photo ? (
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
                        original !== current && (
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
                {error && <PhotoAlert key={selection} message={error} />}
            </div>
        </div>
    )
}
