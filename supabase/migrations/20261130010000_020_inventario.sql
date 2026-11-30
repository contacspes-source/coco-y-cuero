-- =============================================================
-- 020 · Inventario (piezas en existencia)
--
-- Requiere la 019 (fiados): aplícala primero.
--
-- 1. existencia: cuántas piezas tienes de cada presentación. Si un
--    perfume no tiene renglón aquí, lo vendes "sobre pedido" (no se
--    lleva inventario). Tabla aparte de presentacion a propósito: la
--    tabla presentacion la puede leer cualquiera (precios públicos) y
--    tu inventario es privado. Solo el admin la lee y la cambia.
-- 2. existencia_movimiento: cada entrada o salida (ajuste a mano o
--    venta), para saber por qué cambió el número.
-- 3. ajustar_existencias(cambios): el panel fija las piezas de varias
--    presentaciones a la vez. null = dejar de llevar inventario.
-- 4. crear_pedido_admin: una venta entregada en el momento (pagada o
--    fiada) descuenta una pieza, si hay. Nunca baja de 0: si vendes algo
--    que no tenías registrado, la venta se guarda igual.
--
-- Pruebas: supabase/pruebas/seguridad.sql (116 a 123).
-- =============================================================

-- -------------------------------------------------------------
-- 1 y 2. Tablas
-- -------------------------------------------------------------
create table public.existencia (
  presentacion_id bigint primary key references public.presentacion (id) on delete cascade,
  piezas          integer not null check (piezas >= 0 and piezas <= 100000),
  actualizado_en  timestamptz not null default now()
);
comment on table public.existencia is 'Piezas en existencia por presentación. Sin renglón = sobre pedido. Solo admin.';

create table public.existencia_movimiento (
  id              bigint generated always as identity primary key,
  presentacion_id bigint not null references public.presentacion (id) on delete cascade,
  cambio          integer not null,
  queda           integer not null check (queda >= 0),
  motivo          text not null check (motivo in ('ajuste', 'venta')),
  pedido_id       bigint references public.pedido (id) on delete set null,
  creado_en       timestamptz not null default now()
);
comment on table public.existencia_movimiento is 'Historial de entradas y salidas del inventario. Solo admin.';
create index existencia_mov_pres_idx on public.existencia_movimiento (presentacion_id);
create index existencia_mov_pedido_idx on public.existencia_movimiento (pedido_id);

alter table public.existencia            enable row level security;
alter table public.existencia_movimiento enable row level security;
create policy existencia_solo_admin on public.existencia
  for select to authenticated using ((select privado.es_admin()));
create policy existencia_mov_solo_admin on public.existencia_movimiento
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.existencia, public.existencia_movimiento from anon, authenticated;
-- leer sí (el panel arma la tabla); escribir solo por las funciones
grant select on public.existencia, public.existencia_movimiento to authenticated;

-- -------------------------------------------------------------
-- 3. Ajuste desde el panel
-- -------------------------------------------------------------
create or replace function public.ajustar_existencias(p_cambios jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  c        record;
  v_antes  integer;
  v_n      integer := 0;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador ajusta el inventario' using errcode = '42501';
  end if;
  if jsonb_typeof(p_cambios) is distinct from 'array' then
    raise exception 'Formato inválido' using errcode = '22023';
  end if;

  for c in select * from jsonb_to_recordset(p_cambios) as x(presentacion_id bigint, piezas integer) loop
    if not exists (select 1 from public.presentacion where id = c.presentacion_id) then
      raise exception 'La presentación % no existe', c.presentacion_id using errcode = 'P0002';
    end if;
    if c.piezas is not null and (c.piezas < 0 or c.piezas > 100000) then
      raise exception 'Las piezas deben estar entre 0 y 100000' using errcode = 'P0001', hint = 'piezas';
    end if;
    select piezas into v_antes from public.existencia where presentacion_id = c.presentacion_id for update;

    if c.piezas is null then
      -- deja de llevar inventario de esta presentación
      delete from public.existencia where presentacion_id = c.presentacion_id;
      if found then v_n := v_n + 1; end if;
    elsif v_antes is distinct from c.piezas then
      insert into public.existencia (presentacion_id, piezas) values (c.presentacion_id, c.piezas)
      on conflict (presentacion_id) do update set piezas = excluded.piezas, actualizado_en = now();
      insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo)
      values (c.presentacion_id, c.piezas - coalesce(v_antes, 0), c.piezas, 'ajuste');
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.ajustar_existencias(jsonb) from public, anon;
grant  execute on function public.ajustar_existencias(jsonb) to authenticated;

