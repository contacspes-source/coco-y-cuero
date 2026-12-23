-- =============================================================
-- 045 · Rifas: sorteo con acta, y nada se borra
--
-- Necesita la 044 (boletos correctos).
--
-- 1. rifa_sorteo: el acta de cada sorteo. Guarda hora, quién sorteó,
--    cómo, quiénes participaban, quiénes no y por qué, y quién ganó.
--    Nadie la edita ni la borra. `lugar` deja espacio para rifas con
--    varios ganadores; hoy siempre es 1.
-- 2. sortear_rifa: al azar, el ganador sale de una semilla que queda en
--    el acta, así que cualquiera puede repetir la cuenta. Con un número
--    de fuera pide de dónde salió (p. ej. Lotería Nacional).
-- 3. Una rifa con boletos ya no se borra. La abierta se cancela con un
--    motivo; la sorteada o cancelada se archiva.
-- 4. Apartar, cobrar y liberar pasan por funciones que primero bloquean
--    la rifa. Un disparador cuida lo mismo si alguien escribe directo en
--    la tabla: ya no entra un boleto después del sorteo ni queda uno
--    fuera del rango.
-- 5. Un boleto pagado de una rifa que se vende no se libera: primero se
--    quita el pago, con su motivo.
-- 6. ventas_sin_boleto: cuántas ventas se quedaron sin su boleto.
--
-- No borra ni cambia boletos, ventas ni rifas que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (430 a 446).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Rifa cancelada o archivada; boleto anulado
-- -------------------------------------------------------------
alter table public.rifa drop constraint rifa_estado_check;
alter table public.rifa add constraint rifa_estado_check check (estado in ('abierta', 'sorteada', 'cancelada'));
alter table public.rifa
  add column cancelada_en       timestamptz,
  add column cancelacion_motivo text check (char_length(cancelacion_motivo) between 3 and 300),
  add column archivada_en       timestamptz,
  add constraint rifa_motivo_si_cancelada check ((estado = 'cancelada') = (cancelacion_motivo is not null)),
  add constraint rifa_abierta_no_archivada check (archivada_en is null or estado <> 'abierta');
comment on column public.rifa.archivada_en is 'Guardada fuera de la lista. No borra nada y se puede regresar.';

alter table public.rifa_boleto add column anulado boolean not null default false;
comment on column public.rifa_boleto.anulado is 'La rifa se canceló: su venta puede dar boleto en otra.';
drop index public.rifa_boleto_un_boleto_por_venta;
create unique index rifa_boleto_un_boleto_por_venta on public.rifa_boleto (pedido_id)
  where pedido_id is not null and not anulado;

alter table public.rifa_evento drop constraint rifa_evento_tipo_check;
alter table public.rifa_evento add constraint rifa_evento_tipo_check
  check (tipo in ('creada', 'editada', 'sorteada', 'cancelada', 'archivada', 'restaurada', 'borrada', 'apartado', 'cobrado', 'pago_quitado', 'liberado', 'cambiado'));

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
  -- la rifa se canceló: ya queda un solo renglón con el motivo
  if tg_op = 'UPDATE' and new.anulado and not old.anulado then
    return null;
  end if;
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
    when new.estado = 'cancelada' and old.estado <> 'cancelada' then 'cancelada'
    when new.archivada_en is not null and old.archivada_en is null then 'archivada'
    when new.archivada_en is null and old.archivada_en is not null then 'restaurada'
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

-- -------------------------------------------------------------
-- 2. El acta
-- -------------------------------------------------------------
create table public.rifa_sorteo (
  id                bigint generated always as identity primary key,
  rifa_id           bigint not null references public.rifa (id) on delete restrict,
  lugar             smallint not null default 1 check (lugar >= 1),
  modalidad         text not null check (modalidad in ('azar', 'externo')),
  numero            smallint not null,
  ganador_nombre    text not null,
  ganador_telefono  text,
  premio            text not null,
  rifa_nombre       text not null,
  boletos           smallint not null,
  -- [{numero, nombre, pedido_id}] y [{numero, nombre, motivo}], por número
  participantes     jsonb not null,
  fuera             jsonb not null default '[]',
  semilla           text,
  evidencia         text check (char_length(evidencia) between 3 and 500),
  sorteado_en       timestamptz not null default now(),
  hecho_por         uuid default auth.uid(),
  hecho_por_correo  text,
  unique (rifa_id, lugar),
  check ((modalidad = 'azar') = (semilla is not null)),
  check (modalidad = 'azar' or evidencia is not null)
);
comment on table public.rifa_sorteo is 'Acta de cada sorteo. La escribe sortear_rifa y no se edita. Solo admin.';

