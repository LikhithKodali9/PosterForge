# Deploying PosterForge to AWS

This guide deploys the whole stack into **your own** AWS account with one script.
Never commit AWS keys to Git. The script uses the credentials from `aws configure`.

## What gets created

S3 (2 buckets), CloudFront (1 distribution), DynamoDB (3 tables), Lambda (Python API + Java renderer), API Gateway (HTTP API), IAM roles and CloudWatch log groups. All of it is defined in `infra/terraform/`.

## Cost

For a portfolio project with little traffic this is usually **$0 to $1 per month**. Lambda, DynamoDB on-demand, S3 and CloudFront all have free tiers, and nothing runs while nobody is using it. Set a [billing alarm](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/monitor_estimated_charges_with_cloudwatch.html) anyway, and run `./infra/deploy.sh destroy` when you're done showing it.

## 1. Install the tools

| Tool | Check |
|---|---|
| AWS CLI v2 | `aws --version` |
| Terraform 1.5+ | `terraform -version` |
| Python 3.12 | `python3 --version` |
| Java 17+ and Maven | `java -version`, `mvn -v` |

## 2. Give the CLI access to your account

1. In the AWS console, open **IAM → Users → Create user** (for example `posterforge-deployer`).
2. For learning, attach `AdministratorAccess`. In a real job you'd scope this down.
3. Open the user → **Security credentials → Create access key → Command Line Interface**.
4. Run `aws configure` and paste the key, the secret, and a region such as `us-east-1`.
5. Check it works: `aws sts get-caller-identity`.

## 3. Deploy

From the repository root:

```bash
./infra/deploy.sh
```

The script:
1. builds the Java renderer (`mvn package`, which also runs its tests),
2. downloads Linux versions of the Python packages and zips the API for Lambda,
3. runs `terraform init` and `terraform apply`,
4. uploads `frontend/` to S3 with a `config.js` that points at your API,
5. clears the CloudFront cache and prints your URL.

The first deploy takes about 5 to 10 minutes, mostly CloudFront. Then open the printed `https://xxxx.cloudfront.net` and put it in the README as your live link.

## 4. Update after code changes

Run `./infra/deploy.sh` again. Terraform only changes what changed.

## 5. Tear down

```bash
./infra/deploy.sh destroy
```

## Troubleshooting

| Problem | Fix |
|---|---|
| `AccessDenied` during apply | Your IAM user is missing permissions. Use AdministratorAccess while learning. |
| Site shows old files | Wait a minute for the CloudFront invalidation, then hard-refresh (Ctrl+Shift+R). |
| `/api/health` says `"renderer": "down"` locally | Start the Java renderer, or set `RENDERER_MODE=off`. Thumbnails then come from the browser. |
| Logs | `aws logs tail /aws/lambda/posterforge-api --follow` |
| Live mode only syncs between tabs on AWS | Expected: API Gateway HTTP APIs don't support WebSockets. See "Live collaboration" in ARCHITECTURE.md for the upgrade path. |
