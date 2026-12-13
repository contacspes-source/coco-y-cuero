-- =============================================================
-- 032 · Inventario: alta, baja, cambio y corrección (con historial)
--
-- Requiere la 020 (inventario) y la 022 (compras).
--
-- Hasta ahora el inventario solo se movía con compras, ventas, decants
-- y el número que escribías en Precios y costos. Esto agrega:
--
-- 1. existencia_movimiento guarda POR QUÉ (razon) y una nota, y puede
--    apuntar al movimiento que corrige (corrige_id).
-- 2. mover_existencia(): alta (entran piezas), baja (salen piezas) o
--    ajuste (contaste y fijas el número exacto; null = sobre pedido).
-- 3. corregir_movimiento(): una alta o baja mal capturada se corrige
--    con un movimiento nuevo de diferencia. El original NO se borra:
--    el historial cuenta lo que pasó.
--
-- Nada de esto lo puede llamar un cliente ni un visitante.
-- Pruebas: supabase/pruebas/seguridad.sql (225 a 238).
-- =============================================================

-- -------------------------------------------------------------
-- 1. Columnas y motivos nuevos
-- -------------------------------------------------------------
alter table public.existencia_movimiento drop constraint if exists existencia_movimiento_motivo_check;
alter table public.existencia_movimiento add constraint existencia_movimiento_motivo_check
  check (motivo in ('ajuste', 'venta', 'decant', 'compra', 'alta', 'baja', 'correccion'));

alter table public.existencia_movimiento
  add column if not exists razon text check (razon in (
    -- alta
    'llego', 'devolucion', 'regalo_recibido', 'encontrado',
    -- baja
    'danado', 'regalo', 'uso', 'perdido', 'devolucion_proveedor',
    -- ajuste
    'conteo', 'sobre_pedido',
    -- cualquiera
    'otro')),
  add column if not exists nota text check (char_length(nota) <= 300),
  add column if not exists corrige_id bigint references public.existencia_movimiento (id) on delete set null;
create index if not exists existencia_mov_corrige_idx on public.existencia_movimiento (corrige_id);
create index if not exists existencia_mov_creado_idx on public.existencia_movimiento (creado_en desc);

comment on column public.existencia_movimiento.razon is 'Por qué entró o salió (alta, baja o ajuste hechos a mano).';
comment on column public.existencia_movimiento.corrige_id is 'Si es una corrección: el movimiento que corrige.';

-- -------------------------------------------------------------
-- 2. Alta, baja o ajuste a mano
-- -------------------------------------------------------------
create or replace function public.mover_existencia(
  p_presentacion_id bigint,
  p_tipo            text,
  p_piezas          integer,
  p_razon           text default null,
  p_nota            text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_antes  integer;
  v_queda  integer;
  v_cambio integer;
  v_razon  text := nullif(trim(p_razon), '');
  v_nota   text := nullif(left(trim(p_nota), 300), '');
  v_id     bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador mueve el inventario' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('alta', 'baja', 'ajuste') then
    raise exception 'Tipo de movimiento inválido' using errcode = 'P0001', hint = 'tipo';
  end if;
  if not exists (select 1 from public.presentacion where id = p_presentacion_id) then
    raise exception 'Ese perfume ya no existe' using errcode = 'P0001', hint = 'presentacion';
  end if;
  if v_razon is not null and not (
       (p_tipo = 'alta'   and v_razon in ('llego', 'devolucion', 'regalo_recibido', 'encontrado', 'otro'))
    or (p_tipo = 'baja'   and v_razon in ('danado', 'regalo', 'uso', 'perdido', 'devolucion_proveedor', 'otro'))
    or (p_tipo = 'ajuste' and v_razon in ('conteo', 'otro'))) then
    raise exception 'Ese motivo no corresponde' using errcode = 'P0001', hint = 'razon';
  end if;

  select piezas into v_antes from public.existencia where presentacion_id = p_presentacion_id for update;

  if p_tipo = 'alta' then
    if p_piezas is null or p_piezas < 1 or p_piezas > 10000 then
      raise exception 'Escribe cuántas piezas entran (de 1 a 10000)' using errcode = 'P0001', hint = 'piezas';
    end if;
    v_queda := coalesce(v_antes, 0) + p_piezas;
    if v_queda > 100000 then
      raise exception 'Serían más de 100000 piezas' using errcode = 'P0001', hint = 'piezas';
    end if;
    v_cambio := p_piezas;

  elsif p_tipo = 'baja' then
    if p_piezas is null or p_piezas < 1 or p_piezas > 10000 then
      raise exception 'Escribe cuántas piezas salen (de 1 a 10000)' using errcode = 'P0001', hint = 'piezas';
    end if;
    if v_antes is null then
      raise exception 'No llevas inventario de este perfume (está sobre pedido)' using errcode = 'P0001', hint = 'piezas';
    end if;
    if p_piezas > v_antes then
      raise exception 'Solo tienes % %', v_antes, case when v_antes = 1 then 'pieza' else 'piezas' end
        using errcode = 'P0001', hint = 'piezas';
    end if;
    v_queda := v_antes - p_piezas;
    v_cambio := -p_piezas;

  else -- ajuste: el número exacto; null = dejar de llevar inventario
    if p_piezas is not null and (p_piezas < 0 or p_piezas > 100000) then
      raise exception 'Las piezas deben estar entre 0 y 100000' using errcode = 'P0001', hint = 'piezas';
    end if;
    if p_piezas is null then
      if v_antes is null then return null; end if;
      delete from public.existencia where presentacion_id = p_presentacion_id;
      insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, razon, nota)
      values (p_presentacion_id, -v_antes, 0, 'ajuste', 'sobre_pedido', v_nota)
      returning id into v_id;
      return v_id;
    end if;
    if v_antes is not distinct from p_piezas then return null; end if;
    v_queda := p_piezas;
    v_cambio := p_piezas - coalesce(v_antes, 0);
    v_razon := coalesce(v_razon, 'conteo');
  end if;

  insert into public.existencia (presentacion_id, piezas) values (p_presentacion_id, v_queda)
  on conflict (presentacion_id) do update set piezas = excluded.piezas, actualizado_en = now();
  insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, razon, nota)
  values (p_presentacion_id, v_cambio, v_queda, p_tipo, v_razon, v_nota)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.mover_existencia(bigint, text, integer, text, text) from public, anon;
