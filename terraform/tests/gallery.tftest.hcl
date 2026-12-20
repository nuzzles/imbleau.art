mock_provider "aws" {
  mock_data "aws_sesv2_email_identity" {
    defaults = { verified_for_sending_status = true }
  }
}
mock_provider "cloudflare" {}
variables {
  environment     = "dev"
  lambda_zip_path = "main.tf"
}

run "gallery" {
  command = plan
  assert {
    condition = (
      output.api_url == "https://api-dev.imbleau.art" &&
      aws_lambda_function.api.function_name == "imbleau_art_api_dev" &&
      aws_cloudwatch_log_group.gallery.name == "/aws/lambda/imbleau_art_api_dev" &&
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
