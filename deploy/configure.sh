#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
domain=${1:?Usage: sh deploy/configure.sh app.example.com}
printf '%s\n' "$domain" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || exit 1
umask 077
set -C
root=$(openssl rand -hex 32)
app=$(openssl rand -hex 32)
jwt=$(openssl rand -hex 48)
printf 'DOMAIN=%s\nDB_ROOT_PASSWORD=%s\nDB_PASSWORD=%s\nJWT_SECRET=%s\n' "$domain" "$root" "$app" "$jwt" > .env.production