alter table public.rifa_sorteo enable row level security;
create policy "solo admin" on public.rifa_sorteo
  for select to authenticated using ((select privado.es_admin()));
revoke all on public.rifa_sorteo from anon, authenticated;
grant select on public.rifa_sorteo to authenticated;

create or replace function privado.rifa_sorteo_no_se_edita()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'El acta de un sorteo no se edita' using errcode = 'P0001';
end;
$$;
revoke execute on function privado.rifa_sorteo_no_se_edita() from public, anon, authenticated;
create trigger rifa_sorteo_no_se_edita before update or delete on public.rifa_sorteo
  for each row execute function privado.rifa_sorteo_no_se_edita();

-- Qué lugar de la lista gana (del 1 a p_cuantos). Se puede repetir por
-- fuera: SHA-256 de "semilla|1,2,5,…", sus primeros 15 dígitos
-- hexadecimales como número, residuo entre los que participan, más 1.
create or replace function privado.lugar_ganador(p_semilla text, p_numeros text, p_cuantos integer)
returns integer
language sql immutable
set search_path = ''
as $$
  select ((('x' || substr(encode(sha256(convert_to(p_semilla || '|' || p_numeros, 'UTF8')), 'hex'), 1, 15))::bit(60)::bigint) % p_cuantos)::integer + 1;
$$;
revoke execute on function privado.lugar_ganador(text, text, integer) from public, anon, authenticated;

drop function public.sortear_rifa(bigint, integer);
create function public.sortear_rifa(p_rifa_id bigint, p_numero integer default null, p_evidencia text default null)
returns smallint
language plpgsql security definer
set search_path = ''
as $$
declare
  r           public.rifa;
  b           public.rifa_boleto;
  v_evidencia text := nullif(left(btrim(coalesce(p_evidencia, '')), 500), '');
  v_numeros   smallint[];
  v_dentro    jsonb;
  v_fuera     jsonb;
  v_semilla   text;
  v_numero    smallint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador sortea' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se %', case r.estado when 'cancelada' then 'canceló' else 'sorteó' end using errcode = 'P0001', hint = 'rifa';
  end if;
  -- que nadie libere un boleto ni cancele su venta mientras se escoge
  perform 1 from public.rifa_boleto where rifa_id = p_rifa_id order by numero for update;

  -- quién participa se decide una sola vez, y eso mismo queda en el acta
  with x as (
    select t.numero, t.nombre, t.pedido_id, t.pagado, p.estado, privado.boleto_participa(t) as entra
      from public.rifa_boleto t left join public.pedido p on p.id = t.pedido_id
     where t.rifa_id = p_rifa_id
  )
  select array_agg(x.numero order by x.numero) filter (where x.entra),
         coalesce(jsonb_agg(jsonb_build_object('numero', x.numero, 'nombre', x.nombre, 'pedido_id', x.pedido_id) order by x.numero) filter (where x.entra), '[]'),
         coalesce(jsonb_agg(jsonb_build_object('numero', x.numero, 'nombre', x.nombre,
           'motivo', case when x.estado = 'cancelado' then 'cancelada' when not x.pagado then 'sin_pagar' else 'sin_entregar' end) order by x.numero) filter (where not x.entra), '[]')
    into v_numeros, v_dentro, v_fuera
    from x;

  if p_numero is null then
    if v_numeros is null then
      raise exception 'No hay boletos que participen: deben estar pagados y su compra entregada' using errcode = 'P0001', hint = 'boletos';
    end if;
    v_semilla := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    v_numero := v_numeros[privado.lugar_ganador(v_semilla, array_to_string(v_numeros, ','), cardinality(v_numeros))];
  else
    select * into b from public.rifa_boleto x where x.rifa_id = p_rifa_id and x.numero = p_numero;
    if not found or not b.pagado then
      raise exception 'El boleto % no está vendido y pagado', p_numero using errcode = 'P0001', hint = 'numero';
    end if;
    if not (b.numero = any (coalesce(v_numeros, '{}'))) then
      raise exception 'El boleto % es de una compra que no se ha entregado', p_numero using errcode = 'P0001', hint = 'numero';
    end if;
    if v_evidencia is null or char_length(v_evidencia) < 3 then
      raise exception 'Escribe de dónde salió el número (por ejemplo: Lotería Nacional del 24 de diciembre)' using errcode = 'P0001', hint = 'evidencia';
    end if;
    v_numero := b.numero;
  end if;

  update public.rifa set estado = 'sorteada', ganador = v_numero, sorteada_en = now() where id = p_rifa_id;
  insert into public.rifa_sorteo (rifa_id, modalidad, numero, ganador_nombre, ganador_telefono, premio, rifa_nombre, boletos,
                                  participantes, fuera, semilla, evidencia, hecho_por_correo)
  select r.id, case when p_numero is null then 'azar' else 'externo' end, t.numero, t.nombre, t.telefono, r.premio, r.nombre, r.boletos,
         v_dentro, v_fuera, v_semilla, v_evidencia, nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'
    from public.rifa_boleto t where t.rifa_id = r.id and t.numero = v_numero;
  return v_numero;
