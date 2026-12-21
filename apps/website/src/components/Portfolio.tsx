import { useLayoutEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, LockKeyhole, X } from "lucide-react"
import { highlights, label, status, type Gallery, type Work } from "../gallery"
import { observeThumbnail } from "../thumbnails"
import { Inquiry } from "./Inquiry"

const signature = <span className="signature">Roselynn Imbleau</span>
export function Notice({ state }: { state: "locked" | "loading" | "unavailable" }) {
    return (
        <main className="notice">
            {signature}
            {state === "locked" ? (
                <>
                    <LockKeyhole strokeWidth={1.3} size={32} />
                    <h1>Private gallery</h1>
                    <p>Ask your gallery assistant to “Open my draft gallery” to view your paintings on this device.</p>
                </>
            ) : state === "loading" ? (
                <p role="status">Loading paintings…</p>
            ) : (
                <>
                    <h1>Gallery unavailable</h1>
                    <button className="solid" onClick={() => location.reload()}>
                        Try again
                    </button>
                </>
            )}
        </main>
    )
}

function Painting({ work, site, lazy = false }: { work: Work; site: Gallery; lazy?: boolean }) {
    return (
        <img
            ref={lazy ? observeThumbnail : undefined}
            data-thumbnail={lazy ? site.image(work) : undefined}
            src={lazy ? undefined : site.image(work)}
            alt={work.details.alt_text || work.details.title}
            crossOrigin={site.draft ? "use-credentials" : "anonymous"}
        />
    )
}

function Arrows({ index, count, move }: { index: number; count: number; move: (delta: number) => void }) {
    if (count < 2) return null
    const pad = (n: number) => String(n).padStart(2, "0")
    return (
        <div className="controls">
            <span aria-live="polite">
                {pad(index + 1)} <span className="divider">/</span> {pad(count)}
            </span>
            <button aria-label="Previous painting" onClick={() => move(-1)}>
                <ArrowLeft />
            </button>
            <button aria-label="Next painting" onClick={() => move(1)}>
                <ArrowRight />
            </button>
        </div>
    )
}

function About() {
    return (
        <section className="about" id="about">
            <h2>About the artist</h2>
            <div>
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
                    <em>Carolinas Got Art</em>, and at art fairs in Miami, New York, San Diego and Santa Fe.
                </p>
            </div>
        </section>
    )
}

