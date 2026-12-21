# Contributing to imbleau.art

## Scope and branches

Start from the latest `main`. Use a short, lowercase kebab-case branch name such as
`simbleau/update-page-title`. Open a pull request against `main`. Only commit directly to
`main` when the owner explicitly requests it.

Keep each PR focused on one outcome. Explain any supporting changes and put unrelated cleanup
or dependency upgrades in a separate PR. No ticket ID or placeholder is required.

## Pull request titles and commits

Use [Conventional Commits](https://www.conventionalcommits.org/) for PR titles and commits.
Write `type: description` or `type(scope): description`. Start the description with a
lowercase verb, omit the trailing period, and keep the full title within 100 characters.

Allowed types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
`ci`, `chore`, and `revert`. A scope can identify the affected area.

```text
feat(website): add the gallery
fix: correct the page title
ci: lint pull request titles
```

[Title lint](.github/workflows/pr-title-lint.yml) runs when a PR targeting `main` is opened,
edited, updated, or reopened. GitHub uses the PR title as the default squash commit title.
Keep that title when merging.

## Implementation and review

- Follow existing patterns, keep dependencies minimal, and update docs when commands or behavior change.
- Test observable behavior and regressions. Include reproducible manual checks for anything you cannot automate.
- Keep secrets, local environment files, dependencies, and build output out of Git.
- Run focused checks during development. Before requesting review, run `pnpm install --frozen-lockfile`
  and `pnpm check` from the root. CI checks formatting, linting, tests, types, and the production build.
- Explain the outcome and important decisions in the PR. List exact checks, manual scenarios, and known limitations.
- For visual changes, check the rendered page at 320×480, 390×844, 768×1024, and 1440×900.
  Verify layout, overflow, and keyboard access. Embed current mobile (including 320px) and desktop screenshots
  that reviewers can access. Include before and after views for visual fixes and a short recording for motion changes.
- Resolve feedback, rerun affected checks, and confirm CI and title lint pass on the latest revision before squash merging.

## Website API bindings

The website uses the checked-in [Hey API client](apps/website/src/generated/api).
Run `pnpm generate` after editing API operations, request bodies or response types.
The [generator](apps/website/openapi-ts.config.ts) runs the Rust `openapi_gen`
binary against Swagger's Utoipa document. It needs no running API, database,
AWS credentials or gallery key. Keep operation IDs unique across modules.

Stage the generated sources alongside your Rust changes and run `pnpm generate:check`.
The local-feature Rust build in CI regenerates the client and fails on changed,
deleted or new files. Website-only development and deployments use the committed
client so they can build with Node alone.

## Infrastructure and API checks

For infrastructure changes, run the [Terraform checks](terraform/README.md#validate-locally).
Review changes to state keys, DNS, and bucket names before merging. A successful CI run
on the latest push to `main` triggers a [dev deployment](terraform/README.md#release-a-change).

For API work, also run the [Rust and integration checks](apps/api/README.md#local-validation).
For database changes, follow [the migration guide](docs/database-migrations.md).
Rehearse on test DSQL, refresh SQLx metadata and include results and recovery
steps in the PR. Explain any omitted down migration.

Full CI runs when a PR is ready for review and on pushes to `main`. Drafts
still run PR title lint. Keep [the CI toggle](.github/ci-enabled) enabled.
PRs use the base revision's setting. Check both Rust feature sets and the
ARM64 package before merging.
