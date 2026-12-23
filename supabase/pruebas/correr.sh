#!/usr/bin/env bash
# Prueba la base completa en un PostgreSQL local vacío: aplica todas las
# migraciones en orden, corre seguridad.sql y luego concurrencia.sh.
#
#   PGHOST=localhost PGUSER=postgres supabase/pruebas/correr.sh
#
# Usa y borra la base "coco_pruebas". Solo se conecta a este equipo.
set -euo pipefail
case "${PGHOST:-/}" in localhost | 127.0.0.1 | /*) ;; *) echo "Solo en una base local: PGHOST=$PGHOST"; exit 1 ;; esac
export PGOPTIONS="-c client_min_messages=warning"
AQUI="$(cd "$(dirname "$0")" && pwd)"
BASE=coco_pruebas
SALIDA=$(mktemp)

psql -X -q -d postgres -c "drop database if exists $BASE" -c "create database $BASE"
psql -X -q -v ON_ERROR_STOP=1 -d $BASE -f "$AQUI/base-local.sql"
for m in "$AQUI"/../migrations/*.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -1 -d $BASE -f "$m" >/dev/null || { echo "No se pudo aplicar $(basename "$m")"; exit 1; }
done
echo "Migraciones: $(ls "$AQUI"/../migrations/*.sql | wc -l) aplicadas."

psql -X -q -At -v ON_ERROR_STOP=1 -d $BASE -f "$AQUI/seguridad.sql" >"$SALIDA"
if grep -E '\|FALLA$' "$SALIDA"; then echo "Seguridad: hay fallas."; exit 1; fi
TOTAL=$(grep -cE '\|OK$' "$SALIDA")
[ "$TOTAL" -gt 0 ]
echo "Seguridad: $TOTAL pruebas, todo bien."

"$AQUI/concurrencia.sh" $BASE
psql -X -q -d postgres -c "drop database if exists $BASE"
