-- =============================================================
-- 022 · Compras de mercancía, gastos operativos y existencia pública
--
-- Requiere la 020 (inventario). Funciona aplicada antes o después de
-- la 021 (decants).
--
-- 1. compra / compra_renglon: cada vez que surtes mercancía. Al
--    registrarla, las piezas se SUMAN a la existencia y, si el costo
--    por pieza cambió, queda como costo nuevo del catálogo (con su
--    historial en costo_proveedor).
-- 2. gasto: lo que cuesta operar (Uber, jeringas, atomizadores,
--    empaque, publicidad, mano de obra…). Solo el admin lo ve.
-- 3. resumen_gastos(desde, hasta): gastos por categoría y compras de
--    mercancía del periodo, para la ganancia neta en Reportes.
-- 4. El sitio público ve cuántas piezas hay de cada tamaño (solo de
--    perfumes publicados). Nunca ve costos, compras ni gastos.
--
-- Pruebas: supabase/pruebas/seguridad.sql (135 en adelante).
-- =============================================================

-- -------------------------------------------------------------
-- 0. Nuevo motivo de movimiento: 'compra'
--    Mismos cuatro valores que la 021, para que el orden no importe.
-- -------------------------------------------------------------
alter table public.existencia_movimiento drop constraint if exists existencia_movimiento_motivo_check;
alter table public.existencia_movimiento add constraint existencia_movimiento_motivo_check
  check (motivo in ('ajuste', 'venta', 'decant', 'compra'));

-- -------------------------------------------------------------
-- 1. Compras de mercancía
-- -------------------------------------------------------------
create table public.compra (
  id            bigint generated always as identity primary key,
  fecha         date not null default (now() at time zone 'America/Mexico_City')::date,
  proveedor_id  bigint references public.proveedor (id) on delete set null,
  notas         text check (char_length(notas) <= 500),
  total         numeric(12,2) not null check (total >= 0),
  piezas        integer not null check (piezas > 0),
  creado_en     timestamptz not null default now()
);
comment on table public.compra is 'Mercancía que compraste (surtido). Solo admin.';

create table public.compra_renglon (
  id               bigint generated always as identity primary key,
  compra_id        bigint not null references public.compra (id) on delete cascade,
  presentacion_id  bigint not null references public.presentacion (id) on delete restrict,
  piezas           integer not null check (piezas > 0 and piezas <= 10000),
  costo_unitario   numeric(10,2) not null check (costo_unitario >= 0)
);
comment on table public.compra_renglon is 'Qué perfumes, cuántas piezas y a qué costo trajo cada compra. Solo admin.';
create index compra_fecha_idx        on public.compra (fecha);
create index compra_renglon_compra   on public.compra_renglon (compra_id);
create index compra_renglon_pres     on public.compra_renglon (presentacion_id);

alter table public.existencia_movimiento add column if not exists compra_id bigint references public.compra (id) on delete set null;
create index if not exists existencia_mov_compra_idx on public.existencia_movimiento (compra_id);

alter table public.compra         enable row level security;
alter table public.compra_renglon enable row level security;
create policy compra_solo_admin on public.compra
  for select to authenticated using ((select privado.es_admin()));
create policy compra_renglon_solo_admin on public.compra_renglon
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.compra, public.compra_renglon from anon, authenticated;
-- leer sí; escribir solo con registrar_compra / borrar_compra
grant select on public.compra, public.compra_renglon to authenticated;

