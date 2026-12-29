# Gallery API

The Axum Lambda serves the HTTP API and a stateless Streamable HTTP MCP server.
Both use the same artist key and painting operations. The public website shows only
published paintings with a display image and non-private availability. Each private
admin site shows drafts, including works without photos. Deleted works have their
own filter. Originals stay private.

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

## Daily painting and sharing

Open a public painting at `/painting/{id}` on the gallery site. The Share button
opens the system share sheet where supported and otherwise copies the link.

Visit `/today` for the daily painting. The public API serves `GET /today.jpg` as
a JPEG and `GET /today.json` as metadata. Embed the website JPEG URL to use
CloudFront caching. The website JSON route redirects to the API. Both allow
cross-origin reads without cookies or an API key.

Choose **Embed** beside Share to copy links. For smaller JPEGs, use
`/today.jpg?size=360`, `?size=720` or `?size=1200`. The size caps the longer
edge in pixels, preserves aspect ratio and never enlarges a smaller painting.
Omit it for the full display copy (up to 1920 px). Dated JPEGs also support
the same options, for example `/today.jpg?year=2026&month=11&day=20&size=720`.
Unsupported sizes return HTTP 400. The JSON endpoint keeps its full image URL.

Append `?year=2026&month=11&day=20` to any of the three routes for a fixed
date. Without a date, the day changes at midnight UTC. The first request for
each date picks a random public painting and stores its ID. This includes
previously unvisited dates back to 1970. Partial, invalid and future dates
return HTTP 400 from the API. Each environment keeps its own selections.

The JSON includes the date, artist, title, description, dimensions, medium,
availability, price in US cents if supplied, painting URL, dated page permalink
and dated image and JSON URLs. These links follow edits to the selected work.
If the artist withdraws it, both API routes return 404 for that date. An empty
gallery also returns 404 and leaves the date unassigned.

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

On a Mac, try “I want to publish this JPEG on my desktop.” The assistant can
create a draft, call `choose_photo` to open the system file picker, and use
`open_draft_gallery` with the painting ID. Select the JPEG and check the preview.
Tell the assistant the title, availability and any price, then confirm publication.
For other platforms, create a Gallery folder on the desktop and set `ART_FOLDER`
to its absolute path. The helper can only list files in that folder.

Try “Use the new photo in my gallery folder to start a draft. Ask me for the title,
size, medium and price. Show me the draft before publishing.” The adapter encodes the
photo locally. Direct HTTP MCP clients must supply the file as base64 themselves.

## Gallery admin

| Environment | Gallery admin                 |
| ----------- | ----------------------------- |
| Dev         | https://admin-dev.imbleau.art |
| Staging     | https://admin-stg.imbleau.art |
| Production  | https://admin.imbleau.art     |

Open the gallery, enter your `imbleau.art` address
and choose **Email me a sign-in link**. Open the email on the device you want
to use, open the link, and choose **Sign in to gallery**. If it doesn’t arrive, choose **Request another link**. Admin sign-in emails
share a 30-second sending limit across mailboxes. Each link works once and expires
in 15 minutes. Keep it private. Anyone
with the unused link can edit paintings and the About page. The sign-in email contains
no API key. Both email and MCP links issue the same editing session. Older read-only
sessions and unused links are invalid after the switch to admin hosts.

Alternatively configure the desktop helper with the matching environment’s key
and ask “Open my draft gallery.” The helper calls the API-key-protected
`open_draft_gallery` tool and opens the browser on this computer. An optional
`id` opens one painting. Direct HTTP MCP clients get a private link valid for
two minutes. This workflow does not send email.

The browser removes the email query code or MCP fragment from the address bar on arrival.
Opening, previewing or copying the original link does not claim it. Only choosing
**Sign in to gallery** exchanges it with `POST /draft/session`. If you close or refresh
the confirmation screen, reopen the original link. An eight-hour Secure, HttpOnly, SameSite=Strict
cookie authorizes the admin routes. The API verifies the admin origin and session
for every protected request. DSQL stores digests and expiration times. Sign out to
revoke the session. The browser session cannot call MCP or read the gallery key.
The private `/mcp` page explains Codex Desktop setup and offers to send the key by
email to an eligible mailbox. Both this page and `/forgot` send the key and a link
to the same environment’s private guide.

Choose **Add painting** to save a new private draft with a title, the date
painted and an optional photo. The gallery lists paintings newest first by
creation year. For the original Artavita import, the gallery displays 18 works
under 2026, three under 2025 and three under 2023. These groups are provisional.
The API leaves missing dates blank. Entering a date overrides the display year.

Open a painting and choose **Edit painting** to update the details, price in
US dollars, availability or visibility. Confirm changes to the public gallery.
To replace a photo, save the painting as a draft first. Upload a photo, save the
draft, review it and then change visibility to Published. This temporarily removes
a previously published work from the public gallery.

### Phone photos

Choose **Upload photo** in the painting or profile editor and save the draft.
Review the saved photo before publishing. A browser that cannot preview HEIC
locally can still upload it. Leave the page open while the photo uploads.
The editor retries interrupted parts and brings errors into view.

