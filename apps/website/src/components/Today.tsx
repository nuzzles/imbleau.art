import { useRef, useState } from "react"
import { CodeXml, X } from "lucide-react"
import type { DailyArt, DailySize } from "../generated/api"
import { label } from "../gallery"
import { LinkField, Share } from "./Share"

export type Selection = DailyArt | "invalid" | "missing"

const sizes = ["360", "720", "1200"] satisfies DailySize[]

function jpeg(url: string, size: string) {
    const image = new URL(url)
    if (size) image.searchParams.set("size", size)
    return image.href
}

function Embed({ art }: { art: DailyArt }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [size, setSize] = useState("720")
    return (
        <>
            <button aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
                <CodeXml size={19} /> Embed
            </button>
            <dialog
                ref={dialog}
                className="embed"
                aria-labelledby="embed-title"
                onClick={(event) => {
                    if (event.target === event.currentTarget) dialog.current?.close()
                }}
            >
                <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
                    <X />
                </button>
                <h2 id="embed-title">Embed a painting</h2>
                <div className="embed-content">
                    <p>Use the JPEG as an image source or get the painting details as JSON.</p>
                    <label>
                        JPEG size (longest side)
                        <select value={size} onChange={(event) => setSize(event.target.value)}>
                            {sizes.map((edge) => (
                                <option key={edge} value={edge}>
                                    {edge} px
                                </option>
                            ))}
                            <option value="">Full size (up to 1920 px)</option>
                        </select>
                    </label>
                    <section>
                        <h3>Changes daily at midnight UTC</h3>
                        <LinkField
                            key={"daily" + size}
                            label="Daily JPEG"
                            url={jpeg(new URL("/today.jpg", art.image).href, size)}
                        />
                        <LinkField label="Daily JSON" url={new URL("/today.json", art.json).href} />
                    </section>
                    <section>
                        <h3>Stays on this painting while public</h3>
                        <LinkField key={"dated" + size} label="Dated JPEG" url={jpeg(art.image, size)} />
                        <LinkField label="Dated JSON" url={art.json} />
                    </section>
                </div>
            </dialog>
        </>
    )
}

export function Today({ art }: { art: Selection }) {
    if (typeof art === "string")
        return (
            <main className="empty" id="content">
                <h1>{art === "invalid" ? "Check the date" : "Painting unavailable"}</h1>
                <p>
                    {art === "invalid"
                        ? "Choose a complete date from 1970 through today (UTC)."
                        : "There’s no public painting for this date."}
                </p>
            </main>
        )
    const date = new Date(art.date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })
    const sources = sizes.map((edge) => jpeg(art.image, edge) + " " + edge + "w")
    return (
        <main id="content" className="daily">
            <div className="dateline">
                <span className="kicker">Painting of the day</span>
                <time dateTime={art.date}>{date}</time>
            </div>
            <a className="daily-art" href={art.painting}>
                <img
                    srcSet={[...sources, art.image + " 1920w"].join(", ")}
                    sizes="min(84vw, 980px)"
                    src={art.image}
                    fetchPriority="high"
                    crossOrigin="anonymous"
                    alt={art.alt_text || art.title}
                />
            </a>
            <div className="daily-caption">
                <div>
                    <h1>
                        <a href={art.painting}>{art.title}</a>
                    </h1>
                    <p>{label({ details: art })}</p>
                </div>
                <div className="daily-actions">
                    <Share url={art.painting} title={art.title} />
                    <Embed art={art} />
                </div>
            </div>
            <LinkField label="Link to this day" url={art.permalink} />
        </main>
    )
}
