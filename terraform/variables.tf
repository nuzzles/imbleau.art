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

variable "gallery_inquiry_to" {
  description = "Private inquiry destination, supplied by the deployment workflow."
  type        = string
  sensitive   = true
  validation {
    condition     = can(regex("^[A-Za-z0-9._+-]+@imbleau[.](com|art)$", var.gallery_inquiry_to))
    error_message = "Use one mailbox on an approved SES domain."
  }
}

variable "gallery_artist_email" {
  description = "One verified artist mailbox. Empty keeps artist delivery and the contact copy off."
  type        = string
  default     = ""
  sensitive   = true
  validation {
    condition     = var.gallery_artist_email == "" || can(regex("^[a-z0-9]+([.][a-z0-9]+)*@gmail[.]com$", var.gallery_artist_email))
    error_message = "Use one lowercase Gmail address without aliases or wildcards."
  }
}
