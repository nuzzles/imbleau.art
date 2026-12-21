import { ArrowRight, ArrowUp, ArrowUpRight, ExternalLink } from "lucide-react"
import portrait from "../roselynn.jpg"

const socials = [
    ["Instagram", "https://www.instagram.com/roselynn_imbleau_fineart/"],
    ["Facebook", "https://facebook.com/RLImbleaufineart"],
    ["X (Twitter)", "https://x.com/RLIMBLEAU"],
]

export function Signature() {
    return <span className="signature">Roselynn Imbleau</span>
}

export function About({ home }: { home: string }) {
    return (
        <main className="about">
            <img src={portrait} alt="Roselynn Imbleau" width={258} height={300} />
            <div>
                <h1>About the artist</h1>
                <p>
                    Roselynn Imbleau is a painter, children’s book illustrator and pastel workshop teacher. She holds an
                    MFA in Visual Arts from Jacksonville University.
                </p>
                <p>
                    Roselynn calls her practice “Coalesced Play.” Working from observation and memory, she moves between
                    landscape and abstraction, looking for a sense of stillness in the act of painting.
                </p>
                <p>
                    Her work has appeared at the Alexander Brest Gallery, in Elder Gallery’s juried exhibition{" "}
                    <em>Carolinas Got Art</em>, and at art fairs in Miami, New York, San Diego and Santa&nbsp;Fe.
                </p>
                <a href={home}>
                    View paintings <ArrowRight size={20} />
                </a>
            </div>
        </main>
    )
}

export function Footer({ home, about, contact }: { home: string; about: string; contact?: () => void }) {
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
                <a href={about}>About</a>
                {contact && (
                    <button onClick={contact} aria-label="Contact Roselynn">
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
