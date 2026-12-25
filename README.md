# imbleau.art

[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/nuzzles/imbleau.art/ci.yml?logo=github&label=CI)](https://github.com/nuzzles/imbleau.art/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0%2FMIT-blue.svg)](#license)

[https://imbleau.art](https://imbleau.art) is an online gallery that I maintain for my mother, Roselynn Imbleau.

[Browse her gallery](https://imbleau.art) or [see today’s painting](https://imbleau.art/today).

See [editing the artist pages](docs/artist-pages.md) for the Bio and CV publishing workflow.

## Development

To update the artist name or tagline shown in the site navigation, see [editing the site header](docs/site-header.md).

The [website](apps/website) uses React, TypeScript, and Vite. A [Rust API](apps/api/README.md)
built with Axum runs on AWS Lambda and serves both the website and the gallery’s MCP tools.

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

## License

| Content                    | License             |
| -------------------------- | ------------------- |
| Source code                | Apache 2.0 OR MIT   |
| Paintings and gallery work | All rights reserved |
| Artist about material      | CC BY 4.0           |

### Source code

Licensed under either of

- Apache License, Version 2.0
  ([LICENSE-APACHE](LICENSE-APACHE) or <http://www.apache.org/licenses/LICENSE-2.0>)
- MIT license
  ([LICENSE-MIT](LICENSE-MIT) or <http://opensource.org/licenses/MIT>)

at your option

### Paintings and Gallery work

All paintings and gallery work © Roselynn Imbleau. All rights reserved.

You’re welcome to share links to the gallery. When citing a painting, please credit
Roselynn Imbleau, include the title, and link to the painting’s page on [imbleau.art](https://imbleau.art).

### Artist biography and photo

The biography and portrait on the [About page](https://imbleau.art/about) are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). You may share and adapt them,
including for commercial use. Credit Roselynn Imbleau, link to the About page and the
license, and indicate any changes you made.

## Contribution

For contribution guidelines, see [CONTRIBUTING.md](CONTRIBUTING.md).

Unless you explicitly state otherwise, any contribution intentionally submitted
for inclusion in the work by you, as defined in the Apache-2.0 license, shall be
dual licensed as above, without any additional terms or conditions.
