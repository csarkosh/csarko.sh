variable "project_id" {
  description = "GCP project ID."
  type        = string
  default     = "csarko-accounts"
}

variable "region" {
  description = "Region of the services, the databases and the images."
  type        = string
  default     = "us-west1"
}

variable "aws_region" {
  description = "Region of the AWS provider. Route 53 itself is global."
  type        = string
  default     = "us-west-1"
}

variable "domain_name" {
  description = "The domain the two addresses are under. Its Route53 zone must already exist."
  type        = string
  default     = "csarko.sh"
}

variable "first_apply" {
  description = <<-EOT
    True for the first apply of a new project only, on the command line
    (`-var first_apply=true`), and again for each repeat until one finishes: it
    writes a placeholder version into each key secret, which Cloud Run needs
    before it will make a service. Never set it in terraform.tfvars, and never
    use it once accounts/tools/keys.sh has stored real keys: the word `unset`
    would be written over them.
  EOT
  type        = bool
  default     = false
}

variable "monthly_budget_usd" {
  description = "Monthly budget of the project; alerts at half, the whole and a forecast of the whole."
  type        = number
  default     = 5
}

variable "billing_account_id" {
  description = "The billing account the budget is made on. Empty makes no budget."
  type        = string
  default     = ""
}

variable "snapshot_caller" {
  description = "Email of the service account admin's service runs as, in another project: both services are told it as SNAPSHOT_CALLER. This Terraform gives that account no role."
  type        = string
}

variable "alert_email" {
  description = "Where bounces and warnings go. Kept out of the repository: set in the git-ignored terraform.tfvars."
  type        = string
  sensitive   = true
}
