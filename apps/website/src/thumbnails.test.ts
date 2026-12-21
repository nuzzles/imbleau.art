import { expect, test, vi } from "vitest"
import { observeThumbnail } from "./thumbnails"

test("bounds concurrent thumbnails and releases slots on load, failure and removal", () => {
    let notify: (entries: Pick<IntersectionObserverEntry, "target" | "isIntersecting">[]) => void
    class Observer {
        constructor(callback: typeof notify) {
            notify = callback
        }
        observe() {}
        unobserve() {}
    }
    vi.stubGlobal("IntersectionObserver", Observer)
    const images = Array.from(
        { length: 8 },
        (_, i) =>
            Object.assign(new EventTarget(), {
                dataset: { thumbnail: "painting-" + i },
                isConnected: true,
                hasAttribute: () => false,
            }) as unknown as HTMLImageElement
    )
    const cleanup = images.map(observeThumbnail)
    const visibility = (targets: HTMLImageElement[], isIntersecting: boolean) =>
        notify(targets.map((target) => ({ target, isIntersecting })))
    try {
        visibility(images, true)
        expect(images.filter((image) => image.src)).toHaveLength(4)
        visibility([images[4]], false)
        images[0].dispatchEvent(new Event("load"))
        expect(images[4].src).toBeUndefined()
        expect(images[5].src).toBe("painting-5")
        images[1].dispatchEvent(new Event("error"))
        expect(images[6].src).toBe("painting-6")
        cleanup[2]()
        expect(images[7].src).toBe("painting-7")
    } finally {
        cleanup.forEach((remove) => remove())
        vi.unstubAllGlobals()
    }
})