-- -------------------------------------------------------------
-- 4. Una venta entregada descuenta una pieza
-- -------------------------------------------------------------
create or replace function privado.descontar_existencia(p_presentacion_id bigint, p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_queda integer;
begin
  update public.existencia
     set piezas = piezas - 1, actualizado_en = now()
   where presentacion_id = p_presentacion_id and piezas > 0
  returning piezas into v_queda;
  if found then
    insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, pedido_id)
    values (p_presentacion_id, -1, v_queda, 'venta', p_pedido_id);
  end if;
end;
$$;
revoke execute on function privado.descontar_existencia(bigint, bigint) from public, anon, authenticated;

-- Misma función que la 019, con el descuento de inventario al final.
create or replace function public.crear_pedido_admin(
  p_cliente_id      bigint,
  p_presentacion_id bigint,
  p_precio_lista    numeric,
  p_descuento       numeric default 0,
  p_pago            numeric default 0,
  p_forma           text    default null,
  p_entregado       boolean default false,
  p_ciudad          text    default null,
  p_notas           text    default null,
  p_nota_interna    text    default null,
  p_fiado           boolean default false
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_final  numeric := coalesce(p_precio_lista, 0) - coalesce(p_descuento, 0);
  v_pago   numeric := coalesce(p_pago, 0);
  v_fiado  boolean := coalesce(p_fiado, false);
  v_estado text;
  v_id     bigint;
  v_costo  numeric;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador registra pedidos' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cliente where id = p_cliente_id and activo) then
    raise exception 'Ese cliente no existe o está dado de baja' using errcode = 'P0001', hint = 'cliente';
  end if;
  if not exists (select 1 from public.presentacion where id = p_presentacion_id) then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if coalesce(p_descuento, 0) < 0 then
    raise exception 'El descuento no puede ser negativo' using errcode = 'P0001', hint = 'descuento';
  end if;
  if v_final <= 0 then
    raise exception 'El precio final debe ser mayor que cero' using errcode = 'P0001', hint = 'precio';
  end if;
  if v_pago < 0 or v_pago > v_final then
    raise exception 'El pago debe estar entre $0 y el precio final ($%)', v_final using errcode = 'P0001', hint = 'pago';
  end if;
  if v_pago > 0 and p_forma is null then
    raise exception 'Elige la forma de pago' using errcode = 'P0001', hint = 'forma';
  end if;
  if v_fiado and v_pago >= v_final then
    raise exception 'Si ya pagó todo no es fiado: regístralo como venta pagada' using errcode = 'P0001', hint = 'pago';
  end if;
  if coalesce(p_entregado, false) and not v_fiado and v_pago <> v_final then
    raise exception 'Una venta entregada en el momento debe quedar pagada completa (o marcarse como fiado)' using errcode = 'P0001', hint = 'pago';
  end if;

  v_estado := case
    when coalesce(p_entregado, false) or v_fiado then 'entregado'
    when v_pago > 0 then 'apartado'
    else 'consultado'
  end;

  insert into public.pedido (cliente_id, presentacion_id, estado, anticipo, precio_pactado, descuento, ciudad_entrega, notas)
  values (p_cliente_id, p_presentacion_id, v_estado, 0, v_final, coalesce(p_descuento, 0),
          nullif(left(trim(p_ciudad), 60), ''), nullif(left(trim(p_notas), 500), ''))
  returning id into v_id;

  if v_pago > 0 then
    insert into public.pedido_pago (pedido_id, monto, forma) values (v_id, v_pago, p_forma);
  end if;

  -- la venta directa (pagada o fiada) no pasa por "comprado": se fija aquí su costo
  if v_estado = 'entregado' then
    v_costo := privado.costo_vigente(p_presentacion_id);
    if v_costo is not null then
      insert into public.pedido_costo (pedido_id, costo, origen) values (v_id, v_costo, 'catalogo')
      on conflict (pedido_id) do nothing;
    end if;
  end if;

  -- se lo llevó en el momento: sale una pieza del inventario (si lo llevas)
  if v_estado = 'entregado' then
    perform privado.descontar_existencia(p_presentacion_id, v_id);
  end if;

  if nullif(trim(p_nota_interna), '') is not null then
    insert into public.pedido_nota_interna (pedido_id, nota) values (v_id, left(trim(p_nota_interna), 1000));
  end if;
  return v_id;
end;
$$;

revoke execute on function public.crear_pedido_admin(bigint, bigint, numeric, numeric, numeric, text, boolean, text, text, text, boolean) from public, anon;
grant  execute on function public.crear_pedido_admin(bigint, bigint, numeric, numeric, numeric, text, boolean, text, text, text, boolean) to authenticated;
