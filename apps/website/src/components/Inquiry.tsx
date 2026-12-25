import { useState } from "react"
import { Check } from "lucide-react"
import type { Gallery, Work } from "../gallery"

export function Inquiry({ site, work }: { site: Gallery; work?: Work }) {
    const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle")
    if (state === "sent")
        return (
            <div role="status" className="message">
                <Check size={32} />
                <h2 id="dialog-title">Thank you</h2>
                <p>Your message is on its way to Roselynn.</p>
            </div>
        )
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault()
                if (state === "sending") return
                const form = new FormData(e.currentTarget)
                setState("sending")
                try {
                    await site.inquire(form)
                    setState("sent")
                } catch {
                    setState("error")
                }
            }}
        >
            {work && (
                <>
                    <h2 id="dialog-title">Artwork inquiry</h2>
                    <p>
                        Regarding <em>{work.details.title}</em>
                    </p>
                    <input type="hidden" name="painting_id" value={work.id} />
                </>
            )}
            <label>
                Your name
                <input name="name" autoComplete="name" required maxLength={100} />
            </label>
            <label>
                Email address
                <input type="email" name="email" autoComplete="email" required maxLength={254} />
            </label>
            <label hidden>
                Website
                <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
            <label>
                Message
                <textarea name="message" required rows={4} maxLength={2000} />
            </label>
            {state === "error" && <p role="alert">We couldn’t send your message. Check your details and try again.</p>}
            <button disabled={state === "sending"} className="solid">
                {state === "sending" ? "Sending…" : "Send message"}
            </button>
        </form>
    )
}
