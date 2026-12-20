// Optional stdio transport for desktop clients. Only read files the artist
// deliberately places in a dedicated folder. Keep the key out of tool arguments.
import { createInterface } from "node:readline"
import { constants } from "node:fs"
import { open, readdir } from "node:fs/promises"
import { join, isAbsolute } from "node:path"

const urls = {
    local: "http://127.0.0.1:9000",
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
    const file = await open(join(ART_FOLDER, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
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

async function handle(request) {
    const name = request.method === "tools/call" && request.params.name
    if (name === listTool.name) {
        const files = (await readdir(ART_FOLDER, { withFileTypes: true }))
            .filter((item) => item.isFile() && photoName(item.name))
            .map((item) => item.name)
        return { jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: JSON.stringify(files) }] } }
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
    if (request.method === "tools/list" && message.result?.tools) {
        message.result.tools.push(listTool)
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
