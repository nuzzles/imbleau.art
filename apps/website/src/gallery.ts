import {
    uploadPart,
    adminProfile,
    adminPage,
    publicPage,
    savePage,
    decidePage,
    type ArtistPage,
    type PageEdit,
    adminHeader,
    publicHeader,
    saveHeader,
    decideHeader,
    type HeaderPreview,
    type HeaderEdit,
    publicProfile,
    saveProfile,
    decideProfile,
    changeStatus,
    addPainting,
    type NewDraft,
    savePainting,
    type PaintingEdit,
    signedIn,
    setupGuide,
    emailSetup,
    type ProfilePreview,
    type ProfileEdit,
    type ProfileDecision,
    type StatusChange,
    type AdminPortraitData,
    type PublicPortraitData,
    draftCatalog,
    exchange,
    galleryCatalog,
    dailyArt,
    inquire,
    logout,
    requestDraftLink,
    type DraftImageData,
    type GalleryImageData,
    type Work,
} from "./generated/api"
import { createClient } from "./generated/api/client"

export type { Work } from "./generated/api"

class SaveError extends Error {}

const partSize = 4 * 1024 * 1024
export const maxPhotoBytes = 16 * partSize

export function gallery(host: string, preview = false) {
    const local = host === "localhost" || host === "127.0.0.1"
    const draft =
        ["admin-dev.imbleau.art", "admin-stg.imbleau.art", "admin.imbleau.art"].includes(host) ||
        (host === "localhost" && preview)
    const api = local
        ? import.meta.env.VITE_LOCAL_API || "http://localhost:9000"
        : ["imbleau.art", "admin.imbleau.art"].includes(host)
          ? "https://api.imbleau.art"
          : ["stg.imbleau.art", "admin-stg.imbleau.art"].includes(host)
            ? "https://api-stg.imbleau.art"
            : "https://api-dev.imbleau.art"
    const publicOrigin = api.replace(/api[.-]/, "")
    const images = local ? api : publicOrigin
    const client = createClient({ baseUrl: api, credentials: draft ? "include" : "omit", redirect: "error" })
    client.interceptors.error.use((error, response) => {
        if (
            response?.status === 400 &&
            error &&
            typeof error === "object" &&
            "error" in error &&
            typeof error.error === "string"
        )
            return new SaveError(error.error)
        if (response?.status === 413)
            return new SaveError("The photo is too large. Try a different photo or a screenshot.")
        return new Error(response?.status === 401 ? "locked" : response?.status === 409 ? "conflict" : "unavailable")
    })
    const options = { client, throwOnError: true } as const
    const catalog = draft ? draftCatalog : galleryCatalog

    return {
        publicUrl: local ? "/" : publicOrigin + "/",
        adminUrl: local ? "/?draft" : api.replace("https://api", "https://admin") + "/",
        async today(params: URLSearchParams) {
            const fields = ["year", "month", "day"]
            const dated = fields.some((key) => params.has(key))
            if (dated && fields.some((key) => params.getAll(key).length !== 1 || !/^\d+$/.test(params.get(key) ?? "")))
                return "invalid" as const
            const query = dated
                ? {
                      year: Number(params.get("year")),
                      month: Number(params.get("month")),
                      day: Number(params.get("day")),
                  }
                : undefined
            const { data, response } = await dailyArt({ client, query })
            if (response?.status === 400) return "invalid" as const
            if (response?.status === 404) return "missing" as const
            if (!data) throw new Error("unavailable")
            return data
        },
        async claimLink(token: string) {
            if (!draft) throw new Error("locked")
            await exchange({ ...options, body: { token } })
        },
        async requireSession() {
            if (draft && !(await signedIn(options)).data) throw new Error("locked")
        },
        async profile(): Promise<ProfilePreview> {
            if (draft) return (await adminProfile(options)).data
            return { profile: (await publicProfile(options)).data, has_draft: false, revision: 0 }
        },
        page: async (page: ArtistPage) => (await (draft ? adminPage : publicPage)({ ...options, path: { page } })).data,
        savePage: async (page: ArtistPage, body: PageEdit) =>
            (await savePage({ ...options, path: { page }, body })).data,
        decidePage: async (page: ArtistPage, body: ProfileDecision) =>
            (await decidePage({ ...options, path: { page }, body })).data,
        async header(): Promise<HeaderPreview> {
            if (draft) return (await adminHeader(options)).data
            return { header: (await publicHeader(options)).data, revision: 0, has_draft: false }
        },
        saveHeader: async (body: HeaderEdit) => (await saveHeader({ ...options, body })).data,
        decideHeader: async (body: ProfileDecision) => (await decideHeader({ ...options, body })).data,
        async uploadPhoto(file: File, progress: (message: string) => void) {
            if (!draft || !file.size || file.size > maxPhotoBytes) throw new SaveError("Choose a photo up to 64 MB.")
            const id = crypto.randomUUID()
            const parts = Math.ceil(file.size / partSize)
            for (let part = 0; part < parts; part++) {
                const body = file.slice(part * partSize, (part + 1) * partSize)
                // Replacing a temporary part is safe. Never retry the final draft write automatically.
                for (let attempt = 0; ; attempt++) {
                    progress(
                        attempt
                            ? "Retrying photo upload…"
                            : "Uploading photo… " + Math.floor((part * 100) / parts) + "%"
                    )
                    try {
                        await uploadPart({ ...options, path: { id, part }, body })
                        break
                    } catch (e) {
                        if (!(e instanceof Error) || e.message !== "unavailable") throw e
                        if (attempt === 2)
                            throw new SaveError("The photo didn’t upload. Check your connection and tap Save again.")
                        await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
                    }
                }
            }
            progress("Preparing photo…")
            return { id, parts }
        },
        portrait: (revision: number) =>
            draft
                ? client.buildUrl<AdminPortraitData>({ url: "/draft/profile/portrait", query: { size: 720, revision } })
                : client.buildUrl<PublicPortraitData>({ url: "/gallery/profile/portrait", query: { size: 720 } }),
        saveProfile: async (body: ProfileEdit) => (await saveProfile({ ...options, body })).data,
        decideProfile: async (body: ProfileDecision) => (await decideProfile({ ...options, body })).data,
        addPainting: async (body: NewDraft) => (await addPainting({ ...options, body })).data,
        savePainting: async (body: PaintingEdit) => (await savePainting({ ...options, body })).data,
        changeStatus: async (body: StatusChange) => (await changeStatus({ ...options, body })).data,
        guide: async () => (await setupGuide(options)).data,
        requestKey: async (email: string) => (await emailSetup({ client, body: { email } })).response?.status,
        draft,
        localPreview: draft && host === "localhost",
        image: ({ id, revision }: Pick<Work, "id" | "revision">, size = 1920) =>
            draft
                ? client.buildUrl<DraftImageData>({
                      url: "/draft/{id}/preview",
                      path: { id },
                      query: { size, revision: revision ?? undefined },
                  })
                : client.buildUrl<GalleryImageData>({
                      baseUrl: images,
                      url: "/gallery/{id}/preview",
                      path: { id },
                      query: { size },
                  }),
        async requestLink(email: string) {
            const { response } = await requestDraftLink({ client, body: { email } })
            return response?.status
        },
        async load() {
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

export function paintingSources(site: Gallery, work: Pick<Work, "id" | "revision">, hero = false) {
    return {
        srcSet: [360, 720, 1200, 1920].map((edge) => site.image(work, edge) + " " + edge + "w").join(", "),
        sizes: hero ? "(max-width: 680px) min(100vw, 400px), 100vw" : "(max-width: 920px) calc(94vw - 32px), 62vw",
    }
}

// Display years for undated Artavita imports. Use IDs so title edits keep
// the same grouping. The rest of the import defaults to 2026.
const importYears = new Map([
    ["446763c8-eae4-49c4-adec-aeacf7437357", "2025"], // Charleston Marsh
    ["fd7651e9-9c36-4683-b766-4753abbd5dbd", "2025"], // Kiawah Marsh
    ["641d9cfa-5968-451d-b0bb-15cd11dee543", "2025"], // Tangerine Marsh Sunset
    ["357a2bb5-00c2-425f-92a4-455f11ae650b", "2023"], // Blue Houses
    ["b6a5891a-f0e9-4a93-a08a-f1072cf0dc5b", "2023"], // California Days
    ["7768a49f-323d-46a2-8e7c-abed067ae228", "2023"], // San Diego
])

function archiveDate(work: Work) {
    // A year alone sorts after all known days of that year.
    return work.details.painted_on ?? importYears.get(work.id) ?? "2026"
}

function byDate(a: Work, b: Work) {
    // ISO calendar dates sort without converting through a local time zone.
    return archiveDate(b).localeCompare(archiveDate(a))
}

export function archive(works: Work[]) {
    const ordered = [...works].sort(
        (a, b) => byDate(a, b) || a.details.title.localeCompare(b.details.title, "en") || a.id.localeCompare(b.id)
    )
    const years = new Map<string, Work[]>()
    for (const work of ordered) {
        const year = archiveDate(work).slice(0, 4)
        const group = years.get(year)
        if (group) group.push(work)
        else years.set(year, [work])
    }
    return { ordered, years }
}

// Use the artist's height × width to favor wide paintings in the panorama.
function ratio({ details }: Work) {
    const values = details.dimensions?.match(/\d+(?:\.\d+)?/g)
    return values && values.length >= 2 && Number(values[0]) > 0 ? Number(values[1]) / Number(values[0]) : 0
}
export function highlights(works: Work[]) {
    return [...works]
        .sort((a, b) => byDate(a, b) || ratio(b) - ratio(a) || b.details.title.localeCompare(a.details.title))
        .slice(0, 5)
}

export function label({ details }: Pick<Work, "details">) {
    const size = details.dimensions?.replace(/(\d["']?)\s*x\s*(?=\d)/gi, "$1 × ")
    return [details.medium, size].filter(Boolean).join("  ·  ")
}

// Some imported captions repeat the entire medium and size with different punctuation.
export function description(work: Work) {
    const text = work.details.description
    const normalize = (value: string) =>
        value
            .toLowerCase()
            .replaceAll("×", "x")
            .replace(/[\s"″,·]/g, "")
    return text && normalize(text) !== normalize(label(work)) ? text : null
}

export function priceInCents(value: string) {
    const price = value.trim()
    if (!price) return null
    if (!/^\d+(\.\d{1,2})?$/.test(price)) return NaN
    const [dollars, cents = ""] = price.split(".")
    const amount = Number(dollars) * 100 + Number(cents.padEnd(2, "0"))
    return Number.isSafeInteger(amount) && amount > 0 ? amount : NaN
}

export function status({ details: d }: Work) {
    if (d.availability === "gallery") return d.gallery_name ? "At " + d.gallery_name : "Offered through a gallery"
    if ((d.availability === "available" || d.availability === "on_request") && d.price_usd_cents)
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

export function failure(error: unknown) {
    if (error instanceof SaveError) return error.message
    if (error instanceof Error && error.message === "conflict")
        return "Someone saved a change. Refresh the page to see the latest version before editing."
    if (error instanceof Error && error.message === "locked")
        return "Your session expired. Refresh the page and sign in again."
    return "We couldn’t save this change. Check your details and try again."
}
