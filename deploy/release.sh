#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
dc() { sh deploy/compose.sh "$@"; }
dc config --quiet
dc build --pull
dc up -d --wait db
if [ -n "$(dc ps -q api)" ]; then
  dc stop api
  sh deploy/backup.sh
fi
dc run --rm --no-deps -T api npm run prisma:deploy
dc exec -T db psql -U fosales -d fosales -v ON_ERROR_STOP=1 < deploy/check-tenants.sql
dc up -d --wait --wait-timeout 150
dc ps
