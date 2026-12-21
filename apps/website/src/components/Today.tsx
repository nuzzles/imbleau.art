import { ArrowLeft, ArrowUpRight, CodeXml } from "lucide-react"
import type { DailyArt } from "../generated/api"
import { label, dailySources, type Gallery } from "../gallery"
import { Share } from "./Share"

export type Selection = DailyArt | "invalid" | "missing"

export function Today({ art, site }: { art: Selection; site: Gallery }) {
    if (typeof art === "string")
        return (
            <main className="empty" id="content">
                <h1>{art === "invalid" ? "Check the date" : "Painting unavailable"}</h1>
                <p>
                    {art === "invalid"
                        ? "Choose a complete date from 1970 through today (UTC)."
                        : "There’s no public painting for this date."}
                </p>
                <a className="solid" href="/">
                    <ArrowLeft />
                    Back to the gallery
                </a>
            </main>
        )
    const date = new Date(art.date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })
    const media = [
        ["Daily JPEG", new URL("/today.jpg", art.image).href],
        ["Daily JSON", new URL("/today.json", art.json).href],
        ["Dated JPEG", art.image],
        ["Dated JSON", art.json],
    ]
    return (
        <main id="content" className="daily">
            <div className="dateline">
                <span className="kicker">Painting of the day</span>
                <time dateTime={art.date}>{date}</time>
            </div>
            <a className="daily-art" href={art.painting}>
                <img
                    {...dailySources(site, art)}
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
                <Share url={art.painting} title={art.title} />
            </div>
            <div className="day-link">
                <a href={art.permalink}>Link to {date}</a>
                <Share url={art.permalink} label="Copy link to this day" />
            </div>
            <details>
                <summary>
                    <CodeXml size={20} /> Embed or get the data
                </summary>
                <p>Daily links change at midnight UTC. Dated links keep this painting while it’s public.</p>
                {media.map(([name, url]) => (
                    <div key={name} className="day-link">
                        <a href={url}>
                            {name} <ArrowUpRight size={17} />
                        </a>
                        <Share url={url} label={"Copy link to " + name} />
                    </div>
                ))}
            </details>
            <a className="return" href="/">
                <ArrowLeft size={19} /> Back to the gallery
            </a>
        </main>
    )
}
