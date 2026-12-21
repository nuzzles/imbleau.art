locals {
  public_image_code = file("${path.module}/public-image.js")
}

resource "aws_cloudfront_function" "public_image" {
  name    = "imbleau-art-${var.environment}-public-image-${substr(sha256(local.public_image_code), 0, 12)}"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = local.public_image_code

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudfront_cache_policy" "images" {
  name        = "imbleau-art-${var.environment}-public-images"
  default_ttl = 0
  min_ttl     = 0
  max_ttl     = 60

  parameters_in_cache_key_and_forwarded_to_origin {
    cookies_config { cookie_behavior = "none" }
    headers_config { header_behavior = "none" }
    query_strings_config {
      query_string_behavior = "whitelist"
      query_strings { items = ["year", "month", "day", "size", "thumbnail"] }
    }
  }
}
