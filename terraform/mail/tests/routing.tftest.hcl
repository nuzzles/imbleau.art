mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = {
      name    = "imbleau.art"
      id      = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      account = { id = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }
    }
  }
}
variables {
  gallery_artist_email = "example.artist@gmail.com"
  stage                = "verify"
}

run "verification_only" {
  command = plan
  assert {
    condition     = length(cloudflare_email_routing_settings.mail) == 0 && length(cloudflare_email_routing_rule.contact) == 0
    error_message = "Verification must leave DNS and forwarding untouched."
  }
}

run "unconfirmed_destination" {
  command = apply
  variables { stage = "forward" }
  override_resource {
    target = cloudflare_email_routing_address.artist
    values = { verified = "" }
  }
  expect_failures = [cloudflare_email_routing_settings.mail[0]]
}

run "forward_contact_only" {
  state_key = "verified"
  command   = apply
  variables { stage = "forward" }
  override_resource {
    target = cloudflare_email_routing_address.artist
    values = { verified = "2026-01-01T00:00:00Z" }
  }
  assert {
    condition = (
      cloudflare_email_routing_rule.contact[0].enabled &&
      one(cloudflare_email_routing_rule.contact[0].matchers).type == "literal" &&
      one(cloudflare_email_routing_rule.contact[0].matchers).field == "to" &&
      one(cloudflare_email_routing_rule.contact[0].matchers).value == format("%s@%s", "contact", "imbleau.art") &&
      one(cloudflare_email_routing_rule.contact[0].actions).type == "forward" &&
      one(one(cloudflare_email_routing_rule.contact[0].actions).value) == var.gallery_artist_email
    )
    error_message = "Only the contact alias should forward to the artist."
  }
}
