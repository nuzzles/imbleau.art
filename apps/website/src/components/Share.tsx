import { useEffect, useState } from "react"
import { Check, Copy, Share2 } from "lucide-react"

export function Share({ url, title, label }: { url: string; title?: string; label?: string }) {
    const [state, setState] = useState<"idle" | "copied" | "manual">("idle")
    useEffect(() => {
        if (state !== "copied") return
        const timer = setTimeout(() => setState("idle"), 2500)
        return () => clearTimeout(timer)
    }, [state])

    async function share() {
        const link = new URL(url, location.origin).href
        if (title && navigator.share) {
            try {
                await navigator.share({ title, url: link })
                return
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return
            }
        }
        try {
            await navigator.clipboard.writeText(link)
            setState("copied")
        } catch {
            setState("manual")
        }
    }
    return (
        <div className="share">
            <button onClick={share} aria-label={state === "copied" ? undefined : label}>
                {state === "copied" ? <Check size={18} /> : title ? <Share2 size={18} /> : <Copy size={18} />}
                <span aria-live="polite">{state === "copied" ? "Link copied" : title ? "Share" : "Copy link"}</span>
            </button>
            {state === "manual" && (
                <label>
                    Copy this link
                    <input
                        readOnly
                        value={new URL(url, location.origin).href}
                        onFocus={(e) => e.currentTarget.select()}
                    />
                </label>
            )}
        </div>
    )
}
