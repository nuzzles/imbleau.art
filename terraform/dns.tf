data "cloudflare_zone" "site" {
  filter = {
    name = local.zone_name
  }
}

resource "cloudflare_dns_record" "site" {
  zone_id = data.cloudflare_zone.site.id
  name    = local.domain_name
  type    = "CNAME"
  content = aws_cloudfront_distribution.site.domain_name
  ttl     = 1
  proxied = var.environment != "prod"
  comment = "Website for ${local.domain_name} managed by Terraform"
}

resource "cloudflare_dns_record" "draft" {
  count   = length(local.draft_aliases)
  zone_id = data.cloudflare_zone.site.id
  name    = local.draft_host
  type    = "CNAME"
  content = aws_cloudfront_distribution.site.domain_name
  ttl     = 60
  proxied = false
}
