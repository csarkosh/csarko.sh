# What the plan of the cloud project must hold. Every provider is a stand-in, so no run reaches a
# cloud: `terraform -chdir=accounts/_infra test`. Every run only plans (`terraform test` applies
# unless told otherwise), so that a provider added later and not stood in for makes nothing.

mock_provider "aws" {}

mock_provider "google" {
  override_data {
    target = data.google_project.this
    values = { number = "123456789012" }
  }
}

mock_provider "google" {
  alias = "billing"
}

mock_provider "google-beta" {}

# Every variable is stated here, so that an owner's terraform.tfvars changes nothing below, but
# `first_apply`: the runs check what it does when nobody sets it.
variables {
  project_id         = "csarko-accounts"
  region             = "us-west1"
  aws_region         = "us-west-1"
  domain_name        = "csarko.sh"
  monthly_budget_usd = 5
  billing_account_id = ""
  snapshot_caller    = "snapshot-caller@example.invalid"
}

run "a_later_apply" {
  command = plan

  # Each site with an address of its own, so that the two cannot be crossed unseen.
  override_module {
    target = module.hosting_live
    outputs = {
      site_id              = "csarko-accounts"
      default_url          = "https://live-site.example.invalid"
      custom_domain_state  = {}
      required_dns_updates = []
    }
  }

  override_module {
    target = module.hosting_test
    outputs = {
      site_id              = "csarko-accounts-test"
      default_url          = "https://test-site.example.invalid"
      custom_domain_state  = {}
      required_dns_updates = []
    }
  }

  # ---- keys ----

  assert {
    condition     = length(google_secret_manager_secret_version.first) == 0
    error_message = "a later apply would write the word unset over the keys"
  }

  assert {
    condition = { for k, s in google_secret_manager_secret.keys : k => s.secret_id } == {
      live = "accounts-keys"
      test = "accounts-test-keys"
    }
    error_message = "the two secrets are not the two named ones"
  }

  assert {
    condition = { for k, m in google_secret_manager_secret_iam_member.keys : k => "${m.member} ${m.role} ${m.secret_id}" } == {
      live = "serviceAccount:accounts@csarko-accounts.iam.gserviceaccount.com roles/secretmanager.secretAccessor accounts-keys"
      test = "serviceAccount:accounts-test@csarko-accounts.iam.gserviceaccount.com roles/secretmanager.secretAccessor accounts-test-keys"
    }
    error_message = "each service account reads its own secret and no other"
  }

  # ---- who may do what ----

  assert {
    condition = { for k, m in google_project_iam_member.data : k => "${m.member} ${m.role} ${m.condition[0].expression}" } == {
      live = "serviceAccount:accounts@csarko-accounts.iam.gserviceaccount.com roles/datastore.user resource.name == \"projects/csarko-accounts/databases/(default)\""
      test = "serviceAccount:accounts-test@csarko-accounts.iam.gserviceaccount.com roles/datastore.user resource.name == \"projects/csarko-accounts/databases/test\""
    }
    error_message = "each service account's data role must be limited to its own database"
  }

  assert {
    condition     = alltrue([for m in google_project_iam_member.data : length(m.condition) == 1 && m.condition[0].title != ""])
    error_message = "a data role without a titled condition"
  }

  assert {
    condition     = google_service_account.build.account_id == "accounts-build" && google_project_iam_member.build.role == "roles/run.builder" && google_project_iam_member.build.member == "serviceAccount:accounts-build@csarko-accounts.iam.gserviceaccount.com"
    error_message = "images must be built as an account of their own"
  }

  # ---- the services ----

  assert {
    condition = { for k, s in google_cloud_run_v2_service.accounts : k => "${s.name} ${s.location} ${s.template[0].service_account}" } == {
      live = "accounts us-west1 accounts@csarko-accounts.iam.gserviceaccount.com"
      test = "accounts-test us-west1 accounts-test@csarko-accounts.iam.gserviceaccount.com"
    }
    error_message = "each service runs as its own account, in us-west1"
  }

  # The settings written out as values; KEYS comes from the secret and is checked next.
  assert {
    condition = { for e in google_cloud_run_v2_service.accounts["live"].template[0].containers[0].env : e.name => e.value if length(e.value_source) == 0 } == {
      COPY                 = "live"
      GOOGLE_CLOUD_PROJECT = "csarko-accounts"
      FIRESTORE_DATABASE   = "(default)"
      SNAPSHOT_CALLER      = "snapshot-caller@example.invalid"
      SELF_URL             = "https://accounts-123456789012.us-west1.run.app"
    }
    error_message = "the live service's settings are wrong"
  }

  assert {
    condition = { for e in google_cloud_run_v2_service.accounts["test"].template[0].containers[0].env : e.name => e.value if length(e.value_source) == 0 } == {
      COPY                 = "test"
      GOOGLE_CLOUD_PROJECT = "csarko-accounts"
      FIRESTORE_DATABASE   = "test"
      SNAPSHOT_CALLER      = "snapshot-caller@example.invalid"
      SELF_URL             = "https://accounts-test-123456789012.us-west1.run.app"
    }
    error_message = "the test service's settings are wrong"
  }

  assert {
    condition = { for k, s in google_cloud_run_v2_service.accounts : k => join(" ", [
      for e in s.template[0].containers[0].env : "${e.name} ${e.value_source[0].secret_key_ref[0].secret} ${e.value_source[0].secret_key_ref[0].version}" if length(e.value_source) > 0
      ]) } == {
      live = "KEYS accounts-keys latest"
      test = "KEYS accounts-test-keys latest"
    }
    error_message = "KEYS must be the copy's own secret, latest version"
  }

  assert {
    condition = alltrue([for k, s in google_cloud_run_v2_service.accounts :
      s.template[0].scaling[0].min_instance_count == 0 &&
      s.template[0].scaling[0].max_instance_count == { live = 2, test = 1 }[k] &&
      s.template[0].timeout == "60s" &&
      s.template[0].containers[0].resources[0].cpu_idle == true &&
      s.template[0].containers[0].resources[0].limits == tomap({ cpu = "1", memory = "512Mi" })
    ])
    error_message = "a service must be 0 to 2 copies for live and 0 to 1 for test, 1 CPU, 512Mi, 60 s, and billed only while it answers"
  }

  assert {
    condition = alltrue([for s in google_cloud_run_v2_service.accounts :
      s.template[0].containers[0].startup_probe[0].http_get[0].path == "/health" &&
      s.template[0].containers[0].startup_probe[0].period_seconds == 1 &&
      s.template[0].containers[0].startup_probe[0].timeout_seconds == 1 &&
      s.template[0].containers[0].startup_probe[0].failure_threshold == 30
    ])
    error_message = "the startup check is on /health, once a second for 30 seconds"
  }

  assert {
    condition     = alltrue([for s in google_cloud_run_v2_service.accounts : s.ingress == "INGRESS_TRAFFIC_ALL" && s.deletion_protection == false])
    error_message = "Hosting's rewrite needs a service that takes all traffic"
  }

  assert {
    condition = { for k, m in google_cloud_run_v2_service_iam_member.public : k => "${m.name} ${m.role} ${m.member}" } == {
      live = "accounts roles/run.invoker allUsers"
      test = "accounts-test roles/run.invoker allUsers"
    }
    error_message = "both services take calls from anybody"
  }

  # ---- what is kept ----

  assert {
    condition     = google_logging_project_exclusion.requests.filter == "logName=\"projects/csarko-accounts/logs/run.googleapis.com%2Frequests\""
    error_message = "every request line, failed ones too, must be left out of the log"
  }

  assert {
    condition = alltrue([for d in [google_firestore_database.live, google_firestore_database.test] :
      d.type == "FIRESTORE_NATIVE" && d.location_id == "us-west1" && d.delete_protection_state == "DELETE_PROTECTION_ENABLED" && d.deletion_policy == "ABANDON"
    ])
    error_message = "a database without its protection"
  }

  assert {
    condition     = google_firestore_database.live.name == "(default)" && google_firestore_database.test.name == "test"
    error_message = "the databases are (default) and test"
  }

  assert {
    condition     = google_firestore_database.live.point_in_time_recovery_enablement == "POINT_IN_TIME_RECOVERY_ENABLED" && google_firestore_database.test.point_in_time_recovery_enablement == "POINT_IN_TIME_RECOVERY_DISABLED"
    error_message = "seven days of history on the live database only"
  }

  assert {
    condition = toset([for f in google_firestore_field.ttl : "${f.database} ${f.collection} ${f.field}"]) == toset([
      "(default) sessions endsAt",
      "(default) attempts endsAt",
      "(default) activity endsAt",
      "(default) deletions endsAt",
      "test sessions endsAt",
      "test attempts endsAt",
      "test activity endsAt",
      "test deletions endsAt",
    ])
    error_message = "both databases need the four time-to-live fields"
  }

  # An index_config block, even an empty one, would replace the field's indexes.
  assert {
    condition     = length(google_firestore_field.ttl) == 8 && alltrue([for f in google_firestore_field.ttl : length(f.ttl_config) == 1 && length(f.index_config) == 0])
    error_message = "eight time-to-live fields, and their indexes left alone"
  }

  assert {
    condition     = google_artifact_registry_repository.images.repository_id == "cloud-run-source-deploy" && google_artifact_registry_repository.images.location == "us-west1"
    error_message = "gcloud run deploy --source pushes to cloud-run-source-deploy"
  }

  assert {
    condition = { for p in google_artifact_registry_repository.images.cleanup_policies : p.id => p.action } == {
      "keep-recent"     = "KEEP"
      "delete-untagged" = "DELETE"
      "delete-old"      = "DELETE"
    }
    error_message = "old images would pile up"
  }

  # ---- addresses, outputs, money ----

  assert {
    condition = { for k, r in aws_route53_record.hosting : k => "${r.name} ${r.type}" } == {
      live = "accounts.csarko.sh CNAME"
      test = "accounts-test.csarko.sh CNAME"
    }
    error_message = "the two addresses need their records"
  }

  assert {
    condition = { for k, r in aws_route53_record.hosting : k => join(" ", r.records) } == {
      live = "live-site.example.invalid"
      test = "test-site.example.invalid"
    }
    error_message = "each address must lead to its own copy's site"
  }

  assert {
    condition     = output.default_url_live == "https://live-site.example.invalid" && output.default_url_test == "https://test-site.example.invalid"
    error_message = "the sites' own addresses are wrong in the outputs"
  }

  assert {
    condition = [output.project_id, output.region, output.service_live, output.service_test, output.site_live, output.site_test, output.url_live, output.url_test] == [
      "csarko-accounts", "us-west1", "accounts", "accounts-test", "csarko-accounts", "csarko-accounts-test", "https://accounts.csarko.sh", "https://accounts-test.csarko.sh",
    ]
    error_message = "the outputs the deploy script reads are wrong"
  }

  assert {
    condition     = output.service_url_live == "https://accounts-123456789012.us-west1.run.app" && output.service_url_test == "https://accounts-test-123456789012.us-west1.run.app" && output.keys_live == "accounts-keys" && output.keys_test == "accounts-test-keys"
    error_message = "the services' own addresses or secrets are wrong in the outputs"
  }

  assert {
    condition     = length(google_billing_budget.project) == 0
    error_message = "no budget can be made without a billing account"
  }
}

