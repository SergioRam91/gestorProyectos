#!/usr/bin/env bash
# Ejecuta la prueba de aceptación completa: recrea la BD E2E, levanta API + web (build de producción) y corre el recorrido.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
: "${ADMIN_PASSWORD:?Defina ADMIN_PASSWORD (contraseña del admin de la BD E2E)}"
: "${E2E_DATABASE_URL:?Defina E2E_DATABASE_URL (ej. postgresql://usuario:clave@localhost:5432/erp_e2e)}"
export ADMIN_PASSWORD E2E_DATABASE_URL
LOGS="${LOGS:-$RAIZ/e2e/test-results}"
mkdir -p "$LOGS"
pkill -f "^node dist/main.js$" 2>/dev/null || true
pkill -f "^next-server" 2>/dev/null || true
pkill -f "servidor-seguro.mjs" 2>/dev/null || true
"$RAIZ/e2e/preparar-bd.sh"
(cd "$RAIZ/apps/api" && DATABASE_URL="$E2E_DATABASE_URL" NODE_ENV=production nohup node dist/main.js > "$LOGS/api.log" 2>&1 < /dev/null &)
# Punto de entrada público con la IP real del cliente (DEF-007); Next escucha solo en 127.0.0.1:3101
(cd "$RAIZ/apps/web" && nohup node servidor-seguro.mjs npx next start -p 3101 -H 127.0.0.1 > "$LOGS/web.log" 2>&1 < /dev/null &)
for _ in $(seq 1 30); do curl -sf http://localhost:3000/api/salud >/dev/null && break; sleep 1; done
[ "${E2E_SCRIPT:-aceptacion}" = aceptacion ] && rm -rf "$RAIZ/e2e/capturas"
node "$RAIZ/e2e/${E2E_SCRIPT:-aceptacion}.mjs"
