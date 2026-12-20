data "aws_caller_identity" "current" {}

locals {
  zone_name   = "imbleau.art"
  domain_name = var.environment == "prod" ? local.zone_name : "${var.environment}.${local.zone_name}"
  bucket_name = "imbleau-art-${data.aws_caller_identity.current.account_id}-${var.environment}"
}