type Overlay = { kind: "view"; work: Work } | { kind: "contact"; work?: Work }
function Modal({
    overlay,
    site,
    works,
    change,
    close,
}: {
    overlay: Overlay
    site: Gallery
    works: Work[]
    change: (o: Overlay) => void
    close: () => void
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useLayoutEffect(() => {
        const dialog = ref.current!
        dialog.showModal()
        return () => dialog.close()
    }, [])
    const { work } = overlay
    const index = work ? works.indexOf(work) : -1
    function move(delta: number) {
        change({ kind: "view", work: works[(index + delta + works.length) % works.length] })
    }
    return (
        <dialog
            ref={ref}
            aria-labelledby="dialog-title"
            className={overlay.kind}
            onCancel={close}
            onClick={(e) => {
                if (e.target === e.currentTarget) close()
            }}
            onKeyDown={(e) => {
                if (overlay.kind === "view" && ["ArrowRight", "ArrowLeft"].includes(e.key))
                    move(e.key === "ArrowRight" ? 1 : -1)
            }}
        >
            <button className="close" aria-label="Close" onClick={close}>
                <X />
            </button>
            {overlay.kind === "view" ? (
                <div className="viewer">
                    <div className="canvas">
                        <Painting key={overlay.work.id} work={overlay.work} site={site} />
                    </div>
                    <div className="details">
                        <Arrows index={index} count={works.length} move={move} />
                        <div aria-live="polite">
                            {site.draft && <small>{overlay.work.visibility === "draft" ? "Draft" : "Published"}</small>}
                            <h2 id="dialog-title">{overlay.work.details.title}</h2>
                            <p>{label(overlay.work)}</p>
                            {overlay.work.details.description && <p>{overlay.work.details.description}</p>}
                            <strong>{status(overlay.work)}</strong>
                        </div>
                        {!site.draft && !["sold", "private"].includes(overlay.work.details.availability) && (
                            <button className="solid" onClick={() => change({ kind: "contact", work })}>
                                Inquire about this work <ArrowUpRight />
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <Inquiry site={site} work={work} />
            )}
        </dialog>
    )
}

export function Portfolio({ site, works, initial }: { site: Gallery; works: Work[]; initial?: string | null }) {
    const first = works.find((w) => w.id === initial)
    const [overlay, setOverlay] = useState<Overlay | null>(first ? { kind: "view", work: first } : null)
    const [slide, setSlide] = useState(0)
    const [filter, setFilter] = useState<string | null>(null)
    const [logoutFailed, setLogoutFailed] = useState(false)
    const featured = highlights(works)
    const hero = featured[slide]
    const collections = [...new Set(works.flatMap((w) => (w.details.collection ? [w.details.collection] : [])))].sort()
    const shown = works
        .filter((w) => !filter || w.details.collection === filter)
        .sort((a, b) => a.details.title.localeCompare(b.details.title))
    const contact = () => setOverlay({ kind: "contact" })
    const view = (work: Work) => setOverlay({ kind: "view", work })
    const signOut = async () => {
        try {
            await site.logout()
            location.reload()
        } catch {
            setLogoutFailed(true)
        }
    }
    return (
        <>
            {site.draft && (
                <aside>
                    <LockKeyhole size={14} /> Private preview <span>·</span>{" "}
                    {works.filter((w) => w.visibility === "draft").length} drafts{" "}
                    <button onClick={signOut}>Sign out</button>
                    {logoutFailed && <span role="alert">Try again</span>}
                </aside>
            )}
            <header id="top">
                <h1>
                    <a href="#top">{signature}</a>
                </h1>
                <nav>
                    <a href="#gallery">Gallery</a>
                    <a href="#about">About</a>
                    {!site.draft && (
                        <button onClick={contact}>
                            Contact <ArrowUpRight size={17} />
                        </button>
                    )}
                </nav>
            </header>
            <main id="gallery">
                {hero && (
                    <section className="hero" aria-label="Featured paintings">
                        <button
                            className="feature"
                            onClick={() => view(hero)}
                            aria-label={"View " + hero.details.title}
                        >
                            <Painting site={site} work={hero} key={hero.id} />
                            <span className="caption" aria-live="polite">
                                <span className="hero-title">{hero.details.title}</span>
                                <span className="medium">{label(hero)}</span>
                                <span className="view-link">
                                    View painting <ArrowUpRight size={18} />
                                </span>
                            </span>
                        </button>
                        <Arrows
                            count={featured.length}
                            index={slide}
                            move={(delta) => setSlide((slide + delta + featured.length) % featured.length)}
                        />
                    </section>
                )}
                {works.length > 1 && (
                    <section className="works">
                        <div className="heading">
                            <h2>Paintings</h2>
                            {collections.length > 0 && (
                                <div className="filters" role="group" aria-label="Collections">
                                    {[null, ...collections].map((c) => (
                                        <button key={c ?? ""} aria-pressed={filter === c} onClick={() => setFilter(c)}>
                                            {c || "All works"}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="grid">
                            {shown.map((work) => (
                                <button key={work.id} onClick={() => view(work)}>
                                    <Painting work={work} site={site} lazy />
                                    <span className="title">{work.details.title}</span>
                                    <span className="sub">
                                        {site.draft && (work.visibility === "draft" ? "Draft · " : "Published · ")}
                                        {label(work) || status(work)}
                                    </span>
                                </button>
                            ))}
                        </div>
                        {!shown.length && <p>No paintings in this collection.</p>}
                    </section>
                )}
                {!hero && (
                    <section className="empty">
                        <h2>{site.draft ? "No paintings to preview" : "The gallery is opening soon"}</h2>
                        <p>
                            {site.draft
                                ? "Add a photo to your first draft to see it here."
                                : "For questions about a painting, please get in touch with Roselynn."}
                        </p>
                        {!site.draft && (
                            <button className="solid" onClick={contact}>
                                Contact the artist <ArrowUpRight />
                            </button>
                        )}
                    </section>
                )}
                <About />
            </main>
            <footer>
                <a href="#top">{signature}</a>
                {!site.draft && (
                    <button onClick={contact}>
                        Contact Roselynn <ArrowUpRight size={18} />
                    </button>
                )}
                <span>© Roselynn Imbleau</span>
            </footer>
            {overlay && (
                <Modal
                    key={overlay.kind}
                    site={site}
                    overlay={overlay}
                    works={overlay.kind === "view" && shown.includes(overlay.work) ? shown : works}
                    change={setOverlay}
                    close={() => setOverlay(null)}
                />
            )}
        </>
    )
}
