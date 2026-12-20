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
