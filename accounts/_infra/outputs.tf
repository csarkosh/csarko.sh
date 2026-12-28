output "project_id" {
  description = "GCP project ID."
  value       = var.project_id
}

output "region" {
  description = "Region of the services."
  value       = var.region
}

output "service_test" {
  description = "Cloud Run service of the test copy."
  value       = local.copies.test.service
}

output "service_live" {
  description = "Cloud Run service of the live copy."
  value       = local.copies.live.service
}

output "site_test" {
  description = "Hosting site of the test copy."
  value       = module.hosting_test.site_id
}

output "site_live" {
  description = "Hosting site of the live copy."
  value       = module.hosting_live.site_id
}

output "url_test" {
  description = "Address of the test copy."
  value       = "https://${local.copies.test.address}"
}

output "url_live" {
  description = "Address of the live copy."
  value       = "https://${local.copies.live.address}"
}

output "default_url_test" {
  description = "The test site's own web.app URL."
  value       = module.hosting_test.default_url
}

output "default_url_live" {
  description = "The live site's own web.app URL."
  value       = module.hosting_live.default_url
}

output "service_url_test" {
  description = "The test service's run.app URL, its SELF_URL."
  value       = local.service_urls.test
}

output "service_url_live" {
  description = "The live service's run.app URL, its SELF_URL."
  value       = local.service_urls.live
}

output "keys_test" {
  description = "Name of the secret holding the test copy's keys."
  value       = google_secret_manager_secret.keys["test"].secret_id
}

output "keys_live" {
  description = "Name of the secret holding the live copy's keys."
  value       = google_secret_manager_secret.keys["live"].secret_id
}

output "build_account" {
  description = "Email of the service account that builds the images."
  value       = google_service_account.build.email
}

# What Firebase still wants for each new address, read while it is being set up.

output "custom_domain_state_test" {
  description = "Host, ownership and certificate state of the test address."
  value       = module.hosting_test.custom_domain_state
}

output "custom_domain_state_live" {
  description = "Host, ownership and certificate state of the live address."
  value       = module.hosting_live.custom_domain_state
}

output "required_dns_updates_test" {
  description = "DNS records Firebase still wants for the test address."
  value       = module.hosting_test.required_dns_updates
}

output "required_dns_updates_live" {
  description = "DNS records Firebase still wants for the live address."
  value       = module.hosting_live.required_dns_updates
}

output "files_origin" {
  description = "Address the paid files are served from."
  value       = "https://${aws_cloudfront_distribution.files.domain_name}"
}

output "files_bucket" {
  description = "Bucket the paid files are stored in: accounts/tools/files.mjs uploads to it."
  value       = aws_s3_bucket.files.bucket
}

output "files_plan" {
  description = "Status of the CloudFront plan of the paid files: ACTIVE."
  value       = aws_pricingplanmanager_subscription.files.status
}
