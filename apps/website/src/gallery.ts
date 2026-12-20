export type Work = {
    id: string
    visibility: "draft" | "published"
    details: {
        title: string
        medium?: string | null
        dimensions?: string | null
        alt_text?: string | null
        collection?: string | null
        description?: string | null
        price_usd_cents?: number | null
        gallery_name?: string | null
        availability: "private" | "available" | "reserved" | "sold" | "gallery" | "on_request"
    }
}

export function gallery(host: string, preview = false) {
    const draft = host === "draft.imbleau.art" || (host === "localhost" && preview)
    const api =
        host === "imbleau.art"
            ? "https://api.imbleau.art"
            : host === "stg.imbleau.art"
              ? "https://api-stg.imbleau.art"
              : host === "localhost" || host === "127.0.0.1"
                ? import.meta.env.VITE_LOCAL_API || "http://localhost:9000"
                : "https://api-dev.imbleau.art"
    const base = api + (draft ? "/draft" : "/gallery")
    async function request(path: string, data?: unknown) {
        const response = await fetch(base + path, {
            credentials: draft ? "include" : "omit",
            redirect: "error",
            ...(data === undefined
                ? {}
                : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
        })
        if (!response.ok) throw new Error(response.status === 401 ? "locked" : "unavailable")
        return response
    }
    return {
        draft,
        image: (work: Work) => base + "/" + encodeURIComponent(work.id) + "/preview",
        async load(token: string | null) {
            if (draft && token) await request("/session", { token })
            const works: Work[] = []
            for (;;) {
                const last = works.at(-1)
                const response = await request(last ? "?after=" + encodeURIComponent(last.id) : "")
                const batch: Work[] = await response.json()
                works.push(...batch)
                if (batch.length < 50) return works
            }
        },
        logout: () => request("/logout", {}),
        inquire: (form: FormData) => request("/inquiries", Object.fromEntries(form)),
    }
}

export type Gallery = ReturnType<typeof gallery>

// Use the artist's height × width to favor wide paintings in the panorama.
function ratio({ details }: Work) {
    const values = details.dimensions?.match(/\d+(?:\.\d+)?/g)
    return values && values.length >= 2 && Number(values[0]) > 0 ? Number(values[1]) / Number(values[0]) : 0
}
export function highlights(works: Work[]) {
    return [...works].sort((a, b) => ratio(b) - ratio(a) || b.details.title.localeCompare(a.details.title)).slice(0, 5)
}

export function label({ details }: Work) {
    const size = details.dimensions?.replace(/(\d["']?)\s*x\s*(?=\d)/gi, "$1 × ")
    return [details.medium, size].filter(Boolean).join("  ·  ")
}

export function status({ details: d }: Work) {
    if (d.availability === "gallery") return d.gallery_name ? "At " + d.gallery_name : "Offered through a gallery"
    if (d.availability === "available" && d.price_usd_cents)
        return new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "USD",
            minimumFractionDigits: d.price_usd_cents % 100 ? 2 : 0,
        }).format(d.price_usd_cents / 100)
    return {
        private: "Private",
        available: "Available",
        sold: "Sold",
        reserved: "Reserved",
        on_request: "Price on request",
    }[d.availability]
}
