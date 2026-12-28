# The cloud project accounts runs in: one Cloud Run service behind Firebase Hosting, in two
# copies, live and test, each with its own database, secret and service account.

terraform {
  required_version = ">= 1.7"

  # The state bucket is the one csarko.sh's own Terraform keeps its state in (_infra/main.tf
  # says how it was made), under a prefix of its own. The project was made once, by hand:
  #
  #   gcloud projects create csarko-accounts --name=csarko-accounts
  #   gcloud billing projects link csarko-accounts --billing-account=<billing account>
  #
  # The first apply takes -var first_apply=true. If it stops half-way, repeat it with the flag until
  # one finishes, and only then follow it straight away with the plain one (the first key versions,
  # below, say why). Never use the flag again once accounts/tools/keys.sh has stored real keys: it
  # would write `unset` over them.
  backend "gcs" {
    bucket = "csarko-sh-tfstate"
    prefix = "csarko-accounts"
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# CloudFront's firewall lists and plans are made here (files.tf).
provider "aws" {
  alias  = "global"
  region = "us-east-1"
}

# Where csarko.sh's mail is (mail.tf).
provider "aws" {
  alias  = "mail"
  region = "us-east-2"
}

provider "google" {
  project = var.project_id
  region  = var.region
}

provider "google-beta" {
  project = var.project_id
  region  = var.region
}

# The billing budget API refuses a user's own credentials unless the call names a project to
# bill it to, so that header is sent for the budget only.
provider "google" {
  alias                 = "billing"
  project               = var.project_id
  region                = var.region
  billing_project       = var.project_id
  user_project_override = true
}

locals {
  # The two copies (accounts/copies.mjs). Whatever differs between them is a field here.
  copies = {
    live = {
      service       = "accounts"
      site          = "csarko-accounts"
      address       = "accounts.${var.domain_name}"
      database      = "(default)"
      max_instances = 2
      mail_sender   = "codes"
      mail_tenants  = { known = "accounts-known", other = "accounts-other" }
    }
    test = {
      service       = "accounts-test"
      site          = "csarko-accounts-test"
      address       = "accounts-test.${var.domain_name}"
      database      = "test"
      max_instances = 1
      mail_sender   = "codes-test"
      mail_tenants  = { known = "accounts-test", other = "accounts-test" }
    }
  }

  # Written out from the account's name, because its `email` and `member` are unknown while
  # planning and the test could not tell whose role is whose.
  run_emails = {
    for k, account in google_service_account.run : k => "${account.account_id}@${var.project_id}.iam.gserviceaccount.com"
  }

  # The run.app address made from the project's number. It is known before the service exists,
  # so the service can be told its own as SELF_URL.
  service_urls = {
    for k, copy in local.copies : k => "https://${copy.service}-${data.google_project.this.number}.${var.region}.run.app"
  }
}

# Read without `depends_on`: with it the number, and every address made from it, would be
# unknown while planning.
data "google_project" "this" {
  project_id = var.project_id
}

# The hosting module switches on its own two.
resource "google_project_service" "apis" {
  for_each = toset([
    "cloudresourcemanager.googleapis.com",
    "iam.googleapis.com",
    "run.googleapis.com",
    "cloudbuild.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "firestore.googleapis.com",
    "logging.googleapis.com",
    "billingbudgets.googleapis.com",
  ])

  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

# ---- the data --------------------------------------------------------------------

# Live comes first: only a project's first database has the free quota.
resource "google_firestore_database" "live" {
  project                           = var.project_id
  name                              = local.copies.live.database
  location_id                       = var.region
  type                              = "FIRESTORE_NATIVE"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_ENABLED" # seven days of history
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
  deletion_policy                   = "ABANDON"

  depends_on = [google_project_service.apis]
}

resource "google_firestore_database" "test" {
  project                           = var.project_id
  name                              = local.copies.test.database
  location_id                       = var.region
  type                              = "FIRESTORE_NATIVE"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
  deletion_policy                   = "ABANDON"

  depends_on = [google_firestore_database.live]
}

# The database deletes a row by itself once its `endsAt` has passed. No `index_config`: even
# an empty one would switch off every index on the field.
resource "google_firestore_field" "ttl" {
  for_each = {
    for pair in setproduct(keys(local.copies), ["sessions", "attempts", "activity", "deletions", "counts", "typed", "notices", "orders"]) :
    "${pair[0]}/${pair[1]}" => { database = local.copies[pair[0]].database, collection = pair[1] }
  }

  project    = var.project_id
  database   = each.value.database
  collection = each.value.collection
  field      = "endsAt"

  ttl_config {}

  depends_on = [google_firestore_database.live, google_firestore_database.test]
}

# ---- the keys --------------------------------------------------------------------

resource "google_secret_manager_secret" "keys" {
  for_each = local.copies

  project   = var.project_id
  secret_id = "${each.value.service}-keys"
  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}

# Cloud Run refuses a service whose secret has no version, so the first apply writes the word
# `unset`, which the service reads as "no keys". Only the first: the owner puts the real keys
# in as version 2 and destroys version 1, and the provider takes a destroyed version for a
# missing one. A version kept in the state would be written anew by the next apply, `unset` on
# top of the real keys, and signing in would stop. ABANDON lets the next apply drop it from
# the state without asking Google for anything (the plan still says "destroyed").
resource "google_secret_manager_secret_version" "first" {
  for_each = var.first_apply ? local.copies : {}

  secret          = google_secret_manager_secret.keys[each.key].id
  secret_data     = "unset"
  deletion_policy = "ABANDON"
}

# ---- who may do what -------------------------------------------------------------

resource "google_service_account" "run" {
  for_each = local.copies

  project      = var.project_id
  account_id   = each.value.service
  display_name = "${each.value.service} service"

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_iam_member" "keys" {
  for_each = local.copies

  project   = var.project_id
  secret_id = google_secret_manager_secret.keys[each.key].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.run_emails[each.key]}"
}

# Each copy reads and writes its own database and no other.
resource "google_project_iam_member" "data" {
  for_each = local.copies

  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${local.run_emails[each.key]}"
  condition {
    title      = "${each.value.service} database only"
    expression = "resource.name == \"projects/${var.project_id}/databases/${each.value.database}\""
  }

  depends_on = [google_firestore_database.live, google_firestore_database.test]
}

# Images are built as an account of their own: without one, a build runs as the project's
# default account, which a new project may not have or which may do far too much.
resource "google_service_account" "build" {
  project      = var.project_id
  account_id   = "accounts-build"
  display_name = "accounts image builds"

  depends_on = [google_project_service.apis]
}

resource "google_project_iam_member" "build" {
  project = var.project_id
  role    = "roles/run.builder"
  member  = "serviceAccount:${google_service_account.build.account_id}@${var.project_id}.iam.gserviceaccount.com"
}

# ---- the logs --------------------------------------------------------------------

# Cloud Run's own line for each request holds the caller's address and the whole URL, one-time
# codes included. No condition on the status: a failed call's line holds the same.
resource "google_logging_project_exclusion" "requests" {
  project     = var.project_id
  name        = "accounts-requests"
  description = "No request line is kept: it holds addresses and one-time codes."
  filter      = "logName=\"projects/${var.project_id}/logs/run.googleapis.com%2Frequests\""

  depends_on = [google_project_service.apis]
}

# ---- the images ------------------------------------------------------------------

# `gcloud run deploy --source` pushes to a repository of exactly this name, and would make one
# without cleanup rules if it were missing. KEEP beats DELETE, so the five newest images stay:
# deploying an older one is the way back.
resource "google_artifact_registry_repository" "images" {
  project       = var.project_id
  location      = var.region
  repository_id = "cloud-run-source-deploy"
  format        = "DOCKER"
  description   = "Images `gcloud run deploy --source` builds for accounts."

  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"

    most_recent_versions {
      keep_count = 5
    }
  }

  cleanup_policies {
    id     = "delete-untagged"
    action = "DELETE"

    condition {
      tag_state  = "UNTAGGED"
      older_than = "604800s" # 7 days
    }
  }

  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"

    condition {
      older_than = "2592000s" # 30 days
    }
  }

  depends_on = [google_project_service.apis]
}

