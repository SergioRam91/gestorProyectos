#!/usr/bin/env bash
# Recrea la base AISLADA erp_auditoria y reinicia la API de auditoría (modo producción, puerto 4000).
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$AQUI/../.."
set -a; . "$AQUI/.entorno"; set +a
case "$DATABASE_URL" in *erp_auditoria*) ;; *) echo "La base de auditoría debe ser erp_auditoria" >&2; exit 1;; esac
pkill -f "^node dist/main.js$" 2>/dev/null || true; sleep 1
psql "${DATABASE_URL%/*}/postgres" -qc "DROP DATABASE IF EXISTS erp_auditoria WITH (FORCE);" -c "CREATE DATABASE erp_auditoria;"
cd "$RAIZ/apps/api"
PRISMA_HIDE_UPDATE_MESSAGE=1 npx prisma migrate deploy >/dev/null
SEED_ADMIN_EMAIL=admin@auditoria.test SEED_ADMIN_PASSWORD='Auditoria-Admin-2026' npx tsx prisma/seed.ts >/dev/null
NODE_ENV=production PORT=4000 COOKIE_SECURE=false CORS_ORIGIN=http://localhost:3000 nohup node dist/main.js > "$RAIZ/auditoria/evidencias/api.log.tmp" 2>&1 < /dev/null &
for _ in $(seq 1 30); do curl -sf http://localhost:4000/api/salud >/dev/null && break; sleep 1; done
echo "entorno de auditoría listo"
