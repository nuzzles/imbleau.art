locals {
  lambda_name = "imbleau_art_api_${var.environment}"
  api_name    = "imbleau-art-api-${var.environment}"
  api_host    = var.environment == "prod" ? "api.imbleau.art" : "api-${var.environment}.imbleau.art"
  api_origin  = "https://${local.api_host}"
  sender_name = var.environment == "prod" ? "gallery" : "gallery-${var.environment}"
  sender      = "${local.sender_name}@${local.zone_name}"
  dsql_host   = "${aws_dsql_cluster.gallery.identifier}.dsql.us-east-1.on.aws"
}

resource "aws_dsql_cluster" "gallery" {
  deletion_protection_enabled = true
  tags                        = { Name = local.api_name }
}

resource "aws_s3_bucket" "photos" {
  bucket = "${local.bucket_name}-photos"
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "photos" {
  bucket = aws_s3_bucket.photos.id
  versioning_configuration {
    status = "Enabled"
  }
}

# Only the version counter is persisted. Never expose the key through a Terraform output.
ephemeral "random_password" "artist" {
  length  = 48
  special = false
}

# Keep the old live Lambda working during cutover. Release the old secret
# from state without deleting it until the new live alias has been verified.
removed {
  from = aws_secretsmanager_secret_version.artist
  lifecycle { destroy = false }
}
removed {
  from = aws_secretsmanager_secret.artist
  lifecycle { destroy = false }
}

resource "aws_ssm_parameter" "artist" {
  name             = "/${local.api_name}/artist"
  type             = "SecureString"
  tier             = "Standard"
  value_wo         = var.previous_artist_secret_arn == "" ? ephemeral.random_password.artist.result : var.previous_artist_key
  value_wo_version = var.artist_key_version

  lifecycle {
    prevent_destroy = true
  }
}

# SES verification and DKIM are managed outside all three states.
data "aws_sesv2_email_identity" "mail" {
  email_identity = local.zone_name

  lifecycle {
    postcondition {
      condition     = self.verified_for_sending_status
      error_message = "Verify the SES identity for ${local.zone_name} in us-east-1 before deploying."
    }
  }
}

# Retain the previous dev function's history through its original expiry.
moved {
  from = aws_cloudwatch_log_group.api
  to   = aws_cloudwatch_log_group.previous_dev[0]
}

resource "aws_cloudwatch_log_group" "previous_dev" {
  count             = var.environment == "dev" ? 1 : 0
  name              = "/aws/lambda/${local.api_name}"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "gallery" {
  name              = "/aws/lambda/${local.lambda_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "api" {
  name = local.api_name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "api" {
  name = "gallery"
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect   = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.gallery.arn}:*"
      },
      {
        Effect = "Allow", Action = "dsql:DbConnect", Resource = aws_dsql_cluster.gallery.arn
      },
      {
        Effect = "Allow", Action = "ssm:GetParameter", Resource = aws_ssm_parameter.artist.arn
      },
      {
        Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.photos.arn}/*"
      },
      {
        # Cover domain and mailbox identity ARNs. Conditions restrict both ends of the message.
        Effect = "Allow"
        Action = "ses:SendEmail"
        Resource = [
          data.aws_sesv2_email_identity.mail.arn,
          replace(data.aws_sesv2_email_identity.mail.arn, "identity/", "identity/*@")
        ]
        Condition = {
          StringEquals              = { "ses:FromAddress" = local.sender }
          "ForAllValues:StringLike" = { "ses:Recipients" = ["*@${local.zone_name}"] }
        }
      },
      {
        Effect = "Allow", Action = "cloudfront:CreateInvalidation", Resource = aws_cloudfront_distribution.site.arn
      }
      ], var.previous_artist_secret_arn == "" ? [] : [{
        Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = var.previous_artist_secret_arn
    }])
  })
}

resource "aws_lambda_function" "api" {
  lifecycle {
    create_before_destroy = true
  }

  function_name    = local.lambda_name
  role             = aws_iam_role.api.arn
  runtime          = "provided.al2023"
  architectures    = ["arm64"]
  handler          = "bootstrap"
  publish          = true
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
  memory_size      = 1536
  timeout          = 29

  environment {
    variables = {
      API_ORIGIN          = local.api_origin
      DSQL_ENDPOINT       = local.dsql_host
      GALLERY_PARAMETER   = aws_ssm_parameter.artist.name
      SITE_DISTRIBUTION   = aws_cloudfront_distribution.site.id
      GALLERY_KEY_VERSION = tostring(var.artist_key_version)
      PHOTO_BUCKET        = aws_s3_bucket.photos.bucket
      SENDER              = local.sender
    }
  }

  depends_on = [aws_iam_role_policy.api, aws_ssm_parameter.artist]
}

output "api_url" { value = local.api_origin }
output "dsql_endpoint" { value = local.dsql_host }
output "api_role_arn" { value = aws_iam_role.api.arn }
output "artist_parameter_name" { value = aws_ssm_parameter.artist.name }

# Hold traffic on the last working version through migrations and candidate checks.
resource "aws_lambda_alias" "live" {
  name             = "live"
  function_name    = aws_lambda_function.api.function_name
  function_version = var.live_initial_version
  lifecycle { ignore_changes = [function_version] }
}

output "api_function_name" { value = aws_lambda_function.api.function_name }
output "api_version" { value = aws_lambda_function.api.version }
