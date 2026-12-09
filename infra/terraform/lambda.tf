# ---------------------------------------------------------------------------
# Two Lambda functions:
#   api      - Python FastAPI app (via Mangum), behind API Gateway
#   renderer - Java service that draws posters to PNG, invoked by the API
# ---------------------------------------------------------------------------
resource "random_password" "jwt" {
  length  = 48
  special = false
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# ---------- Java renderer ----------
resource "aws_iam_role" "renderer" {
  name               = "${var.project}-renderer-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy_attachment" "renderer_logs" {
  role       = aws_iam_role.renderer.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_lambda_function" "renderer" {
  function_name    = "${var.project}-renderer"
  role             = aws_iam_role.renderer.arn
  runtime          = "java21"
  handler          = "dev.posterforge.renderer.LambdaHandler::handleRequest"
  filename         = var.renderer_jar_path
  source_code_hash = filebase64sha256(var.renderer_jar_path)
  memory_size      = 1536 # more memory = more CPU = faster renders
  timeout          = 30
  environment {
    variables = { JAVA_TOOL_OPTIONS = "-Djava.awt.headless=true -XX:+TieredCompilation -XX:TieredStopAtLevel=1" }
  }
  snap_start {
    apply_on = "PublishedVersions" # faster Java cold starts
  }
}

resource "aws_cloudwatch_log_group" "renderer" {
  name              = "/aws/lambda/${aws_lambda_function.renderer.function_name}"
  retention_in_days = 14
}

# ---------- Python API ----------
resource "aws_iam_role" "api" {
  name               = "${var.project}-api-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy_attachment" "api_logs" {
  role       = aws_iam_role.api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# Least privilege: the API may only touch OUR tables, OUR bucket and OUR renderer.
data "aws_iam_policy_document" "api" {
  statement {
    actions = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"]
    resources = flatten([
      for t in [aws_dynamodb_table.users, aws_dynamodb_table.posters, aws_dynamodb_table.likes] : [t.arn, "${t.arn}/index/*"]
    ])
  }
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.assets.arn}/*"]
  }
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.renderer.arn]
  }
  # Welcome emails through Amazon SES (only used when var.sender_email is set)
  statement {
    actions   = ["ses:SendEmail", "ses:SendRawEmail"]
    resources = ["*"]
  }
}

# Amazon SES: AWS emails a confirmation link to this address before it can send.
# New SES accounts are in the "sandbox": they can only send TO verified addresses
# until you request production access in the SES console.
resource "aws_ses_email_identity" "sender" {
  count = var.sender_email == "" ? 0 : 1
  email = var.sender_email
}

resource "aws_iam_role_policy" "api" {
  name   = "${var.project}-api-access"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api.json
}

resource "aws_lambda_function" "api" {
  function_name    = "${var.project}-api"
  role             = aws_iam_role.api.arn
  runtime          = "python3.12"
  handler          = "lambda_handler.handler"
  filename         = var.api_zip_path
  source_code_hash = filebase64sha256(var.api_zip_path)
  memory_size      = 512
  timeout          = 30
  environment {
    variables = {
      STORAGE_BACKEND   = "aws"
      USERS_TABLE       = aws_dynamodb_table.users.name
      POSTERS_TABLE     = aws_dynamodb_table.posters.name
      LIKES_TABLE       = aws_dynamodb_table.likes.name
      ASSETS_BUCKET     = aws_s3_bucket.assets.bucket
      ASSETS_BASE_URL   = "https://${aws_cloudfront_distribution.cdn.domain_name}"
      RENDERER_MODE     = "lambda"
      RENDERER_FUNCTION = aws_lambda_function.renderer.function_name
      JWT_SECRET        = random_password.jwt.result
      CORS_ORIGINS      = "https://${aws_cloudfront_distribution.cdn.domain_name}"
      EMAIL_MODE        = var.sender_email == "" ? "console" : "ses"
      EMAIL_FROM        = var.sender_email
      SITE_URL          = "https://${aws_cloudfront_distribution.cdn.domain_name}/"
    }
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${aws_lambda_function.api.function_name}"
  retention_in_days = 14
}

# ---------- API Gateway (HTTP API) ----------
resource "aws_apigatewayv2_api" "http" {
  name          = "${var.project}-http"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "all" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_burst_limit = 50 # basic protection against abuse
    throttling_rate_limit  = 25
  }
}

resource "aws_lambda_permission" "apigw" {
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}
