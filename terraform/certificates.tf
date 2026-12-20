resource "aws_acm_certificate" "site" {
  domain_name       = local.domain_name
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

locals {
  validation = one(aws_acm_certificate.site.domain_validation_options)
}

resource "cloudflare_dns_record" "certificate_validation" {
  zone_id = data.cloudflare_zone.site.id
  name    = trimsuffix(local.validation.resource_record_name, ".")
  type    = local.validation.resource_record_type
  content = trimsuffix(local.validation.resource_record_value, ".")
  ttl     = 60
  proxied = false
  comment = "ACM validation for ${local.domain_name} managed by Terraform"
}

resource "aws_acm_certificate_validation" "site" {
  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [cloudflare_dns_record.certificate_validation.name]
}
