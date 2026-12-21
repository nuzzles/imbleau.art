variable "environment" {
  type        = string
  description = "Deployment environment: dev, stg, or prod."

  validation {
    condition     = contains(["dev", "stg", "prod"], var.environment)
    error_message = "environment must be one of dev, stg, or prod."
  }
}

variable "lambda_zip_path" {
  type        = string
  description = "ARM64 bootstrap.zip produced by cargo lambda."
}

variable "artist_key_version" {
  type        = number
  description = "Increment in the environment's tfvars to rotate the artist key."
  default     = 1
}

variable "migration_principal_arn" {
  description = "Deployment principal trusted to assume this environment's migration role."
  type        = string
}

variable "live_initial_version" {
  description = "Version serving traffic before the live alias is first managed."
  type        = string
  default     = "1"
}

variable "previous_artist_secret_arn" {
  description = "Previous artist ARN from this environment's state, only on the first SecureString deployment."
  type        = string
  default     = ""
  validation {
    condition     = var.previous_artist_secret_arn == "" || startswith(var.previous_artist_secret_arn, "arn:aws:secretsmanager:us-east-1:${data.aws_caller_identity.current.account_id}:secret:${local.api_name}/artist-")
    error_message = "The prior secret must belong to this account and environment."
  }
}

variable "previous_artist_key" {
  description = "Ephemeral migration input for an existing environment."
  type        = string
  sensitive   = true
  ephemeral   = true
  default     = null
  validation {
    condition     = var.previous_artist_secret_arn == "" || try(length(var.previous_artist_key), 0) == 48
    error_message = "Supply the previous gallery key during migration."
  }
}