run "the_first_apply" {
  command = plan

  variables {
    first_apply = true
  }

  assert {
    condition = { for k, v in google_secret_manager_secret_version.first : k => "${v.secret_data} ${v.deletion_policy}" } == {
      live = "unset ABANDON"
      test = "unset ABANDON"
    }
    error_message = "a new project's services would find no version, or Google would be asked to destroy one"
  }

  # Asked here, of the real modules: in the first run a stand-in answers for them.
  assert {
    condition     = output.site_live == "csarko-accounts" && output.site_test == "csarko-accounts-test"
    error_message = "each hosting module must be given its own copy's site"
  }
}

run "with_a_billing_account" {
  command = plan

  variables {
    billing_account_id = "000000-000000-000000"
    monthly_budget_usd = 8
  }

  assert {
    condition     = length(google_billing_budget.project) == 1
    error_message = "a billed project needs its alarm"
  }

  assert {
    condition     = google_billing_budget.project[0].amount[0].specified_amount[0].units == "8" && google_billing_budget.project[0].amount[0].specified_amount[0].currency_code == "USD"
    error_message = "the budget is what monthly_budget_usd says, in dollars"
  }

  assert {
    condition     = [for t in google_billing_budget.project[0].threshold_rules : t.threshold_percent] == [0.5, 1.0, 1.0] && google_billing_budget.project[0].threshold_rules[2].spend_basis == "FORECASTED_SPEND"
    error_message = "warn at half, at the whole, and when the whole is forecast"
  }
}
