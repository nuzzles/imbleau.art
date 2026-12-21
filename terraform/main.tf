# Root Terraform config — providers and backend.
# Backend values are injected per environment with:
# -backend-config=backend-configs/<environment>.hcl

terraform {
  required_version = "~> 1.15.0"

  required_providers {
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }

  # Empty s3 backend — all values come from backend-configs/*.hcl at init time.
  backend "s3" {}
}

provider "aws" {
  region = "us-east-1"

  default_tags {
    tags = {
      ManagedBy   = "Terraform"
      Project     = "imbleau-art"
      Environment = var.environment
    }
  }
}

provider "cloudflare" {}
