#!/usr/bin/env bash
# Levanta una copia COMPLETA de la tienda en este equipo, sin tocar producción:
#   PostgreSQL con todas las migraciones + GoTrue y PostgREST reales
#   (las mismas piezas que usa Supabase) + la tienda, el panel y el Worker.
#
#   e2e/entorno/levantar.sh           base nueva y servidores
#   e2e/entorno/levantar.sh --base    solo rehace la base (deja los datos como al inicio)
#
# Necesita: Docker, PostgreSQL 16+ (initdb, psql) y Node 22.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$AQUI/../.."
TRABAJO="${E2E_TRABAJO:-/tmp/coco-e2e}"; BASE=coco_e2e
SECRETO="${E2E_JWT:-secreto-local-de-pruebas-con-mas-de-32-letras}"
PGBIN="$(pg_config --bindir 2>/dev/null || ls -d /usr/lib/postgresql/*/bin | tail -1)"
export PGHOST=127.0.0.1 PGPORT=54329 PGUSER=postgres PGOPTIONS="-c client_min_messages=warning"
mkdir -p "$TRABAJO"

if ! "$PGBIN/pg_isready" -q; then
  rm -rf "$TRABAJO/pg"; mkdir -p "$TRABAJO/pg"
  if [ "$(id -u)" = 0 ]; then chown -R postgres "$TRABAJO"; COMO="runuser -u postgres --"; else COMO=""; fi
  $COMO "$PGBIN/initdb" -D "$TRABAJO/pg" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
  $COMO "$PGBIN/pg_ctl" -D "$TRABAJO/pg" -w -l "$TRABAJO/pg.log" \
    -o "-p $PGPORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=$TRABAJO -c fsync=off -c max_connections=200" start >/dev/null
fi

docker rm -f coco-auth coco-rest >/dev/null 2>&1 || true
psql -X -q -d postgres -f "$AQUI/roles.sql"
psql -X -q -d postgres -c "drop database if exists $BASE with (force)" -c "create database $BASE"
psql -X -q -d $BASE -c "create schema auth authorization supabase_auth_admin" -c "grant create on database $BASE to supabase_auth_admin"

AUTH=(--network host
  -e GOTRUE_API_HOST=127.0.0.1 -e PORT=9999 -e API_EXTERNAL_URL=http://localhost:54321/auth/v1
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:local@127.0.0.1:$PGPORT/$BASE?sslmode=disable"
  -e GOTRUE_SITE_URL=http://localhost:8787 -e "GOTRUE_URI_ALLOW_LIST=http://localhost:8787/**"
  -e "GOTRUE_JWT_SECRET=$SECRETO" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=false
  -e GOTRUE_EXTERNAL_PHONE_ENABLED=true -e GOTRUE_SMS_AUTOCONFIRM=true
  -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2525 -e GOTRUE_SMTP_ADMIN_EMAIL=pruebas@localhost -e GOTRUE_SMTP_SENDER_NAME=Pruebas
  -e GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify -e GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify
  -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_RATE_LIMIT_EMAIL_SENT=100000
  -e GOTRUE_PASSWORD_MIN_LENGTH=8 -e GOTRUE_LOG_LEVEL=warn)
docker run --rm "${AUTH[@]}" supabase/gotrue:v2.174.0 auth migrate >"$TRABAJO/auth-migrar.log" 2>&1 || { tail -5 "$TRABAJO/auth-migrar.log"; exit 1; }
psql -X -q -v ON_ERROR_STOP=1 -d $BASE -f "$AQUI/base.sql"
for m in "$RAIZ"/supabase/migrations/*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -1 -d $BASE -f "$m" >/dev/null || { echo "No se pudo aplicar $(basename "$m")"; exit 1; }
done
docker run -d --name coco-auth "${AUTH[@]}" supabase/gotrue:v2.174.0 >/dev/null
docker run -d --name coco-rest --network host \
  -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3939 -e "PGRST_DB_URI=postgres://authenticator:local@127.0.0.1:$PGPORT/$BASE" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$SECRETO" -e PGRST_DB_MAX_ROWS=1000 \
  postgrest/postgrest:v12.2.12 >/dev/null
echo "Base local lista: $(ls "$RAIZ"/supabase/migrations/*.sql | wc -l) migraciones."
[ "${1:-}" = "--base" ] && exit 0

(cd "$RAIZ" && npx vite build --logLevel warn --config e2e/entorno/vite.sitio.ts && npx vite build --logLevel warn --config e2e/entorno/vite.panel.ts)
exec node "$AQUI/servidor.mjs"
