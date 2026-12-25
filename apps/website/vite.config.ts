import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { readFileSync, writeFileSync, copyFileSync } from "node:fs"
import { join } from "node:path"

const artist = "RoseLynn Imbleau"
const origin = "https://imbleau.art"
const environment = process.env.ART_ENV
const api =
    process.env.VITE_LOCAL_API ||
    (environment === "dev" || environment === "stg"
        ? "https://api-" + environment + ".imbleau.art"
        : "https://api.imbleau.art")

const pages = {
    gallery: [
        artist + " - Fine art",
        `Explore original paintings by ${artist}, from coastal landscapes to abstract works. Browse prices, availability and contact the artist.`,
    ],
    about: [
        "About the artist - " + artist,
        `Meet ${artist} and discover the artist behind the landscapes and abstract paintings.`,
    ],
    bio: ["Artist biography - " + artist, `Read the artist biography of ${artist}.`],
    cv: ["Artist CV - " + artist, `Download the artist CV of ${artist} as a PDF.`],
    today: [
        "Painting of the day - " + artist,
        `Discover a painting by ${artist} each day. Share a favorite or revisit a past selection by date.`,
    ],
    contact: [`Contact ${artist} - Fine art`, `Contact ${artist} about her paintings, availability and pricing.`],
}

function metadata(page: keyof typeof pages) {
    const about = page === "about"
    const contact = page === "contact"
    const [title, description] = pages[page]
    const url = origin + (page === "gallery" ? "" : "/" + page)
    const person = {
        "@type": "Person",
        "@id": origin + "/about#artist",
        name: artist,
        jobTitle: "Artist",
        url: origin + "/about",
        sameAs: [
            "https://www.instagram.com/roselynn_imbleau_fineart/",
            "https://facebook.com/RLImbleaufineart",
            "https://x.com/RLIMBLEAU",
        ],
    }
    const schema = {
        "@context": "https://schema.org",
        "@type": contact ? "ContactPage" : about ? "ProfilePage" : page === "gallery" ? "CollectionPage" : "WebPage",
        name: title,
        url,
        description,
        author: person,
        ...(about ? { mainEntity: person } : {}),
    }
    return [
        "<title>" + title + "</title>",
        '<link rel="canonical" href="' + url + '"/>',
        '<meta name="description" content="' + description + '"/>',
        '<link rel="preconnect" href="' + api + '" crossorigin/>',
        ...Object.entries({
            "og:type": "website",
            "og:title": title,
            "og:url": url,
            "og:site_name": artist,
            "og:description": description,
            "og:image": origin + "/og.png",
            "og:image:width": "1200",
            "og:image:height": "630",
            "og:image:alt": artist + " - Fine art",
            "og:locale": "en_US",
        }).map(([property, content]) => '<meta property="' + property + '" content="' + content + '"/>'),
        '<meta name="twitter:card" content="summary_large_image"/>',
        '<meta name="twitter:image" content="' + origin + '/og.png"/>',
        '<script type="application/ld+json">' + JSON.stringify(schema) + "</script>",
    ].join("\n")
}

export default defineConfig({
    server: {
        proxy: {
            "^/today\\.(jpg|json)(\\?|$)": {
                target: process.env.VITE_LOCAL_API || "http://localhost:9000",
                changeOrigin: true,
            },
        },
    },
    plugins: [
        react(),
        {
            name: "gallery-pages",
            apply: "build",
            writeBundle(options, bundle) {
                const dist = options.dir!
                const file = join(dist, "index.html")
                const template = readFileSync(file, "utf8")
                const fonts = Object.values(bundle)
                    .map((asset) => asset.fileName)
                    .filter((file) => file.endsWith(".woff2") && file.includes("-latin-") && !file.includes("ext"))
                    .map((file) => '<link rel="preload" as="font" href="/' + file + '" type="font/woff2" crossorigin/>')
                    .join("\n")
                const renderer = Object.values(bundle).find((file) => file.type === "chunk" && file.name === "render")
                const ui = renderer ? '<link rel="modulepreload" crossorigin href="/' + renderer.fileName + '"/>' : ""
                const portrait = Object.keys(bundle).find(
                    (file) => file.endsWith(".webp") && file.includes("roselynn-")
                )
                const portraitHint = portrait ? '<link rel="preload" as="image" href="/' + portrait + '"/>' : ""
                const render = (head: string, admin = false) => {
                    const shell = admin ? template.replace(/<header>[\s\S]*?<\/header>/, "") : template
                    return shell.replace("<!-- page metadata -->", ui + fonts + head)
                }
                writeFileSync(file, render(metadata("gallery")))
                writeFileSync(join(dist, "contact.html"), render(metadata("contact")))
                for (const page of ["bio", "cv"] as const)
                    writeFileSync(join(dist, page + ".html"), render(metadata(page)))
                writeFileSync(join(dist, "about.html"), render(metadata("about") + portraitHint))
                writeFileSync(
                    join(dist, "today.html"),
                    render(
                        metadata("today") +
                            '<link rel="alternate" type="application/json" href="' +
                            api +
                            '/today.json"/>'
                    )
                )
                writeFileSync(
                    join(dist, "admin.html"),
                    render(
                        '<title>Gallery admin · RoseLynn Imbleau</title><meta name="description" content="Sign in to manage your gallery."/><meta name="robots" content="noindex, nofollow, noarchive"/>',
                        true
                    )
                )
                copyFileSync(join(dist, ".well-known/ai-catalog.json"), join(dist, ".well-known/ard.json"))
            },
        },
    ],
})
