### Task 6: The Terraform module and its wiring

**Files:**
- Create: `_infra/modules/aws-mail/main.tf`, `identity.tf`, `receiving.tf`, `storage.tf`, `lambda.tf`, `dns.tf`, `variables.tf`, `outputs.tf`
- Modify: `_infra/main.tf` (providers block, new `provider "aws" { alias = "mail" }`, `txt_records`, `module "aws_mail"`), `_infra/variables.tf`, `_infra/outputs.tf`, `_infra/terraform.tfvars.example`, `_infra/modules/aws-dns/main.tf:12-15` (the comment), `AGENTS.md` (table row for `mail/`, the DNS section's MX sentences).

**Interfaces:**
- Module variables: `domain` (string), `zone_name` (string), `owner_address` (string, `sensitive = true`), `lambda_source_dir` (string, path to `mail/lambda`), `retention_days` (number, default 365), `protected_aliases` (list(string), default `[]`), `manage_apex_mx` (bool, default false), `trial_subdomain` (string, default `""`), `cutover_complete` (bool, default false), `rollback_mx` (list(string), default the five Google hosts with priorities, documented as the rollback value), `name` (string, default `"mail"`).
- Module outputs: `table_name`, `bucket`, `function_name`, `configuration_set`, `apex_spf_value` (`"v=spf1 include:amazonses.com include:_spf.google.com -all"` until `cutover_complete`, then without Google), `dkim_tokens`, `skill_policy_arn`, `owner_identity_status`.
- Root: `provider "aws" { alias = "mail"; region = "us-east-2" }`; `hashicorp/archive ~> 2.0` added to `required_providers`; `module "aws_mail"` with `providers = { aws = aws.mail }`; the apex `txt_records` list gains `module.aws_mail.apex_spf_value` with a comment; root variables `mail_owner_address` (sensitive, no default), `mail_manage_apex_mx` (false), `mail_trial_subdomain` (`"test"`), `mail_cutover_complete` (false), `mail_protected_aliases` (`[]`), `mail_retention_days` (365); root outputs prefixed `mail_` for each module output.

Resources, by file:
- `identity.tf`: `aws_sesv2_email_identity.domain` (`email_identity = var.domain`, `dkim_signing_attributes { next_signing_key_length = "RSA_2048_BIT" }`, `configuration_set_name`), `aws_sesv2_email_identity_mail_from_attributes.domain` (`mail_from_domain = "bounce.${var.domain}"`, `behavior_on_mx_failure = "REJECT_MESSAGE"`), `aws_sesv2_email_identity.owner` (`email_identity = var.owner_address`), `aws_sesv2_configuration_set.this` (name `var.name`, `reputation_options { reputation_metrics_enabled = true }`), `aws_sns_topic.events`, `aws_sns_topic_subscription.owner` (protocol `email`, endpoint `var.owner_address`), `aws_sesv2_configuration_set_event_destination.bounces` (`matching_event_types = ["BOUNCE", "COMPLAINT"]`, `sns_destination`).
- `storage.tf`: `aws_s3_bucket.mail` (`bucket = "${replace(var.domain, ".", "-")}-${var.name}"`), `aws_s3_bucket_public_access_block` (all four true), `aws_s3_bucket_server_side_encryption_configuration` (AES256), `aws_s3_bucket_lifecycle_configuration` (two rules, prefixes `raw/` and `sent/`, `expiration { days = var.retention_days }`), `aws_s3_bucket_policy` allowing `ses.amazonaws.com` `s3:PutObject` on `raw/*` with the condition the current SES receiving docs give (`AWS:SourceAccount` = the account id and `AWS:SourceArn` = the receipt rule's ARN, `arn:aws:ses:<region>:<account>:receipt-rule-set/<name>:receipt-rule/<name>-all`); `aws_dynamodb_table.mail` (`billing_mode = "PAY_PER_REQUEST"`, hash `pk`, range `sk`, attributes `pk`, `sk`, `message_id`, `pair`, GSI `by-id` hash `message_id` projection ALL, GSI `by-pair` hash `pair` projection ALL, `ttl { attribute_name = "expires" enabled = true }`); `aws_dynamodb_table_item` for each of `postmaster`, `abuse` (state `forward`, `protected` true, note "RFC 2142") and `dmarc` (state `archive`, `protected` true) and each `var.protected_aliases` (state `forward`, `protected` true), with `lifecycle { ignore_changes = [item] }` so counts and state changes made at runtime are not reverted.
- `lambda.tf`: `data "archive_file"` of `var.lambda_source_dir` excluding `__pycache__`, `aws_iam_role.lambda` (trust `lambda.amazonaws.com`), `aws_iam_role_policy.lambda` (logs; `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on the bucket's objects; `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query` on the table and its indexes; `ses:SendEmail`, `ses:SendRawEmail` with `Condition { StringLike = { "ses:FromAddress" = "*@${var.domain}" } }`), `aws_lambda_function.inbound` (`runtime = "python3.13"`, `handler = "inbound.handler"`, `memory_size = 256`, `timeout = 60`, environment `MAIL_DOMAIN`, `MAIL_OWNER`, `MAIL_BUCKET`, `MAIL_TABLE`, `MAIL_CONFIG_SET`), `aws_cloudwatch_log_group` with `retention_in_days = 30`, `aws_lambda_permission.ses` (`principal = "ses.amazonaws.com"`, `source_account`); `aws_iam_policy.skill` named `${var.name}-skill` (read the bucket and write `sent/*`; `dynamodb:GetItem`, `Query`, `Scan` on the table and indexes, `dynamodb:UpdateItem` and `PutItem` on the table; `ses:SendEmail`/`SendRawEmail` with the same `FromAddress` condition, `lambda:InvokeFunction` on the function, `ses:GetAccount`, `ses:GetSendQuota`), not attached.
- `receiving.tf`: `aws_ses_receipt_rule_set.this` (`var.name`), `aws_ses_active_receipt_rule_set.this`, `aws_ses_receipt_rule.all` (`recipients = [var.domain]`, `enabled = true`, `scan_enabled = true`, `tls_policy = "Optional"`, `s3_action { bucket_name, object_key_prefix = "raw/", position = 1 }`, `lambda_action { function_arn, invocation_type = "Event", position = 2 }`, `depends_on = [aws_lambda_permission.ses, aws_s3_bucket_policy.mail]`).
- `dns.tf`: `data "aws_route53_zone"`; `aws_route53_record.apex_mx` (`count = var.manage_apex_mx ? 1 : 0`, `records = ["10 inbound-smtp.us-east-2.amazonaws.com"]`, `ttl = 300`, `allow_overwrite = true`); `aws_route53_record.trial_mx` (`count = var.trial_subdomain != "" ? 1 : 0`, name `${var.trial_subdomain}.${var.domain}`); `aws_route53_record.dkim` (`count = 3`, CNAME `${token}._domainkey.${var.domain}` to `${token}.dkim.amazonses.com`); `aws_route53_record.mail_from_mx` (`10 feedback-smtp.us-east-2.amazonses.com`) and `aws_route53_record.mail_from_txt` (`"v=spf1 include:amazonses.com -all"`) on `bounce.${var.domain}`; `aws_route53_record.dmarc` on `_dmarc.${var.domain}` with `"v=DMARC1; p=${var.cutover_complete ? "quarantine" : "none"}; rua=mailto:dmarc@${var.domain}"`. The region in the two SES hostnames comes from `data "aws_region"`.

- [ ] **Step 1: Write the module files** as listed. Each file opens with a comment of the kind `aws-costs/main.tf` carries: what it is for, what it costs, the spec section.

- [ ] **Step 2: Wire the root**: provider alias, archive provider, module call (`domain = var.domain_name`, `zone_name = var.dns_zone_name`, `owner_address = var.mail_owner_address`, `lambda_source_dir = "${path.root}/../mail/lambda"`, the five `mail_*` variables), SPF in `txt_records`, variables, outputs, `terraform.tfvars.example` entries (`mail_owner_address = "you@example.com"`, the flags commented with their cutover meaning).

- [ ] **Step 3: Validate**

Run: `cd ~/Projects/csarko.sh && terraform -chdir=_infra init -upgrade && terraform -chdir=_infra validate`
Expected: `Success! The configuration is valid.`

- [ ] **Step 4: Plan**

Run: `terraform -chdir=_infra plan -out=/tmp/mail.plan | tail -40`
Expected: only additions, all inside `module.aws_mail`, plus one in-place update of `module.aws_dns.aws_route53_record.txt` adding exactly the SPF value, and no change to any other resource. The plan must show `0 to destroy`.

- [ ] **Step 5: Update the DNS rules in words**: in `_infra/modules/aws-dns/main.tf` replace the "(Google Workspace mail)" sentence with "the apex MX is `aws-mail`'s"; in `AGENTS.md`, the DNS bullet's "the apex MX records are Google Workspace mail (never touch them)" becomes a sentence saying the MX, DKIM, MAIL FROM and DMARC records are `_infra/modules/aws-mail`'s since the cutover date (fill the date in Task 9), and the table gains a `mail/` row pointing at the spec.

- [ ] **Step 6: Commit**

```bash
git add _infra AGENTS.md
git commit -m "Mail: the aws-mail Terraform module, wired with the trial MX and no apex change"
```

---

