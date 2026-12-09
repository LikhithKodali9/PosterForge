output "site_url" {
  description = "Open this in your browser"
  value       = "https://${aws_cloudfront_distribution.cdn.domain_name}"
}

output "site_bucket" {
  value = aws_s3_bucket.site.bucket
}

output "assets_bucket" {
  value = aws_s3_bucket.assets.bucket
}

output "distribution_id" {
  value = aws_cloudfront_distribution.cdn.id
}

output "api_gateway_url" {
  value = aws_apigatewayv2_api.http.api_endpoint
}

output "renderer_function" {
  value = aws_lambda_function.renderer.function_name
}
