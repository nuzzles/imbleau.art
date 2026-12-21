import { useState } from "react"
import { ArrowRight, LockKeyhole, MailCheck } from "lucide-react"
import type { Gallery } from "../gallery"
import { Signature } from "./Artist"

export function SignIn({ site, expired }: { site: Gallery; expired: boolean }) {
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [error, setError] = useState(
        expired ? "This link has expired or was already used. Request a new link below." : ""
    )
    return (
        <main className="notice sign-in">
            <Signature />
            {sent ? (
                <div role="status" className="confirmation">
                    <MailCheck size={32} />
                    <h1>Check your email</h1>
                    <p>Open the link in your email to manage your gallery. It works once and expires in 15 minutes.</p>
                    <button onClick={() => setSent(false)}>Use another email address</button>
                </div>
            ) : (
                <form
                    onSubmit={async (event) => {
                        event.preventDefault()
                        if (sending) return
                        const email = String(new FormData(event.currentTarget).get("email")).trim()
                        setSending(true)
                        setError("")
                        try {
                            const status = await site.requestLink(email)
                            if (status === 202) setSent(true)
                            else if (status === 400)
                                setError("Use an email address ending in @imbleau.com or @imbleau.art.")
                            else if (status === 429)
                                setError("Please check your inbox, or wait 15 minutes before trying again.")
                            else setError("We couldn’t send the link. Please try again.")
                        } catch {
                            setError("We couldn’t reach the gallery. Please try again.")
                        } finally {
                            setSending(false)
                        }
                    }}
                >
                    <LockKeyhole size={28} />
                    <h1>Gallery admin</h1>
                    <p>Enter your imbleau.com or imbleau.art email address to manage your paintings and About page.</p>
                    <label>
                        Email address
                        <input
                            type="email"
                            name="email"
                            autoComplete="email"
                            autoCapitalize="none"
                            required
                            maxLength={76}
                        />
                    </label>
                    {error && <p role="alert">{error}</p>}
                    <button className="solid" disabled={sending}>
                        {sending ? "Sending…" : "Email me a sign-in link"} <ArrowRight />
                    </button>
                </form>
            )}
        </main>
    )
}
