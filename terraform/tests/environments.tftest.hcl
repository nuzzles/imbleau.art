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

  override_resource {
    target          = aws_cloudfront_function.mirror_request
    override_during = plan
    values          = { arn = "arn:aws:cloudfront::123456789012:function/default-router" }
  }
  override_resource {
    target          = aws_cloudfront_function.public_image
    override_during = plan
    values          = { arn = "arn:aws:cloudfront::123456789012:function/image-router" }
  }

  assert {
    condition = (
      aws_cloudfront_distribution.site.wait_for_deployment &&
      alltrue([for f in [aws_cloudfront_function.mirror_request, aws_cloudfront_function.public_image] :
        f.publish && endswith(f.name, "-${substr(sha256(f.code), 0, 12)}")
      ]) &&
      one(one(aws_cloudfront_distribution.site.default_cache_behavior).function_association).function_arn == aws_cloudfront_function.mirror_request.arn &&
      alltrue([for b in aws_cloudfront_distribution.site.ordered_cache_behavior :
        b.target_origin_id == "public-images" && one(b.function_association).function_arn == aws_cloudfront_function.public_image.arn
      ])
    )
    error_message = "Switch versioned request functions with their matching site and image behaviors and wait for propagation."
  }

  assert {
    condition = (
      strcontains(aws_cloudfront_function.mirror_request.code, "/admin.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/about.html") &&
      strcontains(aws_cloudfront_function.mirror_request.code, "/contact.html") &&
      strcontains(aws_cloudfront_function.public_image.code, "clean.size") &&
      aws_cloudfront_cache_policy.images.max_ttl == 60 &&
      aws_cloudfront_cache_policy.images.min_ttl == 0 &&
      [for b in aws_cloudfront_distribution.site.ordered_cache_behavior : b.path_pattern] == ["/gallery/*/preview", "/today.jpg"] &&
      output.website_url == "https://dev.imbleau.art" &&
      aws_s3_bucket.site.bucket == "imbleau-art-123456789012-dev" &&
      local.sender == "gallery-dev@${local.zone_name}" &&
      cloudflare_dns_record.site.proxied &&
      !cloudflare_dns_record.certificate_validation.proxied &&
      contains(aws_cloudfront_distribution.site.aliases, "admin-dev.imbleau.art") &&
      contains(aws_acm_certificate.site.subject_alternative_names, "admin-dev.imbleau.art") &&
      !cloudflare_dns_record.draft[0].proxied
    )
    error_message = "Development needs its own bucket, proxied hostname and DNS-only certificate validation."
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