-- p_renglones: [{"presentacion_id": 12, "piezas": 3, "costo": 450}, …]
-- p_actualizar_costo: si el costo de una pieza es distinto al del
-- catálogo, se guarda como costo nuevo (el anterior queda en el historial).
create or replace function public.registrar_compra(
  p_renglones          jsonb,
  p_proveedor          text    default null,
  p_fecha              date    default null,
  p_notas              text    default null,
  p_actualizar_costo   boolean default true
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  c            record;
  v_id         bigint;
  v_proveedor  bigint;
  v_nombre     text := nullif(left(trim(p_proveedor), 80), '');
  v_queda      integer;
  v_total      numeric := 0;
  v_piezas     integer := 0;
  v_hoy        date := (now() at time zone 'America/Mexico_City')::date;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra compras' using errcode = '42501';
  end if;
  if jsonb_typeof(p_renglones) is distinct from 'array' or jsonb_array_length(p_renglones) = 0 then
    raise exception 'Agrega al menos un perfume a la compra' using errcode = 'P0001', hint = 'renglones';
  end if;
  if jsonb_array_length(p_renglones) > 200 then
    raise exception 'Máximo 200 renglones por compra' using errcode = 'P0001', hint = 'renglones';
  end if;
  if p_fecha is not null and (p_fecha > v_hoy or p_fecha < v_hoy - 3650) then
    raise exception 'La fecha de la compra no puede ser futura' using errcode = 'P0001', hint = 'fecha';
  end if;

  -- el proveedor se escribe; si no existe, se da de alta
  if v_nombre is not null then
    select id into v_proveedor from public.proveedor where lower(nombre) = lower(v_nombre) limit 1;
    if v_proveedor is null then
      insert into public.proveedor (nombre) values (v_nombre) returning id into v_proveedor;
    end if;
  end if;

  insert into public.compra (fecha, proveedor_id, notas, total, piezas)
  values (coalesce(p_fecha, v_hoy), v_proveedor, nullif(left(trim(p_notas), 500), ''), 0, 1)
  returning id into v_id;

  for c in select * from jsonb_to_recordset(p_renglones) as x(presentacion_id bigint, piezas integer, costo numeric) loop
    if not exists (select 1 from public.presentacion where id = c.presentacion_id) then
      raise exception 'Un perfume de la compra ya no existe' using errcode = 'P0001', hint = 'presentacion';
    end if;
    if c.piezas is null or c.piezas < 1 or c.piezas > 10000 then
      raise exception 'Las piezas deben ser de 1 a 10000' using errcode = 'P0001', hint = 'piezas';
    end if;
    if c.costo is null or c.costo < 0 or c.costo > 1000000 then
      raise exception 'Escribe el costo por pieza' using errcode = 'P0001', hint = 'costo';
    end if;

    insert into public.compra_renglon (compra_id, presentacion_id, piezas, costo_unitario)
    values (v_id, c.presentacion_id, c.piezas, round(c.costo, 2));
    v_total  := v_total + round(c.costo, 2) * c.piezas;
    v_piezas := v_piezas + c.piezas;

    -- las piezas se suman (si no llevabas inventario de este, empieza aquí)
    insert into public.existencia as e (presentacion_id, piezas) values (c.presentacion_id, c.piezas)
    on conflict (presentacion_id) do update set piezas = e.piezas + excluded.piezas, actualizado_en = now()
    returning piezas into v_queda;
    insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, compra_id)
    values (c.presentacion_id, c.piezas, v_queda, 'compra', v_id);

    -- costo nuevo del catálogo (si cambió)
    if coalesce(p_actualizar_costo, true)
       and round(c.costo, 2) is distinct from privado.costo_vigente(c.presentacion_id) then
      -- vigente_desde = current_date, igual que guardar_perfume (si no, de
      -- noche en México quedaría "más viejo" que un costo de hoy en UTC)
      insert into public.costo_proveedor (presentacion_id, proveedor_id, costo)
      values (c.presentacion_id,
              coalesce(v_proveedor, (select min(id) from public.proveedor)),
              round(c.costo, 2))
      on conflict (presentacion_id, proveedor_id, vigente_desde) do update set costo = excluded.costo;
    end if;
  end loop;

  update public.compra set total = v_total, piezas = v_piezas where id = v_id;
  return v_id;
end;
$$;
revoke execute on function public.registrar_compra(jsonb, text, date, text, boolean) from public, anon;
grant  execute on function public.registrar_compra(jsonb, text, date, text, boolean) to authenticated;

-- Para corregir una compra mal capturada: quita sus piezas del
-- inventario (sin bajar de 0) y la borra. El costo del catálogo no se
-- toca (lo cambias en Precios si hace falta).
create or replace function public.borrar_compra(p_compra_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  c        record;
  v_antes  integer;
  v_queda  integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador borra compras' using errcode = '42501';
  end if;
  if not exists (select 1 from public.compra where id = p_compra_id) then
    raise exception 'Esa compra ya no existe' using errcode = 'P0002';
  end if;

  for c in select presentacion_id, sum(piezas)::integer as piezas
             from public.compra_renglon where compra_id = p_compra_id
            group by presentacion_id loop
    select piezas into v_antes from public.existencia where presentacion_id = c.presentacion_id for update;
    if v_antes is not null then
      v_queda := greatest(v_antes - c.piezas, 0);
      update public.existencia set piezas = v_queda, actualizado_en = now() where presentacion_id = c.presentacion_id;
      if v_queda <> v_antes then
        insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo)
        values (c.presentacion_id, v_queda - v_antes, v_queda, 'ajuste');
      end if;
    end if;
  end loop;

  delete from public.compra where id = p_compra_id;
