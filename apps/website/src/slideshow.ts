// Give the viewer a full eight seconds on returning to the gallery or tab.
export function startSlideshow(section: HTMLElement, advance: () => void) {
    let timer: number | undefined
    let inView = false
    function schedule() {
        window.clearInterval(timer)
        if (inView && !document.hidden) timer = window.setInterval(advance, 8000)
    }
    const observer = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting
        schedule()
    })
    observer.observe(section)
    document.addEventListener("visibilitychange", schedule)
    return () => {
        observer.disconnect()
        observer.takeRecords()
        document.removeEventListener("visibilitychange", schedule)
        window.clearInterval(timer)
    }
}
