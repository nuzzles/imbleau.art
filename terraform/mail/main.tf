# Shared by all environments. This stack is never applied by website deployments.
terraform {
  required_version = "~> 1.15.0"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
  backend "s3" {}
}

provider "cloudflare" {}

variable "gallery_artist_email" {
  type        = string
  sensitive   = true
  description = "The same single artist mailbox used for gallery access."
  validation {
    condition     = can(regex("^[a-z0-9]+([.][a-z0-9]+)*@gmail[.]com$", var.gallery_artist_email))
    error_message = "Use one lowercase Gmail address without aliases or wildcards."
  }
}

variable "stage" {
  type        = string
  description = "Applying verify sends an email. Use forward only after the artist confirms it."
  validation {
    condition     = contains(["verify", "forward"], var.stage)
    error_message = "Choose verify or forward."
  }
}

data "cloudflare_zone" "site" {
  filter = { name = "imbleau.art" }
}

resource "cloudflare_email_routing_address" "artist" {
  account_id = data.cloudflare_zone.site.account.id
  email      = var.gallery_artist_email
}

resource "cloudflare_email_routing_settings" "mail" {
  count   = var.stage == "forward" ? 1 : 0
  zone_id = data.cloudflare_zone.site.id

  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = try(length(cloudflare_email_routing_address.artist.verified), 0) > 0
      error_message = "Wait for the artist to verify the destination before enabling inbound mail."
    }
  }
}

resource "cloudflare_email_routing_rule" "contact" {
  count   = var.stage == "forward" ? 1 : 0
  zone_id = cloudflare_email_routing_settings.mail[0].zone_id
  name    = "Gallery contact"
  enabled = true
  matchers = [{
    type  = "literal"
    field = "to"
    value = "contact@${data.cloudflare_zone.site.name}"
  }]
  actions = [{
    type  = "forward"
    value = [cloudflare_email_routing_address.artist.email]
  }]
}
