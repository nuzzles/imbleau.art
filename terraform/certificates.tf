resource "aws_acm_certificate" "site" {
  domain_name               = local.domain_name
  subject_alternative_names = local.admin_aliases
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

locals {
  validation       = one([for record in aws_acm_certificate.site.domain_validation_options : record if record.domain_name == local.domain_name])
  draft_validation = one([for record in aws_acm_certificate.site.domain_validation_options : record if record.domain_name == local.admin_host])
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

resource "cloudflare_dns_record" "draft_validation" {
  count   = length(local.admin_aliases)
  zone_id = data.cloudflare_zone.site.id
  name    = trimsuffix(local.draft_validation.resource_record_name, ".")
  type    = local.draft_validation.resource_record_type
  content = trimsuffix(local.draft_validation.resource_record_value, ".")
  ttl     = 60
  proxied = false
}

resource "aws_acm_certificate_validation" "site" {
  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = concat([cloudflare_dns_record.certificate_validation.name], cloudflare_dns_record.draft_validation[*].name)
}