# ---- the services ----------------------------------------------------------------

resource "google_cloud_run_v2_service" "accounts" {
  for_each = local.copies

  project  = var.project_id
  location = var.region
  name     = each.value.service
  # A Hosting rewrite needs "all" ingress.
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account = local.run_emails[each.key]
    timeout         = "60s"
    scaling {
      min_instance_count = 0
      max_instance_count = each.value.max_instances
    }
    containers {
      # A stand-in for the first apply; the deploy script owns the image from then on.
      image = "us-docker.pkg.dev/cloudrun/container/hello"
      ports {
        container_port = 8080
      }
      resources {
        cpu_idle = true
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }
      # What accounts/src/config.mjs reads; Cloud Run sets PORT itself.
      dynamic "env" {
        for_each = {
          COPY                 = each.key
          GOOGLE_CLOUD_PROJECT = var.project_id
          FIRESTORE_DATABASE   = each.value.database
          SNAPSHOT_CALLER      = var.snapshot_caller
          SELF_URL             = local.service_urls[each.key]
          FILES_ORIGIN         = "https://${aws_cloudfront_distribution.files.domain_name}"
          FILES_KEY_ID         = aws_cloudfront_public_key.files[each.key].id
          MAIL_ROLE            = aws_iam_role.mail[each.key].arn
          MAIL_AUDIENCE        = local.mail_audiences[each.key]
          MAIL_FROM            = "${var.domain_name} <${local.mail_senders[each.key]}>"
          MAIL_SET             = aws_sesv2_configuration_set.codes.configuration_set_name
          MAIL_KNOWN           = aws_sesv2_tenant.codes[each.value.mail_tenants.known].tenant_name
          MAIL_OTHER           = aws_sesv2_tenant.codes[each.value.mail_tenants.other].tenant_name
        }
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name = "KEYS"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.keys[each.key].secret_id
            version = "latest"
          }
        }
      }
      # Google's own 10 seconds between checks would make every cold start wait for the second check.
      startup_probe {
        period_seconds    = 1
        timeout_seconds   = 1
        failure_threshold = 30
        http_get {
          path = "/health"
        }
      }
    }
  }

  lifecycle {
    # The deploy script owns the image and, through `gcloud run deploy --source`, stamps
    # `build_config`, `client` and `client_version`; `scaling` is the service-level block the
    # API reports with zeroed fields. The labels are keys.sh's: it writes one after new keys,
    # and gcloud puts a service's labels on its template too.
    ignore_changes = [
      template[0].containers[0].image,
      template[0].labels,
      build_config,
      scaling,
      client,
      client_version,
    ]
  }

  # The log exclusion is among them so that no request is logged before it stands.
  depends_on = [
    google_project_service.apis,
    google_secret_manager_secret_iam_member.keys,
    google_secret_manager_secret_version.first,
    google_logging_project_exclusion.requests,
  ]
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  for_each = local.copies

  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.accounts[each.key].name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---- the addresses ---------------------------------------------------------------

