#!/usr/bin/env bash
# Rifas con dos personas a la vez: cada caso abre dos conexiones reales,
# cosa que seguridad.sql (una sola transacción) no puede probar.
#
#   supabase/pruebas/concurrencia.sh <base de datos ya migrada>
#
# Solo para una base LOCAL de pruebas: crea copias, escribe en ellas y
# las borra. Nunca la corras contra el proyecto real.
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning"
ORIGEN="${1:?Falta el nombre de la base local ya migrada}"
COPIA="${ORIGEN}_conc"
ADMIN=cccccccc-0000-0000-0000-000000000003
FALLAS=0

sql() { psql -X -q -At -v ON_ERROR_STOP=1 -d "$COPIA" "$@"; }
# como el administrador del panel; los errores se leen, no detienen
panel() {
  { echo "select set_config('request.jwt.claims','{\"sub\":\"$ADMIN\",\"role\":\"authenticated\"}',false) \\g /dev/null"
    echo "set role authenticated;"; echo "$1"; } | psql -X -q -At -d "$COPIA" 2>&1 || true
}
# directo en la tabla, como dueño de la base: lo cuidan los disparadores
directo() { psql -X -q -At -d "$COPIA" -c "$1" 2>&1 || true; }
nueva() {
  psql -X -q -d postgres -c "drop database if exists $COPIA" -c "create database $COPIA template $ORIGEN"
  sql <<SQL
insert into auth.users (id, email, raw_user_meta_data) values ('$ADMIN', 'admin@prueba.mx', '{"nombre":"Admin Prueba"}');
update public.cliente set rol = 'admin' where auth_user_id = '$ADMIN';
insert into public.cliente (nombre, telefono) values ('Cliente Uno', '3312345678');
insert into public.pedido (cliente_id, presentacion_id, precio_pactado, estado)
  select (select id from public.cliente where nombre = 'Cliente Uno'), (select min(id) from public.presentacion), 500, 'entregado' from generate_series(1, 3);
SQL
}
rifa() { panel "select public.guardar_rifa(null, 'Rifa', 'Premio', null, 0, $1, 10, null, null, $2);"; }
venta() { echo "(select min(id) + $1 from public.pedido)"; }
revisa() { # nombre, esperado, obtenido
  if [[ "$3" == $2 ]]; then echo "OK    $1"; else echo "FALLA $1: esperaba '$2', salió '$3'"; FALLAS=$((FALLAS + 1)); fi
}

for modo in funcion tabla; do
  if [ $modo = funcion ]; then COMO=panel; else COMO=directo; fi
  # 1 · apartar mientras se sortea
  nueva; R=$(rifa 50 null); panel "select public.apartar_boletos($R, array[1], 'Ana', null, true);" >/dev/null
  if [ $modo = funcion ]; then TARDE="select public.apartar_boletos($R, array[2], 'Tarde', null, true);"; else TARDE="insert into public.rifa_boleto (rifa_id, numero, nombre, pagado) values ($R, 2, 'Tarde', true);"; fi
  panel "begin; select public.sortear_rifa($R); select pg_sleep(1.5); commit;" >/dev/null & sleep 0.6
  SALIDA=$($COMO "$TARDE"); wait
  revisa "$modo: apartar durante el sorteo no entra" "*ya se*|1" "$SALIDA|$(sql -c "select count(*) from public.rifa_boleto where rifa_id = $R")"

  # 2 · bajar los boletos mientras se aparta el 10
  nueva; R=$(rifa 50 null)
  if [ $modo = funcion ]; then DIEZ="select public.apartar_boletos($R, array[10], 'Fuera');"; else DIEZ="insert into public.rifa_boleto (rifa_id, numero, nombre) values ($R, 10, 'Fuera');"; fi
  panel "begin; select public.guardar_rifa($R, 'Rifa', 'Premio', null, 0, 50, 5); select pg_sleep(1.5); commit;" >/dev/null & sleep 0.6
  $COMO "$DIEZ" >/dev/null; wait
  revisa "$modo: no queda un boleto fuera del rango" "5|0" "$(sql -c "select boletos, (select count(*) from public.rifa_boleto where rifa_id = $R) from public.rifa where id = $R")"

  # 3 · a mano el mismo número que está dando una venta
  nueva; R=$(rifa 0 "'frasco'")
  if [ $modo = funcion ]; then MANO="select public.apartar_boletos($R, array[2], 'Mano');"; else MANO="insert into public.rifa_boleto (rifa_id, numero, nombre, pagado) values ($R, 2, 'Mano', true);"; fi
  T=$(mktemp)
  panel "begin; select public.boleto_por_venta($(venta 0)); select pg_sleep(1.5); select public.boleto_por_venta($(venta 1)); commit;" >"$T" & sleep 0.6
  SALIDA=$($COMO "$MANO"); wait
  TRABADO=$(cat "$T" <(echo "$SALIDA") | grep -ci deadlock || true)
  revisa "$modo: apartar a mano y vender a la vez no se traban" "0|1,2" "$TRABADO|$(sql -c "select string_agg(numero::text, ',' order by numero) from public.rifa_boleto where rifa_id = $R and pedido_id is not null")"
  rm -f "$T"
