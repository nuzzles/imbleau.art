resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "imbleau-art-${var.environment}-s3"
  description                       = "CloudFront access control for ${local.domain_name}"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_cache_policy" "site" {
  name        = "imbleau-art-${var.environment}-site"
  comment     = "Honor cache headers emitted by the static site deployment."
  default_ttl = 86400
  max_ttl     = 31536000
  min_ttl     = 0

  parameters_in_cache_key_and_forwarded_to_origin {
    cookies_config {
      cookie_behavior = "none"
    }

    headers_config {
      header_behavior = "none"
    }

    enable_accept_encoding_gzip   = true
    enable_accept_encoding_brotli = true

    query_strings_config {
      query_string_behavior = "none"
    }
  }
}

resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "imbleau-art-${var.environment}-security"
  comment = "Browser security headers for ${local.domain_name}."

  security_headers_config {
    content_security_policy {
      content_security_policy = "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self' ${local.api_origin}; img-src 'self' data: ${local.api_origin}; object-src 'none'; upgrade-insecure-requests"
      override                = true
    }

    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }

    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      preload                    = true
      override                   = true
    }
  }

  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "accelerometer=(), autoplay=(self), camera=(), geolocation=(), gyroscope=(), microphone=(), payment=(), usb=()"
      override = true
    }

    dynamic "items" {
      for_each = var.environment == "prod" ? [] : [true]

      content {
        header   = "X-Robots-Tag"
        value    = "noindex, nofollow, noarchive"
        override = true
      }
    }
  }
}

# Production shares one distribution between the public site and the mirror.
# Decide per viewer so the public host never caches the mirror's crawler policy.
# Publishing new code under an attached name changes live routing before
# the distribution's cache behaviors switch. Give each request handler a new
# name when its rendered code changes and keep its predecessor during rollout.
locals {
  mirror_request_code = <<-JS
    function handler(event) {
      var request = event.request;
      if (request.headers.host.value === "${local.admin_host}") {
        if (request.uri === "/robots.txt") {
          return {
            statusCode: 200,
            headers: {
              "content-type": {value: "text/plain; charset=utf-8"},
              "x-robots-tag": {value: "noindex, nofollow, noarchive"}
            },
            body: "User-agent: *\nDisallow: /\n"
          };
        }
        if (["/", "/index.html", "/about", "/about/", "/mcp", "/mcp/"].indexOf(request.uri) >= 0) request.uri = "/admin.html";
      } else if (request.uri === "/about" || request.uri === "/about/") {
        request.uri = "/about.html";
      } else if (request.uri === "/contact" || request.uri === "/contact/") {
        request.uri = "/contact.html";
      } else if (request.uri === "/today" || request.uri === "/today/") {
        request.uri = "/today.html";
      } else if (request.uri.indexOf("/painting/") === 0) {
        request.uri = "/index.html";
      } else if (request.uri === "/today.json") {
        var parts = [];
        var fields = ["year", "month", "day"];
        for (var i = 0; i < fields.length; i++) {
          var key = fields[i];
          var param = request.querystring[key];
          if (!param) continue;
          if (param.multiValue || !/^[0-9]{1,4}$/.test(param.value)) return {statusCode: 400};
          parts.push(key + "=" + param.value);
        }
        return {
          statusCode: 302,
          headers: {
            "location": {value: "${local.api_origin}" + request.uri + (parts.length ? "?" + parts.join("&") : "")},
            "cache-control": {value: "no-store"},
            "access-control-allow-origin": {value: "*"}
          }
        };
      }
      return request;
    }
  JS
}

resource "aws_cloudfront_function" "mirror_request" {
  name    = "imbleau-art-${var.environment}-mirror-request-${substr(sha256(local.mirror_request_code), 0, 12)}"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = local.mirror_request_code

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudfront_function" "mirror_response" {
  count   = var.environment == "prod" ? 1 : 0
  name    = "imbleau-art-prod-mirror-response"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-JS
    function handler(event) {
      var response = event.response;
      if (event.request.headers.host.value === "${local.admin_host}") {
        response.headers["x-robots-tag"] = {value: "noindex, nofollow, noarchive"};
      }
      return response;
    }
  JS
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  is_ipv6_enabled     = true
  comment             = "${upper(var.environment)} - imbleau.art"
  default_root_object = "index.html"
  aliases             = concat([local.domain_name], local.admin_aliases)
  price_class         = "PriceClass_All"
  wait_for_deployment = true

  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
    origin_id                = "s3-${aws_s3_bucket.site.id}"
  }

  # Only these two public routes can reach the API via the site. They retain
  # the publication check on cache misses. All other paths use private S3.
  origin {
    domain_name = local.api_host
    origin_id   = "public-images"
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  dynamic "ordered_cache_behavior" {
    for_each = ["/gallery/*/preview", "/today.jpg"]
    content {
      path_pattern               = ordered_cache_behavior.value
      target_origin_id           = "public-images"
      allowed_methods            = ["GET", "HEAD"]
      cached_methods             = ["GET", "HEAD"]
      cache_policy_id            = aws_cloudfront_cache_policy.images.id
      response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
      viewer_protocol_policy     = "redirect-to-https"

      function_association {
        event_type   = "viewer-request"
        function_arn = aws_cloudfront_function.public_image.arn
      }
    }
  }

  default_cache_behavior {
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD", "OPTIONS"]
    cache_policy_id            = aws_cloudfront_cache_policy.site.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
    target_origin_id           = "s3-${aws_s3_bucket.site.id}"
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = true

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.mirror_request.arn
    }
    dynamic "function_association" {
      for_each = aws_cloudfront_function.mirror_response
      content {
        event_type   = "viewer-response"
        function_arn = function_association.value.arn
      }
    }
  }

  custom_error_response {
    error_code            = 403
    error_caching_min_ttl = 0
  }

  custom_error_response {
    error_code            = 404
    error_caching_min_ttl = 0
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}
