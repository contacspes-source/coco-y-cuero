-- =============================================================
-- 029 · Cotizaciones y preventa (precios especiales por cliente)
--
-- No depende de las migraciones nuevas: basta con la 004 (cliente y
-- presentacion) y con privado.es_admin(). No cambia ninguna tabla que
-- ya existe.
--
-- Flujo: le abres una cotización a una persona con varios perfumes del
-- catálogo y el precio que le das a cada uno (puede ser especial, con
-- descuento). Se la mandas por WhatsApp. Si acepta, la misma cotización
-- se vuelve preventa: cobras anticipo, lo pides al proveedor si no lo
-- tienes, llega y lo entregas. Al entregar, el panel registra cada
-- perfume como venta normal (Pedidos, inventario y reportes), con lo
-- que ya pagó; si queda saldo, pasa a "Me deben".
--
-- 1. cotizacion: cliente, descuento general, % de anticipo, vigencia,
--    fecha estimada, estado y los pedidos que se crearon al entregar.
-- 2. cotizacion_producto: perfume (presentacion), precio de lista y
--    costo al cotizar (para ver tu ganancia), precio que le das y
--    cuántas piezas.
-- 3. cotizacion_pago: anticipo y abonos antes de entregar.
-- 4. cotizacion_evento: historial de estados (lo llena un trigger).
-- 5. guardar_cotizacion: crea o edita con sus perfumes en una sola
--    transacción. Solo mientras está "cotizada" o "aceptada".
--
-- Todo es solo para el admin (RLS + privado.es_admin()).
-- Pruebas: supabase/pruebas/seguridad.sql (196 a 203).
-- =============================================================

create table public.cotizacion (
  id                bigint generated always as identity primary key,
  cliente_id        bigint not null references public.cliente (id) on delete cascade,
  descuento_pct     numeric(5,2) not null default 0 check (descuento_pct between 0 and 90),
  anticipo_pct      numeric(5,2) not null default 50 check (anticipo_pct between 0 and 100),
  vigencia          date,
  entrega_estimada  date,
  estado            text not null default 'cotizada'
                    check (estado in ('cotizada', 'aceptada', 'anticipo', 'pedida', 'recibida', 'entregada', 'cancelada')),
  notas             text check (char_length(notas) <= 500),
  pedidos           bigint[] not null default '{}',
  creada_en         timestamptz not null default now(),
  actualizada_en    timestamptz not null default now()
);
create index cotizacion_cliente on public.cotizacion (cliente_id);
comment on table public.cotizacion is 'Cotizaciones y preventas con precios especiales por cliente. Solo admin.';
comment on column public.cotizacion.pedidos is 'Pedidos (ventas) que se registraron al entregar, una pieza por pedido.';

create table public.cotizacion_producto (
  id               bigint generated always as identity primary key,
  cotizacion_id    bigint not null references public.cotizacion (id) on delete cascade,
  orden            smallint not null default 0,
  presentacion_id  bigint references public.presentacion (id) on delete set null,
  descripcion      text not null check (char_length(btrim(descripcion)) between 2 and 160),
  precio_lista     numeric(10,2) not null check (precio_lista >= 0),
  costo            numeric(10,2) check (costo >= 0),
  precio           numeric(10,2) not null check (precio > 0 and precio <= 1000000),
  cantidad         smallint not null default 1 check (cantidad between 1 and 99)
);
create index cotizacion_producto_cotizacion on public.cotizacion_producto (cotizacion_id);
comment on table public.cotizacion_producto is 'Perfumes de cada cotización con el precio que se le da al cliente. Solo admin.';

create table public.cotizacion_pago (
  id             bigint generated always as identity primary key,
  cotizacion_id  bigint not null references public.cotizacion (id) on delete cascade,
  monto          numeric(10,2) not null check (monto > 0 and monto <= 10000000),
  forma          text not null check (forma in ('efectivo', 'transferencia', 'tarjeta', 'deposito', 'otro')),
  nota           text check (char_length(nota) <= 200),
  creado_en      timestamptz not null default now()
);
create index cotizacion_pago_cotizacion on public.cotizacion_pago (cotizacion_id);
comment on table public.cotizacion_pago is 'Anticipo y abonos de cada encargo. Solo admin.';

create table public.cotizacion_evento (
  id             bigint generated always as identity primary key,
  cotizacion_id  bigint not null references public.cotizacion (id) on delete cascade,
  estado         text not null,
  creado_en      timestamptz not null default now()
);
create index cotizacion_evento_cotizacion on public.cotizacion_evento (cotizacion_id);
comment on table public.cotizacion_evento is 'Historial de estados de cada cotización (lo llena un trigger). Solo admin.';

-- cada cambio de estado queda en el historial, con su hora
create or replace function privado.cotizacion_historial()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.estado is distinct from old.estado then
    insert into public.cotizacion_evento (cotizacion_id, estado) values (new.id, new.estado);
  end if;
  return null;
end;
$$;
revoke execute on function privado.cotizacion_historial() from public, anon, authenticated;
create trigger cotizacion_historial after insert or update of estado on public.cotizacion
  for each row execute function privado.cotizacion_historial();