# Two blocks, not for_each: the first switches Firebase on for the project, and the second
# has to wait for it.
module "hosting_live" {
  source = "../../_infra/modules/gcp-hosting"

  project_id            = var.project_id
  site_id               = local.copies.live.site
  domain_name           = local.copies.live.address
  redirect_domain_names = []

  providers = {
    google      = google
    google-beta = google-beta
  }
}

module "hosting_test" {
  source = "../../_infra/modules/gcp-hosting"

  project_id            = var.project_id
  site_id               = local.copies.test.site
  domain_name           = local.copies.test.address
  redirect_domain_names = []
  manage_project        = false

  providers = {
    google      = google
    google-beta = google-beta
  }

  depends_on = [module.hosting_live]
}

locals {
  # Each site's own hostname, the module's `default_url` without its scheme.
  cname_targets = {
    live = trimprefix(module.hosting_live.default_url, "https://")
    test = trimprefix(module.hosting_test.default_url, "https://")
  }
}

# The zone is csarko.sh's own Terraform's. Only these two names are owned here: its aws-dns
# module is not used, because that one owns the records of csarko.sh itself too.
data "aws_route53_zone" "site" {
  name = var.domain_name
}

resource "aws_route53_record" "hosting" {
  for_each = local.copies

  zone_id = data.aws_route53_zone.site.zone_id
  name    = each.value.address
  type    = "CNAME"
  ttl     = 300
  records = [local.cname_targets[each.key]]
}

# ---- the budget ------------------------------------------------------------------

# Alerts only: nothing stops at the amount. Off while billing_account_id is empty. The project has a second budget,
# made by hand in the console because the provider cannot express it. Leave it there: imported here, it would lose
# at the next apply what it is for.
resource "google_billing_budget" "project" {
  count    = var.billing_account_id != "" ? 1 : 0
  provider = google.billing

  billing_account = var.billing_account_id
  display_name    = var.project_id

  budget_filter {
    projects        = ["projects/${data.google_project.this.number}"]
    calendar_period = "MONTH"
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.monthly_budget_usd)
    }
  }

  threshold_rules {
    threshold_percent = 0.5
  }

  threshold_rules {
    threshold_percent = 1.0
  }

  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }

  depends_on = [google_project_service.apis]
}
