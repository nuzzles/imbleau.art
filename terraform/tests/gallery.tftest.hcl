mock_provider "aws" {
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/example" }
  }
  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:us-east-1:123456789012:certificate/00000000-0000-0000-0000-000000000001"
      domain_validation_options = [
        {
          domain_name           = "dev.imbleau.art"
          resource_record_name  = "_public.dev.imbleau.art."
          resource_record_type  = "CNAME"
          resource_record_value = "_public.example.org."
        },
        {
          domain_name           = "admin-dev.imbleau.art"
          resource_record_name  = "_admin.admin-dev.imbleau.art."
          resource_record_type  = "CNAME"
          resource_record_value = "_admin.example.org."
        }
      ]
    }
  }
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_sesv2_email_identity" {
    defaults = { verified_for_sending_status = true }
  }
}
mock_provider "cloudflare" {}
variables {
  previous_artist_key     = "unused"
  environment             = "dev"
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
      aws_ssm_parameter.artist.type == "SecureString" &&
      aws_ssm_parameter.artist.tier == "Standard" &&
      aws_ssm_parameter.artist.value_wo_version == var.artist_key_version &&
      aws_lambda_function.api.environment[0].variables["GALLERY_PARAMETER"] == "/imbleau-art-api-dev/artist" &&
      length(aws_cloudwatch_metric_alarm.gallery) == 1 &&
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
    target = data.aws_sesv2_email_identity.mail
    values = { verified_for_sending_status = false }
  }
  expect_failures = [data.aws_sesv2_email_identity.mail]
}

run "migrate_artist_key" {
  command = plan
  variables {
    previous_artist_secret_arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:imbleau-art-api-dev/artist-abcdef"
    previous_artist_key        = join("", [for i in range(48) : "x"])
  }
  assert {
    condition     = output.artist_parameter_name == "/imbleau-art-api-dev/artist"
    error_message = "An existing environment must migrate in place."
  }
}

run "database_and_email_permissions" {
  command = apply
  plan_options {
    target = [aws_iam_role_policy.migrations, aws_iam_role_policy.api]
  }
  override_data {
    target = data.aws_sesv2_email_identity.mail
    values = { arn = "arn:aws:ses:us-east-1:123456789012:identity/imbleau.art", verified_for_sending_status = true }
  }

  assert {
    condition = (
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Resource == aws_dsql_cluster.gallery.arn &&
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Action == ["dsql:DbConnectAdmin"] &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[1].Action == "dsql:DbConnect" &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[2].Action == "ssm:GetParameter" &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[5].Action == "cloudfront:CreateInvalidation" &&
      length(jsondecode(aws_iam_role_policy.api.policy).Statement) == 6
    )
    error_message = "Only the migration role administers the database."
  }
  assert {
    condition = (
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Resource == [
        "arn:aws:ses:us-east-1:123456789012:identity/imbleau.art",
        "arn:aws:ses:us-east-1:123456789012:identity/*@imbleau.art"
      ] &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Condition.StringEquals["ses:FromAddress"] == local.sender &&
      jsondecode(aws_iam_role_policy.api.policy).Statement[4].Condition["ForAllValues:StringLike"]["ses:Recipients"] == ["*@imbleau.art"]
    )
    error_message = "SES must restrict senders and recipients to the gallery domain."
  }
}
