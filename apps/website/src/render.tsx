import { createRoot } from "react-dom/client"
import type { ComponentProps } from "react"
import { Portfolio, Notice } from "./components/Portfolio"
import { ConfirmSignIn, SignIn } from "./components/SignIn"
import type { Gallery } from "./gallery"

const root = createRoot(document.getElementById("root")!)
export function show(props: ComponentProps<typeof Portfolio>) {
    root.render(<Portfolio {...props} />)
}

export function confirmAccess(onConfirm: () => Promise<void>) {
    root.render(<ConfirmSignIn onConfirm={onConfirm} />)
}

export function unavailable(site: Gallery, locked: boolean, expired: boolean) {
    root.render(locked ? <SignIn site={site} expired={expired} /> : <Notice state="unavailable" />)
}
