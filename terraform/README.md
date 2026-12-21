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
```

## Gallery service

The same workflow builds the ARM64 Rust Lambda, provisions its regional API Gateway
hostname and certificate, initializes Aurora DSQL and grants the application role
read, insert and update privileges. Each environment has a separate private,
versioned photo bucket, database and standard Parameter Store SecureString.
Promotions ship code and schema only. Artist data stays in its original environment.
DSQL and S3 charge for usage and stored bytes. Lambda uses on-demand compute.

The deployment principal also needs access to Lambda, IAM roles and policies including
PassRole, API Gateway, CloudWatch Logs, DSQL management, SES identity read access,
Parameter Store, CloudWatch alarms and log metric filters, and the photo bucket.
For manual plans set `TF_VAR_lambda_zip_path` to the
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

Terraform writes a random key to the environment's standard SecureString
through a write-only value. Only the parameter name reaches Lambda. To revoke access,
increment `artist_key_version` in the relevant environment's tfvars and deploy.
All users of the old key must reconnect. Never print the secret or signed database
URLs or store them in Git.

`POST /forgot`, admin sign-in and the private setup page accept only mailboxes
on exactly `imbleau.art`. The SES policy enforces the same restriction.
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

The domain owner manages the SES identity and DKIM records outside Terraform.
Each deployment checks that `imbleau.art` is verified in `us-east-1`.
The Lambda can send only from its own address on `imbleau.art`, with the local
part `gallery-dev`, `gallery-stg` or `gallery` for production. SES verification
does not configure incoming mail. Set up MX records and a working mailbox or
forwarding alias on the receiving domain before requesting a key.

## Gallery website

All general and painting inquiries go only to the [contact alias](#artist-mail).
The visitor’s email address is used for replies.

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
the admin origin and uses the same domain and SES identity as
`/forgot`. A separate 15-minute mailbox cooldown applies to admin links.
Both email routes share a 30-second global limit. The sign-in route returns
400 for invalid addresses, 429 while limited and 202 on SES acceptance.
Both methods issue eight-hour editing sessions. The admin setup guide at `/mcp`
requires a session and uses the same email restrictions for key delivery.
Local development validates addresses without sending mail.

## Artist mail

Use a forwarding alias on `imbleau.art` for sign-in and key delivery.
Keep the destination address in Cloudflare only.

The public footer reveals the contact alias. Configure forwarding in the
Cloudflare dashboard for `imbleau.art` before directing visitors to it.

1. Open [Email Routing](https://dash.cloudflare.com/?to=/:account/email-service/routing)
   under **Compute → Email Service**. If needed, use **Onboard Domain** and
   [review the DNS changes](https://developers.cloudflare.com/email-service/get-started/route-emails/).
2. Under **Destination Addresses**, enter the recipient’s mailbox when they
   are ready. **Submitting sends a verification email.** Have them confirm the link.
3. Select `imbleau.art`, then **Routing Rules → Create routing rule**. Enter
   `contact` as the email pattern, choose **Send to an email**, select the
   verified destination and save. This alias can also receive admin links and keys.

To withdraw access, remove all forwarding to the recipient.
Rotate issued keys. Existing sessions remain valid until revoked or expired.

## Controlling costs

The account owner enables the Project cost allocation tag and maintains a
$5 monthly AWS Budget for both `imbleau-art` and `imbleau-art-test-infra`.
The existing billing recipient gets actual warnings at 50%, 80% and 100%,
plus a forecast warning at 100%. Billing can lag or omit untagged charges.
These alerts do not stop service. Terraform uses the existing `Billing-Alarms`
SNS topic in us-east-1. Verify its subscription when adopting this project.

Every environment alerts at 500 MB of API data processed in five minutes.
Production also alerts on three Lambda throttles, three API 5xx responses
or a blocked daily inquiry in five minutes. The inquiry limit is 25 attempts
per UTC day per environment, independent of admin mail.

### Image delivery and retention

Upload creates 360, 720 and 1200 px variants from the metadata-free display
JPEG in the private photo bucket. To populate missing sizes for older photos
set `PHOTO_BUCKET` to the environment's photo bucket and run
`cargo run --locked -p art_api --bin backfill_photos` with operator credentials.
This only reads previews and conditionally creates missing files. It never
changes publication status or reads originals.

Only public previews and daily JPEGs use the site distribution's API origin.
The cache excludes cookies and credentials, separates sizes and dates, and
uses the UTC date for rotating embeds. The origin checks publication on
every miss. Withdrawing a painting requests invalidation for all its sizes
and daily JPEGs. Propagation is asynchronous. Shared cache lifetime is capped
at 60 seconds. Admin responses remain private. The direct API still works.

Review the deployment storage summary periodically. The site expires
noncurrent versions after 30 days. Unique hashed assets, old photo IDs,
state versions and Lambda releases can outlive a deploy. Check references
and rollback needs before removing anything. Never expire active works,
archived works or original photos based only on age.

### Cloudflare cache rule for daily images

Cloudflare proxies dev and staging. Its default browser TTL can extend the
daily JPEG's browser cache lifetime to four hours. Keep CloudFront in charge
of caching so browsers revalidate the image and the UTC date can roll over.
Production goes directly to CloudFront.

Manage this rule manually in the Cloudflare dashboard, outside Terraform.

1. Select the `imbleau.art` zone and open **Caching → Cache Rules → Create rule**.
2. Name the rule **Let CloudFront manage daily artwork on dev and staging**.
3. Choose **Custom filter expression → Edit expression** and paste the following
   expression. It matches all sizes and dates, including requests without a query.

    ```text
    (http.host in {"dev.imbleau.art" "stg.imbleau.art"} and http.request.uri.path eq "/today.jpg")
    ```

4. Set **Cache eligibility** to **Bypass cache** and **Browser TTL** to
   **Respect origin TTL**. Deploy the rule.

Run the following twice within a minute. Repeat with `stg.imbleau.art` when
staging has a published painting. An empty gallery can return 404.

```sh
curl -sS -D - -o /dev/null 'https://dev.imbleau.art/today.jpg?size=360'
```

For a JPEG, expect `CF-Cache-Status: DYNAMIC` or `BYPASS` and
`Cache-Control: public, max-age=0, s-maxage=60, must-revalidate, stale-if-error=0`.
The second request can show `X-Cache: Hit from cloudfront` when it reaches
the same CloudFront location.
