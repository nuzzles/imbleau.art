import { useState } from "react"
import { Copy, ExternalLink } from "lucide-react"
import type { Gallery } from "../gallery"
import type { SetupGuide } from "../generated/api"

function CopyField({ value, label }: { value: string; label: string }) {
    const [state, setState] = useState("Copy")
    return (
        <div className="copy-field">
            <code>{value}</code>
            <button
                aria-label={state + " " + label}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(value)
                        setState("Copied")
                    } catch {
                        setState("Select text to copy")
                    }
                }}
            >
                <Copy size={17} />
                <span aria-live="polite">{state}</span>
            </button>
        </div>
    )
}

function KeyRequest({ site }: { site: Gallery }) {
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState("")
    return (
        <form
            onSubmit={async (e) => {
                e.preventDefault()
                if (busy) return
                setBusy(true)
                try {
                    const status = await site.requestKey(String(new FormData(e.currentTarget).get("email")).trim())
                    setMessage(
                        status === 202
                            ? "Check your email for “Set up your imbleau.art gallery”."
                            : status === 400
                              ? "Use an email address approved for gallery access."
                              : status === 429
                                ? "Check your inbox or try again in 15 minutes."
                                : "Please sign in again and retry."
                    )
                } catch {
                    setMessage("Please try again later.")
                } finally {
                    setBusy(false)
                }
            }}
        >
            <label>
                Gallery email address
                <input required type="email" autoComplete="email" name="email" maxLength={76} />
            </label>
            <button className="solid" disabled={busy}>
                {busy ? "Requesting…" : "Email me my API key"}
            </button>
            <div role="status">{message}</div>
        </form>
    )
}

export function Setup({ site, guide }: { site: Gallery; guide: SetupGuide }) {
    const headings = [
        "Download Codex Desktop",
        "Get your API key",
        "Connect your gallery",
        "Add the private header",
        "Try it out",
    ]
    return (
        <main id="content" className="guide">
            <div>
                <p className="kicker">MCP setup</p>
                <h1>Manage your gallery with Codex</h1>
                <p>Use your own words to find a painting, mark a sale or draft a new biography.</p>
                <p>
                    Start with a free ChatGPT account. Codex Desktop access can vary by rollout and usage limits. Check
                    for MCP servers in Settings before paying for a plan.
                </p>
                <a href="https://developers.openai.com/codex/pricing/">
                    Plans and limits <ExternalLink size={18} />
                </a>
            </div>
            <ol>
                {guide.instructions.map((text, i) => (
                    <li key={i}>
                        <h2>{headings[i]}</h2>
                        <p>
                            {text.split(/(ChatGPT Codex app|X-API-Key)/).map((part, index) => {
                                if (part === "ChatGPT Codex app")
                                    return (
                                        <a key={index} href="https://developers.openai.com/codex/app/">
                                            {part}
                                        </a>
                                    )
                                if (part === "X-API-Key") return <code key={index}>{part}</code>
                                return part
                            })}
                        </p>
                        {i === 1 && <KeyRequest site={site} />}
                        {i === 2 && <CopyField value={guide.endpoint} label="server URL" />}
                        {i === 3 && (
                            <>
                                <CopyField value="X-API-Key" label="header name" />
                                <a href="https://developers.openai.com/codex/mcp/">
                                    OpenAI’s MCP instructions <ExternalLink size={16} />
                                </a>
                            </>
                        )}
                        {i === 4 && (
                            <CopyField
                                value="List all of my paintings. Tell me what we could change on the website with AI tools."
                                label="sample request"
                            />
                        )}
                    </li>
                ))}
            </ol>
        </main>
    )
}
