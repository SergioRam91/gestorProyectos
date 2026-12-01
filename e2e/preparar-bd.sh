#!/usr/bin/env bash
# Recrea la base de datos EXCLUSIVA de pruebas E2E (erp_e2e): migraciones + catálogos semilla.
# No toca las bases de desarrollo ni de producción.
set -euo pipefail
: "${E2E_DATABASE_URL:?Defina E2E_DATABASE_URL (ej. postgresql://usuario:clave@localhost:5432/erp_e2e)}"
: "${ADMIN_PASSWORD:?Defina ADMIN_PASSWORD}"
case "$E2E_DATABASE_URL" in *_e2e*) ;; *) echo "Por seguridad, la base debe llamarse *_e2e" >&2; exit 1 ;; esac
cd "$(dirname "$0")/../apps/api"
DB_ADMIN_URL="${E2E_DATABASE_URL%/*}/postgres"
DB_NAME="$(basename "${E2E_DATABASE_URL%%\?*}")"
psql "$DB_ADMIN_URL" -qc "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE);" -c "CREATE DATABASE $DB_NAME;"
DATABASE_URL="$E2E_DATABASE_URL" PRISMA_HIDE_UPDATE_MESSAGE=1 npx prisma migrate deploy >/dev/null
DATABASE_URL="$E2E_DATABASE_URL" SEED_ADMIN_PASSWORD="$ADMIN_PASSWORD" npx tsx prisma/seed.ts | tail -1
