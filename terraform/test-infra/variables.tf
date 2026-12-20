variable "migration_principal_arn" {
  description = "IAM principal used by the manual workflow, allowed to assume the test schema migration role."
  type        = string
}
