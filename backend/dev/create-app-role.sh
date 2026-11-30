#!/bin/sh
# Runs once, when the database volume is first created. Creates the least-privilege role the
# application connects as. Its table permissions come from the Flyway migrations.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
     -v app_user="$DB_APP_USER" -v app_pw="$DB_APP_PASSWORD" <<'SQL'
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_pw';
SQL
