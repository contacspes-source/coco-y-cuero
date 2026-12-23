-- =============================================================
-- 044 · Rifas: solo participa quien de verdad compró
--
-- Necesita la 043 (rifa de body mist) y la 042 (devoluciones).
--
-- 1. rifa_evento: bitácora que solo crece. Cada boleto dado, cobrado o
--    liberado y cada cambio de una rifa deja un renglón: quién, cuándo
--    y por qué. La base lo escribe sola; nadie lo edita ni lo borra.
-- 2. Al cancelar un pedido o borrar una venta, su boleto sale de la
--    rifa si sigue abierta (antes se quedaba y podía ganar). En una
--    rifa ya sorteada no se toca nada.
-- 3. sortear_rifa: participan los boletos pagados de compras ya
--    entregadas (aunque se deban) y los apartados a mano. Una compra
--    sin entregar guarda su número y participa cuando se entrega.
-- 4. pedido.sin_rifa: recuerda que el cliente no quiso participar.
-- 5. boleto_por_venta: dos respuestas nuevas, 'no_participa' y
--    'ya_participo' (antes fallaba si la venta ya dio boleto en otra).
-- 6. El teléfono de los boletos nuevos: 10 dígitos.
--
-- No borra ni cambia boletos, ventas ni rifas que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (410 a 424).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Bitácora
-- -------------------------------------------------------------
-- rifa_id sin llave foránea a propósito: si la rifa se borra, queda qué pasó
create table public.rifa_evento (
  id         bigint generated always as identity primary key,
  rifa_id    bigint not null,
  numero     smallint,
  tipo       text not null check (tipo in ('creada', 'editada', 'sorteada', 'borrada', 'apartado', 'cobrado', 'pago_quitado', 'liberado', 'cambiado')),
  motivo     text,
  detalle    jsonb not null default '{}',
  hecho_por  uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
comment on table public.rifa_evento is 'Bitácora de rifas y boletos. La escribe la base y no se edita. Solo admin.';
create index rifa_evento_rifa_idx on public.rifa_evento (rifa_id, id);

alter table public.rifa_evento enable row level security;
create policy "solo admin" on public.rifa_evento
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.rifa_evento from anon, authenticated;
grant select on public.rifa_evento to authenticated;

create or replace function privado.rifa_evento_no_se_edita()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'La bitácora de rifas no se edita' using errcode = 'P0001';
end;
$$;
revoke execute on function privado.rifa_evento_no_se_edita() from public, anon, authenticated;
create trigger rifa_evento_no_se_edita before update or delete on public.rifa_evento
  for each row execute function privado.rifa_evento_no_se_edita();

create or replace function privado.rifa_anotar_boleto()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  b      public.rifa_boleto := case when tg_op = 'DELETE' then old else new end;
  v_tipo text;
  v_mas  jsonb := '{}';
begin
  if tg_op = 'INSERT' then
    v_tipo := 'apartado';
  elsif tg_op = 'DELETE' then
    v_tipo := 'liberado';
  elsif new.pagado and not old.pagado then
    v_tipo := 'cobrado';
  elsif old.pagado and not new.pagado then
    v_tipo := 'pago_quitado';
  elsif to_jsonb(new) = to_jsonb(old) then
    return null;
  else
    v_tipo := 'cambiado';
  end if;
  if tg_op = 'UPDATE' then
    v_mas := jsonb_build_object('antes', jsonb_build_object('nombre', old.nombre, 'pagado_en', old.pagado_en, 'pedido_id', old.pedido_id));
  end if;
  insert into public.rifa_evento (rifa_id, numero, tipo, motivo, detalle)
  values (b.rifa_id, b.numero, v_tipo, nullif(current_setting('rifas.motivo', true), ''),
          jsonb_build_object('nombre', b.nombre, 'pagado', b.pagado, 'pedido_id', b.pedido_id) || v_mas);
  return null;
end;
$$;
revoke execute on function privado.rifa_anotar_boleto() from public, anon, authenticated;
create trigger rifa_boleto_anota after insert or update or delete on public.rifa_boleto
  for each row execute function privado.rifa_anotar_boleto();

create or replace function privado.rifa_anotar()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  r      public.rifa := case when tg_op = 'DELETE' then old else new end;
  v_tipo text;
begin
  v_tipo := case
    when tg_op = 'INSERT' then 'creada'
    when tg_op = 'DELETE' then 'borrada'
    when new.estado = 'sorteada' and old.estado <> 'sorteada' then 'sorteada'
    else 'editada'
  end;
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then
    return null;
  end if;
  insert into public.rifa_evento (rifa_id, numero, tipo, motivo, detalle)
  values (r.id, r.ganador, v_tipo, nullif(current_setting('rifas.motivo', true), ''),
          case when tg_op = 'UPDATE' then jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new)) else to_jsonb(r) end);
  return null;
