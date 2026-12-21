import { ArrowUp, ExternalLink } from "lucide-react"
import type { Gallery } from "../gallery"

const socials = [
    ["Instagram", "https://www.instagram.com/roselynn_imbleau_fineart/"],
    ["Facebook", "https://facebook.com/RLImbleaufineart"],
    ["X (Twitter)", "https://x.com/RLIMBLEAU"],
]

export function Signature() {
    return <span className="signature">RoseLynn Imbleau</span>
}

export function Footer({
    home,
    about,
    today,
    contact,
    site,
}: {
    home: string
    about: string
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
                <p>© {new Date().getFullYear()} RoseLynn Imbleau. All rights reserved.</p>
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
                <a href={about}>About</a>
                {site.draft ? (
                    <a href={site.localPreview ? "/mcp?draft" : "/mcp"}>MCP setup</a>
                ) : (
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
            <nav aria-label="Social media">
                {socials.map(([name, url]) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                        {name} <ExternalLink size={16} />
                    </a>
                ))}
            </nav>
        </footer>
    )
}
