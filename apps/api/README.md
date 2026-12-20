# Gallery API

The Axum Lambda serves the HTTP API and a stateless Streamable HTTP MCP server.
Both use the same artist key and painting operations. The website still shows
`todo`. Publishing sets catalog visibility for the future website. All catalog
reads and photo previews currently require the artist key.

## Explore the API

Open [dev Swagger UI](https://api-dev.imbleau.art/swagger-ui/) or the
[local docs](http://127.0.0.1:9000/swagger-ui/). Browser visits to `/` redirect to
Swagger. Other clients can continue to check health at `/` or `/health`.
The UI and [OpenAPI schema](https://api-dev.imbleau.art/openapi.json) are public.
Choose **Authorize** and enter the raw artist key for the current environment.
Swagger can make real changes. Keep generated curl commands and screenshots private
when signed in. Close the tab to clear authorization.

The `art_api` crate defaults to `local`. It loads optional settings from
`apps/api/.env` without overriding exported variables. Set `HOST` and `PORT` to
override `127.0.0.1:9000`. Set `HTTPS=true`, `TLS_CERT_PATH` and `TLS_KEY_PATH`
to serve local HTTPS. The desktop helper uses the default HTTP address for local tests.

The `aws_lambda` build uses Lambda HTTP with API Gateway HTTP API v2.
CloudWatch receives structured JSON with the invocation ID, method, matched route,
status and response time. Local logs use a process-local request counter. Keep
headers, query strings, path values, request bodies and credentials out of logs.

## Connect a client

| Environment | MCP server                      |
| ----------- | ------------------------------- |
| Dev         | https://api-dev.imbleau.art/mcp |
| Staging     | https://api-stg.imbleau.art/mcp |
| Production  | https://api.imbleau.art/mcp     |

Use a client with private custom HTTP headers and set `X-API-Key` there.
Keep the key out of prompts, tool arguments, source control and public website builds.
The built-in ChatGPT connector needs OAuth, which is deferred.

For photo uploads by filename, copy [desktop.mjs](desktop.mjs) to the artist's computer
with Node 24 installed. Configure a local stdio MCP server with command `node` and
the absolute script path as its only argument. Set these in the client's private
environment settings.

- `SERVICE_API_KEY` holds the environment's gallery key.
- `ART_ENV` selects `dev`, `stg` or `prod`. Use `local` only for a local test key.
- `ART_FOLDER` points to an absolute path containing only photos approved for upload.
  The agent can list and upload files directly in this folder. Keep tool approvals on.

Try “Use the new photo in my gallery folder to start a draft. Ask me for the title,
size, medium and price. Show me the draft before publishing.” The adapter encodes the
photo locally. Direct HTTP MCP clients must supply the file as base64 themselves.

## HTTP and MCP

| HTTP                                 | MCP tool        | Behavior                                                   |
| ------------------------------------ | --------------- | ---------------------------------------------------------- |
| GET / or /health                     |                 | Public liveness                                            |
| POST /forgot                         |                 | Public setup request with an `email` JSON field            |
| GET /whoami                          |                 | Test the key without returning it                          |
| GET /paintings                       | list_paintings  | Page of up to 50. Pass the last ID as `after`              |
| GET /paintings/{id}                  | get_painting    | Read details and revision                                  |
| POST /paintings                      | create_painting | Create a draft from details                                |
| PATCH /paintings                     | edit_painting   | Update details, price or visibility by ID and revision     |
| PUT /paintings/{id}/photo/{revision} | attach_photo    | Raw JPEG, PNG or WebP up to 4 MiB. MCP uses `image_base64` |
| GET /paintings/{id}/photo            | view_photo      | Re-encoded JPEG preview without original metadata          |

Create with `{"title":"Morning","availability":"available"}`. Details also accept
`medium`, `dimensions`, `collection`, `description`, `alt_text`, `price_usd_cents` and
`gallery_name`. Availability is `available`, `on_request`, `reserved`, `sold`, `gallery`
or `private`. Upload a photo while the painting is a draft. Originals stay private.

Send `id` and the latest `revision` with each change. A stale update returns 409.
For a price change send only those fields and `price_usd_cents`. A `details` object
replaces all details. Set `visibility` to `draft`, `published` or `archived`.
Published work needs a photo and non-private availability. Available work also
requires a positive price for publication. Ask the artist before publishing or changing a price.

## Local validation

Use a **disposable** PostgreSQL database and an unrelated local key. The integration
test creates records and uses loopback port 9000. Local mode never sends mail.
Install [SQLx CLI 0.9.0](../../crates/art_db/README.md) and create the empty
`art_test` database first. Run these commands from the repository root.

```sh
export DATABASE_URL=postgresql://localhost/art_test
scripts/migrate-postgres.sh
SQLX_OFFLINE=false cargo sqlx prepare --check --workspace -- --all-targets --locked
cargo fmt --all --check
for feature in local aws_lambda; do
  cargo clippy --workspace --locked --all-targets --no-default-features --features "$feature" -- -D warnings
  cargo build --workspace --locked --no-default-features --features "$feature"
  cargo test --workspace --locked --no-default-features --features "$feature"
done
cargo test --locked -p art_db -- --ignored
cargo build --locked -p art_api
node --test scripts/api-integration.test.mjs
SERVICE_API_KEY="$(openssl rand -hex 24)" cargo run --locked -p art_api
```

See [deployments](../../terraform/README.md) for email delivery, access and key rotation.
