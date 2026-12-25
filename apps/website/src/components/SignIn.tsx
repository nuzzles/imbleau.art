import { useState } from "react"
import { ArrowRight, LockKeyhole, MailCheck } from "lucide-react"
import type { Gallery } from "../gallery"
import { Signature } from "./Artist"

export function ConfirmSignIn({ onConfirm }: { onConfirm: () => Promise<void> }) {
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    return (
        <main className="notice sign-in">
            <Signature />
            <div className="confirmation">
                <LockKeyhole size={28} aria-hidden="true" />
                <h1>Gallery admin</h1>
                <p>
                    Sign in on this device to manage your gallery. Your link stays unused until you choose to sign in.
                </p>
                <button
                    type="button"
                    className="solid"
                    disabled={busy}
                    onClick={async () => {
                        if (busy) return
                        setBusy(true)
                        setFailed(false)
                        try {
                            await onConfirm()
                        } catch {
                            setBusy(false)
                            setFailed(true)
                        }
                    }}
                >
                    {busy ? "Signing in…" : "Sign in to gallery"} <ArrowRight size={18} aria-hidden="true" />
                </button>
                {failed && <p role="alert">Couldn’t reach the gallery. Please try again.</p>}
            </div>
        </main>
    )
}

export function SignIn({ site, expired }: { site: Gallery; expired: boolean }) {
    const [sending, setSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [address, setAddress] = useState("")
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
                    <p>
                        Open the email link and choose Sign in to gallery. The link works once and expires in 15
                        minutes.
                    </p>
                    <button onClick={() => setSent(false)}>Request another link</button>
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
                            if (status === 202) {
                                setAddress(email)
                                setSent(true)
                            } else if (status === 400) setError("Use an email address ending in @imbleau.art.")
                            else if (status === 429) setError("Please check your inbox, or try again in 30 seconds.")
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
                    <p>Enter your imbleau.art email address to manage your paintings and About page.</p>
                    <label>
                        Email address
                        <input
                            type="email"
                            name="email"
                            defaultValue={address}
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
