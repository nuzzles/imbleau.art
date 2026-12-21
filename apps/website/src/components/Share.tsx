import { useEffect, useId, useRef, useState } from "react"
import { Check, Copy, Share2 } from "lucide-react"

function useCopy(url: string) {
    const [state, setState] = useState<"idle" | "copied" | "manual">("idle")
    useEffect(() => {
        if (state !== "copied") return
        const timer = setTimeout(() => setState("idle"), 2500)
        return () => clearTimeout(timer)
    }, [state])

    async function copy() {
        try {
            await navigator.clipboard.writeText(new URL(url, location.origin).href)
            setState("copied")
            return true
        } catch {
            setState("manual")
            return false
        }
    }
    return { state, copy }
}

export function LinkField({ url, label }: { url: string; label: string }) {
    const id = useId()
    const input = useRef<HTMLInputElement>(null)
    const { state, copy } = useCopy(url)
    return (
        <div className="link-field">
            <label htmlFor={id}>{label}</label>
            <div className="link-control">
                <input id={id} ref={input} readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
                <button
                    aria-label={"Copy " + label}
                    onClick={async () => {
                        if (!(await copy())) input.current?.select()
                    }}
                >
                    {state === "copied" ? <Check size={18} /> : <Copy size={18} />}
                </button>
            </div>
            <span role="status" className={state === "manual" ? undefined : "sr-only"}>
                {state === "copied" ? "Link copied" : state === "manual" ? "Select the link and copy it manually." : ""}
            </span>
        </div>
    )
}

export function Share({ url, title }: { url: string; title: string }) {
    const { state, copy } = useCopy(url)
    async function share() {
        const link = new URL(url, location.origin).href
        if (navigator.share) {
            try {
                await navigator.share({ title, url: link })
                return
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return
            }
        }
        await copy()
    }
    return (
        <div className="share">
            <button onClick={share}>
                {state === "copied" ? <Check size={18} /> : <Share2 size={18} />}
                <span aria-live="polite">{state === "copied" ? "Link copied" : "Share"}</span>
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
