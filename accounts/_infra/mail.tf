# The sender of the codes, and of the mail that confirms a refund: code.csarko.sh in Amazon SES,
# us-east-2 (the aws.mail provider). Its own identity, configuration set and tenants, apart from
# the rest of csarko.sh's mail (_infra/modules/aws-mail), after whose pattern it is made.

locals {
  mail_domain = "code.${var.domain_name}"

  mail_senders = { for k, copy in local.copies : k => "${copy.mail_sender}@${local.mail_domain}" }

  # The audience each service asks Google's token for, one a copy.
  mail_audiences = { for k, copy in local.copies : k => "https://${copy.address}/mail" }

  mail_tenants = toset(flatten([for copy in local.copies : values(copy.mail_tenants)]))
}

data "aws_caller_identity" "this" {}

# ---- what sends ------------------------------------------------------------------

# Nothing is set here about addresses that bounced or complained: a setting of the set would take
# the place of each tenant's own list, which `node accounts/tools/mail.mjs lists` switches on.
resource "aws_sesv2_configuration_set" "codes" {
  provider = aws.mail

  configuration_set_name = "accounts-codes"

  reputation_options {
    reputation_metrics_enabled = true
  }

  sending_options {
    sending_enabled = true
  }

  # Amazon reports empty delivery options for a set that has none, and every plan would remove them.
  lifecycle {
    ignore_changes = [delivery_options]
  }
}

resource "aws_sesv2_email_identity" "codes" {
  provider = aws.mail

  email_identity         = local.mail_domain
  configuration_set_name = aws_sesv2_configuration_set.codes.configuration_set_name

  # DKIM of its own: csarko.sh's DMARC rule holds for the names below it too.
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

resource "aws_sesv2_email_identity_mail_from_attributes" "codes" {
  provider = aws.mail

  email_identity   = aws_sesv2_email_identity.codes.email_identity
  mail_from_domain = "bounce.${local.mail_domain}"
  # Until the MX is seen, send with SES's own MAIL FROM rather than refuse: DKIM still aligns.
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

# The topic below carries bounces and complaints, so SES need not mail them to the sender.
resource "aws_sesv2_email_identity_feedback_attributes" "codes" {
  provider = aws.mail

  email_identity           = aws_sesv2_email_identity.codes.email_identity
  email_forwarding_enabled = false

  depends_on = [aws_sesv2_configuration_set_event_destination.mail]
}

resource "aws_route53_record" "codes_dkim" {
  count = 3

  zone_id = data.aws_route53_zone.site.zone_id
  name    = "${aws_sesv2_email_identity.codes.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${local.mail_domain}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_sesv2_email_identity.codes.dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
}

resource "aws_route53_record" "codes_mx" {
  zone_id = data.aws_route53_zone.site.zone_id
  name    = aws_sesv2_email_identity_mail_from_attributes.codes.mail_from_domain
  type    = "MX"
  ttl     = 300
  records = ["10 feedback-smtp.us-east-2.amazonses.com"]
}

resource "aws_route53_record" "codes_spf" {
  zone_id = data.aws_route53_zone.site.zone_id
  name    = aws_sesv2_email_identity_mail_from_attributes.codes.mail_from_domain
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com -all"]
}

resource "aws_sesv2_tenant" "codes" {
  provider = aws.mail
  for_each = local.mail_tenants

  tenant_name = each.value
}

# A tenant sends only with what is associated with it: the identity and the configuration set.
resource "aws_sesv2_tenant_resource_association" "codes" {
  provider = aws.mail
  for_each = {
    for pair in setproduct(local.mail_tenants, ["identity", "set"]) :
    "${pair[0]}/${pair[1]}" => { tenant = pair[0], resource = pair[1] }
  }

  tenant_name  = aws_sesv2_tenant.codes[each.value.tenant].tenant_name
  resource_arn = each.value.resource == "identity" ? aws_sesv2_email_identity.codes.arn : aws_sesv2_configuration_set.codes.arn
}

# ---- who may send ----------------------------------------------------------------

# One role a service, taken with a Google ID token of its own account, as
# _infra/modules/aws-costs does it for admin (which says why `oaud` is the audience): nothing
# long-lived is stored.
data "aws_iam_policy_document" "mail_trust" {
  for_each = local.copies

  statement {
    sid     = "GoogleServiceAccountWebIdentity"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = ["accounts.google.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "accounts.google.com:oaud"
      values   = [local.mail_audiences[each.key]]
    }

    condition {
      test     = "StringEquals"
      variable = "accounts.google.com:aud"
      values   = [google_service_account.run[each.key].unique_id]
    }

    condition {
      test     = "StringEquals"
      variable = "accounts.google.com:sub"
      values   = [google_service_account.run[each.key].unique_id]
    }
  }
}

resource "aws_iam_role" "mail" {
  for_each = local.copies

  name                 = "${each.value.service}-mail"
  description          = "Sends the codes of the ${each.value.service} service, assumed with its Google ID token."
  assume_role_policy   = data.aws_iam_policy_document.mail_trust[each.key].json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "mail" {
  for_each = local.copies

  statement {
    sid       = "SendItsCodes"
    actions   = ["ses:SendEmail"]
    resources = [aws_sesv2_email_identity.codes.arn, aws_sesv2_configuration_set.codes.arn]

    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [local.mail_senders[each.key]]
    }

    condition {
      test     = "StringEquals"
      variable = "ses:TenantName"
      values   = distinct(values(each.value.mail_tenants))
    }
  }

  # Has neither of the keys above, so it is held to the copy's tenants by their ARNs.
  statement {
    sid       = "SeeItsOwnLists"
    actions   = ["ses:GetSuppressedDestination"]
    resources = [for name in distinct(values(each.value.mail_tenants)) : aws_sesv2_tenant.codes[name].tenant_arn]
  }
}

resource "aws_iam_role_policy" "mail" {
  for_each = local.copies

  name   = "send-codes"
  role   = aws_iam_role.mail[each.key].id
  policy = data.aws_iam_policy_document.mail[each.key].json
}

# ---- what is told ----------------------------------------------------------------

resource "aws_sns_topic" "mail" {
  provider = aws.mail

  name = "accounts-mail"
}

data "aws_iam_policy_document" "mail_topic" {
  statement {
    sid       = "SESPublishesBouncesAndComplaints"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.mail.arn]

    principals {
      type        = "Service"
      identifiers = ["ses.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceAccount"
      values   = [data.aws_caller_identity.this.account_id]
    }
  }

  statement {
    sid       = "EventBridgePublishesPauses"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.mail.arn]

    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }

    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudwatch_event_rule.sending.arn]
    }
  }
}

