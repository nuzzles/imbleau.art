mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
}

mock_provider "cloudflare" {}

run "dev" {
  command = plan
  variables { environment = "dev" }

  assert {
    condition = (
      output.website_url == "https://dev.imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-dev" &&
      cloudflare_dns_record.site.proxied &&
      !cloudflare_dns_record.certificate_validation.proxied
    )
    error_message = "Development needs its own bucket, proxied hostname and DNS-only certificate validation."
  }
}

run "stg" {
  command = plan
  variables { environment = "stg" }

  assert {
    condition = (
      output.website_url == "https://stg.imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-stg" &&
      cloudflare_dns_record.site.proxied
    )
    error_message = "Staging needs a separate bucket and proxied hostname."
  }
}

run "prod" {
  command = plan
  variables { environment = "prod" }

  assert {
    condition = (
      output.website_url == "https://imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-prod" &&
      !cloudflare_dns_record.site.proxied &&
      aws_acm_certificate.site.domain_name == "imbleau.art" &&
      contains(aws_cloudfront_distribution.site.aliases, "imbleau.art")
    )
    error_message = "Production must serve the apex directly through CloudFront."
  }
}

variables { lambda_zip_path = "main.tf" }