The admin site accepts still photos up to 64 MiB and 64 megapixels, with
a maximum edge of 20,000 pixels and decoder memory limits. It recognizes
JPEG, HEIC/HEIF, AVIF, PNG, WebP, GIF, BMP and TIFF by content. Animated
images use a still frame. Unreadable or unsupported files leave the draft
unchanged. The artist key upload and inline base64 clients retain their
4 MiB request limit.

The browser sends up to 16 binary parts of 4 MiB (last part may be shorter)
to authenticated `POST /draft/uploads/{id}/{part}` with a fresh UUID and
zero-based part numbers. Pass `upload` containing `id` and `parts` on the
draft save instead of `image_base64`. The server stores the exact uploaded
bytes privately and creates display copies without camera metadata.
Only temporary parts under `incoming/` expire. No upload changes visibility.

### Painting status and profile

Choose a painting to mark it sold or undo a sale. Sold works keep their publication
state. Deleting archives a painting and removes it from the public site. Restoring
always returns it to Drafts. On About, save and preview the portrait, headline and
summary together. Publish or discard the draft after review. Concurrent changes
return 409. Refresh before editing again.

For local preview use `pnpm dev` at `http://localhost:5173` and the default
API port 9000. With `ART_ENV=local`, the tool returns a local link. If using a
different API port, set `PORT` for the API, `ART_LOCAL_PORT` for the helper
and `VITE_LOCAL_API` for Vite (for example, `http://localhost:19071`).

## HTTP and MCP

| HTTP                                 | MCP tool        | Behavior                                                   |
| ------------------------------------ | --------------- | ---------------------------------------------------------- |
| GET / or /health                     |                 | Public liveness                                            |
| POST /draft/sign-in                  |                 | Request an admin link from the matching host               |
| GET /draft                           |                 | All works with revisions, including deleted works          |
| POST /draft/paintings                |                 | Create a dated draft with an optional photo                |
| POST /draft/painting                 |                 | Edit details, visibility and a draft photo by revision     |
| POST /draft/status                   | change_status   | Sell, undo a sale, delete or restore                       |
| GET /draft/profile                   | get_profile     | Current preview and revision                               |
| POST /draft/profile                  | edit_profile    | Save a private biography draft                             |
| POST /draft/profile/decision         | decide_profile  | Publish or discard a draft                                 |
| GET, POST /draft/setup               |                 | Read instructions or request setup email                   |
| POST /forgot                         |                 | Public setup request with an `email` JSON field            |
| GET /whoami                          |                 | Test the key without returning it                          |
| GET /paintings                       | list_paintings  | Page of up to 50. Pass the last ID as `after`              |
| GET /paintings/{id}                  | get_painting    | Read details and revision                                  |
| POST /paintings                      | create_painting | Create a draft from details                                |
| PATCH /paintings                     | edit_painting   | Update details, price or visibility by ID and revision     |
| PUT /paintings/{id}/photo/{revision} | attach_photo    | Raw JPEG, PNG or WebP up to 4 MiB. MCP uses `image_base64` |
| GET /paintings/{id}/photo            | view_photo      | Re-encoded JPEG preview without original metadata          |

Public visitors can read the published biography at `GET /gallery/profile`.
When `has_portrait` is true, use `GET /gallery/profile/portrait`. Otherwise the
website displays the default portrait. The admin preview uses `GET /draft/profile/portrait`.

Public visitors can page through `GET /gallery`, read one published work at
`GET /gallery/{id}`, load a painting from
`GET /gallery/{id}/preview` (JPEG by default) and send `name`, `email`, `message` and an optional
published `painting_id` to `POST /gallery/inquiries`. SES uses the visitor’s
validated address as Reply-To. General and painting inquiries go only to the
[contact alias](../../terraform/README.md#artist-mail). Each deployment reserves at most 25 inquiry sends per UTC day, shared across
general and painting inquiries. A full quota returns HTTP 429. Failed sends
count toward the limit. Local mode validates requests without sending mail.

For painting previews and profile portraits, request `?size=360`, `720`,
`1200` or `1920` for WebP at that maximum long edge. Missing WebPs fall
back to JPEG during rollout. Existing JPEG embeds keep their URLs.

The public detail and image routes return 404 for missing, draft, private or
archived works. Only authenticated clients see revisions and only artist key holders see photo IDs.
Regenerate the [website bindings](../../CONTRIBUTING.md#website-api-bindings)
when changing the API contract.

Create with `{"title":"Morning","painted_on":"2024-05-12","availability":"available"}`.
Ask the artist for the date painted (`YYYY-MM-DD`). Omitted or null dates on
edits preserve the existing date. Details also accept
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
test creates records and uses loopback port 19072. Local mode never sends mail.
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
cargo test --locked -p art_db -p art_api -- --ignored
cargo build --locked -p art_api
node --test scripts/api-integration.test.mjs scripts/public-image.test.mjs
SERVICE_API_KEY="$(openssl rand -hex 24)" cargo run --locked -p art_api
```

See [deployments](../../terraform/README.md) for email delivery, access and key rotation.
