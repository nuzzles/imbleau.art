import { ArrowUp, ArrowUpRight, ExternalLink } from "lucide-react"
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
    contact,
    site,
}: {
    home: string
    about: string
    contact?: () => void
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
                    <a href={site.adminUrl}>
                        Admin <ArrowUpRight size={17} />
                    </a>
                )}
                {contact && (
                    <button onClick={contact} aria-label="Contact RoseLynn">
                        Contact <ArrowUpRight size={17} />
                    </button>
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
