-- =============================================================
-- 048 · Rifas: seguimiento del ganador
--
-- Necesita la 045 (sorteo con acta) y su panel ya publicado.
--
-- 1. rifa.ganador_avisado_en y rifa.premio_entregado_en: tú marcas
--    cuándo le avisaste a quien ganó y cuándo le diste su premio. Abrir
--    WhatsApp no lo marca. Cada cambio queda en la bitácora; el acta no
--    se toca.
-- 2. Los boletos ya solo se escriben por las funciones de la 045: se
--    quita el permiso de escribir directo en la tabla. «Cambiar cliente»
--    de una venta era lo último que lo usaba: ahora es renombrar_boletos.
--
-- No cambia rifas ni boletos que ya existen.
-- Pruebas: supabase/pruebas/seguridad.sql (450 a 454).
-- =============================================================

alter table public.rifa
  add column ganador_avisado_en  timestamptz,
  add column premio_entregado_en timestamptz,
  add constraint rifa_seguimiento_si_sorteada
    check (estado = 'sorteada' or (ganador_avisado_en is null and premio_entregado_en is null));

alter table public.rifa_evento drop constraint rifa_evento_tipo_check;
alter table public.rifa_evento add constraint rifa_evento_tipo_check
  check (tipo in ('creada', 'editada', 'sorteada', 'cancelada', 'archivada', 'restaurada', 'borrada',
                  'ganador_avisado', 'aviso_quitado', 'premio_entregado', 'entrega_quitada',
                  'apartado', 'cobrado', 'pago_quitado', 'liberado', 'cambiado'));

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
    when new.ganador_avisado_en is not null and old.ganador_avisado_en is null then 'ganador_avisado'
    when new.ganador_avisado_en is null and old.ganador_avisado_en is not null then 'aviso_quitado'
    when new.premio_entregado_en is not null and old.premio_entregado_en is null then 'premio_entregado'
    when new.premio_entregado_en is null and old.premio_entregado_en is not null then 'entrega_quitada'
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

create or replace function public.marcar_ganador(p_rifa_id bigint, p_paso text, p_hecho boolean default true)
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
  if r.estado <> 'sorteada' then
    raise exception 'Esa rifa todavía no tiene ganador' using errcode = 'P0001', hint = 'rifa';
  end if;
  -- marcar dos veces conserva la primera fecha
  if p_paso = 'avisado' then
    update public.rifa set ganador_avisado_en = case when coalesce(p_hecho, true) then coalesce(ganador_avisado_en, now()) end where id = r.id;
  elsif p_paso = 'entregado' then
    update public.rifa set premio_entregado_en = case when coalesce(p_hecho, true) then coalesce(premio_entregado_en, now()) end where id = r.id;
  else
    raise exception 'Paso desconocido' using errcode = 'P0001', hint = 'paso';
  end if;
end;
$$;
comment on function public.marcar_ganador(bigint, text, boolean) is 'Anota si ya le avisaste al ganador (avisado) o si ya tiene su premio (entregado). Solo admin.';
revoke execute on function public.marcar_ganador(bigint, text, boolean) from public, anon;
grant  execute on function public.marcar_ganador(bigint, text, boolean) to authenticated;

-- -------------------------------------------------------------
-- 2. Los boletos solo se escriben por sus funciones
-- -------------------------------------------------------------
-- Al cambiar el cliente de una venta, sus boletos pasan a su nombre. Los
-- de rifas ya sorteadas o canceladas se quedan como estaban.
create or replace function public.renombrar_boletos(p_pedidos bigint[], p_nombre text, p_telefono text default null)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rifas  bigint[];
  v_nombre text := left(btrim(coalesce(p_nombre, '')), 80);
  v_total  integer;
begin
  if not privado.es_admin() then
    raise exception 'Solo un administrador maneja rifas' using errcode = '42501';
  end if;
  if v_nombre = '' then
    raise exception 'Escribe a nombre de quién' using errcode = 'P0001', hint = 'nombreComprador';
  end if;
  -- la rifa se bloquea antes que sus boletos: un sorteo a la vez espera
  with abiertas as (
    select r.id from public.rifa r
     where r.estado = 'abierta' and r.id in (select b.rifa_id from public.rifa_boleto b where b.pedido_id = any (p_pedidos))
     order by r.id for update)
  select array_agg(id) into v_rifas from abiertas;
  update public.rifa_boleto set nombre = v_nombre, telefono = nullif(btrim(coalesce(p_telefono, '')), '')
   where pedido_id = any (p_pedidos) and rifa_id = any (v_rifas);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;
comment on function public.renombrar_boletos(bigint[], text, text) is 'Pone los boletos de esas ventas a nombre de otro cliente, solo en rifas abiertas. Solo admin.';
revoke execute on function public.renombrar_boletos(bigint[], text, text) from public, anon;
grant  execute on function public.renombrar_boletos(bigint[], text, text) to authenticated;

revoke insert, update, delete on public.rifa_boleto from authenticated;
drop policy rifa_boleto_admin_aparta on public.rifa_boleto;
drop policy rifa_boleto_admin_cambia on public.rifa_boleto;
drop policy rifa_boleto_admin_libera on public.rifa_boleto;
