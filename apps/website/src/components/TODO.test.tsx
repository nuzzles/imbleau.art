import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"
import { TODO } from "./TODO"

test("the page contains only the placeholder", () => {
    expect(renderToStaticMarkup(<TODO />)).toBe("<main>todo</main>")
})