end;
$$;
comment on function public.sortear_rifa(bigint, integer, text) is 'Cierra la rifa y levanta su acta. Sin número: al azar entre los que participan. Con número: el que salió por fuera, y de dónde. Solo admin.';
revoke execute on function public.sortear_rifa(bigint, integer, text) from public, anon;
grant  execute on function public.sortear_rifa(bigint, integer, text) to authenticated;

-- -------------------------------------------------------------
-- 3. Los boletos se cuidan solos, se escriban desde donde se escriban
-- -------------------------------------------------------------
create or replace function privado.boleto_guarda()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  b public.rifa_boleto := case when tg_op = 'DELETE' then old else new end;
  r public.rifa;
begin
  -- se borró la venta de una rifa ya cerrada: el boleto queda, sin su enlace
  if tg_op = 'UPDATE' and new.pedido_id is null
     and to_jsonb(new) - 'pedido_id' = to_jsonb(old) - 'pedido_id' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.rifa_id, new.numero) is distinct from (old.rifa_id, old.numero) then
    raise exception 'Un boleto no cambia de número' using errcode = '42501';
  end if;
  -- espera a que termine un sorteo en curso y lee cómo quedó
  select * into r from public.rifa where id = b.rifa_id for update;
  if not found then
    return b; -- se está borrando la rifa completa (rifa_guarda ya revisó)
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se cerró; sus boletos no se mueven' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and b.numero > r.boletos then
    raise exception 'Esa rifa solo tiene % boletos', r.boletos using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and old.pagado and old.pedido_id is null and r.automatica is null then
    raise exception 'El boleto % está pagado: primero quita el pago', old.numero using errcode = 'P0001', hint = 'numeros';
  end if;
  return b;
end;
$$;
revoke execute on function privado.boleto_guarda() from public, anon, authenticated;
create trigger rifa_boleto_guarda before insert or update or delete on public.rifa_boleto
  for each row execute function privado.boleto_guarda();

create or replace function privado.rifa_guarda()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.estado <> 'abierta' or exists (select 1 from public.rifa_boleto b where b.rifa_id = old.id) then
    raise exception 'Una rifa con boletos o ya cerrada no se borra: cancélala o archívala' using errcode = 'P0001', hint = 'rifa';
  end if;
  return old;
end;
$$;
revoke execute on function privado.rifa_guarda() from public, anon, authenticated;
create trigger rifa_guarda before delete on public.rifa
  for each row execute function privado.rifa_guarda();

-- -------------------------------------------------------------
-- 4. Apartar, cobrar y liberar: todos los números o ninguno
-- -------------------------------------------------------------
-- Bloquea la rifa y revisa que se pueda mover.
create or replace function privado.rifa_abierta(p_rifa_id bigint)
returns public.rifa
language plpgsql security definer
set search_path = ''
as $$
declare
  r public.rifa;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja rifas' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado <> 'abierta' then
    raise exception 'Esa rifa ya se %; sus boletos no se mueven', case r.estado when 'cancelada' then 'canceló' else 'sorteó' end using errcode = 'P0001', hint = 'rifa';
  end if;
  return r;
end;
$$;
revoke execute on function privado.rifa_abierta(bigint) from public, anon, authenticated;

create or replace function privado.motivo_valido(p_motivo text)
returns text
language plpgsql immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo' using errcode = 'P0001', hint = 'motivo';
  end if;
  return left(btrim(p_motivo), 300);
