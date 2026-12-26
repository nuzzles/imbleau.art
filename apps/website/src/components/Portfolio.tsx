import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
    ArrowLeft,
    ArrowRight,
    Globe,
    Pause,
    Play,
    Pencil,
    Plus,
    Cable,
    LogOut,
    X,
    Trash2,
    Expand,
    Shrink,
    RotateCcw,
    CircleCheck,
} from "lucide-react"
import {
    archive,
    description,
    failure,
    paintingSources,
    highlights,
    label,
    status,
    type Gallery,
    type Work,
} from "../gallery"
import { startSlideshow } from "../slideshow"
import { observeThumbnail } from "../thumbnails"
import { Inquiry } from "./Inquiry"
import { PaintingEditor } from "./PaintingEditor"
import { About } from "./About"
import { ArtistPageView } from "./ArtistPageView"
import { Today, type Selection } from "./Today"
import { Share } from "./Share"
import { Setup } from "./Setup"
import type { Action, PagePreview, ProfilePreview, SetupGuide } from "../generated/api"
import { Footer, Signature } from "./Artist"
import { HeaderEditor } from "./HeaderEditor"
import { AdminToolbar } from "./AdminToolbar"
import type { HeaderPreview } from "../generated/api"

function Badge({ work }: { work: Work }) {
    if (work.visibility === "archived")
        return (
            <span className="badge deleted">
                <Trash2 size={16} />
                Deleted
            </span>
        )
    const draft = work.visibility === "draft"
    return (
        <span className={draft ? "badge draft" : "badge"}>
            {draft ? <Pencil size={16} /> : <Globe size={16} />}
            {draft ? "Draft" : "Published"}
            {work.details.availability === "sold" && <span>· Sold</span>}
        </span>
    )
}

