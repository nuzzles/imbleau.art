terraform {
  required_version = "~> 1.15.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  backend "s3" {}
}

provider "aws" {
  region = "us-east-1"

  default_tags {
    tags = {
      Project     = "imbleau-art-test-infra"
      Environment = "test"
      ManagedBy   = "Terraform"
    }
  }
}

resource "aws_dsql_cluster" "database" {
  deletion_protection_enabled = false
  tags                        = { Name = "imbleau-art-db-test" }
}

resource "aws_iam_role" "migrations" {
  name = "imbleau-art-migrations-test"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { AWS = var.migration_principal_arn }
    }]
  })
}

resource "aws_iam_role_policy" "migrations" {
  name = "test-schema"
  role = aws_iam_role.migrations.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dsql:DbConnectAdmin"]
      Resource = aws_dsql_cluster.database.arn
    }]
  })
}

output "dsql_endpoint" {
  value = "${aws_dsql_cluster.database.identifier}.dsql.us-east-1.on.aws"
}

output "migration_role_arn" {
  value = aws_iam_role.migrations.arn
}
