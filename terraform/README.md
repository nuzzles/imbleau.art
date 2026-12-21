# Website deployments

Each environment has a private, versioned S3 bucket, a CloudFront distribution
with origin access control, and an ACM certificate in `us-east-1`. Cloudflare
provides DNS. It proxies dev and staging, so they can use Cloudflare Access.
Configure Access separately if they need to be private. Production points
directly to CloudFront. Certificate validation records are always DNS-only.

Terraform uses encrypted state and S3 lockfiles in the existing
`imbleau-terraform-state` bucket in `us-east-1`. The bucket itself is managed
separately. Always pair the same environment in `backend-configs` and `environments`.

| Target | URL                     | State key          |
| ------ | ----------------------- | ------------------ |
| dev    | https://dev.imbleau.art | `art-tfstate-dev`  |
| stg    | https://stg.imbleau.art | `art-tfstate-stg`  |
| prod   | https://imbleau.art     | `art-tfstate-prod` |

The independent [test stack](test-infra/) uses `art-tfstate-test` in the same
bucket. It provisions a disposable DSQL cluster and migration role for the
[manual rehearsal workflow](../docs/database-migrations.md#test-database-development-workflow).
Only the test stack supports reset.

## Release a change

1. Merge the PR. After CI succeeds on the latest push to `main`, **Deploy Website (dev)**
   deploys that commit. You can rerun the workflow manually on `main`.
2. Verify dev, then run [Promote Website](https://github.com/nuzzles/imbleau.art/actions/workflows/promote.yml)
   on `main` with `stg`.
3. Verify staging. Check that `main` still points to the commit you tested, then run
   **Promote Website** with `prod`. Each dispatch takes the current `main` SHA
   independently. If it changed, test the newer revision in staging first.

The three GitHub environments allow deployments from `main` only. Deployments
serialize per environment. Each run builds the site, applies Terraform, uploads
hashed assets before HTML, invalidates CloudFront, and checks the deployed HTML
and JavaScript against the build through the distribution hostname.

The workflows use the repository secrets `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
and `CLOUDFLARE_API_TOKEN`. AWS needs access to the state and lock objects, site
buckets, CloudFront and ACM. The Cloudflare token needs Zone Read and DNS Edit
for `imbleau.art`. Use Full (strict) TLS for proxied hostnames.

## Validate locally

From the repository root, run the same checks as CI with Terraform 1.15.8.
The plans use mock providers and do not need deployment credentials.

```sh
terraform -chdir=terraform fmt -check -recursive
terraform -chdir=terraform init -backend=false -input=false -lockfile=readonly
terraform -chdir=terraform validate
terraform -chdir=terraform test
terraform -chdir=terraform/test-infra init -backend=false -input=false -lockfile=readonly
terraform -chdir=terraform/test-infra validate
terraform -chdir=terraform/test-infra test
terraform -chdir=terraform/mail init -backend=false -input=false -lockfile=readonly
terraform -chdir=terraform/mail validate
terraform -chdir=terraform/mail test
```

## Gallery service

The same workflow builds the ARM64 Rust Lambda, provisions its regional API Gateway
hostname and certificate, initializes Aurora DSQL and grants the application role
read, insert and update privileges. Each environment has a separate private,
versioned photo bucket, database and Secrets Manager secret.
Promotions ship code and schema only. Artist data stays in its original environment.
DSQL charges for usage and storage. Secrets Manager and stored objects can incur idle costs.

The deployment principal also needs access to Lambda, IAM roles and policies including
PassRole, API Gateway, CloudWatch Logs, DSQL management, SES identity read access, Secrets
Manager and the photo bucket. For manual plans set `TF_VAR_lambda_zip_path` to the
absolute path of the built `bootstrap.zip`. The [deployment workflow](../.github/workflows/deploy.yml)
pins Cargo Lambda and Zig and shows the build command.

Set `TF_VAR_migration_principal_arn` to the trusted deployment IAM principal for
both stacks. Actions uses the caller ARN unless `MIGRATION_PRINCIPAL_ARN` is set.
The principal must be able to assume the migration role, which holds
`dsql:DbConnectAdmin` only for its own cluster. The API uses `dsql:DbConnect`.

The workflow builds website and Lambda artifacts in parallel. Terraform publishes
a numbered candidate. On initial adoption, `TF_VAR_live_initial_version` pins the
previously deployed version for the new `live` alias. A brand-new function starts
on version 1. Later deployments leave alias movement to the workflow. It runs
[SQLx migrations and grants](../docs/database-migrations.md), invokes the candidate
health endpoint directly, then moves `live`. It checks the gateway, authentication,
database and MCP before uploading the website. A failed migration leaves the
existing alias in place. Inspect migration history before retrying.

Terraform generates a random key through an ephemeral password and a write-only
secret version. Only the ARN reaches the Lambda configuration. To revoke access,
increment `artist_key_version` in the relevant environment's tfvars and deploy.
All users of the old key must reconnect. Never print the secret or store it in Git.

`POST /forgot`, admin sign-in and the private setup page accept addresses on
exactly `imbleau.art` or `imbleau.com` plus one optional artist mailbox.
Every recipient, including forwarding aliases and catch-all destinations, can edit the
entire gallery in that environment. Review mail routing before deployment. The
current key and setup instructions are sent as email. The API returns 202 for
well-formed requests regardless of delivery and enforces a 15-minute cooldown per
address and 30 seconds globally. An explicit 4xx rejection from SES releases the
address cooldown. The global limit remains, and ambiguous outcomes such as network
timeouts keep both limits to prevent duplicate sends. Do not use a real address in
automated tests.

To diagnose a missing email, filter the Lambda log group for the `/forgot` route.
Check for a rate limit, an SES submission failure (`ses_code` and `ses_status`
when available), or SES acceptance. Acceptance does not guarantee inbox delivery.
Never log the full SDK error, address or email contents.

The domain owners manage both SES identities and their DKIM records outside
Terraform. Each deployment checks that `imbleau.art` and `imbleau.com` are
verified in `us-east-1`. Direct delivery to an unverified recipient outside these
domains requires SES production access in that region.
The Lambda can send only from its own address on `imbleau.art`, with the local
part `gallery-dev`, `gallery-stg` or `gallery` for production. SES verification
does not configure incoming mail. Set up MX records and a working mailbox or
forwarding alias on the receiving domain before requesting a key.

## Gallery website

Set the repository secret `GALLERY_INQUIRY_TO` to the receiving mailbox. For
manual plans, supply `TF_VAR_gallery_inquiry_to` privately. It becomes a sensitive
Terraform variable and Lambda environment setting and is present in encrypted
state. Keep state, plans and Lambda configuration private. The site never
receives the private address. The SES role restricts recipients to the two
family domains and the optional exact artist address.

Each distribution has a DNS-only admin alias covered by its certificate.
Use `admin-dev.imbleau.art`, `admin-stg.imbleau.art` and `admin.imbleau.art`
for dev, staging and production respectively. Each admin site reads its own
environment’s data. No draft records are packaged in the static site.

Dev and staging block crawlers for the entire distribution. In production,
CloudFront Functions serve a restrictive robots.txt and set the noindex
header for the admin hostname only. Keep query strings out of access logging.
CloudFront excludes the code from the cache key and origin request and sends
a no-referrer policy.

The [admin site](../apps/api/README.md#gallery-admin) accepts an MCP
handoff or a one-time link sent by `POST /draft/sign-in`. This route checks
the admin origin and uses the same domain rules and SES identities as
`/forgot`. A separate 15-minute mailbox cooldown applies to admin links.
Both email routes share a 30-second global limit. The sign-in route returns
400 for invalid addresses, 429 while limited and 202 on SES acceptance.
Both methods issue eight-hour editing sessions. The admin setup guide at `/mcp`
requires a session and uses the same email restrictions for key delivery.
Local development validates addresses without sending mail.

## Artist mail

The [mail stack](mail/) manages one Cloudflare route shared across all environments.
Website deployments never apply this stack. It uses the separate encrypted
`art-tfstate-mail` state. Keep the address, plans, state, Lambda settings and
IAM policy private. Use a separate Cloudflare token with Zone Read, Zone Settings
Edit, Email Routing Rules Edit and account Email Routing Addresses Edit. Check
existing MX, SPF and routing rules before enabling mail.

1. Store the single lowercase Gmail address in the repository secret
   `GALLERY_ARTIST_EMAIL`. Set `TF_VAR_gallery_artist_email` privately to the same
   value for local Terraform commands. Leave the repository variable
   `GALLERY_ARTIST_MAIL_ENABLED` unset until forwarding is ready.
2. **The first apply sends a verification email.** Run it only when the
   recipient is ready. It leaves DNS unchanged.

    ```sh
    terraform -chdir=terraform/mail init -backend-config=../backend-configs/mail.hcl -lockfile=readonly
    terraform -chdir=terraform/mail apply -var=stage=verify
    ```

3. After the artist follows Cloudflare’s link, run
   `terraform -chdir=terraform/mail apply -var=stage=forward`. This enables
   inbound mail, manages MX and SPF records and forwards only the `contact`
   mailbox at the gallery domain. Keep using `forward` for subsequent applies.
   Confirm the rule and destination in Cloudflare. This alias can receive
   editing links and keys under the family domain policy.
4. Set the repository variable `GALLERY_ARTIST_MAIL_ENABLED` to `true` and
   [deploy each environment](#release-a-change). The API allows the artist
   to request sign-in links and keys directly. Inquiries go to the contact
   alias and Bcc the original private recipient. The website receives only
   a boolean and shows **Reveal email** in the public footer.

For a local preview, run `VITE_ARTIST_MAIL_ENABLED=true pnpm dev`. Use a test
mailbox in `GALLERY_ARTIST_EMAIL` for local API checks. The local API never sends email.
To withdraw access, also remove the forwarding rule and rotate issued keys.
Disabling the website switch alone leaves domain-based access and existing
sessions intact.