grant  execute on function public.mover_existencia(bigint, text, integer, text, text) to authenticated;

-- -------------------------------------------------------------
-- 3. Corregir una alta o baja mal capturada
--    p_piezas = cuántas eran en realidad (0 = no debió registrarse).
--    Se puede corregir varias veces: siempre cuenta lo que ya se
--    corrigió antes.
-- -------------------------------------------------------------
create or replace function public.corregir_movimiento(
  p_movimiento_id bigint,
  p_piezas        integer,
  p_nota          text default null
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  m          public.existencia_movimiento%rowtype;
  v_efectivo integer;
  v_objetivo integer;
  v_delta    integer;
  v_antes    integer;
  v_queda    integer;
  v_id       bigint;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador corrige el inventario' using errcode = '42501';
  end if;
  select * into m from public.existencia_movimiento where id = p_movimiento_id;
  if not found then
    raise exception 'Ese movimiento ya no existe' using errcode = 'P0002';
  end if;
  if m.motivo not in ('alta', 'baja') then
    raise exception 'Solo se corrigen altas y bajas hechas a mano. Las ventas, compras y decants se corrigen en su pantalla.'
      using errcode = 'P0001', hint = 'movimiento';
  end if;
  if p_piezas is null or p_piezas < 0 or p_piezas > 10000 then
    raise exception 'Escribe cuántas piezas eran en realidad (de 0 a 10000)' using errcode = 'P0001', hint = 'piezas';
  end if;

  select m.cambio + coalesce(sum(c.cambio), 0) into v_efectivo
    from public.existencia_movimiento c where c.corrige_id = m.id;
  v_objetivo := case when m.motivo = 'alta' then p_piezas else -p_piezas end;
  v_delta := v_objetivo - v_efectivo;
  if v_delta = 0 then return null; end if;

  select piezas into v_antes from public.existencia where presentacion_id = m.presentacion_id for update;
  if v_antes is null then
    raise exception 'Ya no llevas inventario de ese perfume. Usa «Fijar cantidad» para poner el número.'
      using errcode = 'P0001', hint = 'piezas';
  end if;
  v_queda := v_antes + v_delta;
  if v_queda < 0 then
    raise exception 'No alcanza: solo tienes % y quedarían %', v_antes, v_queda using errcode = 'P0001', hint = 'piezas';
  end if;
  if v_queda > 100000 then
    raise exception 'Serían más de 100000 piezas' using errcode = 'P0001', hint = 'piezas';
  end if;

  update public.existencia set piezas = v_queda, actualizado_en = now() where presentacion_id = m.presentacion_id;
  insert into public.existencia_movimiento (presentacion_id, cambio, queda, motivo, razon, nota, corrige_id)
  values (m.presentacion_id, v_delta, v_queda, 'correccion', m.razon, nullif(left(trim(p_nota), 300), ''), m.id)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.corregir_movimiento(bigint, integer, text) from public, anon;
grant  execute on function public.corregir_movimiento(bigint, integer, text) to authenticated;
