output "bucket_name" {
  description = "Private S3 bucket receiving the built site."
  value       = aws_s3_bucket.site.bucket
}

output "cloudfront_distribution_id" {
  description = "Distribution to invalidate after publishing a build."
  value       = aws_cloudfront_distribution.site.id
}

output "website_url" {
  description = "Canonical public URL for this environment."
  value       = "https://${local.domain_name}"
}

output "distribution_domain_name" {
  description = "CloudFront hostname for verifying deployed files independently of the site DNS record."
  value       = aws_cloudfront_distribution.site.domain_name
}

output "admin_url" {
  description = "Private preview for this environment."
  value       = "https://${local.admin_host}"
}
