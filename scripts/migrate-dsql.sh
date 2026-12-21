#!/usr/bin/env bash
# Run with the environment's migration role. Keep the signed URL local to this step.
set -euo pipefail

token=$(aws dsql generate-db-connect-admin-auth-token \
  --hostname "$DSQL_ENDPOINT" --region "$AWS_REGION" --expires-in 900)
if [[ -n "${GITHUB_ACTIONS:-}" ]]; then echo "::add-mask::$token"; fi
encoded=$(printf '%s' "$token" | python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.stdin.read(), safe=""))')
if [[ -n "${GITHUB_ACTIONS:-}" ]]; then echo "::add-mask::$encoded"; fi
export DATABASE_URL="postgresql://admin:${encoded}@${DSQL_ENDPOINT}/postgres?sslmode=verify-full"
export PGHOST="$DSQL_ENDPOINT" PGUSER=admin PGDATABASE=postgres PGSSLMODE=verify-full
export PGSSLROOTCERT="${PGSSLROOTCERT:-/etc/ssl/certs/ca-certificates.crt}"

PGPASSWORD="$token" psql -X -v ON_ERROR_STOP=1 -f scripts/ensure-app-role.sql
sqlx migrate run
if [[ "${1:-}" == "--grant-api" ]]; then
  PGPASSWORD="$token" psql -X -v ON_ERROR_STOP=1 -v api_role_arn="${API_ROLE_ARN:?}" -f scripts/grant-app-roles.sql
fi