end;
$$;
revoke execute on function privado.motivo_valido(text) from public, anon, authenticated;

create or replace function public.apartar_boletos(p_rifa_id bigint, p_numeros integer[], p_nombre text, p_telefono text default null, p_pagado boolean default false)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  r          public.rifa := privado.rifa_abierta(p_rifa_id);
  v_numeros  integer[] := array(select distinct n from unnest(p_numeros) n where n is not null order by n);
  v_ocupados text;
begin
  if cardinality(v_numeros) = 0 then
    raise exception 'Elige al menos un número' using errcode = 'P0001', hint = 'numeros';
  end if;
  if v_numeros[1] < 1 or v_numeros[cardinality(v_numeros)] > r.boletos then
    raise exception 'Esa rifa va del 1 al %', r.boletos using errcode = 'P0001', hint = 'numeros';
  end if;
  if char_length(btrim(coalesce(p_nombre, ''))) not between 1 and 80 then
    raise exception 'Escribe a nombre de quién' using errcode = 'P0001', hint = 'nombreComprador';
  end if;
  select string_agg(b.numero::text, ', ' order by b.numero) into v_ocupados
    from public.rifa_boleto b where b.rifa_id = r.id and b.numero = any (v_numeros);
  if v_ocupados is not null then
    raise exception 'Ya estaba apartado: %. Recarga y elige otros.', v_ocupados using errcode = 'P0001', hint = 'numeros';
  end if;
  insert into public.rifa_boleto (rifa_id, numero, nombre, telefono, pagado)
  select r.id, n, btrim(p_nombre), nullif(btrim(coalesce(p_telefono, '')), ''), coalesce(p_pagado, false) or r.automatica is not null
    from unnest(v_numeros) n;
  return cardinality(v_numeros);
end;
$$;

create or replace function public.cobrar_boletos(p_rifa_id bigint, p_numeros integer[], p_pagado boolean default true, p_motivo text default null)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  r         public.rifa := privado.rifa_abierta(p_rifa_id);
  v_numeros integer[] := array(select distinct n from unnest(p_numeros) n where n is not null);
  v_antes   text := coalesce(current_setting('rifas.motivo', true), '');
  v_total   integer;
begin
  if p_pagado is null then
    raise exception 'Falta decir si está pagado' using errcode = 'P0001', hint = 'pagado';
  end if;
  if not p_pagado then
    if r.automatica is not null then
      raise exception 'El boleto de esta rifa es gratis con la compra: no tiene pago que quitar' using errcode = 'P0001', hint = 'numeros';
    end if;
    perform set_config('rifas.motivo', privado.motivo_valido(p_motivo), true);
  end if;
  update public.rifa_boleto set pagado = p_pagado where rifa_id = r.id and numero = any (v_numeros);
  get diagnostics v_total = row_count;
  if v_total = 0 or v_total <> cardinality(v_numeros) then
    raise exception 'Alguno de esos boletos ya no está apartado. Recarga la rifa.' using errcode = 'P0001', hint = 'numeros';
  end if;
  perform set_config('rifas.motivo', v_antes, true);
  return v_total;
end;
$$;