resource "aws_sns_topic_policy" "mail" {
  provider = aws.mail

  arn    = aws_sns_topic.mail.arn
  policy = data.aws_iam_policy_document.mail_topic.json
}

# SNS mails a confirmation link; nothing arrives until it is clicked.
resource "aws_sns_topic_subscription" "mail" {
  provider = aws.mail

  topic_arn = aws_sns_topic.mail.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_sesv2_configuration_set_event_destination" "mail" {
  provider = aws.mail

  configuration_set_name = aws_sesv2_configuration_set.codes.configuration_set_name
  event_destination_name = "bounces-and-complaints"

  event_destination {
    enabled              = true
    matching_event_types = ["BOUNCE", "COMPLAINT"]

    sns_destination {
      topic_arn = aws_sns_topic.mail.arn
    }
  }

  depends_on = [aws_sns_topic_policy.mail]
}

# Amazon says on its default event bus when a tenant may no longer send, and when it may again.
resource "aws_cloudwatch_event_rule" "sending" {
  provider = aws.mail

  name        = "accounts-mail-sending"
  description = "A tenant of the codes stopped or started sending."
  event_pattern = jsonencode({
    source        = ["aws.ses"]
    "detail-type" = ["Sending Status Disabled", "Sending Status Enabled"]
    resources     = [for tenant in aws_sesv2_tenant.codes : tenant.tenant_arn]
  })
}

# For an email, SNS takes a template of quoted lines and nothing else.
resource "aws_cloudwatch_event_target" "sending" {
  provider = aws.mail

  rule = aws_cloudwatch_event_rule.sending.name
  arn  = aws_sns_topic.mail.arn

  input_transformer {
    input_paths = {
      what   = "$.detail-type"
      origin = "$.detail.data.origin"
      tenant = "$.resources[0]"
    }

    input_template = <<-EOT
      "<what> (by <origin>): <tenant>"
      "If it is stopped and should send again:"
      "aws sesv2 update-reputation-entity-customer-managed-status --region us-east-2 --reputation-entity-type RESOURCE --reputation-entity-reference <tenant> --sending-status REINSTATED"
      "Amazon and you can each pause it. A pause by AWS_SES ends only through Amazon's support."
    EOT
  }
}
