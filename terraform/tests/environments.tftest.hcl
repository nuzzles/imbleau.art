mock_provider "aws" {
  mock_data "aws_sesv2_email_identity" {
    defaults = { verified_for_sending_status = true }
  }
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
      strcontains(aws_cloudfront_function.mirror_request.code, "/admin.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/about.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/bio.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/cv.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/contact.html") &&
      strcontains(aws_cloudfront_function.public_image.code, "clean.size") &&
      aws_cloudfront_cache_policy.images.max_ttl == 60 &&
      aws_cloudfront_cache_policy.images.min_ttl == 0 &&
      [for b in aws_cloudfront_distribution.site.ordered_cache_behavior : b.path_pattern] == ["/gallery/*/preview", "/today.jpg"] &&
      output.website_url == "https://dev.imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-dev" &&
      local.sender == "gallery-dev@${local.zone_name}" &&
      !cloudflare_dns_record.site.proxied &&
      !cloudflare_dns_record.certificate_validation.proxied &&
      contains(aws_cloudfront_distribution.site.aliases, "admin-dev.imbleau.art") &&
      contains(aws_acm_certificate.site.subject_alternative_names, "admin-dev.imbleau.art") &&
      !cloudflare_dns_record.draft[0].proxied
    )
    error_message = "Development must use its own bucket and DNS-only records for the website and certificate validation."
  }
}

run "stg" {
  command = plan
  variables { environment = "stg" }

  assert {
    condition = (
      output.admin_url == "https://admin-stg.imbleau.art" &&
      contains(aws_cloudfront_distribution.site.aliases, "admin-stg.imbleau.art") &&
      contains(aws_acm_certificate.site.subject_alternative_names, "admin-stg.imbleau.art") &&
      !cloudflare_dns_record.draft[0].proxied &&
      output.website_url == "https://stg.imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-stg" &&
      local.sender == "gallery-stg@${local.zone_name}" &&
      !cloudflare_dns_record.site.proxied
    )
    error_message = "Staging must use its own bucket and serve the website directly through CloudFront."
  }
}

run "prod" {
  command = plan
  variables { environment = "prod" }

  assert {
    condition = (
      output.admin_url == "https://admin.imbleau.art" &&
      length(aws_cloudwatch_metric_alarm.gallery) == 4 &&
      contains(aws_cloudfront_distribution.site.aliases, "admin.imbleau.art") &&
      contains(aws_acm_certificate.site.subject_alternative_names, "admin.imbleau.art") &&
      !cloudflare_dns_record.draft[0].proxied &&
      output.website_url == "https://imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-prod" &&
      local.sender == "gallery@${local.zone_name}" &&
      strcontains(aws_cloudfront_function.mirror_request.code, "Disallow: /") &&
      strcontains(aws_cloudfront_function.mirror_response[0].code, "noindex") &&
      !cloudflare_dns_record.site.proxied &&
      aws_acm_certificate.site.domain_name == "imbleau.art" &&
      contains(aws_cloudfront_distribution.site.aliases, "imbleau.art")
    )
    error_message = "Production must serve the apex directly through CloudFront."
  }
}

variables {
  lambda_zip_path         = "main.tf"
  migration_principal_arn = "arn:aws:iam::123456789012:user/deploy"
}