create or replace function public.liberar_boletos(p_rifa_id bigint, p_numeros integer[], p_motivo text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  r         public.rifa := privado.rifa_abierta(p_rifa_id);
  v_numeros integer[] := array(select distinct n from unnest(p_numeros) n where n is not null);
  v_antes   text := coalesce(current_setting('rifas.motivo', true), '');
  v_total   integer;
begin
  perform set_config('rifas.motivo', privado.motivo_valido(p_motivo), true);
  -- los pagados los detiene rifa_boleto_guarda
  delete from public.rifa_boleto where rifa_id = r.id and numero = any (v_numeros);
  get diagnostics v_total = row_count;
  if v_total = 0 or v_total <> cardinality(v_numeros) then
    raise exception 'Alguno de esos boletos ya no está apartado. Recarga la rifa.' using errcode = 'P0001', hint = 'numeros';
  end if;
  perform set_config('rifas.motivo', v_antes, true);
  return v_total;
end;
$$;

-- -------------------------------------------------------------
-- 5. Cancelar y archivar
-- -------------------------------------------------------------
create or replace function public.cancelar_rifa(p_rifa_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r        public.rifa := privado.rifa_abierta(p_rifa_id);
  v_motivo text := privado.motivo_valido(p_motivo);
  v_antes  text := coalesce(current_setting('rifas.motivo', true), '');
begin
  perform set_config('rifas.motivo', v_motivo, true);
  -- los boletos se quedan como historia; sus ventas pueden entrar a otra rifa
  update public.rifa_boleto set anulado = true where rifa_id = r.id;
  update public.rifa set estado = 'cancelada', cancelada_en = now(), cancelacion_motivo = v_motivo where id = r.id;
  perform set_config('rifas.motivo', v_antes, true);
end;
$$;

create or replace function public.archivar_rifa(p_rifa_id bigint, p_archivar boolean default true)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r public.rifa;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja rifas' using errcode = '42501';
  end if;
  select * into r from public.rifa where id = p_rifa_id for update;
  if not found then
    raise exception 'Esa rifa ya no existe' using errcode = 'P0001', hint = 'rifa';
  end if;
  if r.estado = 'abierta' then
    raise exception 'Primero sortéala o cancélala' using errcode = 'P0001', hint = 'rifa';
  end if;
  update public.rifa set archivada_en = case when coalesce(p_archivar, true) then coalesce(archivada_en, now()) end where id = r.id;
end;
$$;

-- -------------------------------------------------------------
-- 6. boleto_por_venta (parte de la 044) y las ventas que faltan
-- -------------------------------------------------------------
-- En qué rifa entra: el body mist va a la suya; si no hay una abierta,
-- cuenta como botella. La misma regla que `rifaQueToca` en el panel.
create or replace function privado.tipo_de_rifa(p_decant smallint, p_mist boolean)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when p_decant is not null then 'decant'
    when p_mist and exists (select 1 from public.rifa x where x.automatica = 'body_mist' and x.estado = 'abierta') then 'body_mist'
    else 'frasco'
  end;
$$;
revoke execute on function privado.tipo_de_rifa(smallint, boolean) from public, anon, authenticated;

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
   where p.id = p_pedido_id
     -- que no se cancele ni cambie mientras se le da su boleto
     for update of p;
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
  v_tipo := privado.tipo_de_rifa(v_decant, v_mist);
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

  -- esa venta ya dio su boleto en otra rifa (una venta, un boleto); los
  -- de una rifa cancelada no cuentan
  if exists (select 1 from public.rifa_boleto b where b.pedido_id = p_pedido_id and not b.anulado) then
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

-- Ventas entregadas desde que se abrió cada rifa automática que no
-- tienen boleto (falló internet, se cerró la página…). No cuenta las de
-- mostrador, los regalos ni a quien no quiso participar.
create or replace function public.ventas_sin_boleto()
returns table (rifa_id bigint, ventas integer)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador ve las ventas' using errcode = '42501';
  end if;
  return query
  select r.id, count(*)::integer
    from public.pedido p
    join public.cliente c on c.id = p.cliente_id
    left join public.presentacion pr on pr.id = p.presentacion_id
    left join public.perfume pe on pe.id = pr.perfume_id
    join public.rifa r on r.estado = 'abierta' and r.automatica = privado.tipo_de_rifa(p.decant_ml, coalesce(pe.tipo = 'Body mist', false))
   where p.estado = 'entregado' and not p.sin_rifa
     and lower(btrim(c.nombre)) <> 'venta de mostrador'
     and exists (select 1 from public.pedido_evento e where e.pedido_id = p.id and e.estado = 'entregado' and e.creado_en >= r.creada_en)
     and not exists (select 1 from public.regalo_uso g where g.pedido_id = p.id)
     and not exists (select 1 from public.rifa_boleto b where b.pedido_id = p.id and not b.anulado)
   group by r.id;
end;
$$;

-- -------------------------------------------------------------
-- 7. Permisos
-- -------------------------------------------------------------
revoke execute on function
  public.apartar_boletos(bigint, integer[], text, text, boolean),
  public.cobrar_boletos(bigint, integer[], boolean, text),
  public.liberar_boletos(bigint, integer[], text),
  public.cancelar_rifa(bigint, text),
  public.archivar_rifa(bigint, boolean),
  public.ventas_sin_boleto()
  from public, anon;
grant execute on function
  public.apartar_boletos(bigint, integer[], text, text, boolean),
  public.cobrar_boletos(bigint, integer[], boolean, text),
  public.liberar_boletos(bigint, integer[], text),
  public.cancelar_rifa(bigint, text),
  public.archivar_rifa(bigint, boolean),
  public.ventas_sin_boleto()
  to authenticated;