end;
$$;
revoke execute on function privado.rifa_anotar() from public, anon, authenticated;
create trigger rifa_anota after insert or update or delete on public.rifa
  for each row execute function privado.rifa_anotar();

-- -------------------------------------------------------------
-- 2. Sin venta no hay boleto
-- -------------------------------------------------------------
-- Quita el boleto de esa venta si su rifa sigue abierta. Bloquea primero
-- la rifa: si se está sorteando, espera, y ya sorteada no lo toca.
create or replace function privado.quitar_boleto_de_venta(p_pedido_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_antes text := coalesce(current_setting('rifas.motivo', true), '');
begin
  perform 1 from public.rifa r
   where r.id in (select b.rifa_id from public.rifa_boleto b where b.pedido_id = p_pedido_id)
   order by r.id for update;
  if not found then
    return;
  end if;
  perform set_config('rifas.motivo', p_motivo, true);
  delete from public.rifa_boleto b using public.rifa r
   where b.pedido_id = p_pedido_id and r.id = b.rifa_id and r.estado = 'abierta';
  perform set_config('rifas.motivo', v_antes, true);
end;
$$;
revoke execute on function privado.quitar_boleto_de_venta(bigint, text) from public, anon, authenticated;

create or replace function privado.pedido_suelta_boleto()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform privado.quitar_boleto_de_venta(old.id, 'Se borró la venta #' || old.id);
    return old;
  end if;
  perform privado.quitar_boleto_de_venta(new.id, 'Se canceló el pedido #' || new.id);
  return null;
end;
$$;
revoke execute on function privado.pedido_suelta_boleto() from public, anon, authenticated;
create trigger pedido_cancelado_suelta_boleto after update of estado on public.pedido
  for each row when (new.estado = 'cancelado' and old.estado <> 'cancelado')
  execute function privado.pedido_suelta_boleto();
-- antes de borrar: después, la llave foránea ya desligó el boleto
create trigger pedido_borrado_suelta_boleto before delete on public.pedido
  for each row execute function privado.pedido_suelta_boleto();

-- -------------------------------------------------------------
-- 3. Sortear entre quienes sí participan
-- -------------------------------------------------------------
-- Pagado y, si viene de una compra, ya entregada (aunque la deba).
-- La misma regla que `participacion` en panel/negocio/rifas.ts.
create or replace function privado.boleto_participa(b public.rifa_boleto)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select b.pagado and (b.pedido_id is null
    or exists (select 1 from public.pedido p where p.id = b.pedido_id and p.estado = 'entregado'));
$$;
revoke execute on function privado.boleto_participa(public.rifa_boleto) from public, anon, authenticated;

create or replace function public.sortear_rifa(p_rifa_id bigint, p_numero integer default null)
returns smallint
language plpgsql security definer
set search_path = ''
as $$
declare
  r        public.rifa;
  b        public.rifa_boleto;
  v_numero smallint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador sortea' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se sorteó' using errcode = 'P0001', hint = 'rifa';
  end if;
  -- que nadie libere ni cambie un boleto mientras se escoge
  perform 1 from public.rifa_boleto where rifa_id = p_rifa_id order by numero for update;

  if p_numero is null then
    select x.numero into v_numero from public.rifa_boleto x
     where x.rifa_id = p_rifa_id and privado.boleto_participa(x)
     order by random() limit 1;
    if v_numero is null then
      raise exception 'No hay boletos que participen: deben estar pagados y su compra entregada' using errcode = 'P0001', hint = 'boletos';
    end if;
  else
    select * into b from public.rifa_boleto x where x.rifa_id = p_rifa_id and x.numero = p_numero;
    if not found or not b.pagado then
      raise exception 'El boleto % no está vendido y pagado', p_numero using errcode = 'P0001', hint = 'numero';
    end if;
    if not privado.boleto_participa(b) then
      raise exception 'El boleto % es de una compra que no se ha entregado', p_numero using errcode = 'P0001', hint = 'numero';
    end if;
    v_numero := b.numero;
  end if;

  update public.rifa set estado = 'sorteada', ganador = v_numero, sorteada_en = now() where id = p_rifa_id;
  return v_numero;
end;
$$;

-- -------------------------------------------------------------
-- 4. "No entra a la rifa" se recuerda
-- -------------------------------------------------------------
alter table public.pedido add column sin_rifa boolean not null default false;
comment on column public.pedido.sin_rifa is 'El cliente no quiso participar en la rifa con esta compra.';

create or replace function public.marcar_sin_rifa(p_pedido_ids bigint[], p_sin_rifa boolean default true)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_total integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador decide quién entra a la rifa' using errcode = '42501';
  end if;
  update public.pedido set sin_rifa = coalesce(p_sin_rifa, true) where id = any (p_pedido_ids);
  get diagnostics v_total = row_count;
  if coalesce(p_sin_rifa, true) then
    foreach v_id in array coalesce(p_pedido_ids, '{}') loop
      perform privado.quitar_boleto_de_venta(v_id, 'El cliente no quiso participar');
    end loop;
  end if;
  return v_total;
end;
$$;
comment on function public.marcar_sin_rifa(bigint[], boolean) is 'Recuerda si esas ventas no entran a la rifa y, si tenían boleto en una abierta, lo libera. Solo admin.';
revoke execute on function public.marcar_sin_rifa(bigint[], boolean) from public, anon;
grant  execute on function public.marcar_sin_rifa(bigint[], boolean) to authenticated;

-- -------------------------------------------------------------
-- 5. boleto_por_venta (parte de la 043)
-- -------------------------------------------------------------
create or replace function public.boleto_por_venta(p_pedido_id bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_decant   smallint;
  v_mist     boolean;
  v_estado   text;
  v_nombre   text;
  v_telefono text;
  v_tipo     text;
  r          public.rifa;
  v_numero   integer;
  v_usados   integer;
  v_sin_rifa boolean;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador da boletos' using errcode = '42501';
  end if;

  select p.decant_ml, p.estado, c.nombre, c.telefono, coalesce(pe.tipo = 'Body mist', false), p.sin_rifa
    into v_decant, v_estado, v_nombre, v_telefono, v_mist, v_sin_rifa
    from public.pedido p
    join public.cliente c on c.id = p.cliente_id
    left join public.presentacion pr on pr.id = p.presentacion_id
    left join public.perfume pe on pe.id = pr.perfume_id
   where p.id = p_pedido_id;
  if not found then
    raise exception 'Esa venta no existe' using errcode = 'P0001', hint = 'pedido';
  end if;
  if v_estado = 'cancelado' then
    return jsonb_build_object('motivo', 'cancelada');
  end if;
  -- el cliente no quiso participar
  if v_sin_rifa then
    return jsonb_build_object('motivo', 'no_participa');
  end if;
  -- un decant de regalo (tarjeta de sellos) no da boleto
  if exists (select 1 from public.regalo_uso g where g.pedido_id = p_pedido_id) then
    return jsonb_build_object('motivo', 'regalo');
  end if;
  -- el cliente genérico de mostrador (busqueda.ts: NOMBRE_MOSTRADOR)
  if lower(btrim(v_nombre)) = 'venta de mostrador' then
    return jsonb_build_object('motivo', 'mostrador');
  end if;

  -- el body mist va a su rifa; si no hay una abierta, cuenta como botella
  v_tipo := case
    when v_decant is not null then 'decant'
    when v_mist and exists (select 1 from public.rifa x where x.automatica = 'body_mist' and x.estado = 'abierta') then 'body_mist'
    else 'frasco'
  end;
  select * into r from public.rifa
   where automatica = v_tipo and estado = 'abierta'
   for update;
  if not found then
    return jsonb_build_object('motivo', 'sin_rifa', 'tipo', v_tipo);
  end if;

  select numero into v_numero from public.rifa_boleto where rifa_id = r.id and pedido_id = p_pedido_id;
  if v_numero is not null then
    select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
    return jsonb_build_object('motivo', 'ya_tenia', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                              'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados);
  end if;

  -- esa venta ya dio su boleto en otra rifa (una venta, un boleto)
  if exists (select 1 from public.rifa_boleto b where b.pedido_id = p_pedido_id) then
    return jsonb_build_object('motivo', 'ya_participo');
  end if;

  select n into v_numero
    from generate_series(1, r.boletos) as n
   where not exists (select 1 from public.rifa_boleto b where b.rifa_id = r.id and b.numero = n)
   order by n
   limit 1;
  if v_numero is null then
    return jsonb_build_object('motivo', 'llena', 'rifa_id', r.id, 'rifa', r.nombre);
  end if;

  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado, pedido_id)
  values (r.id, v_numero, left(btrim(v_nombre), 80), v_telefono, true, p_pedido_id);

  select count(*) into v_usados from public.rifa_boleto where rifa_id = r.id;
  return jsonb_build_object('motivo', 'boleto', 'rifa_id', r.id, 'rifa', r.nombre, 'premio', r.premio,
                            'numero', v_numero, 'boletos', r.boletos, 'libres', r.boletos - v_usados);
end;
$$;

-- -------------------------------------------------------------
-- 6. Teléfono de 10 dígitos en los boletos nuevos (not valid: los que
--    ya existen no se revisan)
-- -------------------------------------------------------------
alter table public.rifa_boleto add constraint rifa_boleto_telefono_10
  check (telefono ~ '^[0-9]{10}$') not valid;
