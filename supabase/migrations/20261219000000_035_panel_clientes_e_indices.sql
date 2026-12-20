-- =============================================================
-- 035 · Panel: cifras por cliente, nota interna e índices
--
-- OPCIONAL: el panel funciona igual sin esta migración. Sin ella,
-- en Clientes no salen "Última compra", "Ticket promedio", "Debe",
-- ni los grupos Frecuentes / Inactivos / Con saldo, y la ficha del
-- cliente no deja escribir la nota interna. Todo lo demás no cambia.
--
-- Qué hace (nada de esto borra ni modifica datos existentes):
--
-- 1. clientes_admin() regresa 4 columnas más: entregados,
--    primera_compra, ultima_compra y saldo. Las columnas de antes
--    quedan igual y en el mismo orden, así que el panel viejo (el
--    que está publicado antes de fusionar el PR) sigue funcionando.
--    Como cambia lo que regresa, Postgres obliga a borrar la función
--    y volverla a crear: por eso el "drop function". Va en la misma
--    transacción, así que nunca queda un momento sin función.
--    Dependencias revisadas: solo la usa el panel (repositorio de
--    ventas) y supabase/pruebas/seguridad.sql (pruebas 48 y 51, que
--    leen `correo` y `nombre`: siguen igual). Ninguna vista ni otra
--    función la llama.
--
--    "Compra" = pedido ENTREGADO, fechado el día en que se entregó
--    (el evento 'entregado' más reciente), igual que en Reportes
--    (privado.ventas_entregadas).
--    "Saldo" = lo que falta pagar (precio_pactado - anticipo) de
--    pedidos apartados, comprados o entregados. Las solicitudes sin
--    confirmar y lo cancelado no cuentan.
--
-- 2. Tabla cliente_nota: una nota interna por cliente. Va en tabla
--    aparte, y no como columna de `cliente`, porque el cliente con
--    cuenta puede leer su propio renglón de `cliente`; aquí solo
--    entra el admin (RLS + permisos), así que nunca la ve.
--    Se borra sola si se borra el cliente (on delete cascade), por
--    lo que borrar_cliente() no necesita cambios.
--
-- 3. Índices para las consultas nuevas del panel (Inicio y Pedidos
--    por página). Solo aceleran lecturas; no cambian resultados.
--    Con las tablas de hoy (cientos de renglones) se crean al
--    instante.
--
-- Cómo deshacerla: al final del archivo viene el bloque comentado.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Lista de clientes con cifras de compra
-- -------------------------------------------------------------
drop function public.clientes_admin();
create function public.clientes_admin()
returns table (
  id              bigint,
  numero_cliente  integer,
  nombre          text,
  telefono        text,
  direccion       text,
  ciudad          text,
  canal           text,
  canal_detalle   text,
  correo          text,
  rol             text,
  con_cuenta      boolean,
  activo          boolean,
  baja_en         timestamptz,
  creado_en       timestamptz,
  pedidos         bigint,
  pedidos_activos bigint,
  total_entregado numeric,
  entregados      bigint,
  primera_compra  timestamptz,
  ultima_compra   timestamptz,
  saldo           numeric
)
language plpgsql security definer stable
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  return query
  select c.id, c.numero_cliente, c.nombre, c.telefono, c.direccion, c.ciudad,
         co.nombre, c.canal_detalle, u.email::text, c.rol, c.auth_user_id is not null,
         c.activo, c.baja_en, c.creado_en,
         coalesce(r.pedidos, 0),
         coalesce(r.pedidos_activos, 0),
         coalesce(r.total_entregado, 0),
         coalesce(r.entregados, 0),
         r.primera_compra,
         r.ultima_compra,
         coalesce(r.saldo, 0)
  from public.cliente c
  left join public.canal_origen co on co.id = c.canal_id
  left join auth.users u on u.id = c.auth_user_id
  left join lateral (
    select count(*)                                                                    as pedidos,
           count(*) filter (where p.estado in ('consultado','apartado','comprado'))    as pedidos_activos,
           sum(p.precio_pactado) filter (where p.estado = 'entregado')                 as total_entregado,
           count(*) filter (where p.estado = 'entregado')                              as entregados,
           min(coalesce(e.entregado_en, p.actualizado_en)) filter (where p.estado = 'entregado') as primera_compra,
           max(coalesce(e.entregado_en, p.actualizado_en)) filter (where p.estado = 'entregado') as ultima_compra,
           sum(greatest(p.precio_pactado - p.anticipo, 0))
             filter (where p.estado in ('apartado','comprado','entregado'))            as saldo
    from public.pedido p
    left join lateral (
      select max(ev.creado_en) as entregado_en
      from public.pedido_evento ev
      where ev.pedido_id = p.id and ev.estado = 'entregado'
    ) e on true
    where p.cliente_id = c.id
  ) r on true
  order by c.numero_cliente desc;
end;
$$;
comment on function public.clientes_admin() is
  'Lista de clientes para el panel, con pedidos, compras entregadas, primera/última compra y saldo. Solo admin.';
revoke execute on function public.clientes_admin() from public, anon;
grant  execute on function public.clientes_admin() to authenticated;

-- -------------------------------------------------------------
-- 2. Nota interna por cliente (solo admin)
-- -------------------------------------------------------------
create table public.cliente_nota (
  cliente_id     bigint primary key references public.cliente (id) on delete cascade,
  nota           text not null check (length(btrim(nota)) between 1 and 1000),
  actualizado_en timestamptz not null default now()
);
comment on table public.cliente_nota is
  'Nota interna de cada cliente (gustos, acuerdos). Solo admin: el cliente nunca la ve.';

alter table public.cliente_nota enable row level security;
create policy cliente_nota_solo_admin on public.cliente_nota
  for all to authenticated
  using (privado.es_admin()) with check (privado.es_admin());
revoke all on public.cliente_nota from public, anon, authenticated;
grant select, insert, update, delete on public.cliente_nota to authenticated;

-- -------------------------------------------------------------
-- 3. Índices para las lecturas del panel
-- -------------------------------------------------------------
-- Inicio y Reportes: "entregas entre tal y tal fecha"
create index if not exists pedido_evento_estado_fecha_idx on public.pedido_evento (estado, creado_en);
-- Pedidos por pestaña, del más nuevo al más viejo
create index if not exists pedido_estado_creado_idx on public.pedido (estado, creado_en desc);
-- Ficha del cliente y filtro por cliente
create index if not exists pedido_cliente_creado_idx on public.pedido (cliente_id, creado_en desc);
-- Filtro por forma de pago y ganancia cobrada por fecha
create index if not exists pedido_pago_forma_fecha_idx on public.pedido_pago (forma, pagado_en);

-- -------------------------------------------------------------
-- Cómo deshacer esta migración (no se corre sola)
-- -------------------------------------------------------------
-- drop index if exists public.pedido_pago_forma_fecha_idx;
-- drop index if exists public.pedido_cliente_creado_idx;
-- drop index if exists public.pedido_estado_creado_idx;
-- drop index if exists public.pedido_evento_estado_fecha_idx;
-- drop table if exists public.cliente_nota;      -- OJO: borra las notas escritas
-- y volver a pegar la definición de clientes_admin() de la migración 016.