end;
$$;
revoke execute on function public.borrar_compra(bigint) from public, anon;
grant  execute on function public.borrar_compra(bigint) to authenticated;

-- -------------------------------------------------------------
-- 2. Gastos operativos
-- -------------------------------------------------------------
create table public.gasto (
  id          bigint generated always as identity primary key,
  fecha       date not null default (now() at time zone 'America/Mexico_City')::date,
  categoria   text not null check (categoria in
                ('transporte', 'decants', 'material', 'mano_obra', 'publicidad', 'envios', 'otro')),
  concepto    text not null check (char_length(trim(concepto)) between 1 and 120),
  monto       numeric(10,2) not null check (monto > 0 and monto <= 1000000),
  forma       text check (forma in ('efectivo', 'transferencia', 'tarjeta', 'deposito', 'otro')),
  creado_en   timestamptz not null default now()
);
comment on table public.gasto is 'Gastos operativos: transporte, insumos de decants, material, mano de obra… Solo admin.';
create index gasto_fecha_idx on public.gasto (fecha);

alter table public.gasto enable row level security;
create policy gasto_solo_admin on public.gasto
  for all to authenticated
  using ((select privado.es_admin())) with check ((select privado.es_admin()));
revoke all on public.gasto from anon, authenticated;
grant select, insert, update, delete on public.gasto to authenticated;

-- -------------------------------------------------------------
-- 3. Resumen para Reportes
-- -------------------------------------------------------------
create or replace function public.resumen_gastos(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador ve los gastos' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'total', (select coalesce(sum(monto), 0) from public.gasto where fecha between p_desde and p_hasta),
    'por_categoria', coalesce((
      select jsonb_agg(jsonb_build_object('categoria', categoria, 'total', total, 'gastos', n) order by total desc)
      from (select categoria, sum(monto) as total, count(*) as n
              from public.gasto where fecha between p_desde and p_hasta
             group by categoria) x
    ), '[]'::jsonb),
    'compras', (
      select jsonb_build_object('compras', count(*), 'total', coalesce(sum(total), 0), 'piezas', coalesce(sum(piezas), 0))
      from public.compra where fecha between p_desde and p_hasta
    )
  );
end;
$$;
revoke execute on function public.resumen_gastos(date, date) from public, anon;
grant  execute on function public.resumen_gastos(date, date) to authenticated;

-- -------------------------------------------------------------
-- 4. Existencia en el sitio público
--    El inventario sigue siendo privado (tabla existencia). Esta
--    función solo dice cuántas piezas hay de un tamaño de un perfume
--    PUBLICADO; null = no llevas inventario de ese (sobre pedido).
-- -------------------------------------------------------------
create or replace function public.piezas_publicas(p_presentacion_id bigint)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select e.piezas
  from public.existencia e
  join public.presentacion pr on pr.id = e.presentacion_id
  join public.perfume pe on pe.id = pr.perfume_id
  where e.presentacion_id = p_presentacion_id and pe.publicado;
$$;
revoke execute on function public.piezas_publicas(bigint) from public;
grant  execute on function public.piezas_publicas(bigint) to anon, authenticated;

-- Misma vista que la 012, con "piezas" en cada presentación.
create or replace view public.catalogo_publico
with (security_invoker = true) as
select
  p.id,
  m.nombre                 as marca,
  p.nombre,
  p.tipo,
  g.clave                  as genero,
  c.clave                  as categoria,
  p.imagen_url,
  p.descripcion,
  coalesce((
    select json_agg(json_build_object('id', pr.id, 'ml', pr.ml, 'precio', pr.precio_venta,
                                      'piezas', public.piezas_publicas(pr.id)) order by pr.ml)
    from public.presentacion pr
    where pr.perfume_id = p.id
  ), '[]'::json)           as presentaciones,
  coalesce((
    select json_agg(json_build_object('nota', n.nombre, 'familia', f.nombre) order by n.nombre)
    from public.perfume_nota pn
    join public.nota n on n.id = pn.nota_id
    left join public.familia_olfativa f on f.id = n.familia_id
    where pn.perfume_id = p.id
  ), '[]'::json)           as notas,
  p.actualizado_en
from public.perfume p
join public.marca     m on m.id = p.marca_id
join public.genero    g on g.id = p.genero_id
join public.categoria c on c.id = p.categoria_id
where p.publicado;

comment on view public.catalogo_publico is
  'Catálogo que ve el sitio público: solo perfumes publicados, sin costos. Incluye piezas en existencia.';
revoke all on public.catalogo_publico from anon, authenticated;
grant select on public.catalogo_publico to anon, authenticated;
