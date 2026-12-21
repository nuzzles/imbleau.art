# imbleau.art

This pnpm workspace has one React, TypeScript, and Vite app in `apps/website`.
Keep site code there and run commands from the repository root.

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for branch, PR, validation, and screenshot conventions.
- Use `pnpm dev` for local development and `pnpm check` before review.
- Verify visual changes from 320×480 upward. Preserve keyboard access and respect reduced motion.
- Never commit secrets, local environment values, dependencies, or generated build output.

The Rust Lambda, HTTP routes, MCP tools and optional desktop helper live in
[apps/api](apps/api/README.md). Run the API checks there for backend changes.
Use a disposable local database and test key. Never contact real mailboxes in tests.

Use snake_case for Rust crates, binaries, features and Lambda functions. Use kebab-case for TypeScript packages.

Use the generated Hey API SDK for website requests. After changing the Utoipa
contract, run `pnpm generate` and commit the changes under
`apps/website/src/generated/api/`. Never hand-edit the generated client.
Run `pnpm generate:check` to verify it matches the backend.

Read [database guidance](docs/database-migrations.md) before changing queries or schema.
Keep SQL in `crates/art_db/sql/`, use checked SQLx file macros and commit generated
`.sqlx/` metadata with the changes. Never edit applied migrations. Rehearse schema
changes on the dedicated test DSQL cluster before merging.
