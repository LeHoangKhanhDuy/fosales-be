#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
\getenv password APP_PASSWORD
CREATE ROLE fosales LOGIN PASSWORD :'password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE fosales OWNER fosales;
SQL
