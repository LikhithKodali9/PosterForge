variable "project" {
  description = "Name prefix for every resource"
  type        = string
  default     = "posterforge"
}

variable "region" {
  description = "AWS region to deploy to"
  type        = string
  default     = "us-east-1"
}

variable "api_zip_path" {
  description = "Zip of the Python API + dependencies (built by deploy.sh)"
  type        = string
  default     = "../build/api.zip"
}

variable "renderer_jar_path" {
  description = "Fat jar of the Java renderer (built by deploy.sh / mvn package)"
  type        = string
  default     = "../../renderer/target/posterforge-renderer.jar"
}

variable "sender_email" {
  description = "Email address welcome emails are sent from (Amazon SES verifies it: click the link AWS mails you). Leave empty to only log emails."
  type        = string
  default     = ""
}
