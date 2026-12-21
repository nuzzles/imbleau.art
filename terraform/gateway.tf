resource "aws_acm_certificate" "api" {
  domain_name       = local.api_host
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

locals {
  api_validation = one(aws_acm_certificate.api.domain_validation_options)
}

resource "cloudflare_dns_record" "api_validation" {
  zone_id = data.cloudflare_zone.site.id
  name    = trimsuffix(local.api_validation.resource_record_name, ".")
  type    = local.api_validation.resource_record_type
  content = trimsuffix(local.api_validation.resource_record_value, ".")
  ttl     = 60
  proxied = false
  comment = "ACM validation for ${local.api_host} managed by Terraform"
}

resource "aws_acm_certificate_validation" "api" {
  certificate_arn         = aws_acm_certificate.api.arn
  validation_record_fqdns = [cloudflare_dns_record.api_validation.name]
}

resource "aws_apigatewayv2_api" "api" {
  name                         = local.api_name
  protocol_type                = "HTTP"
  disable_execute_api_endpoint = true
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  depends_on             = [aws_lambda_permission.api]
  integration_uri        = aws_lambda_alias.live.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}

resource "aws_apigatewayv2_route" "api" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_route" "inquiry" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "POST /gallery/inquiries"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_route" "preview" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "GET /gallery/{id}/preview"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_route" "draft_preview" {
  count     = length(local.admin_aliases)
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "GET /draft/{id}/preview"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_route" "draft_sign_in" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "POST /draft/sign-in"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_stage" "api" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true
  route_settings {
    route_key              = aws_apigatewayv2_route.inquiry.route_key
    throttling_burst_limit = 3
    throttling_rate_limit  = 0.1
  }
  route_settings {
    route_key              = aws_apigatewayv2_route.preview.route_key
    throttling_burst_limit = 60
    throttling_rate_limit  = 30
  }
  route_settings {
    route_key              = aws_apigatewayv2_route.draft_sign_in.route_key
    throttling_burst_limit = 3
    throttling_rate_limit  = 0.1
  }
  dynamic "route_settings" {
    for_each = aws_apigatewayv2_route.draft_preview
    content {
      route_key              = route_settings.value.route_key
      throttling_burst_limit = 60
      throttling_rate_limit  = 30
    }
  }
  default_route_settings {
    throttling_burst_limit = 20
    throttling_rate_limit  = 5
  }
}

resource "aws_lambda_permission" "api" {
  lifecycle {
    create_before_destroy = true
  }

  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  qualifier     = aws_lambda_alias.live.name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}

resource "aws_apigatewayv2_domain_name" "api" {
  domain_name = local.api_host
  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.api.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "api" {
  api_id      = aws_apigatewayv2_api.api.id
  domain_name = aws_apigatewayv2_domain_name.api.id
  stage       = aws_apigatewayv2_stage.api.id
}

resource "cloudflare_dns_record" "api" {
  zone_id = data.cloudflare_zone.site.id
  name    = local.api_host
  type    = "CNAME"
  content = aws_apigatewayv2_domain_name.api.domain_name_configuration[0].target_domain_name
  ttl     = 60
  proxied = false
}
