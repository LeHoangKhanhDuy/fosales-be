#!/bin/sh
# Restore only to a newly initialized project, never overwrite a running site.
set -eu
cd "$(dirname "$0")/.."
dir=${1:?Pass backup directory relative to FoSale-BE or absolute path}
dc() { sh deploy/compose.sh "$@"; }
(cd "$dir" && sha256sum -c SHA256SUMS)
[ -z "$(dc ps -q api)" ] || { echo 'API must be offline'; exit 1; }
dc up -d --wait db
tables=$(dc exec -T db psql -U fosales -d fosales -Atc "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')")
[ "$tables" = 0 ] || { echo 'Target database is not empty'; exit 1; }
dc run --rm --no-deps -T api sh -ec 'test -z "$(ls -A /app/uploads)" || { echo "Uploads not empty"; exit 1; }'
dc exec -T db pg_restore --single-transaction --no-owner --no-acl -U fosales -d fosales < "$dir/db.dump"
dc run --rm --no-deps -T api tar -C /app/uploads -xzf - < "$dir/uploads.tar.gz"
echo 'Restored. Run release.sh to check migrations and start the API.'