done

# 4 · liberar al que está por ganar
nueva; R=$(rifa 50 null); panel "select public.apartar_boletos($R, array[1], 'Ana', null, false); select public.cobrar_boletos($R, array[1]);" >/dev/null
panel "begin; select public.cobrar_boletos($R, array[1], false, 'rebotó'); select pg_sleep(1.5); commit;" >/dev/null & sleep 0.6
panel "select public.sortear_rifa($R);" >/dev/null; wait
revisa "quitar el pago durante el sorteo: nadie gana sin pagar" "abierta|0" "$(sql -c "select estado, (select count(*) from public.rifa_sorteo) from public.rifa where id = $R")"

# 5 · tres ventas y luego dos sorteos a la vez
nueva; R=$(rifa 0 "'frasco'")
for k in 0 1 2; do panel "select public.boleto_por_venta($(venta $k));" >/dev/null & done; wait
revisa "tres ventas a la vez: números distintos" "1,2,3" "$(sql -c "select string_agg(numero::text, ',' order by numero) from public.rifa_boleto where rifa_id = $R")"
for k in 1 2; do panel "select public.sortear_rifa($R);" >/dev/null & done; wait
revisa "dos sorteos a la vez: un solo ganador y una sola acta" "1" "$(sql -c "select count(*) from public.rifa_sorteo s join public.rifa r on r.id = s.rifa_id and r.ganador = s.numero")"

# 6 · cancelar la venta mientras se le da su boleto
nueva; R=$(rifa 0 "'frasco'"); sql -c "alter table public.pedido disable trigger user; update public.pedido set estado = 'comprado'; alter table public.pedido enable trigger user"
panel "begin; update public.pedido set estado = 'cancelado' where id = $(venta 0); select pg_sleep(1.5); commit;" >/dev/null & sleep 0.6
panel "select public.boleto_por_venta($(venta 0));" >/dev/null; wait
revisa "una venta que se está cancelando no recibe boleto" "0" "$(sql -c "select count(*) from public.rifa_boleto where rifa_id = $R")"

# 7 · la misma venta dos veces
nueva; R=$(rifa 0 "'frasco'")
for k in 1 2; do panel "select public.boleto_por_venta($(venta 0));" >/dev/null & done; wait
revisa "la misma venta dos veces da un boleto" "1" "$(sql -c "select count(*) from public.rifa_boleto where rifa_id = $R")"

# 8 · dos ventas por el último lugar de la rifa actual, con la siguiente lista
nueva; panel "select public.guardar_rifa(null, 'Actual', 'Premio', null, 0, 0, 2, null, null, 'frasco'); select public.guardar_rifa(null, 'Siguiente', 'Premio', null, 0, 0, 9, null, null, 'frasco');" >/dev/null
panel "select public.boleto_por_venta($(venta 0));" >/dev/null
for k in 1 2; do panel "select public.boleto_por_venta($(venta $k));" >/dev/null & done; wait
revisa "dos ventas por el último boleto: una lo toma y la otra pasa a la siguiente" "Actual 1,Actual 2,Siguiente 1" "$(sql -c "select string_agg(r.nombre || ' ' || b.numero, ',' order by r.id, b.numero) from public.rifa_boleto b join public.rifa r on r.id = b.rifa_id")"

# 9 · preparar la siguiente desde dos pestañas
nueva; rifa 0 "'frasco'" >/dev/null
for k in 1 2; do rifa 0 "'frasco'" >/dev/null & done; wait
revisa "dos pestañas preparando la siguiente: solo queda una" "2" "$(sql -c "select count(*) from public.rifa where estado = 'abierta'")"

# 10 · un cliente manda 12 solicitudes en el mismo instante
nueva; CLIENTE=dddddddd-0000-0000-0000-000000000004
sql -c "insert into auth.users (id, email, raw_user_meta_data) values ('$CLIENTE', 'cliente@prueba.mx', '{\"nombre\":\"Cliente Nuevo\"}')"
P=$(sql -c "select min(pr.id) from public.presentacion pr join public.perfume pe on pe.id = pr.perfume_id where pe.publicado")
for k in $(seq 12); do
  psql -X -q -At -d "$COPIA" >/dev/null 2>&1 <<SQL &
select set_config('request.jwt.claims','{"sub":"$CLIENTE","role":"authenticated"}',false);
set role authenticated;
begin; select public.solicitar_pedido($P); select pg_sleep(0.2); commit;
SQL
done; wait
revisa "12 solicitudes a la vez: entran 5 y solo una con descuento" "5|1" "$(sql -c "select count(*), count(*) filter (where p.descuento > 0) from public.pedido p join public.cliente c on c.id = p.cliente_id where c.auth_user_id = '$CLIENTE'")"

psql -X -q -d postgres -c "drop database if exists $COPIA"
[ $FALLAS -eq 0 ] && echo "Concurrencia: todo bien." || { echo "Concurrencia: $FALLAS fallas."; exit 1; }
