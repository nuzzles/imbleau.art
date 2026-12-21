// Desktop MCP transport. Limit uploads to the configured folder or the artist’s
// explicit selection from the macOS picker. Keep the key out of tool arguments.
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createInterface } from "node:readline"
import { constants } from "node:fs"
import { open, readdir } from "node:fs/promises"
import { basename, join, isAbsolute } from "node:path"

const urls = {
    local: "http://127.0.0.1:" + Number(process.env.ART_LOCAL_PORT || 9000),
    dev: "https://api-dev.imbleau.art",
    stg: "https://api-stg.imbleau.art",
    prod: "https://api.imbleau.art",
}
const { ART_ENV, ART_FOLDER, SERVICE_API_KEY } = process.env
if (!Object.hasOwn(urls, ART_ENV) || !isAbsolute(ART_FOLDER ?? "") || !SERVICE_API_KEY) {
    throw Error("Configure ART_ENV, ART_FOLDER and SERVICE_API_KEY in private client settings.")
}

function photoName(name) {
    return typeof name === "string" && /^[^.\\/:][^\\/:\x00-\x1f]*\.(jpe?g|png|webp)$/iu.test(name)
}

async function encode(name) {
    if (!photoName(name)) throw Error()
    return readPhoto(join(ART_FOLDER, name))
}

async function readPhoto(path) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error()
        return (await file.readFile()).toString("base64")
    } finally {
        await file.close()
    }
}

const listTool = {
    name: "list_local_photos",
    description: "List photos in the artist's dedicated upload folder. Ask which file to use if ambiguous.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
}

// The artist selects a single file in the native macOS picker. No agent-supplied path.
const chooseTool = {
    name: "choose_photo",
    description:
        "Ask the artist to pick one JPEG, PNG or WebP on this Mac and attach it to a draft. Use for a desktop photo outside the gallery folder. Up to 4 MiB.",
    inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, revision: { type: "integer" } },
        required: ["id", "revision"],
        additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
}

async function runDesktop(command, args, timeout) {
    const env = { ...process.env }
    delete env.SERVICE_API_KEY
    return promisify(execFile)(command, args, { timeout, env })
}

async function choosePhoto() {
    const { stdout } = await runDesktop(
        "/usr/bin/osascript",
        [
            "-e",
            'POSIX path of (choose file with prompt "Choose a painting photo to upload to your gallery draft" of type {"jpg", "jpeg", "png", "webp"} default location (path to desktop folder))',
        ],
        120000
    )
    const path = stdout.replace(/\n$/, "")
    if (!isAbsolute(path) || !photoName(basename(path))) throw Error()
    return readPhoto(path)
}

// Keep the one-time URL out of the conversation on the artist's computer.
async function openGallery(link) {
    const origin = urls[ART_ENV].replace("https://api", "https://admin")
    if (
        typeof link !== "string" ||
        !link.startsWith(origin + "/") ||
        !/^#access=[0-9a-f]{32}(&painting=[0-9a-f-]{36})?$/.test(link.slice(origin.length + 1))
    )
        throw Error()
    const [command, ...args] =
        process.platform === "darwin"
            ? ["/usr/bin/open"]
            : process.platform === "win32"
              ? ["rundll32.exe", "url.dll,FileProtocolHandler"]
              : ["xdg-open"]
    await runDesktop(command, [...args, link], 10000)
}

async function handle(request) {
    const name = request.method === "tools/call" && request.params.name
    if (name === listTool.name) {
        const files = (await readdir(ART_FOLDER, { withFileTypes: true }))
            .filter((item) => item.isFile() && photoName(item.name))
            .map((item) => item.name)
        return { jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: JSON.stringify(files) }] } }
    }
    if (name === chooseTool.name && process.platform === "darwin") {
        const { id, revision } = request.params.arguments
        request.params.name = "attach_photo"
        request.params.arguments = { id, revision, image_base64: await choosePhoto() }
    }
    if (name === "edit_profile" && request.params.arguments.filename) {
        const { filename, ...fields } = request.params.arguments
        request.params.arguments = { ...fields, image_base64: await encode(filename) }
    }
    if (name === "attach_photo") {
        const { id, revision, filename } = request.params.arguments
        request.params.arguments = { id, revision, image_base64: await encode(filename) }
    }
    const response = await fetch(urls[ART_ENV] + "/mcp", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(35000),
        headers: {
            "X-API-Key": SERVICE_API_KEY,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(request),
    })
    if (!response.ok) throw Error()
    if (request.id === undefined) return
    const message = await response.json()
    if (name === "open_draft_gallery" && ART_ENV !== "local" && !message.error && !message.result?.isError) {
        await openGallery(message.result.structuredContent.result)
        return {
            jsonrpc: "2.0",
            id: request.id,
            result: { content: [{ type: "text", text: "Opened the gallery admin in your browser." }] },
        }
    }
    if (request.method === "tools/list" && message.result?.tools) {
        message.result.tools.push(listTool)
        if (process.platform === "darwin") message.result.tools.push(chooseTool)
        const preview = message.result.tools.find((item) => item.name === "open_draft_gallery")
        if (preview && ART_ENV !== "local")
            preview.description =
                "Open the gallery admin in the artist’s browser. Pass a painting ID to preview that work. No email or key entry needed."
        const profile = message.result.tools.find((item) => item.name === "edit_profile")
        if (profile) {
            delete profile.inputSchema.properties.image_base64
            profile.inputSchema.properties.filename = {
                type: "string",
                description: "Portrait from list_local_photos, up to 4 MiB.",
            }
        }
        const tool = message.result.tools.find((item) => item.name === "attach_photo")
        if (tool) {
            tool.description = "Upload the artist's chosen photo from list_local_photos to a draft. Maximum 4 MiB."
            const schema = tool.inputSchema
            delete schema.properties.image_base64
            schema.properties.filename = { type: "string" }
            schema.required = ["id", "revision", "filename"]
        }
    }
    return message
}

for await (const line of createInterface({ input: process.stdin })) {
    let request
    try {
        request = JSON.parse(line)
        const response = await handle(request)
        if (response) console.log(JSON.stringify(response))
    } catch {
        if (request?.id !== undefined) {
            console.log(
                JSON.stringify({
                    jsonrpc: "2.0",
                    id: request.id,
                    error: {
                        code: -32603,
                        message: "Check gallery connection, private key settings and the selected photo.",
                    },
                })
            )
        }
    }
}
