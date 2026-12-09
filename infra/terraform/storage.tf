# ---------------------------------------------------------------------------
# S3: one bucket for the static website, one for user files (poster JSON +
# thumbnails). Both are PRIVATE; only CloudFront can read them (via OAC).
# ---------------------------------------------------------------------------
resource "random_id" "suffix" {
  byte_length = 3
}

locals {
  name   = "${var.project}-${random_id.suffix.hex}"
  suffix = random_id.suffix.hex
}

resource "aws_s3_bucket" "site" {
  bucket        = "${local.name}-site"
  force_destroy = true
}

resource "aws_s3_bucket" "assets" {
  bucket        = "${local.name}-assets"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_public_access_block" "assets" {
  bucket                  = aws_s3_bucket.assets.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "assets" {
  bucket = aws_s3_bucket.assets.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# Allow CloudFront (and only our distribution) to read the buckets.
data "aws_iam_policy_document" "cf_read" {
  for_each = { site = aws_s3_bucket.site.arn, assets = aws_s3_bucket.assets.arn }
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${each.value}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.cdn.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = data.aws_iam_policy_document.cf_read["site"].json
}

resource "aws_s3_bucket_policy" "assets" {
  bucket = aws_s3_bucket.assets.id
  policy = data.aws_iam_policy_document.cf_read["assets"].json
}