export function Notice({ state }: { state: "loading" | "unavailable" }) {
    return (
        <main className="notice">
            <Signature />
            {state === "loading" ? (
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

function Painting({
    work,
    site,
    lazy = false,
    hero = false,
    expanded = false,
}: {
    work: Work
    site: Gallery
    lazy?: boolean
    hero?: boolean
    expanded?: boolean
}) {
    if (work.has_photo === false) return <span className="placeholder">No photo yet</span>
    return (
        <img
            ref={lazy ? observeThumbnail : undefined}
            data-thumbnail={lazy ? site.image(work, true) : undefined}
            {...(!lazy && !expanded && (hero || !site.draft) ? paintingSources(site, work, hero) : {})}
            src={lazy ? undefined : site.image(work)}
            fetchPriority={lazy ? "low" : "high"}
            alt={
                !hero && !lazy
                    ? work.details.alt_text || work.details.title
                    : work.details.alt_text !== work.details.title
                      ? work.details.alt_text || ""
                      : ""
            }
            crossOrigin={site.draft ? "use-credentials" : "anonymous"}
        />
    )
}

function Arrows({
    index,
    count,
    move,
    rotation,
}: {
    index: number
    count: number
    move: (delta: number) => void
    rotation?: { paused: boolean; toggle: () => void }
}) {
    if (count < 2) return null
    const pad = (n: number) => String(n).padStart(Math.max(2, String(count).length), "0")
    return (
        <div className="controls">
            <span aria-live={rotation && !rotation.paused ? "off" : "polite"}>
                {pad(index + 1)} <span className="divider">/</span> {pad(count)}
            </span>
            {rotation && (
                <button aria-label={rotation.paused ? "Play slideshow" : "Pause slideshow"} onClick={rotation.toggle}>
                    {rotation.paused ? <Play size={19} /> : <Pause size={19} />}
                </button>
            )}
            <button aria-label="Previous painting" onClick={() => move(-1)}>
                <ArrowLeft />
            </button>
            <button aria-label="Next painting" onClick={() => move(1)}>
                <ArrowRight />
            </button>
        </div>
    )
}

function Featured({
    site,
    works,
    view,
    covered,
}: {
    site: Gallery
    works: Work[]
    view: (work: Work) => void
    covered: boolean
}) {
    const section = useRef<HTMLElement>(null)
    const [slide, setSlide] = useState(0)
    const [paused, setPaused] = useState(false)
    const [reducedMotion, setReducedMotion] = useState(false)
    const index = slide < works.length ? slide : 0
    const hero = works[index]
    const canRotate = !site.draft && works.length > 1 && !reducedMotion
    const playing = canRotate && !paused && !covered

    useLayoutEffect(() => {
        const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
        const update = () => setReducedMotion(motion.matches)
        update()
        motion.addEventListener("change", update)
        return () => motion.removeEventListener("change", update)
    }, [])

    useEffect(() => {
        if (!playing || !section.current) return
        return startSlideshow(section.current, () => setSlide((current) => (current + 1) % works.length))
    }, [playing, works.length])

    return (
        <section className="hero" ref={section} aria-label="Featured paintings">
            <button
                className={site.draft ? "feature" : "feature feature-full"}
                onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) setPaused(true)
                }}
                onClick={() => view(hero)}
            >
                <span className="feature-art">
                    {site.draft && <Badge work={hero} />}
                    <Painting
                        site={site}
                        work={hero}
                        key={site.draft ? hero.id + ":" + hero.revision : undefined}
                        hero
                    />
                    <span className="expand">
                        <Expand size={20} />
                        <span className="sr-only">View full painting</span>
                    </span>
                </span>
                <span className="caption" aria-live={playing ? "off" : "polite"} aria-atomic="true">
                    {works.map((work) => (
                        <span className="feature-caption" key={work.id} aria-hidden={work !== hero}>
                            <span className="hero-title">{work.details.title}</span>
                            <span className="medium">
                                {label(work)}
                                {label(work) && <span aria-hidden="true"> · </span>}
                                <strong>{status(work)}</strong>
                            </span>
                        </span>
                    ))}
                </span>
            </button>
            <Arrows
                count={works.length}
                index={index}
                rotation={canRotate ? { paused, toggle: () => setPaused((value) => !value) } : undefined}
                move={(delta) => {
                    setPaused(true)
                    setSlide((index + delta + works.length) % works.length)
                }}
            />
        </section>
    )
}

const actions = {
    sell: ["Mark as sold", "Show this work as sold and stop purchase inquiries?"],
    undo_sale: ["Undo sale", "Restore the previous availability for this work?"],
    delete: [
        "Delete",
        "Move this painting to Deleted? It will leave the public gallery. You can restore it as a draft.",
    ],
    restore: ["Restore as draft", "Return this painting to Drafts? It will stay private."],
} as const

function Manage({
    work,
    site,
    updated,
    edit,
}: {
    edit: () => void
    work: Work
    site: Gallery
    updated: (work: Work) => void
}) {
    const [action, setAction] = useState<Action | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")
    const options: Action[] =
        work.visibility === "archived"
            ? ["restore"]
            : [work.details.availability === "sold" ? "undo_sale" : "sell", "delete"]
    return (
        <div className="manage">
            {action ? (
                <>
                    <p role="status">{actions[action][1]}</p>
                    <button
                        className="solid"
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true)
                            try {
                                updated(await site.changeStatus({ id: work.id, revision: work.revision!, action }))
                            } catch (e) {
                                setError(failure(e))
                            } finally {
                                setBusy(false)
                            }
                        }}
                    >
                        {busy ? "Saving…" : "Yes, " + actions[action][0].toLowerCase()}
                    </button>
                    <button
                        disabled={busy}
                        onClick={() => {
                            setAction(null)
                            setError("")
                        }}
                    >
                        Cancel
                    </button>
                </>
            ) : (
                <>
                    {work.visibility !== "archived" && (
                        <button className="solid" onClick={edit}>
                            <Pencil size={18} /> Edit painting
                        </button>
                    )}
                    {options.map((item) => (
                        <button
                            key={item}
                            className={item === "delete" ? "danger" : undefined}
                            onClick={() => setAction(item)}
                        >
                            {item === "delete" ? (
                                <Trash2 size={18} />
                            ) : item === "sell" ? (
                                <CircleCheck size={18} />
                            ) : (
                                <RotateCcw size={18} />
                            )}
                            {actions[item][0]}
                        </button>
                    ))}
                </>
            )}
            {error && <p role="alert">{error}</p>}
        </div>
    )
}

