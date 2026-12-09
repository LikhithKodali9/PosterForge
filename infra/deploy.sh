#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# One-command AWS deploy for PosterForge.
#
# Needs: AWS CLI v2 (logged in: `aws configure` or `aws sso login`),
#        Terraform >= 1.5, Python 3.12, Java 17+ and Maven.
#
# What it does:
#   1. builds the Java renderer jar (runs its tests too)
#   2. packages the Python API + dependencies into a Lambda zip
#   3. terraform apply (S3, CloudFront, DynamoDB, Lambda, API Gateway)
#   4. uploads the frontend to S3 with a config.js pointing at the API
#   5. clears the CloudFront cache and prints your live URL
#
# Usage:   ./infra/deploy.sh            (from the repo root)
#          ./infra/deploy.sh destroy    (delete everything again)
# ---------------------------------------------------------------------------
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF="$ROOT/infra/terraform"
BUILD="$ROOT/infra/build"

if [[ "${1:-}" == "destroy" ]]; then
  terraform -chdir="$TF" destroy
  exit 0
fi

echo "==> 1/5 Building Java renderer"
(cd "$ROOT/renderer" && mvn -q -B package)

echo "==> 2/5 Packaging Python API for Lambda"
rm -rf "$BUILD" && mkdir -p "$BUILD/api"
# Download Linux wheels that match the Lambda runtime, even if you are on Mac/Windows.
python3 -m pip install -q -r "$ROOT/backend/requirements.txt" -t "$BUILD/api" \
  --platform manylinux2014_x86_64 --implementation cp --python-version 3.12 --only-binary=:all:
cp -r "$ROOT/backend/app" "$ROOT/backend/lambda_handler.py" "$BUILD/api/"
(cd "$BUILD/api" && find . -name "__pycache__" -prune -exec rm -rf {} + && zip -qr ../api.zip .)

echo "==> 3/5 Creating AWS resources with Terraform"
terraform -chdir="$TF" init -input=false
terraform -chdir="$TF" apply -input=false -auto-approve
SITE_URL=$(terraform -chdir="$TF" output -raw site_url)
SITE_BUCKET=$(terraform -chdir="$TF" output -raw site_bucket)
DIST_ID=$(terraform -chdir="$TF" output -raw distribution_id)

echo "==> 4/5 Uploading frontend"
mkdir -p "$BUILD/site"
cp -r "$ROOT/frontend/." "$BUILD/site/"
rm -f "$BUILD/site/config.docker.js"
# Same domain for the site and the API (CloudFront routes /api/* to Lambda).
cat > "$BUILD/site/js/config.js" <<JS
window.PF_CONFIG = { apiBase: '${SITE_URL}' };
JS
aws s3 sync "$BUILD/site" "s3://$SITE_BUCKET" --delete

echo "==> 5/5 Clearing CloudFront cache"
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*" >/dev/null

echo ""
echo "PosterForge is live at: $SITE_URL"
echo "(A brand-new CloudFront distribution can take ~5 minutes to start serving.)"
