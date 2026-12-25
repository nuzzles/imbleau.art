import { useRef, useState } from "react"
import { ArrowUp, Check, Copy, ExternalLink, Mail, X } from "lucide-react"
import type { Gallery } from "../gallery"

const socials = [
    ["Instagram", "https://www.instagram.com/roselynn_imbleau_fineart/"],
    ["Facebook", "https://facebook.com/RLImbleaufineart"],
    ["X (Twitter)", "https://x.com/RLIMBLEAU"],
]

export function Signature({ name = "Roselynn Imbleau" }: { name?: string }) {
    return <span className="signature">{name}</span>
}

function RevealEmail() {
    const dialog = useRef<HTMLDialogElement>(null)
    const [email, setEmail] = useState("")
    const [copy, setCopy] = useState<"ready" | "copied" | "manual">("ready")

    return (
        <>
            <button
                aria-haspopup="dialog"
                onClick={() => {
                    // Keep the public alias out of static markup and plain-text bundle scans.
                    setEmail(atob("Y29udGFjdEBpbWJsZWF1LmFydA=="))
                    setCopy("ready")
                    dialog.current?.showModal()
                }}
            >
                Reveal email <Mail size={16} />
            </button>
            <dialog
                className="email-dialog"
                ref={dialog}
                aria-labelledby="email-title"
                onClose={() => setEmail("")}
                onClick={(event) => {
                    if (event.target === event.currentTarget) dialog.current?.close()
                }}
            >
                <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
                    <X />
                </button>
                <div>
                    <h2 id="email-title">Email Roselynn</h2>
                    {email && (
                        <>
                            <p>{email}</p>
                            <div className="email-actions">
                                <a className="solid" href={"mailto:" + email}>
                                    <Mail size={18} /> Compose email
                                </a>
                                <button
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(email)
                                            setCopy("copied")
                                        } catch {
                                            setCopy("manual")
                                        }
                                    }}
                                >
                                    {copy === "copied" ? <Check size={18} /> : <Copy size={18} />}
                                    <span role="status">{copy === "copied" ? "Copied" : "Copy email"}</span>
                                </button>
                            </div>
                            {copy === "manual" && <span role="alert">Select the email address above to copy it.</span>}
                        </>
                    )}
                </div>
            </dialog>
        </>
    )
}

export function Footer({
    home,
    about,
    today,
    contact,
    site,
}: {
    home: string
    about: boolean
    today: boolean
    contact: boolean
    site: Gallery
}) {
    return (
        <footer>
            <div className="identity">
                <a href={home}>
                    <Signature />
                </a>
                <p>© {new Date().getFullYear()} Roselynn Imbleau. All rights reserved.</p>
                <button
                    className="to-top"
                    onClick={() => {
                        window.scrollTo({ top: 0, behavior: "instant" })
                        document.getElementById("brand")?.focus({ preventScroll: true })
                    }}
                >
                    To the top <ArrowUp size={22} />
                </button>
            </div>
            <nav aria-label="Footer">
                <a href={home}>Gallery</a>
                <a href={site.localPreview ? "/about?draft" : "/about"} aria-current={about ? "page" : undefined}>
                    About
                </a>
                {!site.draft && (
                    <>
                        <a href="/contact" aria-current={contact ? "page" : undefined}>
                            Contact
                        </a>
                        <a href="/today" aria-current={today ? "page" : undefined}>
                            Today
                        </a>
                        <a href={site.adminUrl}>Admin</a>
                    </>
                )}
            </nav>
            <nav aria-label="Social media and email">
                {!site.draft && <RevealEmail />}
                {socials.map(([name, url]) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                        {name} <ExternalLink size={16} />
                    </a>
                ))}
            </nav>
        </footer>
    )
}
