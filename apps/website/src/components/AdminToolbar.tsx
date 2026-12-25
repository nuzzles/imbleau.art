import { useRef, useState, type ReactNode } from "react"
import { LockKeyhole, Menu, X } from "lucide-react"

export function AdminToolbar({ children }: { children: ReactNode }) {
    const [open, setOpen] = useState(false)
    const toggle = useRef<HTMLButtonElement>(null)
    return (
        <aside
            aria-label="Gallery admin"
            onKeyDown={(event) => {
                if (event.key !== "Escape" || !open || (event.target as HTMLElement).closest("dialog")) return
                setOpen(false)
                toggle.current?.focus()
            }}
        >
            <span>
                <LockKeyhole size={15} aria-hidden="true" /> Gallery admin
            </span>
            <button
                ref={toggle}
                className="admin-toggle"
                aria-label={open ? "Close admin menu" : "Open admin menu"}
                aria-expanded={open}
                aria-controls="admin-tools"
                onClick={() => setOpen(!open)}
            >
                {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
                {open ? "Close" : "Menu"}
            </button>
            <div id="admin-tools" className="admin-tools">
                {children}
            </div>
        </aside>
    )
}
