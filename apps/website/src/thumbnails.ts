// Keep capacity for a full painting and sign-out when the grid enters view.
const pending = new Set<HTMLImageElement>()
const loading = new Set<HTMLImageElement>()
let observer: IntersectionObserver | undefined

function startNext() {
    for (const image of pending) {
        if (loading.size >= 4) break
        pending.delete(image)
        observer?.unobserve(image)
        loading.add(image)
        image.src = image.dataset.thumbnail!
    }
}

function onVisibility(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
        const image = entry.target as HTMLImageElement
        if (entry.isIntersecting && image.isConnected && !image.hasAttribute("src")) pending.add(image)
        else pending.delete(image)
    }
    startNext()
}

export function observeThumbnail(image: HTMLImageElement) {
    observer ??= new IntersectionObserver(onVisibility, { rootMargin: "400px" })
    observer.observe(image)
    function finish() {
        if (loading.delete(image)) startNext()
    }
    image.addEventListener("load", finish)
    image.addEventListener("error", finish)
    return () => {
        observer?.unobserve(image)
        pending.delete(image)
        image.removeEventListener("load", finish)
        image.removeEventListener("error", finish)
        finish()
    }
}
