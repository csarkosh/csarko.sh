# The paid files: a private bucket that only its CloudFront distribution reads, and the
# distribution gives a file to nobody without a ticket the copy's own service has signed.
# accounts/tools/files.mjs fills the bucket, each title under its folder, the test copy's under test/.

# us-west-1 (the default provider) holds nothing else, so what the files cost can be told apart.
resource "aws_s3_bucket" "files" {
  bucket = "csarko-accounts-files"

  # What buyers paid for.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "files" {
  bucket                  = aws_s3_bucket.files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "files" {
  bucket = aws_s3_bucket.files.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "files" {
  bucket = aws_s3_bucket.files.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  bucket = aws_s3_bucket.files.id

  # The parts of an upload that stopped half-way are kept, and billed, until something removes them.
  rule {
    id     = "unfinished-uploads"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

data "aws_iam_policy_document" "files" {
  statement {
    sid       = "CloudFrontReadsFiles"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.files.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.files.arn]
    }
  }

  # With this, a name that is not there is answered 404; without it S3 says 403, as for a refusal.
  statement {
    sid       = "CloudFrontListsNames"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.files.arn]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.files.arn]
    }
  }

  statement {
    sid       = "HTTPSOnly"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.files.arn, "${aws_s3_bucket.files.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "files" {
  bucket     = aws_s3_bucket.files.id
  policy     = data.aws_iam_policy_document.files.json
  depends_on = [aws_s3_bucket_public_access_block.files]
}

# ---- who gets a file -------------------------------------------------------------

# A key pair for each copy. accounts/tools/keys.sh makes it: the private half goes into the copy's
# secret, and the public half is the committed file beside this one. A new pair takes the old one's
# place: its key is made first, under another name, then the group is pointed at it.
resource "aws_cloudfront_public_key" "files" {
  for_each = local.copies

  name_prefix = "accounts-files-${each.key}-"
  comment     = "Checks the tickets of the ${each.value.service} service"
  encoded_key = file("${path.module}/files-${each.key}.pub.pem")

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudfront_key_group" "files" {
  for_each = local.copies

  name  = "accounts-files-${each.key}"
  items = [aws_cloudfront_public_key.files[each.key].id]
}

# ---- the delivery ----------------------------------------------------------------

resource "aws_cloudfront_origin_access_control" "files" {
  name                              = "accounts-files"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_cloudfront_cache_policy" "files" {
  name = "Managed-CachingOptimized"
}

# Lets a title, on its own address, fetch a file and read it. Not one of the managed response headers
# policies: they leave Access-Control-Allow-Origin off as soon as a request carries a header they do not
# list, and browsers send `Priority` with every fetch. A policy of one's own is not in the free plan.
# To try it as a browser asks, send both: curl -H 'Origin: https://games.csarko.sh' -H 'Priority: u=1, i'
resource "aws_cloudfront_function" "files" {
  name    = "accounts-files-readable"
  comment = "Lets a title on another address read the files"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/files-readable.js")
}

# On CloudFront's free plan, which refuses or lacks price classes, logs, origin groups, Origin
# Shield and policies of one's own: none of them is set here.
resource "aws_cloudfront_distribution" "files" {
  comment         = "The paid files of accounts"
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  web_acl_id      = aws_wafv2_web_acl.files.arn

  origin {
    origin_id                = "files"
    domain_name              = aws_s3_bucket.files.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.files.id
  }

  # The live copy's files: everything that is not under test/.
  default_cache_behavior {
    target_origin_id       = "files"
    viewer_protocol_policy = "https-only"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    # The cache policy asks for it; a file stored with `br` passes through as it is.
    compress           = true
    cache_policy_id    = data.aws_cloudfront_cache_policy.files.id
    trusted_key_groups = [aws_cloudfront_key_group.files["live"].id]

    function_association {
      event_type   = "viewer-response"
      function_arn = aws_cloudfront_function.files.arn
    }
  }

  # A test ticket opens the test copy's files and no others.
  ordered_cache_behavior {
    path_pattern           = "test/*"
    target_origin_id       = "files"
    viewer_protocol_policy = "https-only"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.files.id
    trusted_key_groups     = [aws_cloudfront_key_group.files["test"].id]

    function_association {
      event_type   = "viewer-response"
      function_arn = aws_cloudfront_function.files.arn
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

# ---- the plan --------------------------------------------------------------------

# The free plan needs a firewall list of its own. CloudFront's lists and plans live in us-east-1.
resource "aws_wafv2_web_acl" "files" {
  provider = aws.global

  name        = "accounts-files"
  description = "The list the CloudFront plan needs for the paid files. It lets everything through."
  scope       = "CLOUDFRONT"

  default_action {
    allow {}
  }

  # No samples: a sample holds a visitor's address and the whole of what was asked for.
  visibility_config {
    cloudwatch_metrics_enabled = false
    metric_name                = "accounts-files"
    sampled_requests_enabled   = false
  }
}

# Leaving the plan: destroy the subscription first, then the firewall list, which costs money by
# itself. The free plan ends at once.
resource "aws_pricingplanmanager_subscription" "files" {
  provider = aws.global

  plan_family   = "CloudFront"
  plan_tier     = "FREE"
  resource_arns = [aws_cloudfront_distribution.files.arn, aws_wafv2_web_acl.files.arn]

  # Looked at by every apply.
  lifecycle {
    postcondition {
      condition     = self.status == "ACTIVE"
      error_message = "The free plan of the paid files is not ACTIVE: look at it in the CloudFront console before anything else."
    }
  }
}
