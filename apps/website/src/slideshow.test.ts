import { afterEach, expect, test, vi } from "vitest"
import { startSlideshow } from "./slideshow"

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

test("rotates only while visible and cancels pending advances on pause", () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    const page = Object.assign(new EventTarget(), { hidden: false })
    vi.stubGlobal("document", page)
    let notify: (entries: { isIntersecting: boolean }[]) => void
    class Observer {
        constructor(callback: typeof notify) {
            notify = callback
        }
        observe() {}
        disconnect() {}
        takeRecords() {
            return []
        }
    }
    vi.stubGlobal("IntersectionObserver", Observer)
    const advance = vi.fn()
    const stop = startSlideshow({} as HTMLElement, advance)
    const visible = (isIntersecting: boolean) => notify([{ isIntersecting }])
    visible(true)
    vi.advanceTimersByTime(16000)
    expect(advance).toHaveBeenCalledTimes(2)
    visible(false)
    vi.advanceTimersByTime(16000)
    page.hidden = true
    visible(true)
    vi.advanceTimersByTime(16000)
    expect(advance).toHaveBeenCalledTimes(2)
    page.hidden = false
    page.dispatchEvent(new Event("visibilitychange"))
    vi.advanceTimersByTime(7999)
    expect(advance).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1)
    expect(advance).toHaveBeenCalledTimes(3)
    stop()
    page.dispatchEvent(new Event("visibilitychange"))
    vi.advanceTimersByTime(16000)
    expect(advance).toHaveBeenCalledTimes(3)
})
