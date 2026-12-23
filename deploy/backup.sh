#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
dc() { sh deploy/compose.sh "$@"; }
umask 077
mkdir -p backups
dest="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$dest"
dc exec -T db pg_dump -U fosales -d fosales -Fc --no-acl > "$dest/db.dump"
dc exec -T db pg_restore --list < "$dest/db.dump" > /dev/null
dc run --rm --no-deps -T api tar -C /app/uploads -czf - . > "$dest/uploads.tar.gz"
tar -tzf "$dest/uploads.tar.gz" > /dev/null
(cd "$dest" && sha256sum db.dump uploads.tar.gz > SHA256SUMS)
echo "Backup complete: $dest"
