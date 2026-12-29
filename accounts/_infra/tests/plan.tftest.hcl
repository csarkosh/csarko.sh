# What the plan of the cloud project must hold. Every provider is a stand-in, so no run reaches a
# cloud: `terraform -chdir=accounts/_infra test`. Every run only plans (`terraform test` applies
# unless told otherwise), so that a provider added later and not stood in for makes nothing.

# A made-up policy document must still be JSON.
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
}

mock_provider "aws" {
  alias = "global"
}

mock_provider "aws" {
  alias = "mail"
}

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
  alert_email        = "alerts@example.invalid"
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

  assert {
    condition = { for k, s in google_cloud_run_v2_service.accounts : k => join(" ", sort([for e in s.template[0].containers[0].env : e.name])) } == {
      live = "COPY FILES_KEY_ID FILES_ORIGIN FIRESTORE_DATABASE GOOGLE_CLOUD_PROJECT KEYS MAIL_AUDIENCE MAIL_FROM MAIL_KNOWN MAIL_OTHER MAIL_ROLE MAIL_SET SELF_URL SNAPSHOT_CALLER"
      test = "COPY FILES_KEY_ID FILES_ORIGIN FIRESTORE_DATABASE GOOGLE_CLOUD_PROJECT KEYS MAIL_AUDIENCE MAIL_FROM MAIL_KNOWN MAIL_OTHER MAIL_ROLE MAIL_SET SELF_URL SNAPSHOT_CALLER"
    }
    error_message = "a service misses a setting, or has one too many"
  }

  # The settings written out as values; KEYS comes from the secret and is checked next. The three
  # left out are Amazon's to make up, and accounts/test/deploy.test.mjs says where they come from.
  assert {
    condition = { for e in google_cloud_run_v2_service.accounts["live"].template[0].containers[0].env : e.name => e.value if length(e.value_source) == 0 && !contains(["FILES_ORIGIN", "FILES_KEY_ID", "MAIL_ROLE"], e.name) } == {
      COPY                 = "live"
      GOOGLE_CLOUD_PROJECT = "csarko-accounts"
      FIRESTORE_DATABASE   = "(default)"
      SNAPSHOT_CALLER      = "snapshot-caller@example.invalid"
      SELF_URL             = "https://accounts-123456789012.us-west1.run.app"
      MAIL_AUDIENCE        = "https://accounts.csarko.sh/mail"
      MAIL_FROM            = "csarko.sh <codes@code.csarko.sh>"
      MAIL_SET             = "accounts-codes"
      MAIL_KNOWN           = "accounts-known"
      MAIL_OTHER           = "accounts-other"
    }
    error_message = "the live service's settings are wrong"
  }

  assert {
    condition = { for e in google_cloud_run_v2_service.accounts["test"].template[0].containers[0].env : e.name => e.value if length(e.value_source) == 0 && !contains(["FILES_ORIGIN", "FILES_KEY_ID", "MAIL_ROLE"], e.name) } == {
      COPY                 = "test"
      GOOGLE_CLOUD_PROJECT = "csarko-accounts"
      FIRESTORE_DATABASE   = "test"
      SNAPSHOT_CALLER      = "snapshot-caller@example.invalid"
      SELF_URL             = "https://accounts-test-123456789012.us-west1.run.app"
      MAIL_AUDIENCE        = "https://accounts-test.csarko.sh/mail"
      MAIL_FROM            = "csarko.sh <codes-test@code.csarko.sh>"
      MAIL_SET             = "accounts-codes"
      MAIL_KNOWN           = "accounts-test"
      MAIL_OTHER           = "accounts-test"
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
      for pair in setproduct(["(default)", "test"], ["sessions", "attempts", "activity", "deletions", "counts", "typed", "notices", "orders"]) : "${pair[0]} ${pair[1]} endsAt"
    ])
    error_message = "both databases need the eight time-to-live fields"
  }

  # An index_config block, even an empty one, would replace the field's indexes.
  assert {
    condition     = length(google_firestore_field.ttl) == 16 && alltrue([for f in google_firestore_field.ttl : length(f.ttl_config) == 1 && length(f.index_config) == 0])
    error_message = "sixteen time-to-live fields, and their indexes left alone"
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

  # ---- the paid files ----

  assert {
    condition     = aws_s3_bucket.files.bucket == "csarko-accounts-files" && output.files_bucket == "csarko-accounts-files"
    error_message = "the bucket is csarko-accounts-files, and the upload tool reads its name from the outputs"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.files.block_public_acls && aws_s3_bucket_public_access_block.files.block_public_policy && aws_s3_bucket_public_access_block.files.ignore_public_acls && aws_s3_bucket_public_access_block.files.restrict_public_buckets
    error_message = "all public access to the files must be blocked"
  }

  assert {
    condition     = aws_s3_bucket_ownership_controls.files.rule[0].object_ownership == "BucketOwnerEnforced" && one(aws_s3_bucket_server_side_encryption_configuration.files.rule).apply_server_side_encryption_by_default[0].sse_algorithm == "AES256"
    error_message = "the bucket owns what is in it, encrypted with Amazon's own key"
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.files.rule[0].status == "Enabled" && aws_s3_bucket_lifecycle_configuration.files.rule[0].abort_incomplete_multipart_upload[0].days_after_initiation == 7
    error_message = "unfinished uploads are removed after 7 days"
  }

  assert {
    condition = [for s in data.aws_iam_policy_document.files.statement : "${s.sid} ${coalesce(s.effect, "Allow")} ${join(",", s.actions)}"] == [
      "CloudFrontReadsFiles Allow s3:GetObject",
      "CloudFrontListsNames Allow s3:ListBucket",
      "HTTPSOnly Deny s3:*",
    ]
    error_message = "CloudFront reads and lists, and nothing goes over plain HTTP"
  }

  assert {
    condition     = { for k, key in aws_cloudfront_public_key.files : k => key.name_prefix } == { live = "accounts-files-live-", test = "accounts-files-test-" } && { for k, g in aws_cloudfront_key_group.files : k => g.name } == { live = "accounts-files-live", test = "accounts-files-test" }
    error_message = "a key and a group for each copy"
  }

  assert {
    condition     = aws_cloudfront_origin_access_control.files.origin_access_control_origin_type == "s3" && aws_cloudfront_origin_access_control.files.signing_behavior == "always" && aws_cloudfront_origin_access_control.files.signing_protocol == "sigv4"
    error_message = "CloudFront signs what it asks the bucket for"
  }

  assert {
    condition = alltrue([for b in concat(aws_cloudfront_distribution.files.default_cache_behavior, aws_cloudfront_distribution.files.ordered_cache_behavior) :
      b.viewer_protocol_policy == "https-only" &&
      b.allowed_methods == toset(["GET", "HEAD"]) &&
      b.cached_methods == toset(["GET", "HEAD"]) &&
      b.compress == true &&
      b.cache_policy_id == data.aws_cloudfront_cache_policy.files.id &&
      b.response_headers_policy_id == null &&
      [for f in b.function_association : f.event_type] == ["viewer-response"]
    ])
    error_message = "files are only read, over HTTPS, with the managed cache policy and the function that lets a title read them"
  }

  assert {
    condition     = data.aws_cloudfront_cache_policy.files.name == "Managed-CachingOptimized"
    error_message = "the managed policy is looked up by this name"
  }

  assert {
    condition     = aws_cloudfront_function.files.runtime == "cloudfront-js-2.0" && aws_cloudfront_function.files.publish
    error_message = "a function that is not published does nothing"
  }

  assert {
    condition     = [for b in aws_cloudfront_distribution.files.ordered_cache_behavior : b.path_pattern] == ["test/*"]
    error_message = "one path of its own, for the test copy's files"
  }

  assert {
    condition     = aws_cloudfront_distribution.files.enabled && aws_cloudfront_distribution.files.is_ipv6_enabled && aws_cloudfront_distribution.files.http_version == "http2and3" && aws_cloudfront_distribution.files.restrictions[0].geo_restriction[0].restriction_type == "none" && aws_cloudfront_distribution.files.viewer_certificate[0].cloudfront_default_certificate
    error_message = "IPv6, HTTP/2 and 3, every country, CloudFront's own certificate"
  }

  assert {
    condition     = length(aws_cloudfront_distribution.files.logging_config) == 0 && length(aws_cloudfront_distribution.files.origin_group) == 0 && aws_cloudfront_distribution.files.price_class == null && aws_cloudfront_distribution.files.aliases == null
    error_message = "the free plan takes no logs, origin groups or price class"
  }

  assert {
    condition     = aws_wafv2_web_acl.files.scope == "CLOUDFRONT" && length(aws_wafv2_web_acl.files.default_action[0].allow) == 1 && length(aws_wafv2_web_acl.files.rule) == 0
    error_message = "the firewall list allows everything and has no rule"
  }

  # The pattern of CreateWebACL's Description, which neither `validate` nor a stand-in checks.
  assert {
    condition     = can(regex("^[\\w+=:#@/,.-][\\w+=:#@/,.\\s-]+[\\w+=:#@/,.-]$", aws_wafv2_web_acl.files.description)) && length(aws_wafv2_web_acl.files.description) <= 256
    error_message = "AWS WAF would refuse the description of the firewall list: letters, digits, spaces and _+=:#@/,.- only, up to 256"
  }

  assert {
    condition     = aws_pricingplanmanager_subscription.files.plan_family == "CloudFront" && aws_pricingplanmanager_subscription.files.plan_tier == "FREE"
    error_message = "the distribution is on the free plan"
  }

  # ---- the mail ----

  assert {
    condition     = aws_sesv2_email_identity.codes.email_identity == "code.csarko.sh" && aws_sesv2_email_identity.codes.configuration_set_name == "accounts-codes" && aws_sesv2_email_identity.codes.dkim_signing_attributes[0].next_signing_key_length == "RSA_2048_BIT"
    error_message = "codes leave from code.csarko.sh, signed, through their configuration set"
  }

  assert {
    condition     = aws_sesv2_email_identity_mail_from_attributes.codes.mail_from_domain == "bounce.code.csarko.sh" && aws_sesv2_email_identity_feedback_attributes.codes.email_forwarding_enabled == false
    error_message = "MAIL FROM is bounce.code.csarko.sh, and the topic carries the bounces"
  }

  assert {
    condition     = length(aws_route53_record.codes_dkim) == 3 && alltrue([for r in aws_route53_record.codes_dkim : r.type == "CNAME"])
    error_message = "three DKIM records"
  }

  assert {
    condition     = "${aws_route53_record.codes_mx.name} ${aws_route53_record.codes_mx.type} ${join(",", aws_route53_record.codes_mx.records)}" == "bounce.code.csarko.sh MX 10 feedback-smtp.us-east-2.amazonses.com" && "${aws_route53_record.codes_spf.name} ${aws_route53_record.codes_spf.type} ${join(",", aws_route53_record.codes_spf.records)}" == "bounce.code.csarko.sh TXT v=spf1 include:amazonses.com -all"
    error_message = "the MAIL FROM name needs its MX and its SPF"
  }

  assert {
    condition     = toset([for t in aws_sesv2_tenant.codes : t.tenant_name]) == toset(["accounts-known", "accounts-other", "accounts-test"])
    error_message = "two tenants for live and one for test"
  }

  assert {
    condition = toset(keys(aws_sesv2_tenant_resource_association.codes)) == toset([
      "accounts-known/identity", "accounts-known/set", "accounts-other/identity", "accounts-other/set", "accounts-test/identity", "accounts-test/set",
    ])
    error_message = "each tenant sends with the identity and with the configuration set"
  }

  assert {
    condition     = { for k, a in aws_sesv2_tenant_resource_association.codes : k => a.tenant_name } == { for k in keys(aws_sesv2_tenant_resource_association.codes) : k => split("/", k)[0] }
    error_message = "an association under another tenant's name"
  }

  assert {
    condition     = aws_sns_topic.mail.name == "accounts-mail" && aws_sns_topic_subscription.mail.protocol == "email" && nonsensitive(aws_sns_topic_subscription.mail.endpoint) == "alerts@example.invalid"
    error_message = "bounces and warnings are mailed to alert_email"
  }

  assert {
    condition     = one(aws_sesv2_configuration_set_event_destination.mail.event_destination).matching_event_types == toset(["BOUNCE", "COMPLAINT"])
    error_message = "bounces and complaints are reported"
  }

  assert {
    condition     = [for s in data.aws_iam_policy_document.mail_topic.statement : "${join(",", s.actions)} ${join(",", one(s.principals).identifiers)}"] == ["sns:Publish ses.amazonaws.com", "sns:Publish events.amazonaws.com"]
    error_message = "only SES and EventBridge publish to the topic"
  }

  assert {
    condition     = one(aws_cloudwatch_event_target.sending.input_transformer).input_paths == tomap({ what = "$.detail-type", origin = "$.detail.data.origin", tenant = "$.resources[0]" })
    error_message = "the mail about a paused sender is told what happened, who did it and to which tenant"
  }

  assert {
    condition     = startswith(one(aws_cloudwatch_event_target.sending.input_transformer).input_template, "\"<what> (by <origin>): <tenant>\"\n")
    error_message = "the first line says who paused it"
  }

  assert {
    condition     = { for k, r in aws_iam_role.mail : k => r.name } == { live = "accounts-mail", test = "accounts-test-mail" }
    error_message = "a role for each service"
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
