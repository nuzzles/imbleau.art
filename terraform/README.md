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
```