create or replace function privado.cotizacion_actualizada()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizada_en := now();
  return new;
end;
$$;
create trigger cotizacion_actualizada before update on public.cotizacion
  for each row execute function privado.cotizacion_actualizada();

-- -------------------------------------------------------------
-- Permisos: solo el admin ve y escribe
-- -------------------------------------------------------------
alter table public.cotizacion enable row level security;
alter table public.cotizacion_producto enable row level security;
alter table public.cotizacion_pago enable row level security;
alter table public.cotizacion_evento enable row level security;

create policy cotizacion_solo_admin on public.cotizacion
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy cotizacion_producto_solo_admin on public.cotizacion_producto
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy cotizacion_pago_solo_admin on public.cotizacion_pago
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy cotizacion_evento_admin_lee on public.cotizacion_evento
  for select to authenticated using ((select privado.es_admin()));

revoke all on public.cotizacion, public.cotizacion_producto, public.cotizacion_pago, public.cotizacion_evento from anon, authenticated;
-- los productos solo se escriben con guardar_cotizacion; el historial, con el trigger
grant select, update, delete on public.cotizacion to authenticated;
grant select on public.cotizacion_producto to authenticated;
grant select, insert, delete on public.cotizacion_pago to authenticated;
grant select on public.cotizacion_evento to authenticated;

-- -------------------------------------------------------------
-- Crear o editar una cotización con sus perfumes (p_id null = nueva).
-- p_datos: {cliente_id, descuento_pct, anticipo_pct, vigencia,
--           entrega_estimada, notas}
-- p_productos: [{presentacion_id, descripcion, precio_lista, costo,
--               precio, cantidad}, …]
-- Devuelve su id.
-- -------------------------------------------------------------
create or replace function public.guardar_cotizacion(p_id bigint, p_datos jsonb, p_productos jsonb)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id      bigint;
  v_estado  text;
  v_prod    jsonb;
  v_orden   smallint := 0;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja cotizaciones' using errcode = '42501';
  end if;
  if nullif(p_datos->>'cliente_id', '') is null then
    raise exception 'Elige a quién le cotizas' using errcode = 'P0001', hint = 'cliente';
  end if;
  if jsonb_typeof(p_productos) is distinct from 'array' or jsonb_array_length(p_productos) = 0 then
    raise exception 'Agrega al menos un perfume' using errcode = 'P0001', hint = 'productos';
  end if;
  if jsonb_array_length(p_productos) > 60 then
    raise exception 'Máximo 60 perfumes por cotización' using errcode = 'P0001', hint = 'productos';
  end if;

  if p_id is null then
    insert into public.cotizacion (cliente_id, descuento_pct, anticipo_pct, vigencia, entrega_estimada, notas)
    values ((p_datos->>'cliente_id')::bigint, coalesce((p_datos->>'descuento_pct')::numeric, 0),
            coalesce((p_datos->>'anticipo_pct')::numeric, 50), nullif(p_datos->>'vigencia', '')::date,
            nullif(p_datos->>'entrega_estimada', '')::date, nullif(btrim(coalesce(p_datos->>'notas', '')), ''))
    returning id into v_id;
  else
    select estado into v_estado from public.cotizacion where id = p_id for update;
    if not found then
      raise exception 'Esa cotización ya no existe' using errcode = 'P0001', hint = 'no_existe';
    end if;
    if v_estado not in ('cotizada', 'aceptada') then
      raise exception 'Ya dejó anticipo o va más avanzada: ya no se cambian los precios' using errcode = 'P0001', hint = 'estado';
    end if;
    update public.cotizacion set
      cliente_id = (p_datos->>'cliente_id')::bigint,
      descuento_pct = coalesce((p_datos->>'descuento_pct')::numeric, 0),
      anticipo_pct = coalesce((p_datos->>'anticipo_pct')::numeric, 50),
      vigencia = nullif(p_datos->>'vigencia', '')::date,
      entrega_estimada = nullif(p_datos->>'entrega_estimada', '')::date,
      notas = nullif(btrim(coalesce(p_datos->>'notas', '')), '')
    where id = p_id;
    delete from public.cotizacion_producto where cotizacion_id = p_id;
    v_id := p_id;
  end if;

  for v_prod in select * from jsonb_array_elements(p_productos) loop
    insert into public.cotizacion_producto (cotizacion_id, orden, presentacion_id, descripcion, precio_lista, costo, precio, cantidad)
    values (v_id, v_orden, nullif(v_prod->>'presentacion_id', '')::bigint, btrim(v_prod->>'descripcion'),
            coalesce((v_prod->>'precio_lista')::numeric, 0), nullif(v_prod->>'costo', '')::numeric,
            (v_prod->>'precio')::numeric, coalesce((v_prod->>'cantidad')::smallint, 1));
    v_orden := v_orden + 1;
  end loop;
  return v_id;
end;
$$;
revoke execute on function public.guardar_cotizacion(bigint, jsonb, jsonb) from public, anon;
grant  execute on function public.guardar_cotizacion(bigint, jsonb, jsonb) to authenticated;
