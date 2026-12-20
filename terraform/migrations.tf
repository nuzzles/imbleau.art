resource "aws_iam_role" "migrations" {
  name = "imbleau-art-migrations-${var.environment}"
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
  name = "gallery-schema"
  role = aws_iam_role.migrations.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dsql:DbConnectAdmin"]
      Resource = aws_dsql_cluster.gallery.arn
    }]
  })
}

output "migration_role_arn" { value = aws_iam_role.migrations.arn }
