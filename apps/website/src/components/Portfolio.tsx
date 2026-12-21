import { useLayoutEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, Globe, Pencil, LockKeyhole, X } from "lucide-react"
import { highlights, label, status, type Gallery, type Work } from "../gallery"
import { observeThumbnail } from "../thumbnails"
import { Inquiry } from "./Inquiry"
import { About, Footer, Signature } from "./Artist"

function Badge({ work }: { work: Work }) {
    const draft = work.visibility === "draft"
    return (
        <span className={draft ? "badge draft" : "badge"}>
            {draft ? <Pencil size={16} /> : <Globe size={16} />}
            {draft ? "Draft" : "Published"}
        </span>
    )
}

export function Notice({ state }: { state: "locked" | "loading" | "unavailable" }) {
    return (
        <main className="notice">
            <Signature />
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
                    <div className="canvas" aria-live="polite">
                        {site.draft && <Badge work={overlay.work} />}
                        <Painting key={overlay.work.id} work={overlay.work} site={site} />
                    </div>
                    <div className="details">
                        <Arrows index={index} count={works.length} move={move} />
                        <div aria-live="polite">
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

const visibilityOptions = [
    ["all", "All"],
    ["draft", "Drafts"],
    ["published", "Published"],
] as const
type VisibilityFilter = (typeof visibilityOptions)[number][0]

export function Portfolio({
    site,
    works,
    initial,
    about = false,
}: {
    site: Gallery
    works: Work[]
    initial?: string | null
    about?: boolean
}) {
    const suffix = site.localPreview ? "?draft" : ""
    const home = "/" + suffix
    const bio = "/about" + suffix
    const [visibility, setVisibility] = useState<VisibilityFilter>("all")
    const visible = visibility === "all" ? works : works.filter((w) => w.visibility === visibility)
    const first = works.find((w) => w.id === initial)
    const [overlay, setOverlay] = useState<Overlay | null>(first ? { kind: "view", work: first } : null)
    const [slide, setSlide] = useState(0)
    const [filter, setFilter] = useState<string | null>(null)
    const [logoutFailed, setLogoutFailed] = useState(false)
    const featured = highlights(visible)
    const hero = featured[slide]
    const collections = [
        ...new Set(visible.flatMap((w) => (w.details.collection ? [w.details.collection] : []))),
    ].sort()
    const shown = visible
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
                    <span>
                        <LockKeyhole size={15} /> Private preview
                    </span>
                    {!about && works.length > 0 && (
                        <div role="group" aria-label="Publication status" className="visibility">
                            {visibilityOptions.map(([value, name]) => {
                                const count =
                                    value === "all" ? works.length : works.filter((w) => w.visibility === value).length
                                return (
                                    <button
                                        key={value}
                                        disabled={!count}
                                        aria-pressed={visibility === value}
                                        onClick={() => {
                                            setVisibility(value)
                                            setSlide(0)
                                            setFilter(null)
                                        }}
                                    >
                                        {name} {count}
                                    </button>
                                )
                            })}
                        </div>
                    )}
                    <div>
                        <button onClick={signOut}>Sign out</button>
                        {logoutFailed && <span role="alert">Try again</span>}
                    </div>
                </aside>
            )}
            <header>
                <a id="brand" href={home}>
                    <Signature />
                </a>
                <nav aria-label="Main">
                    <a href={home} aria-current={!about ? "page" : undefined}>
                        Gallery
                    </a>
                    <a href={bio} aria-current={about ? "page" : undefined}>
                        About
                    </a>
                    {!site.draft && (
                        <button onClick={contact}>
                            Contact <ArrowUpRight size={17} />
                        </button>
                    )}
                </nav>
            </header>
            {about ? (
                <About home={home} />
            ) : (
                <main id="gallery">
                    <h1 className="sr-only">Paintings by Roselynn Imbleau</h1>
                    {hero && (
                        <section className="hero" aria-label="Featured paintings">
                            <button
                                className="feature"
                                onClick={() => view(hero)}
                                aria-label={"View " + hero.details.title + (site.draft ? ", " + hero.visibility : "")}
                            >
                                {site.draft && <Badge work={hero} />}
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
                    {visible.length > 1 && (
                        <section className="works">
                            <div className="heading">
                                <h2>Paintings</h2>
                                {collections.length > 0 && (
                                    <div className="filters" role="group" aria-label="Collections">
                                        {[null, ...collections].map((c) => (
                                            <button
                                                key={c ?? ""}
                                                aria-pressed={filter === c}
                                                onClick={() => setFilter(c)}
                                            >
                                                {c || "All works"}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div className="grid">
                                {shown.map((work) => (
                                    <button key={work.id} onClick={() => view(work)}>
                                        {site.draft && <Badge work={work} />}
                                        <Painting work={work} site={site} lazy />
                                        <span className="title">{work.details.title}</span>
                                        <span className="sub">{label(work) || status(work)}</span>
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
                </main>
            )}
            <Footer home={home} about={bio} contact={site.draft ? undefined : contact} />
            {overlay && (
                <Modal
                    key={overlay.kind}
                    site={site}
                    overlay={overlay}
                    works={overlay.kind === "view" && shown.includes(overlay.work) ? shown : visible}
                    change={setOverlay}
                    close={() => setOverlay(null)}
                />
            )}
        </>
    )
}
