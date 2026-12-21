import {
    draftCatalog,
    exchange,
    galleryCatalog,
    inquire,
    logout,
    requestDraftLink,
    type DraftImageData,
    type GalleryImageData,
    type Work,
} from "./generated/api"
import { createClient } from "./generated/api/client"

export type { Work } from "./generated/api"

export function gallery(host: string, preview = false) {
    const local = host === "localhost" || host === "127.0.0.1"
    const draft =
        ["draft-dev.imbleau.art", "draft-stg.imbleau.art", "draft.imbleau.art"].includes(host) ||
        (host === "localhost" && preview)
    const api = local
        ? import.meta.env.VITE_LOCAL_API || "http://localhost:9000"
        : ["imbleau.art", "draft.imbleau.art"].includes(host)
          ? "https://api.imbleau.art"
          : ["stg.imbleau.art", "draft-stg.imbleau.art"].includes(host)
            ? "https://api-stg.imbleau.art"
            : "https://api-dev.imbleau.art"
    const client = createClient({ baseUrl: api, credentials: draft ? "include" : "omit", redirect: "error" })
    client.interceptors.error.use((_, response) => new Error(response?.status === 401 ? "locked" : "unavailable"))
    const options = { client, throwOnError: true } as const
    const catalog = draft ? draftCatalog : galleryCatalog

    return {
        draft,
        localPreview: draft && host === "localhost",
        image: ({ id }: Work) =>
            draft
                ? client.buildUrl<DraftImageData>({ url: "/draft/{id}/preview", path: { id } })
                : client.buildUrl<GalleryImageData>({ url: "/gallery/{id}/preview", path: { id } }),
        async requestLink(email: string) {
            const { response } = await requestDraftLink({ client, body: { email } })
            return response?.status
        },
        async load(token: string | null) {
            if (draft && token) await exchange({ ...options, body: { token } })
            const works: Work[] = []
            for (;;) {
                const after = works.at(-1)?.id
                const { data } = await catalog({ ...options, query: { after } })
                works.push(...data)
                if (data.length < 50) return works
            }
        },
        async logout() {
            // Revocation is idempotent. A throttled gateway may omit CORS headers,
            // which the browser reports as a network error without a response.
            for (const delay of [0, 350, 1000]) {
                if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
                const { response } = await logout({ client })
                if (response?.ok) return
                if (response && response.status < 500 && response.status !== 429) break
            }
            throw new Error("unavailable")
        },
        inquire: (form: FormData) =>
            inquire({
                ...options,
                body: {
                    name: String(form.get("name") ?? ""),
                    email: String(form.get("email") ?? ""),
                    message: String(form.get("message") ?? ""),
                    website: String(form.get("website") ?? ""),
                    painting_id: form.get("painting_id")?.toString(),
                },
            }),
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
