#!/usr/bin/env bash
# Deploy Knock Twice to AWS: one EC2 instance behind CloudFront (HTTPS + WebSocket).
#
#   scripts/deploy-aws.sh            build, upload, create or update the stack, verify
#   scripts/deploy-aws.sh --destroy  delete the stack and the release bucket
#
# Needs: aws CLI signed in (aws login), node 22, pnpm. Region comes from AWS_REGION
# (default ap-southeast-2; some organisations restrict which regions are allowed).
set -euo pipefail

REGION="${AWS_REGION:-ap-southeast-2}"
STACK="${STACK_NAME:-knock-twice}"
export AWS_PAGER="" AWS_DEFAULT_REGION="$REGION"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY="releases/current.tgz"

say() { printf '\n== %s\n' "$*"; }

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="${ARTIFACT_BUCKET:-knock-twice-release-${ACCOUNT}-${REGION}}"
say "Account $ACCOUNT, region $REGION, stack $STACK"

if [[ "${1:-}" == "--destroy" ]]; then
  say "Deleting stack (the distribution takes a few minutes)"
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
  if aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
    aws s3 rm "s3://$BUCKET" --recursive --only-show-errors
    aws s3api delete-bucket --bucket "$BUCKET"
  fi
  say "Removed"
  exit 0
fi

say "Build"
(cd "$ROOT" && pnpm install --frozen-lockfile >/dev/null && pnpm -r build >/dev/null)
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/server" "$STAGE/web"
cp "$ROOT"/apps/server/dist/index.js "$ROOT"/apps/server/dist/index.js.map "$ROOT"/apps/server/dist/package.json "$STAGE/server/"
cp -R "$ROOT"/apps/web/dist/. "$STAGE/web/"
cp "$ROOT/LICENSE" "$STAGE/"
tar -C "$STAGE" -czf "$STAGE/release.tgz" server web LICENSE
echo "release: $(du -h "$STAGE/release.tgz" | cut -f1)"

say "Release bucket s3://$BUCKET (private, encrypted)"
if ! aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  aws s3api create-bucket --bucket "$BUCKET" \
    --create-bucket-configuration "LocationConstraint=$REGION" >/dev/null
  aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-encryption --bucket "$BUCKET" --server-side-encryption-configuration \
    '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
  aws s3api put-bucket-tagging --bucket "$BUCKET" --tagging 'TagSet=[{Key=Project,Value=knock-twice}]'
fi
aws s3 cp "$STAGE/release.tgz" "s3://$BUCKET/$KEY" --only-show-errors

STATUS="$(aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo NONE)"
if [[ "$STATUS" == "ROLLBACK_COMPLETE" ]]; then
  say "Removing the failed first attempt"
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
  STATUS=NONE
fi
if [[ "$STATUS" != "NONE" ]]; then
  say "Stack exists: rolling the new release onto the instance"
  IID="$(aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text)"
  # The template itself may have changed too; apply it first (parameters unchanged).
  aws cloudformation deploy --stack-name "$STACK" --template-file "$ROOT/infra/cloudformation/knock-twice.yaml" \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset >/dev/null
  CMD="$(aws ssm send-command --instance-ids "$IID" --document-name AWS-RunShellScript \
    --parameters "commands=[\"/usr/local/bin/knock-update $BUCKET $KEY\"]" \
    --query Command.CommandId --output text)"
  aws ssm wait command-executed --command-id "$CMD" --instance-id "$IID"
  aws ssm get-command-invocation --command-id "$CMD" --instance-id "$IID" --query StandardOutputContent --output text
else
  say "Create stack"
  VPC="$(aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)"
  [[ "$VPC" != "None" ]] || { echo "No default VPC in $REGION; pass one with VPC_ID and SUBNET_ID"; exit 1; }
  SUBNET="${SUBNET_ID:-$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=$VPC" Name=default-for-az,Values=true \
    --query 'Subnets[0].SubnetId' --output text)}"
  PL="$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
    --query 'PrefixLists[0].PrefixListId' --output text)"
  echo "vpc $VPC subnet $SUBNET cloudfront prefix list $PL"
  aws cloudformation deploy --stack-name "$STACK" --template-file "$ROOT/infra/cloudformation/knock-twice.yaml" \
    --capabilities CAPABILITY_IAM \
    --parameter-overrides "VpcId=${VPC_ID:-$VPC}" "SubnetId=$SUBNET" "CloudFrontPrefixListId=$PL" \
      "ArtifactBucket=$BUCKET" "ArtifactKey=$KEY" "InstanceType=${INSTANCE_TYPE:-t4g.micro}" \
    --tags Project=knock-twice ManagedBy=cloudformation
fi

URL="$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" --output text)"
say "Waiting for $URL/api/health"
wait_healthy() {
  for i in $(seq 1 60); do
    curl -fsS -m 8 "$URL/api/health" >/dev/null 2>&1 && return 0
    sleep 10
  done
  return 1
}
if wait_healthy; then
  # Absolute og:image URLs for link previews need the public origin, which exists only after the stack does.
  IID="$(aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text)"
  CMD="$(aws ssm send-command --instance-ids "$IID" --document-name AWS-RunShellScript \
    --parameters "commands=[\"grep -q '^PUBLIC_URL=$URL\$' /etc/knock-twice.env || { sed -i '/^PUBLIC_URL=/d' /etc/knock-twice.env; echo 'PUBLIC_URL=$URL' >> /etc/knock-twice.env; systemctl restart knock-twice; }\"]" \
    --query Command.CommandId --output text)"
  aws ssm wait command-executed --command-id "$CMD" --instance-id "$IID"
fi
if wait_healthy; then
  curl -fsS "$URL/api/health"; echo
  say "Live: $URL"
  exit 0
fi
echo "Not healthy after 10 minutes. Read the boot log with:"
echo "  aws ssm start-session --target <instance id>   then   sudo cat /var/log/knock-twice-bootstrap.log"
exit 1
