#!/usr/bin/env bash
# Build the PostgreSQL schema SQLx inspects for offline query metadata.
set -euo pipefail
migrations_dir=$(mktemp -d)
trap 'rm -rf "$migrations_dir"' EXIT
for migration in migrations/*.sql; do
  sed 's/INDEX ASYNC/INDEX/g' "$migration" > "$migrations_dir/${migration##*/}"
done
psql -X "${DATABASE_URL:?}" -v ON_ERROR_STOP=1 -f scripts/ensure-app-role.sql
sqlx migrate run --source "$migrations_dir"
