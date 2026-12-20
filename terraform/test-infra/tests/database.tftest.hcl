mock_provider "aws" {}

variables {
  migration_principal_arn = "arn:aws:iam::123456789012:user/deploy"
}

run "isolated_database" {
  command = apply
  assert {
    condition = (
      aws_dsql_cluster.database.tags.Name == "imbleau-art-db-test" &&
      !aws_dsql_cluster.database.deletion_protection_enabled &&
      aws_iam_role.migrations.name == "imbleau-art-migrations-test" &&
      jsondecode(aws_iam_role.migrations.assume_role_policy).Statement[0].Principal.AWS == var.migration_principal_arn &&
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Resource == aws_dsql_cluster.database.arn &&
      jsondecode(aws_iam_role_policy.migrations.policy).Statement[0].Action == ["dsql:DbConnectAdmin"]
    )
    error_message = "Test migrations must use a dedicated disposable cluster and a scoped migration role."
  }
}
