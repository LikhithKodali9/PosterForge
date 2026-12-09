# ---------------------------------------------------------------------------
# DynamoDB tables. PAY_PER_REQUEST = no servers, you pay per read/write
# (a hobby project costs cents per month, and the free tier covers a lot).
# ---------------------------------------------------------------------------
resource "aws_dynamodb_table" "users" {
  name         = "${var.project}-users"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }
  attribute {
    name = "email"
    type = "S"
  }

  # Lets us find a user by email at login.
  global_secondary_index {
    name            = "email-index"
    hash_key        = "email"
    projection_type = "ALL"
  }
}

resource "aws_dynamodb_table" "posters" {
  name         = "${var.project}-posters"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  attribute {
    name = "id"
    type = "S"
  }
  attribute {
    name = "ownerId"
    type = "S"
  }
  attribute {
    name = "visibility"
    type = "S"
  }
  attribute {
    name = "updatedAt"
    type = "S"
  }

  # "My posters", newest first.
  global_secondary_index {
    name            = "owner-index"
    hash_key        = "ownerId"
    range_key       = "updatedAt"
    projection_type = "ALL"
  }

  # The public gallery.
  global_secondary_index {
    name            = "visibility-index"
    hash_key        = "visibility"
    range_key       = "updatedAt"
    projection_type = "ALL"
  }

  point_in_time_recovery {
    enabled = true
  }
}

resource "aws_dynamodb_table" "likes" {
  name         = "${var.project}-likes"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userId"
  range_key    = "posterId"

  attribute {
    name = "userId"
    type = "S"
  }
  attribute {
    name = "posterId"
    type = "S"
  }
}
