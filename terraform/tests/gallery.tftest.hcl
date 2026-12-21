mock_provider "aws" {
  mock_data "aws_sesv2_email_identity" {
    defaults = { verified_for_sending_status = true }
  }
}
mock_provider "cloudflare" {}
variables {
  environment             = "dev"
  gallery_inquiry_to      = format("%s@%s", "test", "imbleau.com")
  lambda_zip_path         = "main.tf"
  migration_principal_arn = "arn:aws:iam::123456789012:user/deploy"
}

run "gallery" {
  command = plan
  assert {
    condition = (
      output.api_url == "https://api-dev.imbleau.art" &&
      aws_lambda_function.api.function_name == "imbleau_art_api_dev" &&
      aws_cloudwatch_log_group.gallery.name == "/aws/lambda/imbleau_art_api_dev" &&
      aws_lambda_function.api.publish &&
      aws_lambda_alias.live.name == "live" &&
      aws_lambda_permission.api.qualifier == "live" &&
      aws_iam_role.migrations.name == "imbleau-art-migrations-dev" &&
      aws_lambda_function.api.runtime == "provided.al2023" &&
      aws_apigatewayv2_api.api.disable_execute_api_endpoint &&
      !cloudflare_dns_record.api.proxied &&
      aws_dsql_cluster.gallery.deletion_protection_enabled &&
      aws_s3_bucket_public_access_block.photos.block_public_policy
    )
    error_message = "The gallery requires its own protected resources and DNS-only routing."
  }
}

run "unverified_mail_domain" {
  command = plan
  override_data {
    target = data.aws_sesv2_email_identity.mail["imbleau.com"]
    values = { verified_for_sending_status = false }
  }
  expect_failures = [data.aws_sesv2_email_identity.mail["imbleau.com"]]
}

run "database_and_email_permissions" {
  command = apply
  plan_options {
    target = [aws_iam_role_policy.migrations, aws_iam_role_policy.api]
  }
  override_data {
    target = data.aws_sesv2_email_identity.mail["imbleau.art"]
    values = { arn = "arn:aws:ses:us-east-1:123456789012:identity/imbleau.art", verified_for_sending_status = true }
  }
  override_data {
    target = data.aws_sesv2_email_identity.mail["imbleau.com"]
    values = { arn = "arn:aws:ses:us-east-1:123456789012:identity/imbleau.com", verified_for_sending_status = true }
  }

  assert {
    condition = (
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Resource == aws_dsql_cluster.gallery.arn &&
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Action == ["dsql:DbConnectAdmin"] &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[1].Action == "dsql:DbConnect"
    )
    error_message = "Only the migration role administers the database."
  }
  assert {
    condition = (
      contains(jsondecode(aws_iam_role_policy.api.policy).Statement[4].Resource, "arn:aws:ses:us-east-1:123456789012:identity/*@imbleau.com") &&
      contains(jsondecode(aws_iam_role_policy.api.policy).Statement[4].Resource, "arn:aws:ses:us-east-1:123456789012:identity/*@imbleau.art") &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Condition.StringEquals["ses:FromAddress"] == local.sender &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Condition["ForAllValues:StringLike"]["ses:Recipients"] == ["*@imbleau.art", "*@imbleau.com"]
    )
    error_message = "SES requires mailbox identities with an exact sender and restricted recipient domains."
  }
}

run "exact_artist_recipient" {
  command = apply
  plan_options {
    target = [aws_iam_role_policy.api]
  }
  variables {
    gallery_artist_email = "example.artist@gmail.com"
  }
  assert {
    condition = (
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Condition["ForAllValues:StringLike"]["ses:Recipients"] == ["*@imbleau.art", "*@imbleau.com", var.gallery_artist_email]
    )
    error_message = "Only the exact artist mailbox may receive SES mail outside the two domains."
  }
}

run "no_gmail_wildcard" {
  command = plan
  variables {
    gallery_artist_email = "*@gmail.com"
  }
  expect_failures = [var.gallery_artist_email]
}
