locals {
  api_name   = "imbleau-art-api-${var.environment}"
  api_host   = var.environment == "prod" ? "api.imbleau.art" : "api-${var.environment}.imbleau.art"
  api_origin = "https://${local.api_host}"
  mail_host  = var.environment == "prod" ? local.zone_name : local.api_host
  sender     = "gallery@${local.mail_host}"
  dsql_host  = "${aws_dsql_cluster.gallery.identifier}.dsql.us-east-1.on.aws"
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

resource "aws_secretsmanager_secret" "artist" {
  name = "${local.api_name}/artist"
}

resource "aws_secretsmanager_secret_version" "artist" {
  secret_id                = aws_secretsmanager_secret.artist.id
  secret_string_wo         = ephemeral.random_password.artist.result
  secret_string_wo_version = var.artist_key_version
}

resource "aws_sesv2_email_identity" "gallery" {
  email_identity = local.mail_host
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

resource "cloudflare_dns_record" "dkim" {
  count   = 3
  zone_id = data.cloudflare_zone.site.id
  name    = "${sort(aws_sesv2_email_identity.gallery.dkim_signing_attributes[0].tokens)[count.index]}._domainkey.${local.mail_host}"
  content = "${sort(aws_sesv2_email_identity.gallery.dkim_signing_attributes[0].tokens)[count.index]}.dkim.amazonses.com"
  type    = "CNAME"
  proxied = false
  ttl     = 60
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.api_name}"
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
    Statement = [
      {
        Effect   = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.api.arn}:*"
      },
      {
        Effect = "Allow", Action = "dsql:DbConnect", Resource = aws_dsql_cluster.gallery.arn
      },
      {
        Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = aws_secretsmanager_secret.artist.arn
      },
      {
        Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.photos.arn}/*"
      },
      {
        Effect = "Allow", Action = "ses:SendEmail", Resource = aws_sesv2_email_identity.gallery.arn
        Condition = {
          StringEquals              = { "ses:FromAddress" = local.sender }
          "ForAllValues:StringLike" = { "ses:Recipients" = ["*@imbleau.art", "*@imbleau.com"] }
        }
      }
    ]
  })
}

resource "aws_lambda_function" "api" {
  function_name    = local.api_name
  role             = aws_iam_role.api.arn
  runtime          = "provided.al2023"
  architectures    = ["arm64"]
  handler          = "bootstrap"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
  memory_size      = 1536
  timeout          = 29

  environment {
    variables = {
      API_ORIGIN          = local.api_origin
      DSQL_ENDPOINT       = local.dsql_host
      GALLERY_SECRET_ARN  = aws_secretsmanager_secret.artist.arn
      GALLERY_KEY_VERSION = tostring(var.artist_key_version)
      PHOTO_BUCKET        = aws_s3_bucket.photos.bucket
      SENDER              = local.sender
    }
  }

  depends_on = [aws_iam_role_policy.api, aws_secretsmanager_secret_version.artist]
}

output "api_url" { value = local.api_origin }
output "dsql_endpoint" { value = local.dsql_host }
output "api_role_arn" { value = aws_iam_role.api.arn }
output "artist_secret_arn" { value = aws_secretsmanager_secret.artist.arn }