type Overlay = { kind: "view" | "contact"; work: Work } | { kind: "edit"; work?: Work }
function Modal({
    overlay,
    site,
    works,
    change,
    updated,
    close,
}: {
    overlay: Overlay
    site: Gallery
    works: Work[]
    change: (o: Overlay) => void
    updated: (work: Work) => void
    close: () => void
}) {
    const [saving, setSaving] = useState(false)
    const [expanded, setExpanded] = useState(false)
    const ref = useRef<HTMLDialogElement>(null)
    useLayoutEffect(() => {
        const dialog = ref.current!
        dialog.showModal()
        return () => dialog.close()
    }, [])
    const { kind, work } = overlay
    const caption = work && description(work)
    const index = work ? works.indexOf(work) : -1
    function move(delta: number) {
        change({ kind: "view", work: works[(index + delta + works.length) % works.length] })
    }
    return (
        <dialog
            ref={ref}
            aria-labelledby="dialog-title"
            className={expanded ? "view expanded" : kind}
            onCancel={(e) => {
                if (expanded) {
                    e.preventDefault()
                    setExpanded(false)
                } else if (saving) e.preventDefault()
                else close()
            }}
            onClick={(e) => {
                if (!saving && kind !== "edit" && e.target === e.currentTarget) close()
            }}
            onKeyDown={(e) => {
                if (kind === "view" && ["ArrowRight", "ArrowLeft"].includes(e.key))
                    move(e.key === "ArrowRight" ? 1 : -1)
            }}
        >
            <button className="close" aria-label="Close" disabled={saving} onClick={close}>
                <X />
            </button>
            {kind === "view" ? (
                <>
                    <div className="view-actions">
                        <Arrows index={index} count={works.length} move={move} />
                        {!site.draft && <Share key={work.id} url={"/painting/" + work.id} title={work.details.title} />}
                        {(expanded || work.has_photo !== false) && (
                            <button
                                className="view-size"
                                title={expanded ? "Show painting details" : "Enlarge painting"}
                                onClick={() => setExpanded(!expanded)}
                            >
                                {expanded ? <Shrink size={20} /> : <Expand size={20} />}
                                <span>{expanded ? "Show details" : "Enlarge"}</span>
                            </button>
                        )}
                    </div>
                    <div className="viewer" key={work.id}>
                        <div className="canvas" aria-live="polite">
                            {site.draft && <Badge work={work} />}
                            <Painting work={work} site={site} expanded={expanded} />
                        </div>
                        <div className="details" hidden={expanded}>
                            <div aria-live="polite">
                                <h2 id="dialog-title">{work.details.title}</h2>
                                {work.details.painted_on && (
                                    <p>
                                        <time dateTime={work.details.painted_on}>
                                            {new Date(work.details.painted_on).toLocaleDateString("en-US", {
                                                dateStyle: "long",
                                                timeZone: "UTC",
                                            })}
                                        </time>
                                    </p>
                                )}
                                {label(work) && <p>{label(work)}</p>}
                                {caption && <p>{caption}</p>}
                                <strong>{status(work)}</strong>
                            </div>
                            {site.draft && work.revision && (
                                <Manage
                                    edit={() => change({ kind: "edit", work })}
                                    work={work}
                                    site={site}
                                    updated={updated}
                                />
                            )}
                            {!site.draft && !["sold", "private"].includes(work.details.availability) && (
                                <button className="solid" onClick={() => change({ kind: "contact", work })}>
                                    Inquire about this work
                                </button>
                            )}
                        </div>
                    </div>
                </>
            ) : kind === "edit" ? (
                <PaintingEditor
                    work={work}
                    site={site}
                    busy={saving}
                    setBusy={setSaving}
                    updated={updated}
                    cancel={() => (work ? change({ kind: "view", work }) : close())}
                />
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
    ["sold", "Sold"],
    ["archived", "Deleted"],
] as const
type VisibilityFilter = (typeof visibilityOptions)[number][0]

function matches(w: Work, value: VisibilityFilter) {
    if (w.visibility === "archived") return value === "archived"
    return value === "all" || w.visibility === value || (value === "sold" && w.details.availability === "sold")
}
export function Portfolio({
    site,
    works: original,
    initialHeader,
    profile,
    page,
    guide,
    daily,
    initial,
    about = false,
    contact = false,
}: {
    site: Gallery
    works: Work[]
    profile?: ProfilePreview
    page?: PagePreview
    initialHeader?: HeaderPreview
    guide?: SetupGuide
    daily?: Selection
    initial?: string | null
    about?: boolean
    contact?: boolean
}) {
    useLayoutEffect(() => {
        if (/^#(gallery|year-\d{4})$/.test(location.hash))
            document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }, [])
    const suffix = site.localPreview ? "?draft" : ""
    const home = "/" + suffix
    const [works, setWorks] = useState(original)
    const [header, setHeader] = useState(initialHeader)
    const [notice, setNotice] = useState("")
    const first = works.find((w) => w.id === initial)
    const [visibility, setVisibility] = useState<VisibilityFilter>(
        first?.visibility === "archived" ? "archived" : "all"
    )
    const { ordered: visible, years } = archive(works.filter((w) => matches(w, visibility)))
    const [overlay, setOverlay] = useState<Overlay | null>(first ? { kind: "view", work: first } : null)
    // Deep links need only the selected image until the visitor opens the gallery.
    const [deferGallery, setDeferGallery] = useState(Boolean(first && !site.draft))
    const active = overlay?.work
    useLayoutEffect(() => {
        if (site.draft || about || daily) return
        if (active) {
            document.title = active.details.title + " · Roselynn Imbleau"
            history.replaceState(null, "", "/painting/" + active.id)
        } else if (location.pathname.startsWith("/painting/") && (!initial || first)) {
            history.replaceState(null, "", "/")
            document.title = "Roselynn Imbleau - Fine art"
        }
    }, [active, first, initial, site.draft, about, daily])
    const [logoutFailed, setLogoutFailed] = useState(false)
    const featured = highlights(visible.filter((w) => w.has_photo !== false))
    const view = (work: Work) => setOverlay({ kind: "view", work })
    const signOut = async () => {
        try {
            await site.logout()
            location.replace(site.publicUrl)
        } catch {
            setLogoutFailed(true)
        }
    }
    return (
        <>
            <a className="skip" href="#content">
                Skip to content
            </a>
            {site.draft && (
                <AdminToolbar>
                    <div className="admin-actions">
                        {!about && !page && !guide && (
                            <button onClick={() => setOverlay({ kind: "edit" })}>
                                <Plus size={17} aria-hidden="true" />
                                Add painting
                            </button>
                        )}
                        <HeaderEditor site={site} preview={header} change={setHeader} />
                        <a aria-current={guide ? "page" : undefined} href={"/mcp" + suffix}>
                            <Cable size={17} aria-hidden="true" /> MCP setup
                        </a>
                        <button onClick={signOut}>
                            <LogOut size={17} aria-hidden="true" /> Sign out
                        </button>
                        {logoutFailed && <span role="alert">Couldn’t sign out. Please try again.</span>}
                    </div>
                    {!about && !page && !guide && works.length > 0 && (
                        <div role="group" aria-label="Publication status" className="visibility">
                            {visibilityOptions.map(([value, name]) => {
                                const count = works.filter((w) => matches(w, value)).length
                                return (
                                    <button
                                        key={value}
                                        disabled={!count && value !== "all"}
                                        aria-pressed={visibility === value}
                                        onClick={() => {
                                            setNotice("")
                                            setVisibility(value)
                                        }}
                                    >
                                        {name} {count}
                                    </button>
                                )
                            })}
                        </div>
                    )}
                </AdminToolbar>
            )}
            <header>
                <a id="brand" href={home}>
                    <Signature name={header?.header.name} />
                    {(header?.header.tagline ?? "Fine art") && (
                        <span className="fine">{header?.header.tagline ?? "Fine art"}</span>
                    )}
                </a>
                <nav aria-label="Main">
                    <a href={home} aria-current={!about && !page && !guide && !daily && !contact ? "page" : undefined}>
                        Gallery
                    </a>
                    <a href={"/bio" + suffix} aria-current={page?.page === "bio" ? "page" : undefined}>
                        Bio
                    </a>
                    <a href={"/cv" + suffix} aria-current={page?.page === "cv" ? "page" : undefined}>
                        CV
                    </a>
                    {!site.draft && (
                        <a href="/contact" aria-current={contact ? "page" : undefined}>
                            Contact
                        </a>
                    )}
                </nav>
            </header>
            {daily ? (
                <Today art={daily} />
            ) : !site.draft && initial && !first ? (
                <main className="empty" id="content">
                    <h1>Painting unavailable</h1>
                    <a href="/" className="solid">
                        <ArrowLeft />
                        Back to the gallery
                    </a>
                </main>
            ) : deferGallery ? (
                <main id="content" />
            ) : guide ? (
                <Setup site={site} guide={guide} />
            ) : contact ? (
                <main className="contact-page" id="content">
                    <div>
                        <h1>Contact Roselynn</h1>
                        <p>
                            Have a question about a painting? Include its title so Roselynn knows which work you’re
                            interested in.
                        </p>
                    </div>
                    <Inquiry site={site} />
                </main>
            ) : page ? (
                <ArtistPageView site={site} initial={page} />
            ) : about && profile ? (
                <About home={home} site={site} initial={profile} />
            ) : (
                <main id="content">
                    <h1 className="sr-only">Roselynn Imbleau - Fine art</h1>
                    {site.draft && (
                        <div className="feedback" role="status">
                            {notice}
                        </div>
                    )}
                    {featured.length > 0 && (
                        <Featured key={visibility} site={site} works={featured} view={view} covered={!!overlay} />
                    )}
                    {visible.length > 0 && (
                        <section id="gallery" className="works" aria-labelledby="paintings-title">
                            <h2 id="paintings-title">
                                Paintings <span className="total">{visible.length}</span>
                            </h2>
                            {Array.from(years, ([year, group]) => {
                                const id = "year-" + year
                                return (
                                    <section className="year" key={year} id={id} aria-labelledby={id + "-title"}>
                                        <h3 id={id + "-title"}>
                                            <a href={"#" + id}>{year}</a>
                                            <span>
                                                {group.length} {group.length === 1 ? "painting" : "paintings"}
                                            </span>
                                        </h3>
                                        <div className="grid">
                                            {group.map((work) => (
                                                <button key={work.id} onClick={() => view(work)}>
                                                    {site.draft && <Badge work={work} />}
                                                    <Painting key={work.revision} work={work} site={site} lazy />
                                                    <span className="title">{work.details.title}</span>
                                                    {label(work) && <span className="sub">{label(work)}</span>}
                                                    <span className="price">{status(work)}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </section>
                                )
                            })}
                        </section>
                    )}
                    {!visible.length && (
                        <section className="empty">
                            <h2>{site.draft ? "No paintings here" : "The gallery is opening soon"}</h2>
                            <p>
                                {site.draft
                                    ? "Choose a different filter or select Add painting above."
                                    : "For questions about a painting, please get in touch with Roselynn."}
                            </p>
                            {!site.draft && (
                                <a className="solid" href="/contact">
                                    Contact the artist
                                </a>
                            )}
                        </section>
                    )}
                </main>
            )}
            {!deferGallery && <Footer today={Boolean(daily)} site={site} home={home} about={about} contact={contact} />}
            {overlay && (
                <Modal
                    key={overlay.kind}
                    site={site}
                    overlay={overlay}
                    works={visible}
                    updated={(updated) => {
                        setWorks(
                            overlay.work ? works.map((w) => (w.id === updated.id ? updated : w)) : [...works, updated]
                        )
                        if (overlay.kind === "edit") {
                            if (!matches(updated, visibility)) {
                                setVisibility("all")
                            }
                            setOverlay({ kind: "view", work: updated })
                            setNotice(updated.details.title + (overlay.work ? " — Changes saved" : " — Draft created"))
                            return
                        }
                        setNotice(
                            updated.details.title +
                                " — " +
                                (updated.visibility === "archived"
                                    ? "Moved to Deleted"
                                    : overlay.work?.visibility === "archived"
                                      ? "Restored as a draft"
                                      : status(updated))
                        )
                        setOverlay(null)
                        if (!matches(updated, visibility)) {
                            setVisibility("all")
                            requestAnimationFrame(() =>
                                document.querySelector<HTMLButtonElement>(".visibility button")?.focus()
                            )
                        }
                    }}
                    change={setOverlay}
                    close={() => {
                        setDeferGallery(false)
                        setOverlay(null)
                    }}
                />
            )}
        </>
    )
}
