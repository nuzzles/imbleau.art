data "aws_caller_identity" "current" {}

locals {
  zone_name     = "imbleau.art"
  domain_name   = var.environment == "prod" ? local.zone_name : "${var.environment}.${local.zone_name}"
  draft_host    = var.environment == "prod" ? "draft.${local.zone_name}" : "draft-${var.environment}.${local.zone_name}"
  draft_aliases = [local.draft_host]
  bucket_name   = "imbleau-art-${data.aws_caller_identity.current.account_id}-${var.environment}"
}
