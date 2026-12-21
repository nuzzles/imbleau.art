import { execFileSync } from "node:child_process"
import { defineConfig } from "@hey-api/openapi-ts"

// Use the same Utoipa document as Swagger, without starting the API or connecting to AWS.
const spec = execFileSync("cargo", ["run", "--locked", "--quiet", "-p", "art_api", "--bin", "openapi_gen"], {
    encoding: "utf8",
})

export default defineConfig({
    input: JSON.parse(spec),
    output: "./src/generated/api",
    plugins: ["@hey-api/typescript", "@hey-api/sdk", "@hey-api/client-fetch"],
})
