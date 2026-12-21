# imbleau.art

[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/nuzzles/imbleau.art/ci.yml?logo=github&label=CI)](https://github.com/nuzzles/imbleau.art/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0%2FMIT-blue.svg)](#contributing-and-license)

[imbleau.art](https://imbleau.art) is RoseLynn Imbleau’s online gallery. Browse her paintings or
[see today’s painting](https://imbleau.art/today).

The [website](apps/website) uses React, TypeScript, and Vite. A [Rust API](apps/api/README.md)
built with Axum runs on AWS Lambda and serves both the website and the gallery’s MCP tools.

## Development

Use the Node.js version in [.nvmrc](.nvmrc) and the pnpm version in [package.json](package.json).
Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite. To load paintings locally, follow the
[API setup instructions](apps/api/README.md#local-validation) in a second terminal.
The website connects to `http://localhost:9000` by default.

```sh
pnpm check    # Check formatting, lint, run tests, type-check, and build the website
pnpm preview  # Serve the production build locally
```

See the [database migration guide](docs/database-migrations.md) for schema changes and
the [deployment guide](terraform/README.md) for infrastructure and releases.

## Contributing and license

See the [contribution guide](CONTRIBUTING.md) for branch, PR, and validation conventions.
Use the source code under either [Apache 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted
for inclusion in the work by you, as defined in the Apache-2.0 license, shall be
dual licensed as above, without any additional terms or conditions.

The artwork, photographs, and gallery content remain the property of their respective
rights holders and are excluded from these software licenses.
